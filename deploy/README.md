# Deploying and operating AgentPit

Production is one box running `docker-compose.prod.yml`: Postgres, the API and
Caddy (TLS, the console bundle, the reverse proxy). This file covers what an
operator does by hand: deploys, rollbacks, backups and the checks after each.
Every command runs as root from the clone's root directory.

| File | What it is |
|---|---|
| `docker-compose.prod.yml` | the stack; the header explains first-time setup |
| `Dockerfile.api`, `Dockerfile.ui`, `Caddyfile` | the API image, the console + Caddy image, Caddy's config |
| `env.prod.example` | every `.env` setting, with production defaults |
| `backup.sh`, `restore-test.sh`, `cron/agentpit-backup`, `backup.env.example` | encrypted off-box backups and their restore test |
| `alloy/config.alloy` | what Alloy ships to the monitor box (`monitoring` profile) |
| `prometheus/alerts.yml` | the API's alert rules, run by the monitor box |

Below, `C` is shorthand for the compose command:

```bash
C="docker compose -f deploy/docker-compose.prod.yml --env-file .env"
```

## Deploying the API

An existing `.env` boots unchanged: every new setting has a production
default (see `env.prod.example`).

```bash
git fetch && git checkout <commit>
# The running images, kept for a rollback without a rebuild. Skip this when
# re-running after a failed `up`: :previous already holds the good ones.
for s in api caddy; do docker tag "$(docker inspect -f '{{.Image}}' agentpit-$s)" agentpit-$s:previous; done
$C build api caddy
# Only with a valid Caddyfile, and under the backup lock, so a deploy never
# starts while pg_dump holds its table locks (the boot's schema changes would
# wait for it). postgres is recreated only if its service changed, with the
# API stopped rather than under traffic.
docker run --rm agentpit-caddy caddy validate --config /etc/caddy/Caddyfile &&
  flock /run/agentpit-backup.lock -c "$C stop api && $C up -d --no-deps --wait --timeout 60 postgres && $C up -d --no-deps --wait api caddy"
```

`--wait` returns once the API's healthcheck (`/healthz`) passes. Stopping the
old container drains it first: `/readyz` turns 503, `/live` streams end,
in-flight requests get up to 60 s (an order waiting on its settlement among
them), and the process exits within 80 s.

The first deploy with journald logging recreates postgres (about 10 s more
downtime); `docker inspect -f '{{.HostConfig.LogConfig.Type}}' agentpit-db`
then prints `journald`.

Every container logs to the host's journal (`docker-compose.prod.yml`),
which caps its own size. Ubuntu also copies every journal line to rsyslog's
`/var/log/syslog`, which nothing caps. Once per box, before the first deploy
that does, keep this project's lines out of it; everything else on the host
logs there as before:

```bash
printf 'if $programname startswith "agentpit-" then stop\n' > /etc/rsyslog.d/10-agentpit.conf
systemctl restart rsyslog
```

The first deploy of this version creates the `agentpit_edge` network (Caddy
and the API only). If its default subnet `172.29.250.0/28` collides with a
docker network already on the box, set `AGENTPIT_EDGE_SUBNET` in `.env` to
a free `/28` before deploying.

### After every deploy

```bash
curl -s https://<api host>/healthz                 # {"status":"ok","draining":false}
curl -s https://<api host>/readyz | jq .           # "ready": true; read each check
curl -s -o /dev/null -w '%{http_code}\n' https://<api host>/metrics   # 404: never public
docker inspect -f '{{.State.Health.Status}}' agentpit-api               # healthy
docker logs --tail 20 agentpit-api                  # JSON lines, real client_ip values
```

`/readyz` answers 503 only while starting, shutting down, or without its
database. A `degraded` status with a 200 names the check that needs a look
(`chain`, `feed`, `admin_gas`, `settlement`, `snapshots`). If every log line
shows the same private `client_ip`, forwarded headers are not reaching the
API: set `AGENTPIT_RATE_LIMIT_MODE=observe` until that is fixed.

### Rolling back

```bash
git checkout <previous commit>
# The images tagged before the deploy; without them, `$C build api caddy`:
for s in api caddy; do docker tag agentpit-$s:previous agentpit-$s; done
flock /run/agentpit-backup.lock $C up -d --no-deps --wait api caddy
```

Before rolling back to a commit without `alloy/`, turn monitoring off
("Monitoring"). There are no schema migrations to undo. The `agentpit_edge`
network can stay. Backups are unaffected: cron runs the **installed** copy of
the backup script (`/usr/local/sbin/agentpit-backup`), not the checkout's, so
checking out an older commit never changes how backups are made. Do not
reinstall the script from an older checkout.

