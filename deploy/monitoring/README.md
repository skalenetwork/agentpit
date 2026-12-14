# Monitoring

Metrics, logs, probes and alerts for AgentPit. They run on a server of their own, so a monitor outage
never touches prod and a prod outage stays visible.

```
prod box                                  monitor box (no public ports)
┌──────────────────────┐   tailnet        ┌──────────────────────────────────────────────┐
│ api, db, caddy       │   HTTPS          │ tailscale serve :443 ──► vmauth ──► VictoriaMetrics (1y)
│ journald ──► Alloy ──┼─────────────────►│                          │    └─► VictoriaLogs (30d)
└──────────────────────┘   prod token     │ tailscale serve :8443 ─► Grafana       │
           ▲                              │ blackbox ── probes ──► internet        ▼
           └──── HTTPS, MCP probes ───────┤ vmalert ──► Alertmanager ──► Telegram, Healthchecks.io
                                          │ mcp-victorialogs, mcp-victoriametrics (behind vmauth)
                                          └──────────────────────────────────────────────┘
```

| Service | Does | Reachable from |
|---|---|---|
| vmauth | the one way in: checks a token, allows only that token's paths | tailnet, via `tailscale serve` |
| VictoriaMetrics | metrics, 1 year; scrapes the probes and the monitor itself | vmauth |
| VictoriaLogs | logs, 30 days | vmauth |
| vmalert | metric rules and log rules (LogsQL) | nothing |
| Alertmanager | Telegram for alerts, Healthchecks.io for the Watchdog | nothing |
| blackbox | HTTPS, TLS and MCP probes of the public endpoints | nothing |
| Grafana | dashboards, login only | tailnet, via `tailscale serve` |
| mcp-victorialogs, mcp-victoriametrics | read-only MCP for Claude Code | vmauth (agent token) |

## Access

vmauth has three tokens, each limited to the paths its job needs:

| Token | Used by | Allowed |
|---|---|---|
| `prod` | Alloy on the prod box | `/api/v1/write`, `/insert/loki/api/v1/push` |
| `reader` | Grafana, vmalert, MCP servers | queries, series, labels, status, rules and alerts, `/select/logsql/*` |
| `agent` | Claude Code on a team laptop | `/mcp-vl/mcp`, `/mcp-vm/mcp` |

No token reaches `/api/v1/admin`, `/snapshot`, `/delete`, `/internal`, or any other write path. A
stolen prod box can add data but cannot read or delete it, with two more guards:

- every series it pushes gets `origin="prod"`, so it cannot overwrite a series the monitor scrapes
  itself, such as the outside probes;
- request headers are dropped from its log lines, whatever it sends (Caddy's error lines carry
  `X-API-Key` and `X-Admin-Token`).

It can still flood the disk. That stops new data from being stored rather than erasing what is
there, and MonitorDiskLow pages at 15% free.

