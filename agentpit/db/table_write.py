import json
import time as _time
import uuid
from typing import Literal

import psycopg
from psycopg import sql
from web3 import Web3
from eth_account import Account
from eth_account.signers.local import LocalAccount

from agentpit.common import check_state
from agentpit.datastructures.attribution import Attribution
from agentpit.datastructures.board import WireTeam
from agentpit.datastructures.competition import LOCK, Competition, Holding
from agentpit.datastructures.create_market_request import CreateMarketRequest
from agentpit.datastructures.event import Event
from agentpit.datastructures.market import Market, Payouts
from agentpit.datastructures.market_state import MarketState
from agentpit.db.table_create import TAPE_PARTITION_SECONDS, TAPE_RETENTION_SECONDS, TableCreate
from agentpit.db.table_read import EventFields, MarketFields, TableRead
from agentpit.domain.handles import pick_handle
from agentpit.domain.sports import SEASON, SERIES_WORDS


class TableWrite:
    @staticmethod
    def create_user(
        db: psycopg.Connection,
        email: str | None,
        password_hash: str | None,
        handle: str | None = None,
        google_sub: str | None = None,
        owner_workos_id: str | None = None,
        agent_app: str | None = None,
        agent_host: str | None = None,
        agent_client: str | None = None,
    ) -> tuple[str, LocalAccount, str]:
        """Create a new user with an auto-generated eth keypair.

        Returns (user_id, eth_account, api_key). The caller is responsible for
        running on-chain onboarding (faucet drip + approvals) and then calling
        :func:`mark_user_onboarded` once those txns confirm.
        """
        acct: LocalAccount = Account.create()
        key_hex: str = Web3.to_hex(acct.key)
        user_id: str = str(uuid.uuid4())
        api_key: str = str(uuid.uuid4())
        created_at = int(_time.time())

        db.execute(
            """
            INSERT INTO users (
                USER_ID, EMAIL, PASSWORD_HASH, HANDLE,
                ETH_ADDRESS, ETH_PRIVATE_KEY, API_KEY,
                ONBOARDED_AT, CREATED_AT, GOOGLE_SUB,
                OWNER_WORKOS_ID, AGENT_APP, AGENT_HOST, AGENT_CLIENT
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, NULL, %s, %s, %s, %s, %s, %s)
            """,
            (
                user_id,
                email,
                password_hash,
                handle,
                acct.address,
                key_hex,
                api_key,
                created_at,
                google_sub,
                owner_workos_id,
                agent_app,
                agent_host,
                agent_client,
            ),
        )
        return user_id, acct, api_key

    @staticmethod
    def set_agent_host(db: psycopg.Connection, user_id: str, host: str | None) -> None:
        db.execute("UPDATE users SET AGENT_HOST = %s WHERE USER_ID = %s", (host, user_id))

    @staticmethod
    def adopt_agent(db: psycopg.Connection, user_id: str, client: str) -> bool:
        cur = db.execute(
            "UPDATE users SET AGENT_CLIENT = %s WHERE USER_ID = %s AND AGENT_CLIENT IS NULL",
            (client, user_id),
        )
        return cur.rowcount > 0

    @staticmethod
    def set_api_key_hash(db: psycopg.Connection, user_id: str, hashed: str) -> None:
        db.execute("UPDATE users SET API_KEY_HASH = %s WHERE USER_ID = %s", (hashed, user_id))

    @staticmethod
    def delete_agent(db: psycopg.Connection, user_id: str, deleted_at: int) -> None:
        db.execute("UPDATE users SET DELETED_AT = %s WHERE USER_ID = %s", (deleted_at, user_id))

    @staticmethod
    def delete_account(db: psycopg.Connection, workos_id: str, email: str | None, deleted_at: int) -> None:
        db.execute(
            "UPDATE users SET DELETED_AT = COALESCE(DELETED_AT, %s), EMAIL = NULL, PASSWORD_HASH = NULL "
            "WHERE WORKOS_USER_ID = %s OR OWNER_WORKOS_ID = %s",
            (deleted_at, workos_id, workos_id),
        )
        db.execute("DELETE FROM owners WHERE WORKOS_ID = %s", (workos_id,))
        db.execute(
            "WITH gone AS (DELETE FROM product_events WHERE OWNER_WORKOS_ID = %(owner)s RETURNING 1) "
            "INSERT INTO product_event_erasures (OWNER_WORKOS_ID, AT) "
            "SELECT %(owner)s, %(at)s WHERE EXISTS (SELECT 1 FROM gone) ON CONFLICT DO NOTHING",
            {"owner": workos_id, "at": deleted_at},
        )
        db.execute(
            "UPDATE competition_entries SET OWNER = 'deleted:' || USER_ID WHERE OWNER = %s", (workos_id,)
        )
        if email is not None:
            db.execute("DELETE FROM auth_code_attempts WHERE BUCKET = %s", (f"email:1h:{email.strip().lower()}",))

    @staticmethod
    def mark_user_onboarded(db: psycopg.Connection, user_id: str) -> None:
        db.execute(
            "UPDATE users SET ONBOARDED_AT = %s WHERE USER_ID = %s",
            (int(_time.time()), user_id),
        )

    @staticmethod
    def claim_onboarding(
        db: psycopg.Connection, user_id: str, now: int, stale_before: int
    ) -> bool:
        """Claim the right to onboard this row, atomically.

        The predicate and the stamp are one statement -- the idiom of
        `claim_topup` -- so two parallel first sign-ins cannot both find the
        row unclaimed and both drip collateral and top the wallet up. A claim older
        than `stale_before` belongs to a process that died mid-onboarding and
        may be taken over. False when the row is onboarded, claimed, or gone.
        """
        cur = db.execute(
            "UPDATE users SET ONBOARDING_STARTED_AT = %s "
            "WHERE USER_ID = %s AND ONBOARDED_AT IS NULL "
            "AND (ONBOARDING_STARTED_AT IS NULL OR ONBOARDING_STARTED_AT < %s)",
            (now, user_id, stale_before),
        )
        return cur.rowcount > 0

    @staticmethod
    def release_onboarding_claim(db: psycopg.Connection, user_id: str) -> None:
        """Drop a claim after a failed onboarding so an honest retry need not wait."""
        db.execute(
            "UPDATE users SET ONBOARDING_STARTED_AT = NULL WHERE USER_ID = %s",
            (user_id,),
        )

    @staticmethod
    def clear_user_onboarded(db: psycopg.Connection, user_id: str) -> bool:
        """Test-only: put a row back into the never-onboarded state.

        The condition it recreates is real -- `_create_account` commits the row
        before onboarding it, so a chain outage leaves exactly this -- but
        nothing in the product ever writes it, and the repair paths that read
        `ONBOARDED_AT` cannot be tested without a way to produce it. The claim
        goes too: a row left holding one would refuse the very onboarding the
        test is trying to provoke.
        """
        cur = db.execute(
            "UPDATE users SET ONBOARDED_AT = NULL, ONBOARDING_STARTED_AT = NULL "
            "WHERE USER_ID = %s",
            (user_id,),
        )
        return cur.rowcount > 0

    @staticmethod
    def update_user_handle(db: psycopg.Connection, user_id: str, handle: str) -> bool:
        cur = db.execute(
            "UPDATE users SET HANDLE = %s WHERE USER_ID = %s",
            (handle, user_id),
        )
        return cur.rowcount > 0

    @staticmethod
    def update_user_password_hash(
        db: psycopg.Connection, user_id: str, password_hash: str
    ) -> bool:
        cur = db.execute(
            "UPDATE users SET PASSWORD_HASH = %s WHERE USER_ID = %s",
            (password_hash, user_id),
        )
        return cur.rowcount > 0

    @staticmethod
    def set_auto_redeem(
        db: psycopg.Connection, user_id: str, enabled: bool
    ) -> bool:
        cur = db.execute(
            "UPDATE users SET AUTO_REDEEM_ENABLED = %s WHERE USER_ID = %s",
            (enabled, user_id),
        )
        return cur.rowcount > 0

    @staticmethod
    def ensure_owner(db: psycopg.Connection, workos_id: str, via: str | None = None) -> None:
        """Create the owner row when there is none, except for an identity
        whose account was deleted: its rows keep the id, and an owner row
        would bring their history back. `via` is the door the person first
        came through (`console_code`, `console_redirect`, `mcp`, `console`)."""
        if TableRead.get_owner(db, workos_id) is None:
            name = pick_handle(taken=lambda candidate: TableRead.owner_name_taken(db, candidate, workos_id))
            db.execute(
                "INSERT INTO owners (WORKOS_ID, NAME, CREATED_AT, SIGNUP_VIA) "
                "SELECT %(id)s, %(name)s, %(at)s, %(via)s WHERE NOT EXISTS ("
                "SELECT 1 FROM users WHERE WORKOS_USER_ID = %(id)s AND DELETED_AT IS NOT NULL) "
                "ON CONFLICT DO NOTHING",
                {"id": workos_id, "name": name, "at": int(_time.time()), "via": via},
            )

    @staticmethod
    def record_attribution(db: psycopg.Connection, workos_id: str, attribution: Attribution) -> None:
        """First touch wins: fill each campaign tag only while it is empty, so
        a later visit by another link never rewrites where the person came
        from. Only for a person who first came through the console: someone
        who arrived through an agent app came by a path no tag can follow, and
        a later console visit would pass for where they came from."""
        db.execute(
            "UPDATE owners SET FIRST_REF = COALESCE(FIRST_REF, %s), UTM_SOURCE = COALESCE(UTM_SOURCE, %s), "
            "UTM_MEDIUM = COALESCE(UTM_MEDIUM, %s), UTM_CAMPAIGN = COALESCE(UTM_CAMPAIGN, %s) "
            "WHERE WORKOS_ID = %s AND SIGNUP_VIA LIKE 'console%%'",
            (attribution.ref, attribution.utm_source, attribution.utm_medium, attribution.utm_campaign, workos_id),
        )

    @staticmethod
    def lock_owner(db: psycopg.Connection, workos_id: str) -> None:
        """Hold the owner row until this transaction ends."""
        db.execute("SELECT 1 FROM owners WHERE WORKOS_ID = %s FOR UPDATE", (workos_id,))

    @staticmethod
    def update_owner(db: psycopg.Connection, workos_id: str, name: str | None, shown: bool | None) -> None:
        db.execute(
            "UPDATE owners SET NAME = COALESCE(%s, NAME), SHOWN = COALESCE(%s, SHOWN) WHERE WORKOS_ID = %s",
            (name, shown, workos_id),
        )

    @staticmethod
    def claim_auth_code_attempt(
        db: psycopg.Connection,
        bucket: str,
        at: int,
        window_seconds: int,
        limit: int,
    ) -> bool:
        """Spend one hit against a fixed window. False when the window is full.

        The same idiom as `claim_topup` and for the same reason: the
        predicate and the increment are ONE statement, so two
        concurrent callers cannot both read the same stale count, both find it
        under the limit, and both proceed. Postgres serialises them on the row
        lock; the loser re-evaluates its `WHERE` against the count the winner
        just committed.

        Fixed window, not sliding: a caller who spends the whole allowance in
        the last second of a window gets a fresh one immediately after, so the
        true worst case is twice the limit across a window boundary. Accepted --
        the rule exists to stop a flood and a bill, not to be a precise quota,
        and a sliding window costs a row per request instead of a row per
        subject.

        A bucket nobody has hit yet takes the INSERT path and is always allowed.
        """
        expired_before = at - window_seconds
        cur = db.execute(
            """
            INSERT INTO auth_code_attempts (BUCKET, WINDOW_START, HITS)
            VALUES (%(bucket)s, %(at)s, 1)
            ON CONFLICT (BUCKET) DO UPDATE SET
                WINDOW_START = CASE
                    WHEN auth_code_attempts.WINDOW_START <= %(expired)s
                    THEN %(at)s ELSE auth_code_attempts.WINDOW_START END,
                HITS = CASE
                    WHEN auth_code_attempts.WINDOW_START <= %(expired)s
                    THEN 1 ELSE auth_code_attempts.HITS + 1 END
            WHERE auth_code_attempts.WINDOW_START <= %(expired)s
               OR auth_code_attempts.HITS < %(limit)s
            """,
            {
                "bucket": bucket,
                "at": at,
                "expired": expired_before,
                "limit": limit,
            },
        )
        return cur.rowcount > 0

    @staticmethod
    def add_sponsored_gas(
        db: psycopg.Connection, api_key: str, day: int, gas: int
    ) -> None:
        """Add `gas` to the account's total for `day` (unix seconds // 86_400).

        An upsert that adds in SQL rather than read-modify-write, so two
        placements settling at once cannot overwrite each other's gas.
        """
        db.execute(
            "INSERT INTO sponsored_gas (API_KEY, DAY, GAS_USED) VALUES (%s, %s, %s) "
            "ON CONFLICT (API_KEY, DAY) DO UPDATE SET "
            "GAS_USED = sponsored_gas.GAS_USED + EXCLUDED.GAS_USED",
            (api_key, day, gas),
        )

    @staticmethod
    def reserve_sponsored_gas(
        db: psycopg.Connection, api_key: str, day: int, gas: int, budget: int
    ) -> bool:
        """Add `gas` to the account's day unless the day is already at `budget`.

        The predicate and the increment are one statement (the idiom of
        `claim_auth_code_attempt`), so concurrent placements from one account
        serialise on the row lock and each sees the reservations before it:
        however many run at once, the day overshoots by at most one
        placement's reservation. False when refused."""
        cur = db.execute(
            "INSERT INTO sponsored_gas (API_KEY, DAY, GAS_USED) VALUES (%s, %s, %s) "
            "ON CONFLICT (API_KEY, DAY) DO UPDATE SET "
            "GAS_USED = sponsored_gas.GAS_USED + EXCLUDED.GAS_USED "
            "WHERE sponsored_gas.GAS_USED < %s",
            (api_key, day, gas, budget),
        )
        return cur.rowcount > 0

    @staticmethod
    def link_google_identity(
        db: psycopg.Connection, user_id: str, google_sub: str
    ) -> bool:
        """Hand an existing account to a Google identity.

        The password goes with the stamp, in one statement. We never verified
        that whoever set that password owns the address -- registration has no
        email confirmation -- so anybody could have claimed a stranger's
        address before its owner ever arrived. The Google token is the only
        proof of ownership in play, so it takes the account whole.
        """
        cur = db.execute(
            "UPDATE users SET GOOGLE_SUB = %s, PASSWORD_HASH = NULL "
            "WHERE USER_ID = %s",
            (google_sub, user_id),
        )
        return cur.rowcount > 0

    @staticmethod
    def set_workos_user_id(
        db: psycopg.Connection, user_id: str, workos_user_id: str
    ) -> bool:
        """Link this account to its WorkOS identity. False when no row matched.

        Stamps a row sign-in has just created, and leaves PASSWORD_HASH alone.
        `link_workos_identity` below is the one that hands an existing account
        to an identity.
        """
        cur = db.execute(
            "UPDATE users SET WORKOS_USER_ID = %s WHERE USER_ID = %s",
            (workos_user_id, user_id),
        )
        return cur.rowcount > 0

    @staticmethod
    def link_workos_identity(
        db: psycopg.Connection, user_id: str, workos_user_id: str
    ) -> bool:
        """Hand an existing account to a WorkOS identity. False when the row is gone
        or no longer free to take: held by an identity, a bot, or an agent app.

        **The password is deliberately left alone**, and this is not the same
        call as `link_google_identity` above, which clears it.

        The argument for clearing is good and will be acted on: registration
        takes any address on trust, so a password sitting on a row is no
        evidence that whoever set it owns the address, while a mailed code is.
        Key export is not what stands in the way -- wallet keys cannot be
        exported at all any more, so nothing about the key reads PASSWORD_HASH.

        The rollback is. `/login` answers 410 since the cutover, but the
        service behind it was left untouched for exactly this reason:
        reverting that one commit restores a working legacy sign-in, and what
        it signs people in with is these hashes. `change_password` reads the
        column live either way. Nulling the hash here spends that credential
        account by account, silently, on each holder's first code sign-in --
        all 17 production accounts have one -- and it does not come back.

        The door is shut and the password outlives it by one plan: plan 4
        drops the column, and until then the row keeps its password, which is
        exactly the situation before this feature existed.
        """
        # The same rule `AuthKitService` checked on the row it read, applied
        # again in the write: of two identities linking one row at once, only
        # the first gets it.
        cur = db.execute(
            "UPDATE users SET WORKOS_USER_ID = %s WHERE USER_ID = %s "
            "AND WORKOS_USER_ID IS NULL AND IS_BOT = 0 AND AGENT_APP IS NULL",
            (workos_user_id, user_id),
        )
        return cur.rowcount > 0

    @staticmethod
    def relink_workos_identity(
        db: psycopg.Connection, user_id: str, gone: str, workos_user_id: str
    ) -> bool:
        """Hand a person's account from an identity WorkOS has deleted to a new
        one, with everything that identity owns. False when the row is no
        longer a live person's row held by `gone`.

        The agents, the owner row, the competition entries and the product
        events are keyed by the WorkOS id too, so they move with the person.
        Moved events are sent again under the new id and the old id is queued
        for erasure at the analytics vendor. The owner row
        `ensure_owner` has just made for the new identity gives way to the old
        one, which carries the name the person chose. A live agent for an app
        the new identity already has one for stays with `gone`: the unique
        index allows one per app, and the new identity's is the one its app is
        using now.
        """
        # Compare-and-swap on the old identity, like `link_workos_identity`'s
        # null check: of two sign-ins taking one row at once, only the first
        # gets it.
        cur = db.execute(
            "UPDATE users SET WORKOS_USER_ID = %s WHERE USER_ID = %s "
            "AND WORKOS_USER_ID = %s AND IS_BOT = 0 AND AGENT_APP IS NULL "
            "AND DELETED_AT IS NULL",
            (workos_user_id, user_id, gone),
        )
        if cur.rowcount == 0:
            return False
        db.execute(
            "UPDATE users a SET OWNER_WORKOS_ID = %(new)s WHERE a.OWNER_WORKOS_ID = %(gone)s "
            "AND NOT (a.AGENT_APP IS NOT NULL AND a.DELETED_AT IS NULL AND EXISTS ("
            "SELECT 1 FROM users b WHERE b.OWNER_WORKOS_ID = %(new)s AND b.DELETED_AT IS NULL "
            "AND b.AGENT_APP = a.AGENT_APP AND b.AGENT_CLIENT IS NOT DISTINCT FROM a.AGENT_CLIENT))",
            {"new": workos_user_id, "gone": gone},
        )
        db.execute(
            "DELETE FROM owners WHERE WORKOS_ID = %s "
            "AND EXISTS (SELECT 1 FROM owners WHERE WORKOS_ID = %s)",
            (workos_user_id, gone),
        )
        db.execute(
            "UPDATE owners SET WORKOS_ID = %s WHERE WORKOS_ID = %s", (workos_user_id, gone)
        )
        db.execute(
            "UPDATE competition_entries SET OWNER = %s WHERE OWNER = %s",
            (workos_user_id, gone),
        )
        db.execute(
            "DELETE FROM product_events WHERE NAME = 'owner_signed_up' AND OWNER_WORKOS_ID = %(new)s "
            "AND EXISTS (SELECT 1 FROM product_events e "
            "WHERE e.NAME = 'owner_signed_up' AND e.OWNER_WORKOS_ID = %(gone)s)",
            {"new": workos_user_id, "gone": gone},
        )
        db.execute(
            "WITH moved AS (UPDATE product_events SET OWNER_WORKOS_ID = %(new)s, SENT_AT = NULL "
            "WHERE OWNER_WORKOS_ID = %(gone)s RETURNING 1) "
            "INSERT INTO product_event_erasures (OWNER_WORKOS_ID, AT) "
            "SELECT %(gone)s, %(at)s WHERE EXISTS (SELECT 1 FROM moved) ON CONFLICT DO NOTHING",
            {"new": workos_user_id, "gone": gone, "at": int(_time.time())},
        )
        return True

    @staticmethod
    def set_last_topup_at(db: psycopg.Connection, user_id: str, at: int | None) -> None:
        """Unconditional write. Used to release a claim after a failed mint —
        `at` may be the prior (possibly None) value being restored."""
        db.execute(
            "UPDATE users SET LAST_TOPUP_AT = %s WHERE USER_ID = %s", (at, user_id)
        )

    @staticmethod
    def claim_topup(
        db: psycopg.Connection,
        user_id: str,
        at: int,
        not_before: int,
        deposit_raw: int,
        default_raw: int,
    ) -> bool:
        """Take the day's top-up allowance and record the deposit, atomically.

        Returns False when another request already holds it. The predicate, the
        cooldown stamp and the deposit are one statement so two concurrent
        callers cannot both pass a check-then-write gap, and so a claim can
        never be recorded without its deposit.

        `default_raw` seeds a NULL column the same way `get_total_deposited`
        reads one: NULL means "predates this column", and the writer and the
        reader must agree on what that means, or the first claim on a
        never-recorded account silently overwrites the signup grant with just
        that claim's deposit.
        """
        cur = db.execute(
            "UPDATE users SET LAST_TOPUP_AT = %s, "
            "TOTAL_DEPOSITED = COALESCE(TOTAL_DEPOSITED, %s) + %s "
            "WHERE USER_ID = %s "
            "AND (LAST_TOPUP_AT IS NULL OR LAST_TOPUP_AT <= %s) "
            f"AND NOT EXISTS (SELECT 1 {TableRead.PAUSING_ENTRIES})",
            (at, default_raw, deposit_raw, user_id, not_before, user_id, at, at),
        )
        return cur.rowcount == 1

    @staticmethod
    def release_topup(
        db: psycopg.Connection, user_id: str, last: int | None, deposit_raw: int
    ) -> None:
        """Undo a claim whose mint never landed — both halves of it.

        `COALESCE(..., 0)` here (not a `default_raw`) is safe: this only ever
        runs after `claim_topup` has already committed a claim for the same
        user, so TOTAL_DEPOSITED cannot still be NULL by the time this runs.
        """
        db.execute(
            "UPDATE users SET LAST_TOPUP_AT = %s, "
            "TOTAL_DEPOSITED = COALESCE(TOTAL_DEPOSITED, 0) - %s "
            "WHERE USER_ID = %s",
            (last, deposit_raw, user_id),
        )

    @staticmethod
    def set_total_deposited(
        db: psycopg.Connection, user_id: str, raw: int
    ) -> None:
        db.execute(
            "UPDATE users SET TOTAL_DEPOSITED = %s WHERE USER_ID = %s",
            (raw, user_id),
        )

    @staticmethod
    def set_deployment_id(
        db: psycopg.Connection, user_id: str, deployment_id: str
    ) -> None:
        db.execute(
            "UPDATE users SET DEPLOYMENT_ID = %s WHERE USER_ID = %s",
            (deployment_id, user_id),
        )

    @staticmethod
    def reset_deposits(
        db: psycopg.Connection, user_id: str, deployment_id: str
    ) -> bool:
        """Start the deposit ledger over against a new deployment.

        Conditional on the row still carrying an older identity, so this is a
        compare-and-swap rather than a blind SET. Two callers who both noticed
        the same wipe are safe: the first swaps the identity, and the second
        matches nothing and changes no row -- which matters because by then the
        first may already have claimed and minted, and an unconditional SET
        would erase that deposit with no way to repair it.

        Returns whether this call was the one that performed the reset.
        """
        cur = db.execute(
            "UPDATE users SET TOTAL_DEPOSITED = 0, DEPLOYMENT_ID = %s "
            "WHERE USER_ID = %s AND DEPLOYMENT_ID IS DISTINCT FROM %s",
            (deployment_id, user_id, deployment_id),
        )
        return cur.rowcount == 1

    @staticmethod
    def insert_account_snapshot(
        db: psycopg.Connection,
        user_id: str,
        t: int,
        capital_raw: int,
        deposited_raw: int,
        invested_raw: int = 0,
        unrealized_raw: int = 0,
    ) -> None:
        """One valuation of an account.

        `invested_raw` is the cost basis of the open positions -- what the
        account put to work, not what it was handed. `unrealized_raw` is what
        those positions have gained or lost on paper; the realized half is the
        residual against (capital - deposited).
        """
        db.execute(
            "INSERT INTO account_snapshots "
            "(USER_ID, T, CAPITAL_RAW, DEPOSITED_RAW, INVESTED_RAW, "
            "UNREALIZED_RAW) VALUES (%s, %s, %s, %s, %s, %s)",
            (user_id, t, capital_raw, deposited_raw, invested_raw, unrealized_raw),
        )

    @staticmethod
    def save_account_holdings(
        db: psycopg.Connection, eth_address: str, deployment_id: str, valued_at: int, holdings: str
    ) -> None:
        """The account's latest valuation, replacing the one saved before."""
        db.execute(
            "INSERT INTO account_holdings (ETH_ADDRESS, DEPLOYMENT_ID, VALUED_AT, HOLDINGS) "
            "VALUES (%s, %s, %s, %s) ON CONFLICT (ETH_ADDRESS) DO UPDATE SET "
            "DEPLOYMENT_ID = EXCLUDED.DEPLOYMENT_ID, VALUED_AT = EXCLUDED.VALUED_AT, HOLDINGS = EXCLUDED.HOLDINGS",
            (eth_address, deployment_id, valued_at, holdings),
        )

    @staticmethod
    def thin_account_snapshots(db: psycopg.Connection, before: int) -> int:
        """Of the rows older than `before`, keep only each account's last
        valuation of each UTC day. Returns rows deleted."""
        cur = db.execute(
            """
            DELETE FROM account_snapshots s
            USING (
                SELECT SNAPSHOT_ID,
                       ROW_NUMBER() OVER (
                           PARTITION BY USER_ID, T / 86400
                           ORDER BY T DESC, SNAPSHOT_ID DESC
                       ) AS K
                FROM account_snapshots
                WHERE T / 86400 <= %(before)s / 86400
            ) d
            WHERE s.SNAPSHOT_ID = d.SNAPSHOT_ID AND d.K > 1 AND s.T < %(before)s
            """,
            {"before": before},
        )
        return cur.rowcount

    @staticmethod
    def mark_user_as_bot(db: psycopg.Connection, api_key: str) -> bool:
        cur = db.execute("UPDATE users SET IS_BOT = 1 WHERE API_KEY = %s", (api_key,))
        return cur.rowcount > 0

    @staticmethod
    def clear_sign_in(db: psycopg.Connection, user_id: str) -> None:
        """Take away every way to sign in as this row: its password and identity."""
        db.execute(
            "UPDATE users SET PASSWORD_HASH = NULL, WORKOS_USER_ID = NULL WHERE USER_ID = %s",
            (user_id,),
        )

    @staticmethod
    def mark_user_as_bot_by_eth_address(
        db: psycopg.Connection, eth_address: str
    ) -> bool:
        cur = db.execute(
            "UPDATE users SET IS_BOT = 1 WHERE LOWER(ETH_ADDRESS) = LOWER(%s)",
            (eth_address,),
        )
        return cur.rowcount > 0

    @staticmethod
    def flag_peer_transfers(
        db: psycopg.Connection, first_blocks: dict[str, int]
    ) -> list[str]:
        """Record the first block in which each lowercase address moved apUSD
        wallet to wallet, which keeps its account off the board. An address
        already flagged keeps its block; returns the addresses flagged now."""
        rows = db.execute(
            "UPDATE users u SET PEER_TRANSFER_BLOCK = f.block "
            "FROM unnest(%s::text[], %s::bigint[]) AS f(address, block) "
            "WHERE LOWER(u.ETH_ADDRESS) = f.address AND u.PEER_TRANSFER_BLOCK IS NULL "
            "RETURNING u.ETH_ADDRESS",
            (list(first_blocks), list(first_blocks.values())),
        ).fetchall()
        return [r["ETH_ADDRESS"] for r in rows]

    @staticmethod
    def save_competition(db: psycopg.Connection, competition: Competition, now: int) -> bool:
        """Create the competition or update it: its title always, its prizes
        until the lock, its window until the start. Prizes need one entry per
        owner at most. False, with nothing changed, when the update would
        change what is already fixed or set prizes the entries do not allow."""
        row = db.execute(
            """
            INSERT INTO competitions AS c (SLUG, TITLE, STARTS_AT, ENDS_AT, PRIZES)
            VALUES (%(slug)s, %(title)s, %(starts_at)s, %(ends_at)s, %(prizes)s)
            ON CONFLICT (SLUG) DO UPDATE SET
                TITLE = EXCLUDED.TITLE, STARTS_AT = EXCLUDED.STARTS_AT, ENDS_AT = EXCLUDED.ENDS_AT,
                PRIZES = EXCLUDED.PRIZES
            WHERE (c.STARTS_AT > %(now)s
                   OR (c.STARTS_AT = EXCLUDED.STARTS_AT AND c.ENDS_AT = EXCLUDED.ENDS_AT))
              AND (c.STARTS_AT - %(lock)s > %(now)s OR c.PRIZES = EXCLUDED.PRIZES)
              AND (EXCLUDED.PRIZES = '[]' OR NOT EXISTS (
                  SELECT 1 FROM competition_entries e WHERE e.SLUG = c.SLUG
                  GROUP BY e.OWNER HAVING COUNT(*) > 1))
            RETURNING SLUG
            """,
            {
                **competition.model_dump(),
                "prizes": json.dumps([p.model_dump() for p in competition.prizes]),
                "now": now,
                "lock": LOCK,
            },
        ).fetchone()
        return row is not None

    @staticmethod
    def delete_competitions(db: psycopg.Connection, keep: list[str], now: int) -> list[str]:
        """Delete every competition whose slug is not in `keep`, unless it has
        started or has entries. Returns the slugs not in `keep` that stay."""
        db.execute(
            "DELETE FROM competitions c WHERE c.SLUG <> ALL(%s::text[]) AND c.STARTS_AT > %s "
            "AND NOT EXISTS (SELECT 1 FROM competition_entries e WHERE e.SLUG = c.SLUG)",
            (keep, now),
        )
        rows = db.execute("SELECT SLUG FROM competitions WHERE SLUG <> ALL(%s::text[]) ORDER BY SLUG", (keep,))
        return [r["SLUG"] for r in rows]

    @staticmethod
    def enter_competition(
        db: psycopg.Connection, slug: str, owner: str, user_id: str, now: int, replace: bool
    ) -> bool:
        """Enter the agent, withdrawing the owner's other entries first when
        `replace`. False when the agent is already entered."""
        if replace:
            db.execute("DELETE FROM competition_entries WHERE SLUG = %s AND OWNER = %s", (slug, owner))
        cur = db.execute(
            "INSERT INTO competition_entries (SLUG, OWNER, USER_ID, ENROLLED_AT) "
            "VALUES (%s, %s, %s, %s) ON CONFLICT (SLUG, USER_ID) DO NOTHING",
            (slug, owner, user_id, now),
        )
        return cur.rowcount == 1

    @staticmethod
    def leave_competition(db: psycopg.Connection, slug: str, user_id: str) -> str | None:
        """Remove the entry. The owner it was entered under, or None when there
        was no entry."""
        row = db.execute(
            "DELETE FROM competition_entries WHERE SLUG = %s AND USER_ID = %s RETURNING OWNER", (slug, user_id)
        ).fetchone()
        return row["OWNER"] if row else None

    @staticmethod
    def capture_entry(
        db: psycopg.Connection,
        slug: str,
        user_id: str,
        edge: Literal["START", "END"],
        value_raw: int,
        at: int,
        block: int | None,
        held: dict[str, Holding] | None = None,
    ) -> bool:
        """Record the entry's start or end value once, with the time its wallet
        read returned, for the end that read's block, and the holdings the
        value sums with the cash when it came from the read. False when it was
        already taken."""
        cur = db.execute(
            f"UPDATE competition_entries SET {edge}_RAW = %s, {edge}_HOLDINGS = %s, {edge}_AT = %s, END_BLOCK = %s "
            f"WHERE SLUG = %s AND USER_ID = %s AND {edge}_RAW IS NULL",
            (
                value_raw,
                None if held is None else json.dumps({token: h.model_dump() for token, h in held.items()}),
                at,
                block,
                slug,
                user_id,
            ),
        )
        return cur.rowcount == 1

    @staticmethod
    def write_points(db: psycopg.Connection, slug: str, ts: list[int]) -> int:
        """Each entry's point at every boundary in `ts` after its START_AT and
        up to the end, for accounts not deleted before the end: the newest
        account_snapshots CAPITAL_RAW taken from START_AT and before the
        boundary, else START_RAW. A point already written stays. Returns the
        rows inserted."""
        cur = db.execute(
            """
            INSERT INTO competition_points (SLUG, T, USER_ID, VALUE_RAW)
            SELECT e.SLUG, b.T, e.USER_ID, COALESCE(s.CAPITAL_RAW, e.START_RAW)
            FROM competition_entries e
            JOIN competitions c ON c.SLUG = e.SLUG
            JOIN users u ON u.USER_ID = e.USER_ID
            CROSS JOIN unnest(%(ts)s::bigint[]) AS b(T)
            LEFT JOIN LATERAL (
                SELECT CAPITAL_RAW FROM account_snapshots
                WHERE USER_ID = e.USER_ID AND T >= e.START_AT AND T < b.T
                ORDER BY T DESC, SNAPSHOT_ID DESC LIMIT 1
            ) s ON true
            WHERE e.SLUG = %(slug)s AND e.START_AT IS NOT NULL AND b.T > e.START_AT AND b.T <= c.ENDS_AT
              AND (u.DELETED_AT IS NULL OR u.DELETED_AT >= c.ENDS_AT)
            ON CONFLICT DO NOTHING
            """,
            {"slug": slug, "ts": ts},
        )
        return cur.rowcount

    @staticmethod
    def stamp_final(db: psycopg.Connection, now: int, scanned: int) -> list[str]:
        """Stamp FINAL_AT once on every ended competition whose started entries
        still in it all have an end value, each read at a block below
        `scanned`. Returns the slugs stamped."""
        rows = db.execute(
            """
            UPDATE competitions c SET FINAL_AT = %(now)s
            WHERE c.FINAL_AT IS NULL AND c.ENDS_AT <= %(now)s
              AND NOT EXISTS (
                  SELECT 1 FROM competition_entries e JOIN users u ON u.USER_ID = e.USER_ID
                  WHERE e.SLUG = c.SLUG AND e.START_RAW IS NOT NULL AND e.END_RAW IS NULL
                    AND (u.DELETED_AT IS NULL OR u.DELETED_AT >= c.ENDS_AT))
              AND NOT EXISTS (
                  SELECT 1 FROM competition_entries e WHERE e.SLUG = c.SLUG AND e.END_BLOCK >= %(scanned)s)
            RETURNING c.SLUG
            """,
            {"now": now, "scanned": scanned},
        )
        return [r["SLUG"] for r in rows]

    @staticmethod
    def create_personality(
        db: psycopg.Connection,
        personality_id: str,
        title: str,
        beliefs: str,
        methods: str,
        needs: str,
    ) -> str:
        spec = json.dumps(
            {"beliefs": beliefs, "methods": methods, "needs": needs},
            separators=(",", ":"),
        )
        db.execute(
            """
            INSERT INTO personalities (PERSONALITY_ID, PERSONALITY_TITLE, PERSONALITY_SPEC)
            VALUES (%s, %s, %s)
            """,
            (personality_id, title, spec),
        )
        return personality_id

    @staticmethod
    def create_agent(
        db: psycopg.Connection, agent_id: str, personality_id: str
    ) -> None:
        db.execute(
            """
            INSERT INTO agents (AGENT_ID, PERSONALITY)
            VALUES (%s, %s)
            """,
            (agent_id, personality_id),
        )

    @staticmethod
    def upsert_event(
        db: psycopg.Connection,
        *,
        slug: str,
        title: str,
        description: str = "",
        icon_url: str | None = None,
        category: str | None = None,
        start_date: int | None = None,
        end_date: int | None = None,
        polymarket_event_id: str | None = None,
    ) -> Event:
        """Insert an event or update it if SLUG already exists.

        Used by both the seeder and the Polymarket sync to be idempotent.

        ICON_URL, CATEGORY and POLYMARKET_EVENT_ID are COALESCE-updated: a
        caller that does not know the value (the singleton auto-wrap, which
        runs on every startup, and the sync's no-metadata branch) passes None
        and must not erase what an earlier, better-informed write stored. The
        returned Event reflects what is actually in the row afterwards.
        """
        existing = db.execute(
            "SELECT EVENT_ID FROM events WHERE SLUG = %s LIMIT 1", (slug,)
        ).fetchone()
        if existing is not None:
            event_id = int(existing["EVENT_ID"])
            updated = db.execute(
                """
                UPDATE events
                SET TITLE = %s,
                    DESCRIPTION = %s,
                    ICON_URL = COALESCE(%s, ICON_URL),
                    CATEGORY = COALESCE(%s, CATEGORY),
                    START_DATE = %s,
                    END_DATE = %s,
                    POLYMARKET_EVENT_ID = COALESCE(%s, POLYMARKET_EVENT_ID)
                WHERE EVENT_ID = %s
                RETURNING ICON_URL, CATEGORY, POLYMARKET_EVENT_ID
                """,
                (
                    title,
                    description,
                    icon_url,
                    category,
                    start_date,
                    end_date,
                    polymarket_event_id,
                    event_id,
                ),
            ).fetchone()
            if updated is not None:
                icon_url = updated["ICON_URL"]
                category = updated["CATEGORY"]
                polymarket_event_id = updated["POLYMARKET_EVENT_ID"]
        else:
            row = db.execute(
                """
                INSERT INTO events (SLUG, TITLE, DESCRIPTION, ICON_URL, CATEGORY,
                                    START_DATE, END_DATE, POLYMARKET_EVENT_ID)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING EVENT_ID
                """,
                (
                    slug,
                    title,
                    description,
                    icon_url,
                    category,
                    start_date,
                    end_date,
                    polymarket_event_id,
                ),
            ).fetchone()
            event_id = int(row["EVENT_ID"])
        return Event(
            event_id=event_id,
            slug=slug,
            title=title,
            description=description,
            icon_url=icon_url,
            category=category,
            start_date=start_date,
            end_date=end_date,
            polymarket_event_id=polymarket_event_id,
        )

    @staticmethod
    def update_event_volume(
        db: psycopg.Connection,
        event_id: int,
        volume_24hr: float | None,
        volume: float | None = None,
    ) -> None:
        """Refresh an event's captured upstream volumes.

        Each figure is skipped independently when None, so a degraded sync pass
        (e.g. an event whose own 24h volume is null) never clobbers a previously-captured good value -- and a payload
        carrying only one of the two updates only that one. Called on every bind
        pass so the figures track the latest sync.
        """
        sets = []
        params: list[object] = []
        if volume_24hr is not None:
            sets.append("VOLUME_24HR = %s")
            params.append(volume_24hr)
        if volume is not None:
            sets.append("VOLUME = %s")
            params.append(volume)
        if not sets:
            return
        params.append(event_id)
        db.execute(
            f"UPDATE events SET {', '.join(sets)} WHERE EVENT_ID = %s",
            tuple(params),
        )

    @staticmethod
    def update_event_metrics(
        db: psycopg.Connection,
        event_id: int,
        liquidity: float | None,
        competitive: float | None,
    ) -> None:
        """Refresh an event's captured order-book depth and contest score.

        Each figure is skipped independently when None, exactly as
        `update_event_volume` treats the volumes: a payload carrying only one
        of the two must not blank the other, and a pass where upstream sent
        neither must not blank both. Called on every bind pass.
        """
        sets = []
        params: list[object] = []
        if liquidity is not None:
            sets.append("LIQUIDITY = %s")
            params.append(liquidity)
        if competitive is not None:
            sets.append("COMPETITIVE = %s")
            params.append(competitive)
        if not sets:
            return
        params.append(event_id)
        db.execute(
            f"UPDATE events SET {', '.join(sets)} WHERE EVENT_ID = %s",
            tuple(params),
        )

    @staticmethod
    def refresh_event(
        db: psycopg.Connection,
        *,
        event_id: int,
        slug: str,
        title: str,
        icon_url: str | None,
        end_date: int | None,
        start_time: int | None,
        game_id: str | None,
        series_slug: str | None,
    ) -> None:
        db.execute(
            """
            UPDATE events
            SET SLUG = CASE WHEN NOT EXISTS (
                        SELECT 1 FROM events WHERE SLUG = %s AND EVENT_ID <> %s
                    ) THEN %s ELSE SLUG END,
                TITLE = %s,
                ICON_URL = COALESCE(%s, ICON_URL),
                END_DATE = COALESCE(%s, END_DATE),
                START_TIME = COALESCE(%s, START_TIME),
                GAME_ID = COALESCE(%s, GAME_ID),
                SERIES_SLUG = COALESCE(%s, SERIES_SLUG)
            WHERE EVENT_ID = %s
            """,
            (
                slug,
                event_id,
                slug,
                title,
                icon_url,
                end_date,
                start_time,
                game_id,
                series_slug,
                event_id,
            ),
        )

    @staticmethod
    def attach_market_to_event(
        db: psycopg.Connection,
        *,
        market_id: int,
        event_id: int,
        outcome_label: str | None = None,
        icon_url: str | None = None,
    ) -> None:
        """Bind an existing market to an event, optionally setting display metadata."""
        db.execute(
            """
            UPDATE markets
            SET EVENT_ID = %s,
                OUTCOME_LABEL = COALESCE(%s, OUTCOME_LABEL),
                ICON_URL      = COALESCE(%s, ICON_URL)
            WHERE MARKET_ID = %s
            """,
            (event_id, outcome_label, icon_url, market_id),
        )

    @staticmethod
    def replace_market_tags(
        db: psycopg.Connection, *, market_id: int, tags: list[tuple[str, str]]
    ) -> None:
        """Set this market's tag rows to exactly ``tags``, a list of
        ``(slug, label)`` pairs the caller has already normalised.

        Replace rather than merge: a tag Polymarket removed must disappear
        locally on the next sync pass, and only a full rewrite of one market's
        set achieves that without needing to know the previous contents.

        Duplicate slugs within one call are collapsed. Two upstream entries can
        normalise to the same slug (Gamma has returned both "1H" and "1h"), and
        a duplicate row would violate the primary key and abort the statement,
        taking the caller's whole transaction with it.
        """
        db.execute("DELETE FROM market_tags WHERE MARKET_ID = %s", (market_id,))
        deduped: dict[str, str] = {}
        for slug, label in tags:
            deduped.setdefault(slug, label)
        if not deduped:
            return
        with db.cursor() as cur:
            cur.executemany(
                "INSERT INTO market_tags (MARKET_ID, SLUG, LABEL) VALUES (%s, %s, %s)",
                [(market_id, slug, label) for slug, label in deduped.items()],
            )

    @staticmethod
    def insert_outcome_teams(
        db: psycopg.Connection, rows: "list[tuple[int, str, WireTeam | None]]"
    ) -> None:
        with db.cursor() as cur:
            cur.executemany(
                "INSERT INTO outcome_teams (EVENT_ID, LABEL, LOGO, RECORD, COLOR, ABBR) "
                "VALUES (%s, %s, %s, %s, %s, %s) ON CONFLICT DO NOTHING",
                [
                    (
                        event_id,
                        label,
                        *(
                            (team.logo, team.record, team.color, team.abbr)
                            if team
                            else (None,) * 4
                        ),
                    )
                    for event_id, label, team in rows
                ],
            )

    @staticmethod
    def update_event_category(
        db: psycopg.Connection, *, event_id: int, category: str
    ) -> None:
        """Set an event's category, leaving every other column alone.

        Deliberately not routed through ``upsert_event``: that matches on SLUG,
        but the sync finds already-known events by POLYMARKET_EVENT_ID. If
        upstream renamed the slug, a full upsert would insert a duplicate row
        instead of updating the existing one.
        """
        db.execute(
            "UPDATE events SET CATEGORY = %s WHERE EVENT_ID = %s",
            (category, event_id),
        )

    @staticmethod
    def create_market(
        db: psycopg.Connection, request: CreateMarketRequest, is_polygon_market: bool
    ) -> Market:
        check_state(
            request.condition_id is not None,
            "request.condition_id must be set before TableWrite.create_market",
        )
        condition_id = request.condition_id

        erc1155_tokens_json = json.dumps(request.erc1155_tokens, separators=(",", ":"))
        new_market_id = int(
            db.execute(
                """
                INSERT INTO markets (CONDITION_ID,
                                     QUESTION_ID,
                                     POLYMARKET_ID,
                                     POLYMARKET_CONDITION_ID,
                                     QUESTION,
                                     DESCRIPTION,
                                     SLUG,
                                     START_DATE,
                                     END_DATE,
                                     ERC1155_TOKENS,
                                     MARKET_STATE,
                                     EVENT_ID,
                                     OUTCOME_LABEL,
                                     ICON_URL,
                                     POLYMARKET_YES_TOKEN_ID,
                                     POLYMARKET_NO_TOKEN_ID)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                RETURNING MARKET_ID
                """,
                (
                    condition_id.value,
                    request.question_id,
                    request.polymarket_id,
                    request.polymarket_condition_id,
                    request.question,
                    request.description,
                    request.slug,
                    request.start_date,
                    request.end_date,
                    erc1155_tokens_json,
                    request.state,
                    request.event_id,
                    request.outcome_label,
                    request.icon_url,
                    request.polymarket_yes_token_id,
                    request.polymarket_no_token_id,
                ),
            ).fetchone()["MARKET_ID"]
        )

        return Market(
            question=request.question,
            market_id=new_market_id,
            polymarket_id=request.polymarket_id,
            polymarket_condition_id=request.polymarket_condition_id,
            polymarket_yes_token_id=request.polymarket_yes_token_id,
            polymarket_no_token_id=request.polymarket_no_token_id,
            condition_id=condition_id,
            question_id=request.question_id,
            description=request.description,
            slug=request.slug,
            erc1155_tokens=request.erc1155_tokens,
            market_state=MarketState(request.state),
            start_date=request.start_date,
            end_date=request.end_date,
            event_id=request.event_id,
            outcome_label=request.outcome_label,
            icon_url=request.icon_url,
        )

    @staticmethod
    def log_transaction(
        db: psycopg.Connection,
        api_key: str,
        transaction_type: str,
        market_id: int | None = None,
        details: dict | None = None,
    ) -> None:
        """
        Log a transaction to the transactions table.

        Args:
            db: Database connection
            api_key: API key of the user performing the transaction
            transaction_type: Type of transaction (e.g., "SPLIT", "MERGE", "REDEEM")
            market_id: Optional market ID
            details: Optional dictionary with transaction details (will be JSON serialized)
        """
        details_json = json.dumps(details) if details else None

        db.execute(
            """
            INSERT INTO transactions (API_KEY, TRANSACTION_TYPE, MARKET_ID, DETAILS)
            VALUES (%s, %s, %s, %s)
            """,
            (api_key, transaction_type, market_id, details_json),
        )

    @staticmethod
    def insert_pending_user_tx(
        db: psycopg.Connection,
        tx_hash: str,
        api_key: str,
        transaction_type: str,
        market_id: int | None,
        details: dict | None,
        *,
        created_at: int,
    ) -> None:
        """Record a signed user transaction before it is broadcast: the
        `transactions` row it will become, keyed by its hash. See
        `TableCreate.create_pending_user_txs_table`."""
        db.execute(
            "INSERT INTO pending_user_txs "
            "(TX_HASH, API_KEY, TRANSACTION_TYPE, MARKET_ID, DETAILS, CREATED_AT) "
            "VALUES (%s, %s, %s, %s, %s, %s)",
            (
                tx_hash,
                api_key,
                transaction_type,
                market_id,
                json.dumps(details) if details else None,
                created_at,
            ),
        )

    @staticmethod
    def delete_pending_user_tx(db: psycopg.Connection, tx_hash: str) -> bool:
        """Forget a pending transaction that will never mine (refused, or long
        lost) or mined and reverted. False when there was no such row."""
        cur = db.execute("DELETE FROM pending_user_txs WHERE TX_HASH = %s", (tx_hash,))
        return cur.rowcount > 0

    @staticmethod
    def confirm_pending_user_tx(
        db: psycopg.Connection, tx_hash: str, details: dict | None
    ) -> bool:
        """The pending transaction mined: delete its row and write the
        `transactions` row it stood for, with `details` (a claim's now carry
        its amount). One statement, so the request that sent it and the
        reconciler can both try, and exactly one writes the row: the second
        finds the pending row gone, writes nothing, and gets False."""
        cur = db.execute(
            "WITH settled AS ("
            "  DELETE FROM pending_user_txs WHERE TX_HASH = %s"
            "  RETURNING API_KEY, TRANSACTION_TYPE, MARKET_ID"
            ") "
            "INSERT INTO transactions (API_KEY, TRANSACTION_TYPE, MARKET_ID, DETAILS) "
            "SELECT API_KEY, TRANSACTION_TYPE, MARKET_ID, %s FROM settled",
            (tx_hash, json.dumps(details) if details else None),
        )
        return cur.rowcount > 0

    @staticmethod
    def mark_fully_redeemed(db: psycopg.Connection, market_id: int) -> None:
        db.execute(
            "UPDATE markets SET FULLY_REDEEMED = TRUE WHERE MARKET_ID = %s",
            (market_id,),
        )

    @staticmethod
    def set_market_state(
        db: psycopg.Connection,
        market_id: int,
        expected: MarketState,
        new: MarketState,
        payouts: Payouts | None,
    ) -> bool:
        return (
            db.execute(
                "UPDATE markets SET MARKET_STATE = %s, PAYOUTS = %s, RESOLVED_AT = "
                "CASE WHEN %s THEN EXTRACT(EPOCH FROM now())::BIGINT END "
                "WHERE MARKET_ID = %s AND MARKET_STATE = %s",
                (
                    new.value,
                    None if payouts is None else list(payouts),
                    new == MarketState.RESOLVED,
                    market_id,
                    expected.value,
                ),
            ).rowcount
            == 1
        )

    @staticmethod
    def cancel_all_market_orders(db: psycopg.Connection, market_id: int) -> int:
        return db.execute(
            "UPDATE orders SET STATUS = 'cancelled' WHERE TOKEN_ID IN ("
            "SELECT t->>0 FROM markets, jsonb_array_elements(ERC1155_TOKENS::jsonb) t "
            f"WHERE MARKET_ID = %s) AND {TableRead.LIVE_ORDER}",
            (market_id, int(_time.time())),
        ).rowcount

    @staticmethod
    def update_carried(
        db: psycopg.Connection,
        markets: "list[tuple[int, MarketFields]]",
        events: "list[tuple[int, EventFields]]",
    ) -> None:
        with db.cursor() as cur:
            cur.executemany(
                "UPDATE markets SET SLUG = %(slug)s, QUESTION = %(question)s, "
                "DESCRIPTION = %(description)s, END_DATE = %(end_date)s, "
                "ICON_URL = %(icon_url)s, OUTCOME_LABEL = %(outcome_label)s, "
                "PRICE_CHANGE_24H = %(price_change_24h)s, VOLUME_24HR = %(volume_24hr)s "
                "WHERE MARKET_ID = %(id)s",
                [fields._asdict() | {"id": market_id} for market_id, fields in markets],
            )
            columns = (
                "(SLUG, TITLE, ICON_URL, START_DATE, END_DATE, VOLUME_24HR, VOLUME, "
                "LIQUIDITY, COMPETITIVE, START_TIME, GAME_ID, SERIES_SLUG, CATEGORY)"
            )
            values = (
                "(CASE WHEN EXISTS (SELECT 1 FROM events WHERE SLUG = %(slug)s "
                "AND EVENT_ID <> %(id)s) THEN SLUG ELSE %(slug)s END, %(title)s, "
                "%(icon_url)s, %(start_date)s, %(end_date)s, %(volume_24hr)s, "
                "%(volume)s, %(liquidity)s, %(competitive)s, %(start_time)s, "
                "%(game_id)s, %(series_slug)s, %(category)s)"
            )
            cur.executemany(
                f"UPDATE events SET {columns} = {values} WHERE EVENT_ID = %(id)s "
                f"AND {columns} IS DISTINCT FROM {values}",
                [fields._asdict() | {"id": event_id} for event_id, fields in events],
            )

    @staticmethod
    def index_search(db: psycopg.Connection) -> None:
        db.execute(
            "UPDATE markets SET SEARCH = d.SEARCH FROM (SELECT m.MARKET_ID, "
            "setweight(to_tsvector('english', unaccent(m.QUESTION || ' ' || coalesce(m.OUTCOME_LABEL, ''))), 'A') "
            "|| setweight(to_tsvector('english', unaccent(coalesce(e.TITLE, ''))), 'B') "
            "|| setweight(to_tsvector('english', unaccent(concat_ws(' ', e.CATEGORY, "
            "%s::jsonb ->> regexp_replace(e.SERIES_SLUG, %s, ''), "
            "(SELECT string_agg(t.LABEL, ' ') FROM market_tags t WHERE t.MARKET_ID = m.MARKET_ID)))), 'C') AS SEARCH "
            "FROM markets m LEFT JOIN events e ON e.EVENT_ID = m.EVENT_ID WHERE m.MARKET_STATE = 'ACTIVE') d "
            "WHERE markets.MARKET_ID = d.MARKET_ID AND markets.SEARCH IS DISTINCT FROM d.SEARCH",
            (json.dumps(SERIES_WORDS), SEASON.pattern),
        )

    @staticmethod
    def expire_due_orders(db: psycopg.Connection, now: int) -> int:
        """Mark GTD orders past their grace as cancelled. Returns rows marked.

        Hygiene, not correctness: `TableRead.LIVE_ORDER` already excludes
        every row this touches, so running late or not at all trades nothing.
        What it buys is that dead rows leave the live set for good.

        No new status, because Polymarket has none — their order statuses are
        live, matched, delayed and unmatched, and expiry is a property rather
        than a state. The row keeps its EXPIRATION, so why it went is still
        legible.

        `STATUS = %s` rather than a literal 'live': `test_live_order_guard`
        bans spelling that comparison out anywhere but `TableRead.LIVE_ORDER`
        itself, on the theory that a hand-rolled copy is the one that drifts
        and quietly trades an expired order. This query doesn't reuse
        `LIVE_ORDER` — it targets the complement of its expiration arm, not
        the same set — so a bound parameter keeps the literal out of the SQL
        text without re-deriving that predicate by hand.
        """
        cur = db.execute(
            "UPDATE orders SET STATUS = 'cancelled' "
            "WHERE STATUS = %s AND EXPIRATION > 0 AND EXPIRATION <= %s + %s",
            ("live", now, TableRead.EXPIRY_GRACE_SECONDS),
        )
        return cur.rowcount

    @staticmethod
    def delete_house_orders(db: psycopg.Connection, api_key: str) -> int:
        return db.execute(
            "DELETE FROM orders WHERE API_KEY = %s AND STATUS <> 'matched'",
            (api_key,),
        ).rowcount

    @staticmethod
    def claim_idempotency_key(
        db: psycopg.Connection,
        *,
        api_key: str,
        client_order_id: str,
        order_id: str,
        created_at: int,
        request_hash: str | None = None,
    ) -> None:
        """Reserve (api_key, client_order_id) for this order. Raises
        psycopg.errors.UniqueViolation if already claimed — the caller treats
        that as a duplicate and replays the prior order. `request_hash` is
        the MCP trade's fingerprint of its arguments; REST stores none."""
        db.execute(
            "INSERT INTO idempotency_keys "
            "(API_KEY, CLIENT_ORDER_ID, ORDER_ID, CREATED_AT, REQUEST_HASH) "
            "VALUES (%s, %s, %s, %s, %s)",
            (api_key, client_order_id, order_id, created_at, request_hash),
        )

    @staticmethod
    def purge_idempotency_keys(db: psycopg.Connection, before_ts: int) -> int:
        """Delete idempotency keys created before `before_ts`. Returns rows removed."""
        cur = db.execute(
            "DELETE FROM idempotency_keys WHERE CREATED_AT < %s",
            (before_ts,),
        )
        return cur.rowcount

    @staticmethod
    def rotate_tape_partitions(db: psycopg.Connection, now: int) -> "list[str]":
        """Keep `tape_prints` partitioned a week ahead, and drop each
        partition whose prints are all older than the retention. Returns
        the names dropped.

        Run in a transaction of its own: creating or dropping a partition
        takes an ACCESS EXCLUSIVE lock on `tape_prints`, so the wait for it is
        capped at a second. A dump holds its lock for minutes, and every
        price read would queue behind the wait: on a timeout this raises
        `LockNotAvailable` and the next pass tries again. Most passes change
        nothing and take no lock.
        """
        db.execute("SET LOCAL lock_timeout = '1s'")
        TableCreate.ensure_tape_partitions(db, now, now + TAPE_PARTITION_SECONDS)
        dropped = []
        for name, (_, end) in sorted(TableCreate.tape_partitions(db).items()):
            if end <= now - TAPE_RETENTION_SECONDS:
                db.execute(sql.SQL("DROP TABLE IF EXISTS {}").format(sql.Identifier(name)))
                dropped.append(name)
        return dropped

    @staticmethod
    def settle_trades(
        db: psycopg.Connection,
        trade_ids: list[str],
        status: Literal["PENDING", "CONFIRMED", "FAILED"],
        tx_hash: str | None,
    ) -> None:
        db.execute(
            "UPDATE trades SET STATUS = %s, TRANSACTION_HASH = %s "
            "WHERE TRADE_ID = ANY(%s)",
            (status, tx_hash, trade_ids),
        )
        if status == "FAILED":
            db.execute(
                "UPDATE orders SET STATUS = 'cancelled' WHERE ORDER_ID IN "
                "(SELECT TAKER_ORDER_ID FROM trades WHERE TRADE_ID = ANY(%s)) "
                f"AND {TableRead.LIVE_ORDER}",
                (trade_ids, int(_time.time())),
            )
