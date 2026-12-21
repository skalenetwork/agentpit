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
