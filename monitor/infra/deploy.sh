#!/usr/bin/env bash
# Deploys the run monitor to Azure: a storage account for the runs, a Container
# App in the existing Container Apps environment (the one donormaps runs in),
# its managed identity allowed to write the tables, and Entra sign-in in front
# of everything but /ingest and /healthz.
#
# Run it from a machine signed in with `az login` as someone who can create
# resources in the group and app registrations in the tenant. Each step is
# safe to re-run. Nothing secret is printed or written to disk: the sign-in
# app's client secret goes straight into the Container App's own secrets.
#
#   RG=<resource group> CAE=<container apps environment> STORAGE=<new storage account name> \
#   ALLOWED_USERS=duke@... monitor/infra/deploy.sh
#
# Written 21 Dec 2026 and NOT yet run against Azure: read each step before
# running it, and run it a step at a time the first time.
set -euo pipefail

: "${RG:?set RG, the resource group}"
: "${CAE:?set CAE, the Container Apps environment donormaps runs in}"
: "${STORAGE:?set STORAGE, a new storage account name (3-24 lowercase letters and digits)}"
: "${ALLOWED_USERS:?set ALLOWED_USERS, comma-separated sign-in names allowed into the portal}"
APP="${APP:-mapper-runs}"
LOCATION="${LOCATION:-eastus2}"
ORIGINS="${ALLOWED_ORIGINS:-https://getdatabasey.com,https://www.getdatabasey.com,https://alteonsolutions.github.io}"
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "== 1. Storage: Table Storage, no shared keys, no public access"
az storage account create -n "$STORAGE" -g "$RG" -l "$LOCATION" --sku Standard_LRS --kind StorageV2 \
  --min-tls-version TLS1_2 --allow-blob-public-access false --allow-shared-key-access false -o none

echo "== 2. The app, built from monitor/server"
az containerapp up -n "$APP" -g "$RG" --environment "$CAE" --source "$HERE/../server" \
  --ingress external --target-port 8080

echo "== 3. Scale to zero, at most two replicas; settings"
az containerapp update -n "$APP" -g "$RG" --min-replicas 0 --max-replicas 2 \
  --set-env-vars STORE=table "TABLE_ENDPOINT=https://$STORAGE.table.core.windows.net" \
    "ALLOWED_ORIGINS=$ORIGINS" "ALLOWED_USERS=$ALLOWED_USERS" TRUST_PROXY=1 STALE_MINUTES=20 -o none

echo "== 4. Managed identity, allowed to read and write the tables"
PRINCIPAL=$(az containerapp identity assign -n "$APP" -g "$RG" --system-assigned --query principalId -o tsv)
SCOPE=$(az storage account show -n "$STORAGE" -g "$RG" --query id -o tsv)
az role assignment create --assignee-object-id "$PRINCIPAL" --assignee-principal-type ServicePrincipal \
  --role "Storage Table Data Contributor" --scope "$SCOPE" -o none || true

FQDN=$(az containerapp show -n "$APP" -g "$RG" --query properties.configuration.ingress.fqdn -o tsv)

echo "== 5. Entra sign-in: single tenant, only assigned users"
APPID=$(az ad app list --display-name "Mapper run monitor" --query "[0].appId" -o tsv)
if [ -z "$APPID" ]; then
  APPID=$(az ad app create --display-name "Mapper run monitor" --sign-in-audience AzureADMyOrg \
    --web-redirect-uris "https://$FQDN/.auth/login/aad/callback" --enable-id-token-issuance true --query appId -o tsv)
fi
SP=$(az ad sp show --id "$APPID" --query id -o tsv 2>/dev/null || az ad sp create --id "$APPID" --query id -o tsv)
az ad sp update --id "$APPID" --set appRoleAssignmentRequired=true
TENANT=$(az account show --query tenantId -o tsv)
SECRET=$(az ad app credential reset --id "$APPID" --display-name containerapp-auth --years 2 --query password -o tsv)
az containerapp auth microsoft update -n "$APP" -g "$RG" --client-id "$APPID" --client-secret "$SECRET" \
  --tenant-id "$TENANT" --yes -o none
unset SECRET
az containerapp auth update -n "$APP" -g "$RG" --enabled true \
  --unauthenticated-client-action RedirectToLoginPage --excluded-paths "/ingest,/ingest/benchmark,/healthz,/benchmarks.json" -o none

echo "== 5b. Benchmarks: the organisation key's secret (kept if already set)"
"$HERE/enable_benchmarks.sh"

echo "== 6. Assign the allowed users to the sign-in app"
for U in ${ALLOWED_USERS//,/ }; do
  OID=$(az ad user show --id "$U" --query id -o tsv)
  az rest --method POST --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$SP/appRoleAssignedTo" \
    --body "{\"principalId\":\"$OID\",\"resourceId\":\"$SP\",\"appRoleId\":\"00000000-0000-0000-0000-000000000000\"}" \
    -o none 2>/dev/null || echo "   ($U is already assigned, or could not be)"
done

echo
echo "Portal:   https://$FQDN/"
echo "Receiver: https://$FQDN  -> set RUN_MONITOR_URL in mapper.js to this, then re-stamp"
echo "Check:    curl -s https://$FQDN/healthz   (ok)   and   curl -s -o /dev/null -w '%{http_code}' https://$FQDN/api/runs   (302 or 401, never 200)"