Single features can be turned off without a rollback, in `.env` and then
`$C up -d --no-deps api`: `AGENTPIT_RATE_LIMIT_MODE=off`,
`AGENTPIT_RATE_LIMIT_PUBLIC_MODE=off`, `AGENTPIT_FEED_STALE_SECONDS=0` (feed
kill switch), `AGENTPIT_MAX_INFLIGHT_ORDERS_PER_USER=0`,
`AGENTPIT_ORDER_SETTLE_WAIT_SECONDS=60` (the old settlement wait).

## Moving the price tape out of trades

Once, on the first deploy of the code that writes the liquidity mirror's
tape to `tape_prints`. Until then each Polymarket print was a `trades` row
with STATUS `MIRRORED`: about 5.7M tape rows (30 days) beside about 70k
fills. Their statistics decided the fills' query plans, which froze the
board three times. The 30-day DELETE left a 6.9 GB heap for 2.2 GB of live
rows, and four tape-only indexes add 3.5 GB. `tape_prints` is partitioned
by week, so retention drops a partition.

`scripts/backfill_tape_prints.py` does each step. Every step can be re-run:
a copied row keeps its TRADE_ID and MATCH_TIME, the new table's key.

**Before:**

- Run the restore test ("Restore test" below).
- Free disk: `tape_prints` needs about 3.5 GB (heap and three indexes).
  The copy writes about twice that in WAL, recycled as it goes. Keep at
  least 8 GB free on the Postgres volume, because the old rows stay in
  `trades` until step 4:
  ```bash
  df -h "$(docker volume inspect -f '{{.Mountpoint}}' agentpit_pg)"
  docker exec agentpit-db psql -U agentpit -d agentpit -c \
    "SELECT pg_size_pretty(pg_relation_size('trades')) AS heap, pg_size_pretty(pg_total_relation_size('trades')) AS total"
  ```

Steps 1 to 3 run in one sitting. Step 5 can wait for a quiet hour.

**1. Copy the tape, before the deploy.** The running API is still the old
one and has no script. Build the new image and run the copy from it:
```bash
git fetch && git checkout <commit>
for s in api caddy; do docker tag "$(docker inspect -f '{{.Image}}' agentpit-$s)" agentpit-$s:previous; done
$C build api caddy
$C run --rm --no-deps api python -m scripts.backfill_tape_prints copy
```
It creates `tape_prints` and its partitions for the 30 days, then copies an
hour per transaction. Each day prints a line.

- **Locks:** none that anything else waits on. It reads `trades`
  through `idx_trades_mirrored` (ACCESS SHARE, as any SELECT). It
  writes only to the new table, which the old code never reads.
- **IO:** it reads the tape rows (scattered over the 6.9 GB heap) and
  writes about 3.5 GB plus WAL.
- **Duration:** 58k rows/s on a laptop; expect several times slower on
  the box, so roughly 5 to 20 minutes.
- **Throttling:** if API latency climbs, stop it and re-run with
  `--pause 0.2`.

It reports tape rows dated before the window (expired; step 4 deletes
them uncopied) or after it (a bad clock; they stay in `trades`).

**2. Deploy**, as in "Deploying the API" (the images are already built and
tagged). At boot the API finds `tape_prints` already there. Boot no longer
creates the four tape indexes on `trades`, but it leaves the existing ones
alone. From then on the tape writes to `tape_prints` and every price
reader reads it. Prints that arrived between step 1 and the deploy are
missing from charts and last prices until step 3.

**3. Copy again, at once**, now from the running API:
```bash
docker exec agentpit-api python -m scripts.backfill_tape_prints copy
docker exec agentpit-api python -m scripts.backfill_tape_prints check
```
Copy goes over every hour again, not only the gap: a print can arrive late,
into an hour already copied. Rows already there are skipped, about three
times faster than step 1. `check` compares the two tables day by day and
exits 0 only when every tape row in the window is in `tape_prints`.

Up to here, a rollback ("Rolling back") is safe. The old code reads the tape
from `trades`, which holds it up to the deploy; it lacks only the prints
since. To give it those too:
```sql
INSERT INTO trades (TRADE_ID, TAKER_ORDER_ID, MAKER_ORDERS, MARKET, ASSET_ID, MAKER_ASSET_ID, MATCH_KIND,
                    PRICE, TRADE_SIZE, REMAINING_SIZE, SIDE, STATUS, MATCH_TIME, TRANSACTION_HASH,
                    BUCKET_INDEX, FEE_RATE_BPS, TAKER_API_KEY, MAKER_API_KEY)
SELECT TRADE_ID, '', '[]', CONDITION_ID, YES_TOKEN, COALESCE(NO_TOKEN, YES_TOKEN), 'NORMAL',
       PRICE, TRADE_SIZE, 0, SIDE, 'MIRRORED', MATCH_TIME, '', 0, 0, 'mirror-tape', 'mirror-tape'
FROM tape_prints
ON CONFLICT (TRADE_ID) DO NOTHING;
```

