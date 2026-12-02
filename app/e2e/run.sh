#!/bin/sh
# Runs the console's end-to-end suite in Linux, from any OS:
#
#   sh app/e2e/run.sh [playwright args...]
#
# Dependencies are installed inside the container, into volumes that shadow the
# host's node_modules, so native bindings installed on a Mac never reach Linux
# and the host checkout is left as it was.
set -eu
repo=$(cd "$(dirname "$0")/../.." && pwd)
image=agentpit-console-e2e
docker build -q -t "$image" -f "$repo/app/e2e/Dockerfile" "$repo/app/e2e" >/dev/null
exec docker run --rm --init \
  -v "$repo":/w \
  -v agentpit-e2e-root-modules:/w/node_modules \
  -v agentpit-e2e-app-modules:/w/app/node_modules \
  -v agentpit-e2e-brand-modules:/w/packages/brand/node_modules \
  -v agentpit-e2e-web-modules:/w/web/node_modules \
  -w /w/app "$image" \
  sh -c 'bun install --frozen-lockfile >/dev/null && npx playwright test "$@"' e2e "$@"
