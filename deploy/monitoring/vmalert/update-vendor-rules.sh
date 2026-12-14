#!/usr/bin/env bash
# Refresh the vendored VictoriaMetrics and VictoriaLogs alert packs to the
# image tags in ../compose.yml. Run it after a version bump, then review the diff.
set -euo pipefail
cd "$(dirname "$0")"
vm=$(grep -oE 'victoriametrics/victoria-metrics:v[0-9.]+' ../compose.yml | cut -d: -f2)
vl=$(grep -oE 'victoriametrics/victoria-logs:v[0-9.]+' ../compose.yml | cut -d: -f2)
out=rules/vendor

fetch() { # repo tag file target
  local tmp
  tmp=$(mktemp)
  curl -fsSL "https://raw.githubusercontent.com/VictoriaMetrics/$1/$2/deployment/docker/rules/$3.yml" -o "$tmp"
  {
    echo "# Vendored unchanged from $1 $2: deployment/docker/rules/$3.yml"
    echo "# Refresh with ../../update-vendor-rules.sh when the image tags change."
    cat "$tmp"
  } > "$out/$4"
  rm -f "$tmp"
}

for f in alerts-health alerts-single-node alerts-vmalert alerts-vmauth; do
  fetch VictoriaMetrics "$vm" "$f" "vm-$f.yml"
done
fetch VictoriaLogs "$vl" alerts-vlogs vl-alerts-vlogs.yml
echo "vendored rules: VictoriaMetrics $vm, VictoriaLogs $vl"
