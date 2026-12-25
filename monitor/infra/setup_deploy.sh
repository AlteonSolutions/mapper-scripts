#!/usr/bin/env bash
# One-time setup so GitHub Actions can deploy the run monitor on every merge
# to main (.github/workflows/deploy-monitor.yml), instead of someone running
# `az containerapp up` by hand.
#
# Nothing secret is made or stored. GitHub proves to Azure, per run, that the
# job is this repository's deploy job (OpenID Connect); Azure trusts exactly
# that and nothing else. The identity it signs in as can change only the
# mapper-runs Container App and build images in its registry - not the rest
# of the resource group, and not donormaps.
#
# Run in Cloud Shell (or anywhere signed in with `az login`) as someone who
# can create identities and role assignments in the group. Safe to re-run.
#
#   monitor/infra/setup_deploy.sh
#
# It ends by printing three repository variables to add in GitHub. They are
# ids, not secrets.
set -euo pipefail
RG="${RG:-rg-donormaps}"
APP="${APP:-mapper-runs}"
ID_NAME="${ID_NAME:-mapper-runs-deploy}"
REPO="${REPO:-AlteonSolutions/mapper-scripts}"
ENVIRONMENT="${ENVIRONMENT:-monitor-production}"

echo "== 1. The registry the app pulls from"
SERVER=$(az containerapp show -n "$APP" -g "$RG" --query "properties.configuration.registries[0].server" -o tsv)
[ -n "$SERVER" ] || { echo "the app has no registry configured - deploy it once with az containerapp up first"; exit 1; }
ACR="${SERVER%%.*}"
ACR_ID=$(az acr show -n "$ACR" --query id -o tsv)
APP_ID=$(az containerapp show -n "$APP" -g "$RG" --query id -o tsv)
echo "   $ACR"

echo "== 2. An identity for the deploy job"
az identity show -n "$ID_NAME" -g "$RG" -o none 2>/dev/null || az identity create -n "$ID_NAME" -g "$RG" -o none
CLIENT=$(az identity show -n "$ID_NAME" -g "$RG" --query clientId -o tsv)
PRINCIPAL=$(az identity show -n "$ID_NAME" -g "$RG" --query principalId -o tsv)

echo "== 3. Trusting only this repository's deploy job, in its GitHub environment"
az identity federated-credential show -n github-deploy --identity-name "$ID_NAME" -g "$RG" -o none 2>/dev/null || \
  az identity federated-credential create -n github-deploy --identity-name "$ID_NAME" -g "$RG" \
    --issuer https://token.actions.githubusercontent.com \
    --subject "repo:$REPO:environment:$ENVIRONMENT" --audiences api://AzureADTokenExchange -o none

echo "== 4. Allowed to update the app and build images in its registry, nothing else"
for SCOPE in "$APP_ID" "$ACR_ID"; do
  az role assignment create --assignee-object-id "$PRINCIPAL" --assignee-principal-type ServicePrincipal \
    --role Contributor --scope "$SCOPE" -o none 2>/dev/null || echo "   (already assigned on ${SCOPE##*/})"
done

echo
echo "Done. In GitHub: Settings > Secrets and variables > Actions > Variables, add:"
echo "  AZURE_CLIENT_ID        $CLIENT"
echo "  AZURE_TENANT_ID        $(az account show --query tenantId -o tsv)"
echo "  AZURE_SUBSCRIPTION_ID  $(az account show --query id -o tsv)"
echo "  AZURE_ACR              $ACR"
echo "Then Settings > Environments > New environment: $ENVIRONMENT, limited to the main branch."
