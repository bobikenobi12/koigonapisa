#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
#
# Put the Stripe keys of the card form on /podkrepa into a container app (resource group
# koigonapisa), typed in by hand with hidden input. Nothing secret is printed, written to disk or
# kept in shell history.
#   scripts/set-stripe-keys.sh koigonapisa-staging   # TEST keys (sk_test_… / rk_test_…, pk_test_…)
#   scripts/set-stripe-keys.sh koigonapisa           # LIVE keys (sk_live_… / rk_live_…, pk_live_…)
#
# What it sets (docs/runbook-staging.md, apps/web/lib/support.ts):
#   secret stripe-secret-key      -> env STRIPE_SECRET_KEY=secretref:stripe-secret-key
#   env STRIPE_PUBLISHABLE_KEY    (public by design: the page hands it to Stripe.js)
#   secret stripe-webhook-secret  -> env STRIPE_WEBHOOK_SECRET=secretref:stripe-webhook-secret (optional)
# then restarts the app's active revision so it reads them. The form also waits for
# SUPPORT_STRIPE_FROM (an env var this script leaves alone).
#
# Needs: az, logged in (`az login`) to the subscription that holds resource group koigonapisa.
set -euo pipefail
set +x

rg=${RG:-koigonapisa}
app=${1:-}
if [ -z "$app" ]; then
  printf 'Container app (koigonapisa-staging or koigonapisa): '
  read -r app
fi
case "$app" in
  koigonapisa-staging) mode="test" ;;
  koigonapisa) mode="live" ;;
  *) echo "Unknown app '$app': use koigonapisa-staging (test keys) or koigonapisa (live keys)." >&2; exit 2 ;;
esac

command -v az >/dev/null || { echo "az (Azure CLI) is not installed." >&2; exit 2; }
az containerapp show -g "$rg" -n "$app" --query name -o none 2>/dev/null \
  || { echo "Cannot see container app $app in resource group $rg: run 'az login' (and 'az account set') first." >&2; exit 2; }

ask() { # ask <prompt> <var>: hidden input, a newline after it, never echoed
  local v
  IFS= read -rs -p "$1: " v
  echo
  printf -v "$2" '%s' "$v"
}

echo "Setting the Stripe keys on $app ($mode mode). Input is hidden; paste and press Enter."
sk="" pk="" wh=""
ask "Secret key (sk_${mode}_… or a restricted rk_${mode}_…)" sk
ask "Publishable key (pk_${mode}_…)" pk
ask "Webhook signing secret (whsec_…, optional: Enter to skip)" wh

[[ "$sk" =~ ^(sk|rk)_${mode}_[A-Za-z0-9]+$ ]] || { echo "The secret key is not a ${mode} secret key (sk_${mode}_… or rk_${mode}_…). Nothing changed." >&2; exit 1; }
[[ "$pk" =~ ^pk_${mode}_[A-Za-z0-9]+$ ]] || { echo "The publishable key is not a ${mode} publishable key (pk_${mode}_…). Nothing changed." >&2; exit 1; }
if [ -n "$wh" ] && ! [[ "$wh" =~ ^whsec_[A-Za-z0-9]+$ ]]; then
  echo "The webhook secret does not look like whsec_…. Nothing changed." >&2; exit 1
fi

# The values go to az as arguments (visible to this machine's own process list for a moment, never
# printed); az's output is suppressed so it cannot echo them back.
hook=no
secrets=("stripe-secret-key=$sk")
envs=("STRIPE_SECRET_KEY=secretref:stripe-secret-key" "STRIPE_PUBLISHABLE_KEY=$pk")
if [ -n "$wh" ]; then
  secrets+=("stripe-webhook-secret=$wh")
  envs+=("STRIPE_WEBHOOK_SECRET=secretref:stripe-webhook-secret")
  hook=yes
fi

az containerapp secret set -g "$rg" -n "$app" --secrets "${secrets[@]}" -o none --only-show-errors
az containerapp update -g "$rg" -n "$app" --set-env-vars "${envs[@]}" -o none --only-show-errors
unset sk pk wh secrets envs

# A changed secret is read only by a fresh container: restart the active revision.
rev=$(az containerapp show -g "$rg" -n "$app" --query properties.latestRevisionName -o tsv)
az containerapp revision restart -g "$rg" -n "$app" --revision "$rev" -o none --only-show-errors

echo "Done: $app has STRIPE_SECRET_KEY (secret) and STRIPE_PUBLISHABLE_KEY ($mode); webhook secret: $hook; revision $rev restarted."
