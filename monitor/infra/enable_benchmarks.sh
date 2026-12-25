#!/usr/bin/env bash
# Turns on benchmark records in the running monitor, once. Run in Cloud
# Shell (or anywhere signed in with `az login`).
#
#   monitor/infra/enable_benchmarks.sh
#
# 1. Makes BENCH_KEY, the secret organisation keys are made with, into the
#    Container App's own secrets - only if it is not there already. A new
#    key would make every organisation's next run count as a new
#    organisation, so this never replaces one.
# 2. Lets /ingest/benchmark and /benchmarks.json past sign-in, as /ingest
#    and /healthz already are. Everything else stays behind it.
#
# It prints the key once, the first time, for you to keep somewhere safe
# (a password manager): if the app is ever recreated, setting the same key
# again keeps every organisation's history joined up.
set -euo pipefail
RG="${RG:-rg-donormaps}"
APP="${APP:-mapper-runs}"

echo "== 1. The organisation key's secret"
if [ -n "$(az containerapp secret list -n "$APP" -g "$RG" --query "[?name=='bench-key'].name" -o tsv)" ]; then
  echo "   already set - left as it is"
else
  KEY=$(openssl rand -hex 32)
  az containerapp secret set -n "$APP" -g "$RG" --secrets "bench-key=$KEY" -o none
  echo
  echo "   KEEP THIS SOMEWHERE SAFE (it is not shown again):"
  echo "   $KEY"
  echo
  unset KEY
fi
az containerapp update -n "$APP" -g "$RG" --set-env-vars BENCH_KEY=secretref:bench-key -o none

echo "== 2. The two benchmark paths past sign-in"
az containerapp auth update -n "$APP" -g "$RG" \
  --excluded-paths "/ingest,/ingest/benchmark,/healthz,/benchmarks.json" -o none

FQDN=$(az containerapp show -n "$APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)
echo
echo "Check: curl -s https://$FQDN/benchmarks.json   (a small JSON file, groups empty until 10 organisations)"
echo "       curl -s -o /dev/null -w '%{http_code}' https://$FQDN/api/benchmarks   (302 or 401, never 200)"