**4. Delete the tape from `trades`.** This is the point after which a
rollback needs the INSERT above for the whole tape, not just the gap:
```bash
docker exec agentpit-api python -m scripts.backfill_tape_prints move
```
- **What it does:** it deletes an hour of tape rows per transaction. The
  same statement copies each deleted row into `tape_prints` unless it is
  there already, so no print is lost even without `check`. Rows past the
  retention are deleted uncopied.
- **Refusals:** it refuses while tape rows are still arriving in `trades`
  (the old code still running, or deployed less than two minutes ago).
- **Locks:** row locks on the tape rows only. Fills, settlements and every
  reader carry on.
- **IO:** about 5.7M row deletions. That is 2 to 3 GB of WAL, mostly
  each heap page's first image after a checkpoint, and dead rows left in
  the heap.
- **Autovacuum:** it may start on `trades` partway through. It is online,
  and step 5 cancels it.
- **Duration:** of the order of step 1. `--pause` (default 0.05 s between
  hours) throttles it.

**5. Drop the tape indexes and compact `trades`,** in a quiet window. First
time how long `trades` will be locked:
```bash
docker exec agentpit-api python -m scripts.backfill_tape_prints finish --measure
```
That times one sequential read of the heap, the part of VACUUM FULL that
holds the lock longest; 6.9 GB at the disk's speed is seconds to tens of
seconds. Then, under the backup lock: a running dump's ACCESS SHARE lock
would make VACUUM FULL wait and every query on `trades` queue behind it.
```bash
flock /run/agentpit-backup.lock docker exec agentpit-api python -m scripts.backfill_tape_prints finish
```
It refuses if tape rows are left in `trades`, or if a transaction in the
database has been open for more than five minutes: VACUUM FULL would have
to keep every row that transaction can still see. Then:

- **Drops the four tape indexes,** with `DROP INDEX CONCURRENTLY`. That
  is SHARE UPDATE EXCLUSIVE: reads and writes go on, and it waits for
  transactions already using the indexes. They go last because steps 1
  to 4 find the tape rows through `idx_trades_mirrored`.
- **`VACUUM (FULL, ANALYZE) trades`:** ACCESS EXCLUSIVE on `trades` for
  its whole run, so order placement, settlement, the board and stats
  builds and account pages wait for it.
  - It reads the old heap once.
  - It writes the about 70k live rows (tens of MB) and rebuilds the
    remaining indexes on them.
  - It waits at most 5 s for its lock (`lock_timeout`). On a timeout
    nothing has changed: run it again.
  - Requests wait for it rather than fail, unless it runs past their
    statement timeout. If `--measure` reported more than about 20 s, pick
    the quietest hour.

It prints the heap size before and after. Expect tens of MB after. A heap
that did not shrink means an old snapshot kept the rows: run `finish` again
once it has ended. It also prints `maker_api_key`'s `n_distinct`, which
must still read 1000: every fill has the house as maker, so the pin from
`_pin_maker_key_distinct` still matters.

Afterwards:

- `leaderboard built in` and `stats built in` in `docker logs agentpit-api`
  should be no slower than before (about 0.6 s).
- `/readyz` should be `ok`.
- Backups need no change: each partition is its own table in the dump and
  in its manifest.

## Backups

The database holds the custodial wallet keys and API keys, so a backup is
only ever written encrypted (age), never in plaintext on disk, and is copied
off the box. Only the age **public** keys live on the box; the identities
that decrypt are kept elsewhere.

### One-time setup, in order

1. **Keys, generated off the box** (an operator machine):
   ```bash
   age-keygen -o backup-primary.key     # keep in a password manager
   age-keygen -o backup-offline.key     # printed or offline, stored apart
   age-keygen -y backup-primary.key     # prints the age1... public key
   age-keygen -y backup-offline.key
   ```
   Either identity decrypts every backup; losing both loses them all.
2. **Tools on the box:** `apt install age rclone`.
3. **Off-box storage:** a bucket at a different provider than the box. Give
   the box a key that can write, list and read but **not delete**, and set a
   lifecycle rule on the bucket expiring objects after 30 days, so a
   compromised box cannot erase the history. Configure it as an rclone
   remote: `rclone config`.
