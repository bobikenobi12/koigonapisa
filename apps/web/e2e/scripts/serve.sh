#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: AGPL-3.0-only
#
# Starts the built site on the runner for the browser tests, with every feature on and nothing real
# behind it: mails and issues become files (LAWYER_DRY_RUN), accounts a folder (ACCOUNTS_DIR), and the
# Stripe keys only have the right shape (the tests answer in Stripe's place), unless stripe-e2e.yml
# gives those of the sandbox. The forum is switched on at build time (NEXT_PUBLIC_FORUM=on). Never for a real site.
set -euo pipefail
repo=$(cd "$(dirname "$0")/../../../.." && pwd)
out=$repo/apps/web/e2e/.out
mkdir -p "$out"
export PORT=3020
export NEXT_PUBLIC_FORUM=on
export MURTVI_CACHE_DIR=${MURTVI_CACHE_DIR:-$repo/.store-cache}
export LAWYER_SECRET=e2e-only-not-a-secret-0000000000000000
export LAWYER_DRY_RUN=$out/dry
export ACCOUNTS_DIR=$out/accounts
# a profile with an e-mail (lib/signup.ts): the letters are files too
export SIGNUP_OPEN=2026-12-01
# the button of Google is there; no such client, the tests answer in Google's place
export GOOGLE_CLIENT_ID=e2e.apps.googleusercontent.invalid GOOGLE_CLIENT_SECRET=e2e-only-not-a-secret
# may hide and delete in the forum (e2e/people.ts MAINTAINER)
export FORUM_MAINTAINERS=U-00000000ff
export WEBAUTHN_ORIGIN=http://localhost:$PORT
# the card route, as in production: no such host, the tests answer in its place (e2e/people.ts fakeGateway)
export KEP_GATEWAY_URL=https://kep.e2e.invalid
export KEP_GATEWAY_SECRET=e2e-only-gateway-not-a-secret-00000000
# a page fails when the browser asks (lib/e2e-fault.ts)
export E2E_FAULTS=on
export STRIPE_SECRET_KEY=${STRIPE_SECRET_KEY:-sk_test_e2e}
export STRIPE_PUBLISHABLE_KEY=${STRIPE_PUBLISHABLE_KEY:-pk_test_e2e}
case "$STRIPE_SECRET_KEY" in sk_test_* | rk_test_*) ;; *) echo "not a test key: refusing to start" >&2; exit 1 ;; esac
# every test comes from one address
export RATE_LIMIT_FINDING=6000 RATE_LIMIT_LIST=6000 RATE_LIMIT_CHECK=6000 RATE_LIMIT_CHECK_DECREE=6000 RATE_LIMIT_PAGE_PASS=6000
# what a person does with a passkey, for the tests (lib/test-hook.ts); production has no such address
export TEST_HOOK_SECRET=e2e-only-hook-not-a-secret-0000000000000
# for the data in bulk (e2e/env.ts withKey)
node "$repo/scripts/api-key.mjs" mint --label e2e --per-minute 6000 > "$out/api-key"
cd "$repo/apps/web"
NODE_OPTIONS="${NODE_OPTIONS:-} --import $repo/apps/web/e2e/scripts/silent-register.mjs" nohup pnpm start > "$out/server.log" 2>&1 &
for _ in $(seq 120); do
  curl -sf -o /dev/null "http://localhost:$PORT/api/version" && exit 0
  sleep 1
done
tail -50 "$out/server.log"
exit 1
