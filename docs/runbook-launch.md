<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Runbook: launch and rollback

Merging `redesign` into `main` starts `deploy-azure.yml`: image → smoke test on the runner → staging →
smoke test → production → smoke test. If a step before „Roll production“ fails, production stays on the
old image. Staging and the deploy itself: [runbook-staging.md](runbook-staging.md).

## Which commit runs

```sh
curl -s https://koigonapisa.bg/api/version        # {"rev":"<commit>"}; 404 on images older than the redesign
az containerapp show -g koigonapisa -n koigonapisa --query "properties.template.containers[0].image" -o tsv
```

## Before the merge

- [ ] `origin/main` is merged into the branch, and on that commit `web`, `e2e`, `reuse`, `web-memory` and
      `lighthouse` are green.
- [ ] `CACHE_FORMAT` in `apps/web/lib/data.ts` is higher than on `main`.
- [ ] Staging runs that commit and passes:
      `gh workflow run deploy-azure.yml --ref main -f ref=<branch>` (staging only, about 9 minutes).
- [ ] `old-urls` is green („Old addresses“ below).
- [ ] Production's settings: `SITE_NOINDEX`, `E2E_FAULTS`, `LAWYER_DRY_RUN` and `ACCOUNTS_DIR` must
      not be in the list (`SEARCH_LOG` only if the log was switched on on purpose, docs/SEARCH.md). This prints names only:
      `az containerapp show -g koigonapisa -n koigonapisa --query "properties.template.containers[0].env[].name" -o tsv | sort`
- [ ] The repository variable `FORUM` is not `on` (`gh variable list`).
- [ ] Write down the image production runs now (second command above). It is the way back.
- [ ] Nothing else is about to be pushed to `main`: a push replaces a deploy in progress.

## The merge

- [ ] Merge, then `gh run list --workflow deploy-azure.yml --branch main --limit 1` and `gh run watch <id>`.
- [ ] When the merge touches a file the КЕП gateway shares (`kep-gateway.yml` names them), that workflow
      rolls the gateway too. Its run must be green and `https://kep.koigonapisa.bg/healthz` must answer 200.

## After it

- [ ] The run is green; `/api/version` names the merge commit.
- [ ] By eye, on a phone and a computer: `/`, `/akt/zdvp`, one `/nahodka/…`, `/proveri`, `/za-yuristi`, `/podkrepa`.
- [ ] `gh workflow run uptime.yml` is green.
- [ ] No server errors: `az containerapp logs show -g koigonapisa -n koigonapisa --tail 300 | grep -E 'request-error|config-warning|mail-failed'`

## Rolling back

When the production smoke test fails on something a reader would notice, or the owner asks. About two minutes;
no data is lost: accounts and lawyers' answers are in their own repository, and the older site ignores
the file it does not know (`lawyers/live.json`).

```sh
# 1. no new deploy meanwhile: any push to main, a data export too, would put the new site back
gh workflow disable deploy-azure.yml
gh run list --workflow deploy-azure.yml --status in_progress      # gh run cancel <id>

# 2. the image to go back to: the one written down, or the last one before the merge
az containerapp revision list -g koigonapisa -n koigonapisa --all \
  --query "[-5:].{name:name, created:properties.createdTime, image:properties.template.containers[0].image}" -o table

# 3. roll, wait until it serves, look
scripts/roll-app.sh koigonapisa ghcr.io/bobikenobi12/koigonapisa:<commit>
curl -s -o /dev/null -w '%{http_code}\n' https://koigonapisa.bg/
```

The image before the redesign is `819ec749153d17830ffdf742caf957375dbaa0b6` (27.12.2026). The app keeps one
active revision, so a rollback is a new revision with the old image; settings and secrets stay as they are.

Then fix on a branch, or `git revert -m 1 <merge commit>` on `main`, and:

```sh
gh workflow enable deploy-azure.yml        # the next push to main deploys again
```

If the gateway was rolled too and sign-in by card fails, re-run the last green `kep-gateway` run on `main`
from before the merge (`gh run rerun <id>`).

## The card form

It opens by itself on the day in `SUPPORT_STRIPE_FROM` (production: 2027-01-01). The smoke test expects it hidden
before that day and shown after. When the day changes, or the form is taken down, set the repository
variable to the new day or to `off`, or the next deploy ends red:
`gh variable set SMOKE_CARD_FROM --body off`.

The footer's „Подкрепа“ on pages written by the build follows production's `SUPPORT_GITHUB_SPONSORS`, which the
build is told as an argument (default `1`). If GitHub Sponsors is taken down on production, also run
`gh variable set SUPPORT_GITHUB_SPONSORS --body 0`; neither the variable nor the date needs a new build,
the server corrects its pages by itself.

### In the live Stripe account, before 1 January (the owner)

- [ ] When `STRIPE_SECRET_KEY` on production is a restricted key (`rk_live_…`): it also needs **Invoices: write**,
      besides PaymentIntents, Customers, Subscriptions, Products and Prices.
- [ ] Settings → Customer emails: turn on „Successful payments“, so that whoever gives gets a receipt.
- [ ] Settings → Payment method domains: add `koigonapisa.bg`.
- [ ] After the form opens: one small real donation from `/podkrepa`, see it in the dashboard, then refund it.

## Old addresses

`scripts/check-old-urls.mjs` asks a build for the addresses in the live sitemap: 200, or one 308 to a
200. `old-urls.yml` asks for all of them on eight runners, and staging for a sample:

```sh
gh workflow run old-urls.yml --ref <branch> -f image=<commit built by deploy-azure>
```
