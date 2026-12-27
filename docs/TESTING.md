<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Testing the site

## What runs

| Check | Workflow | Asks |
| --- | --- | --- |
| Types, lint, unit tests, build, API contract | `web.yml` | does the code hold together, does the API keep docs/DATA-CONTRACT.md |
| Browser tests | `e2e.yml` | does every page work for a reader: mouse, keyboard, phone, no JavaScript, bad network |
| Lighthouse budgets | `lighthouse.yml` | is it fast enough |

The browser tests live in `apps/web/e2e`. They never run on a developer's machine by default: push a
`redesign*` branch and read the run. Example acts, provisions and problems are picked at run time from the
site's own API (`site-data.ts`), so a new data export does not break them.

| File in `e2e/tests` | Layer |
| --- | --- |
| `routes` | the manifest covers every `page.tsx`; old addresses redirect; missing ones are real 404s |
| `smoke` | status, one `h1`, title, language, canonical, no console errors, failed requests or hydration warnings |
| `a11y` | axe, WCAG 2.1 AA: nothing serious or critical |
| `keyboard` | skip link, visible focus, dialogs hold and give back the focus, Esc |
| `nojs` | lists, filters, pages, search and the check form as plain links and forms, against the API |
| `responsive` | nothing wider than 390 px, footer at the bottom |
| `states` | every request the browser makes, with a 500, a 429, no network, 3 s of waiting and a double click |
| `data` | what pages say against what the API says |
| `home` | the home page shows one real problem whole, others by rule, and leads to what its figures count |
| `seo` | sitemap, robots, JSON-LD, twins, share cards, `scripts/smoke-api.mjs` |
| `accounts` | passkey, profile, forum thread (only on the runner's own site: it writes) |
| `visual` | pictures of every page, light and dark, 1440 and 390 px |

Everywhere here Stripe is a stand-in (`e2e/mocks.ts`). The real card fields are walked by `stripe-e2e.yml`
(`stripe-live-sandbox.spec.ts`, projects `stripe-desktop` and `stripe-phone`): Stripe's sandbox, its test
cards, 3-D Secure, a lost answer, the monthly donation and its stop, each checked in Stripe's API. It runs
when the donation's code changes on a `redesign*` branch; the artifact `stripe-shots` has the pictures.

## Pictures while building

`preview.yml` builds a branch and photographs the pages of `e2e/routes.ts` at 1440 and 390 px, light and dark
(`shots.spec.ts`). On a `redesign-p*` branch, push with `[shots]` in the last commit's message; name route
ids or addresses in the brackets to get only those:

```sh
git commit --allow-empty -m "look [shots home not-found /komisii?str=2]" && git push
gh run list --workflow preview.yml --branch <branch>       # about ten minutes for a few pages
gh run download <run> -n shots -D <folder>                 # home-light-1440.jpg, home-light-1440-top.jpg …
```

`…-top` is the first screen. An address may be a picture (`/opengraph-image`). Once the file is on `main`:
`gh workflow run preview.yml -f ref=<branch> -f pages="home acts"`.

## The freeze

The redesign is frozen when, on the same commit of `redesign`:

1. `e2e.yml` is green and `e2e/gaps.ts` is empty (no `test.fixme` left, `GAPS.md` says 0 open);
2. the pictures are recorded and a second run compares clean;
3. `web.yml` is green;
4. `lighthouse.yml` is within its budgets.

After it, a change that moves a picture needs a new recording, on purpose.

## Working on a page

1. Open `e2e/GAPS.md` and find your page. Each line is a test that exists and is switched off because the
   site does not do it yet.
2. Build the page. Keep the names in `e2e/TESTIDS.md`.
3. Delete the entries you closed from `e2e/gaps.ts`, run `pnpm --filter web e2e:gaps`, push.
4. A new page goes in `e2e/routes.ts`; smoke, a11y, responsive and pictures then cover it. A page with no
   entry fails `routes/complete`.
5. A new request from the browser goes in `e2e/widgets.ts`; it gets the whole row of faults.
6. What is particular to the page goes in the matching spec. A title starts with a unique id and a colon
   (`"data/act-count: …"`): `gaps.ts` names tests by it.

Test what a reader can notice: roles, words from the API, addresses. No class names, pixel positions or
snapshots of markup. If a test and a better design disagree about something a reader would not miss, change
the test and say why in the commit.

**`loading.tsx` and 404s.** A `loading.tsx` above a page that calls `notFound()` makes Next stream the
skeleton with status 200 before the page can say 404. Search engines then keep the dead address. The
`missing/…` tests catch it: put the `Suspense` inside the page, below the check that the thing exists.

## Running it

On a push to `redesign*`, `e2e.yml` builds the site once and runs four shards. On `redesign` it also takes
the pictures and lists the gaps that already pass. The run's summary has the counts and failures; the
artifact `e2e-report` is Playwright's report with a trace for each failure, `e2e-shots-*` the pictures.

Against a deployed site, reading only (tests that write, or need a feature that is off there, are skipped):

```sh
gh workflow run e2e.yml --ref redesign -f base_url=https://<staging host>   # docs/runbook-staging.md
```

GitHub offers `workflow_dispatch` only once the file is on the default branch. Until then, from a machine
that has Playwright's Chromium:

```sh
E2E_BASE_URL=https://<staging host> pnpm --filter web e2e --project=desktop --project=nojs
```

Production allows 120 list and 60 check requests a minute per address, so a remote run uses two workers.
A 429 there means two runs at once, not a bug.

## Pictures

Not compared until a baseline exists. At the freeze, dispatch `e2e.yml` with `baseline=record`, look through
the pictures, then publish them for later runs:

```sh
gh run download <run> -p 'e2e-baseline-*' -D parts && mkdir all && mv parts/*/*.png all/
tar -czf baseline.tar.gz -C all .
gh release create e2e-baseline baseline.tar.gz --prerelease --title "Pictures at the freeze" --notes "docs/TESTING.md"
```

Pictures are kept out of git: about 200 files that change together. They belong to one data export: after a
new export, record again. Pages longer than 6 000 px are cut there.