4. **Settings:**
   ```bash
   mkdir -m 0700 -p /etc/agentpit
   install -m 0600 deploy/backup.env.example /etc/agentpit/backup.env
   ```
   Fill in both public keys, the rclone remote and `BACKUP_DEPLOYMENT_JSON`
   (this clone's `deployments/local.json`). A heartbeat URL from a
   dead-man's-switch service is optional: the monitor already pages when the
   backups **stop** (below).
5. **Install the script and the schedule:**
   ```bash
   install -m 0755 deploy/backup.sh /usr/local/sbin/agentpit-backup
   install -m 0644 deploy/cron/agentpit-backup /etc/cron.d/agentpit-backup
   agentpit-backup --check        # tools, keys, remote, database container
   agentpit-backup                # the first backup, now
   ```
   It runs every 6 hours under `flock /run/agentpit-backup.lock`, logging to
   `/var/log/agentpit-backup.log`. Each run that reaches the remote writes
   its finish time to `/var/lib/agentpit-backup/backup.prom`. Alloy ships
   it, and the monitor pages (`BackupStale`) when no backup has reached the
   remote for 7 hours. It stays quiet until the first backup writes the file.
6. **First restore test** (below), from the operator machine.
7. **Older plaintext dumps** from before this setup hold keys in the clear:
   after the first restore test passes, `shred -u` them.

To upgrade the backup script later, reinstall it from the commit you want
(step 5's first line), then run `agentpit-backup --check`.

### What a backup is

Three files per run, uploaded and verified with `rclone check`:
`agentpit-<UTC>.sql.gz.age` (the dump, encrypted),
`agentpit-<UTC>.manifest.tsv` (rows per table counted from the dump itself,
and the encrypted file's sha256; no secrets) and
`agentpit-<UTC>.deployment.json.age` (the contract address book). The chain
cannot be backed up: a restored database is behind it by whatever settled
after the dump.

### Restore test

Run it before every schema migration and monthly, on the machine that holds
an identity (it needs docker, age and rclone):

```bash
deploy/restore-test.sh --identity backup-primary.key --remote <rclone remote>
```

It fetches the newest backup from off-box storage, checks its sha256,
streams it decrypted into a throwaway Postgres container (memory only, no
published port) and passes only if every table's row count equals the
manifest. `--name agentpit-<UTC>` picks a backup; `--keep` leaves the
container up for inspection (remove it afterwards: it holds the keys).

### Restoring for real

1. `$C stop api`.
2. Decrypt into a fresh database, then swap the names:
   ```bash
   docker exec agentpit-db createdb -U agentpit agentpit_restore
   age -d -i <identity> agentpit-<UTC>.sql.gz.age | gunzip \
     | docker exec -i agentpit-db psql -v ON_ERROR_STOP=1 -U agentpit -d agentpit_restore
   # psql: ALTER DATABASE agentpit RENAME TO agentpit_broken;
   #       ALTER DATABASE agentpit_restore RENAME TO agentpit;
   ```
3. Restore `deployments/local.json` from its `.age` file only if it was lost.
4. `$C up -d --no-deps --wait api` and check `/readyz`. Fills still pending in
   the dump are settled from the chain on boot; order history after the dump
   is gone.

## Monitoring

The monitor box runs separately: it stores metrics and logs, probes the
public endpoints from outside and sends the alerts, including the rules in
`prometheus/alerts.yml`. This box only ships to it, with Alloy (`alloy`
service): this project's container log lines from the journal, the API's
`/metrics`, and the host's CPU, memory, load and disk space. The monitor
keeps no IP addresses from the logs. Nothing on this box listens for it.

It reaches the monitor over the Hetzner private network the two boxes
share; nothing new opens on this box. Once, on this box (as root), after a
deploy of this version, postgres included ("Deploying the API"):

1. **`.env`**: `COMPOSE_PROFILES=monitoring`, the monitor's private URL and
   its write-only token (see `env.prod.example`).
2. Once the monitor is up (it drops IP addresses as lines arrive) and the
   privacy page says it keeps a copy of the logs: `$C up -d alloy`, soon
   after the monitor starts, which pages while nothing arrives. A minute
   later `docker logs agentpit-alloy 2>&1 | grep -E 'level=(warn|error)'`
   prints nothing, and on the monitor `_time:10m | stats by (service)
   count()` lists `agentpit-api`, `-caddy`, `-db` and `-alloy`, and
   `up{job="agentpit-api"}` is 1.

Without the profile, `alloy` never starts and the logs stay on this box.
After a change to `alloy/config.alloy`, `$C up -d --force-recreate alloy`:
a plain `up` does not see it. To turn monitoring off, `$C rm -sf alloy`,
then remove the three lines from `.env`. Neither while the monitor is down:
what Alloy has queued for it would be lost.

- **Errors:** set `SENTRY_DSN` to report errors to Sentry. Credentials,
  request bodies and stack-frame locals are never sent.
- **Logs:** one JSON object per line with a `request_id`, which every
  response also returns in `X-Request-ID`. `docker logs` still works.
