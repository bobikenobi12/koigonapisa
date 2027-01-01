# Runbook: staging

Every deploy goes through staging first. Staging is a second container app in the same
Container Apps environment as production, running the very image production will get.

| | Production | Staging |
|---|---|---|
| Container app | `koigonapisa` | `koigonapisa-staging` |
| URL | https://koigonapisa.bg | https://koigonapisa-staging.wittypebble-d3e177d8.germanywestcentral.azurecontainerapps.io (default FQDN only, no DNS) |
| Replicas | 1–4 | 0–1 (scales to zero; the first request after a quiet spell takes a while) |
| Indexed | yes | never: `SITE_NOINDEX=1` sends `X-Robots-Tag: noindex, nofollow` on every page and a `Disallow: /` robots.txt (`apps/web/lib/noindex.ts`, `proxy.ts`) |
| E-mail | SES | off: no `SES_REGION`, no AWS keys; with `LAWYER_DRY_RUN=/tmp/letters` letters become files, and `POST /api/test/letter` `{"email": "…"}` gives the last one to an address |
| Sign-up with an e-mail ([`ACCOUNTS.md`](ACCOUNTS.md)) | closed until `SIGNUP_OPEN` | `SIGNUP_OPEN=2027-01-01` with `LAWYER_DRY_RUN` |
| Accounts store | `ACCOUNTS_REPO` + token | its own folder in the container (`ACCOUNTS_DIR=/tmp/accounts`), lost at scale to zero and at a deploy; staging must never write to the real accounts repository |
| Lawyer review, КЕП | on | off: no `LAWYER_SECRET`, no `KEP_GATEWAY_*` (the gateway answers only to production) |
| Review issues | `GITHUB_REVIEW_TOKEN` | none (staging must not file issues on the real repository) |
| Subscriptions ([`BILLING.md`](BILLING.md)) | off: no `BILLING_FROM`, no `STRIPE_PRICE_PRO` | on, with the sandbox's price; no money moves |
| Donations | card form with LIVE Stripe keys (from `SUPPORT_STRIPE_FROM`), GitHub Sponsors with `SUPPORT_GITHUB_SPONSORS=1` | card form with TEST Stripe keys, if set; no money moves |

Staging's secrets are the Stripe TEST secret key, if set (below), and two random ones of its own: `gate-secret`
(its `LAWYER_SECRET`, for sessions and tokens) and `test-hook-secret` (`TEST_HOOK_SECRET`, [`ACCESS.md`](ACCESS.md)).
`WEBAUTHN_ORIGIN` is its FQDN; its non-secret env is
`SITE_NOINDEX=1`, `GITHUB_REVIEW_REPO`, `LAWYER_MAIL_FROM`, `REVIEW_NOTIFY_TO`.
It costs only while it serves (Azure credits, consumption plan).

## Stripe keys (the card form on /podkrepa)

> Donations are parked since 29.12.2026: `/podkrepa` answers 404 on purpose. What follows holds for when they return.

The keys are typed in by hand, never stored in the repository or a file:

```sh
scripts/set-stripe-keys.sh koigonapisa-staging   # TEST keys: sk_test_… (or rk_test_…), pk_test_…
scripts/set-stripe-keys.sh koigonapisa           # LIVE keys: sk_live_… (or rk_live_…), pk_live_…
```

It asks for the secret key, the publishable key and, optionally, the webhook signing secret with
hidden input, refuses keys of the wrong mode for the app, stores the secret key (and the webhook
secret) as container secrets referenced by `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`, sets
`STRIPE_PUBLISHABLE_KEY` as plain env, and restarts the active revision. A deploy only changes the
image, so the keys stay. The form shows once both keys are set and `SUPPORT_STRIPE_FROM` (prod:
`2027-01-01`) has come; until then `POST /api/donate/intent` answers 503 `{"error":"not-configured"}`.

A restricted key (`rk_…`) works if it may write PaymentIntents, Customers, Subscriptions, Invoices,
Products and Prices. Optional webhook: in the Stripe dashboard, an endpoint
`https://koigonapisa.bg/api/donate/webhook` (staging: its FQDN) with `payment_intent.succeeded`,
`payment_intent.payment_failed`, `invoice.paid`, `invoice.payment_failed`,
`customer.subscription.deleted`; the site only logs the event type and ids. Test cards on staging:
4242 4242 4242 4242 (any future date, any CVC); 4000 0027 6000 3184 asks for 3-D Secure.

To take the form down: `az containerapp update -g koigonapisa -n <app> --remove-env-vars STRIPE_PUBLISHABLE_KEY`.
Keep `STRIPE_SECRET_KEY`: whoever gives every month stops it on `/podkrepa/sprete`, which needs that key.

## The deploy (`.github/workflows/deploy-azure.yml`)

On a push to main that touches the site or its data, one job:

1. builds the image, smoke-tests it on the runner (`scripts/smoke-site.sh`: pages, API and MCP), pushes it to ghcr.io;
2. rolls staging to it (`scripts/roll-app.sh`, waits for the new revision) and smoke-tests staging,
   including the noindex checks;
3. only then rolls production and smoke-tests https://koigonapisa.bg (which must *not* send noindex).

A failure at step 2 leaves production on the previous image. A failure at step 3 means production
already runs the new image: look at the step log, then fix forward or roll back (below).

## Deploying a branch to staging by hand

Actions → deploy-azure → Run workflow from **main**, with `ref` = a branch, tag or commit; or
`gh workflow run deploy-azure.yml --ref main -f ref=my-branch`. This never touches production.
Run it from main: Azure trusts the workflow's OIDC token only for `refs/heads/main`, so a run
started from another branch builds and smoke-tests the image but cannot log in to Azure. A push to main
cancels a manual run in progress; a manual run waits for a push deploy to finish.

To re-deploy production, re-run the last push run of deploy-azure.

## Rolling back

[runbook-launch.md](runbook-launch.md), „Rolling back“; which commit runs: `curl -s https://koigonapisa.bg/api/version`.

## Recreating staging

```sh
az containerapp create -g koigonapisa -n koigonapisa-staging --environment koigonapisa-env \
  --image ghcr.io/bobikenobi12/koigonapisa:latest \
  --ingress external --target-port 3000 --transport auto \
  --cpu 1 --memory 2Gi --min-replicas 0 --max-replicas 1 \
  --env-vars SITE_NOINDEX=1 GITHUB_REVIEW_REPO=bobikenobi12/koigonapisa \
    "LAWYER_MAIL_FROM=koigonapisa.bg <noreply@koigonapisa.bg>" REVIEW_NOTIFY_TO=borislav@alethialabs.io \
  --tags env=staging
```

A recreated app gets a new FQDN; the workflow reads it from Azure, so only this page needs updating.
