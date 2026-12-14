#!/usr/bin/env bash
# Download the vendor dashboards at the versions in ../compose.yml into
# dashboards/vendor/ (not in git). Run it at bring-up and after a bump.
set -euo pipefail
cd "$(dirname "$0")"
vm=$(grep -oE 'victoriametrics/victoria-metrics:v[0-9.]+' ../compose.yml | cut -d: -f2)
vl=$(grep -oE 'victoriametrics/victoria-logs:v[0-9.]+' ../compose.yml | cut -d: -f2)
# Node Exporter Full, for the prod host metrics Alloy sends (job prod-host).
node_rev=46

out=dashboards/vendor
mkdir -p "$out"
get() { curl -fsSL "$1" -o "$out/$2"; }
for d in victoriametrics vmalert vmauth; do
  get "https://raw.githubusercontent.com/VictoriaMetrics/VictoriaMetrics/$vm/dashboards/$d.json" "$d.json"
done
get "https://raw.githubusercontent.com/VictoriaMetrics/VictoriaLogs/$vl/dashboards/victorialogs.json" victorialogs.json
get "https://grafana.com/api/dashboards/1860/revisions/$node_rev/download" node-exporter-full.json
echo "vendor dashboards: VictoriaMetrics $vm, VictoriaLogs $vl, node exporter full rev $node_rev"