Inside the box, networks follow need: Grafana and the MCP servers reach the data only through vmauth,
and only VictoriaMetrics can ask blackbox to probe (blackbox holds the probe agent's key).

Tailnet policy. Turn on Tailnet Lock, and give the prod box no inbound rule. People in `group:ops`
reach the box's shell over Tailscale SSH, re-checking their login every 12 hours:

```json
{
  "groups": {"group:ops": ["you@example.com"]},
  "tagOwners": {"tag:prod": ["autogroup:admin"], "tag:monitor": ["autogroup:admin"]},
  "grants": [
    {"src": ["tag:prod"], "dst": ["tag:monitor"], "ip": ["tcp:443"]},
    {"src": ["group:ops"], "dst": ["tag:monitor"], "ip": ["tcp:22", "tcp:443", "tcp:8443"]}
  ],
  "ssh": [
    {"action": "check", "checkPeriod": "12h", "src": ["group:ops"], "dst": ["tag:monitor"], "users": ["autogroup:nonroot"]}
  ]
}
```

## Bring-up

First gather the values:

- **Probe agent.** The MCP probes call the read-only `leaderboard` tool as a real agent. Create an
  agent for it and mark it bot so it never shows on a board (`POST /admin/mark_bot`); keep its key.
- **Watchdog.** Create a Healthchecks.io check with a 1-minute period and a 5-minute grace; keep its
  ping URL. It alerts when the pings stop, which covers a dead monitor.
- **Telegram.** A bot token, and the id of the chat alerts go to.

`.env` holds only what a container must take as environment (the vmauth tokens, Grafana's URL).
Everything that can be read from a file is a file in `secrets/`, mounted only into the service that
reads it. The containers run as other users with no capabilities, so the files need the read bit;
the `700` directory keeps other users of the box out.

On the monitor box, with Docker and Tailscale installed:

```bash
sudo tailscale up --advertise-tags=tag:monitor --ssh
cd deploy/monitoring
cp .env.example .env && chmod 600 .env          # then fill it in
mkdir -m 700 secrets
printf %s 'a long random password' > secrets/grafana_admin_password   # used on first start
printf %s 'bot token'              > secrets/telegram_bot_token
printf %s '-100...'                > secrets/telegram_chat_id
printf %s 'https://hc-ping.com/…'  > secrets/healthchecks_ping_url
printf %s 'probe agent key'        > secrets/probe_agent_key
chmod 644 secrets/*
./grafana/fetch-dashboards.sh
docker compose up -d
sudo tailscale serve --bg --https=443 http://127.0.0.1:8427
sudo tailscale serve --bg --https=8443 http://127.0.0.1:3000
```

Grafana is then at `https://<monitor>.<tailnet>.ts.net:8443/`. Sign in as `admin` and add people as
Viewers.

## What prod sends

Alloy on the prod box pushes to `https://<monitor>.<tailnet>.ts.net` with the prod token:

- metrics by remote write to `/api/v1/write`, from the API's `/metrics` as `job="agentpit-api"` and
  host metrics as `job="prod-host"` (each arrives with `origin="prod"`);
- container logs to `/insert/loki/api/v1/push?_msg_field=msg`, with the label `service` set to the
  container name (`agentpit-api`, `agentpit-caddy`, `agentpit-db`). `_msg_field=msg` makes the `msg`
  of the API's and Caddy's JSON lines the log message; plain lines (Postgres) are the message as they
  are.

The rules expect these names. The app's own rules are `../prometheus/alerts.yml`, loaded unchanged.
The change that adds Alloy also moves prod's containers to the journald log driver (Alloy reads the
journal, never Docker's socket or data directory) and turns on Caddy's JSON access log, which
CaddyUpstreamErrors reads. The error rules group by `exception.type`, which the API's JSON logs gain
with the logging change; until then all ERROR lines share one empty type and NewErrorSignature stays
quiet.

## Claude Code

Each person adds the two MCP servers once. Paste the monitor's `VMAUTH_AGENT_TOKEN` at the prompt:

```bash
read -rs MON_AGENT_TOKEN
```

```bash
claude mcp add --scope user --transport http victorialogs https://<monitor>.<tailnet>.ts.net/mcp-vl/mcp --header "Authorization: Bearer $MON_AGENT_TOKEN"
```

```bash
claude mcp add --scope user --transport http victoriametrics https://<monitor>.<tailnet>.ts.net/mcp-vm/mcp --header "Authorization: Bearer $MON_AGENT_TOKEN"
```

Both can only query: the reader token behind them refuses writes and admin paths.

## Changing things

- **Rules.** `vmalert/rules/*.yml`; CI checks them with `vmalert -dryRun` and runs the unit tests in
  `vmalert/tests/`. Reload with `docker compose kill -s SIGHUP vmalert`. A restart also keeps alert
  state: vmalert writes it to VictoriaMetrics and reads it back.
- **Versions.** Dependabot proposes image bumps, tag and digest together (by hand, change both).
  After one, run `vmalert/update-vendor-rules.sh` and `grafana/fetch-dashboards.sh`, and review the
  diff. Dependabot does not see the logs datasource
  plugin (`GF_PLUGINS_PREINSTALL_SYNC` in `compose.yml`): bump it by hand with Grafana.
- **A token.** Change it in `.env` (or the file in `secrets/`), `docker compose up -d`, then update
  its user (Alloy's config, or each person's `claude mcp` entry).
