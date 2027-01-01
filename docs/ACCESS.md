<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Access to the paid features

The Word add-in, the browser extension, the Google Docs add-on, API keys, `/mcp` and watchlists are for
accounts that were given access: by an invite code, by a maintainer, or by a subscription, which is
switched off ([`BILLING.md`](BILLING.md)). An account made with an e-mail has the applications by itself (the plan `free`). Reading the site and checking by hand on `/proveri` need no account.

One record on the account says it, in the private store ([`ACCOUNTS.md`](ACCOUNTS.md)):

```json
"access": { "on": true, "plan": "invite", "granted_at": "2026-12-29T20:00:00.000Z", "source": "c941b243" }
```

`entitlement(accountId)` in `apps/web/lib/entitlement.ts` is the only place that reads it. Whatever is
built next asks that function (or `entitlementOf(account)` when the account is already at hand).

## Giving and taking access

```sh
export ACCOUNTS_REPO=bobikenobi12/koigonapisa-accounts   # with ACCOUNTS_TOKEN, or the token of `gh auth`
node scripts/invite.mjs mint --label "Кантора Х" --count 3   # prints each code once
node scripts/invite.mjs list                                 # who used which
node scripts/invite.mjs revoke <id>                          # a code nobody used yet
node scripts/access.mjs grant U-0123456789 [--plan invite] [--per-minute 600] [--per-day 20000]
node scripts/access.mjs revoke U-0123456789 [--given]        # blocks; --given: takes only what was given
node scripts/access.mjs unblock U-0123456789                 # codes and a subscription give access again
node scripts/access.mjs list                                 # with today's requests and linked applications
```

A person signs in, opens `/dostup` and enters the code. A code is for one account and gives access
once, whatever came after: once it was taken away with `revoke --given`, use `grant` or a new code. `revoke` blocks the account, also one
without access: no code and no subscription gives it any until `grant` or `unblock`. The label is for the maintainer; no e-mail addresses.

Access that is taken away stops within five minutes on every server (an account is read again after one
minute, a key after five). The exception: while GitHub does not answer, an account read in the last hour
goes on.

## Plans

`apps/web/lib/plans.ts`: `invite` and `pro` (a subscription) are each 600 requests a minute and 20 000 a day, for the account as a whole,
over every endpoint and application, and 200 followed acts and provisions. `access.limits` on the account replaces them.

`free` is what an account made with an e-mail has from the start ([`ACCOUNTS.md`](ACCOUNTS.md) „Opening sign-up“): it links
Word, Outlook, Google Docs and the extension and checks with them, 60 requests a minute and 400 a day. Not
followed acts, `/mcp` or API keys: those answer 403 `no_access`. An invite code, `grant` or a subscription gives the rest. No page names a number.

- The minute is counted in each server's memory, so with four servers it can reach four times as much.
- The day is counted across servers in `usage/<day>.json` (UTC) in the private store. Each server adds its
  share every five minutes, so the budget can be passed by what the servers count in that time.

## Linking an application

An application cannot use the site's passkeys. It shows a code, the person confirms it on the site, and it
gets a token of its own.

| Request | Answer |
|---|---|
| `POST /api/v1/device/start` `{"client": "word" \| "extension" \| "gdocs" \| "outlook", "label"?: "…"}` | 200 `{device_code, user_code: "XXXX-XXXX", verification_uri, verification_uri_complete, interval: 5, expires_in: 600}` |
| `POST /api/v1/device/token` `{"device_code": "…"}` | 428 `{"status": "pending"}`; 410 `{"status": "expired"}`; 403 `{"error": "no_access"}`; 200 `{access_token, token_type: "Bearer", expires_in, plan}` |
| `GET /api/v1/me` with the token | 200 `{access: true, plan, limits: {per_minute, per_day}, account: {handle}}`; 401; 403 |
| `DELETE /api/v1/device/token` with the token | 204: the application signs itself out |

The person opens `verification_uri_complete` (`/svurzhi?code=…`), signs in on `/vlizane` and comes back, enters an invite code if the
account has no access, and presses „Свържете“. `/dostup?code=…` leads there too, and an application's code
typed on `/dostup` for the invite code is kept for that step. The profile lists the linked applications, each with
„Прекратете“.

A token lasts 90 days from the last day it was used. It works on all of `/api/v1/*` and `/mcp`; of the whole
files it opens only `/api/v1/index.json` (`apps/web/lib/bulk-access.ts`).

## What an application sends to `check-decree`

`reading` is a supported field, not only the site's own: the Word pane, the extension and the Docs add-on send
it, so its shape does not change without them. The application finds the citations on the device and sends
only them; the text around them stays there. (`text` is the other way: the server finds them.)

```json
{ "date": "2024-01-01",
  "reading": {
    "citations": [{ "raw": "чл. 45, ал. 2 от ЗЗД", "path": [{ "t": "art", "n": 45 }, { "t": "para", "n": 2 }], "actText": "ЗЗД" }],
    "dates": [{ "iso": "2023-03-01", "kind": "violation" }] } }
```

- `citations`, at most 1000: `raw` (up to 400 characters) and `path` (1 to 8 steps) are required. A step has a
  type `t` (`part`, `division`, `chapter`, `section`, `art`, `para`, `item`, `letter`, `sec`, `annex`, `row`,
  `col`), a number `n`, and may have `s` (a letter's number), `sup`, `zone`. A citation may have `act` (the
  act's id here), `actText` (as written), `role` (`violation`, `basis`), `start` and `end`.
- `dates`, at most 200: `iso` and `kind` (`violation`, `decree`, `other`); may be empty. `strong` is optional.
- `unread`, `missed` (how many places could not be read, without their words) and `truncated` are optional. `date` is the day to check on; without it the violation's, else today.

What makes a `reading` is `readDecree` and `strippedReading` in `apps/web/lib/legal/decree.ts`; what is
accepted, `parseReading` there.

## API keys

```sh
node scripts/api-key.mjs mint --label "firm or project" --account U-0123456789 [--per-minute 600] [--expires 2027-12-31]
node scripts/api-key.mjs list
node scripts/api-key.mjs usage [2026-12-29]     # requests of each key that day
node scripts/api-key.mjs revoke <id>
```

Sent as `Authorization: Bearer kn_…` or `X-Api-Key: kn_…`. A key works while its account has access. One
that was just made can be 401 for up to a minute: each server reads the list of keys that often. A key
without `--account` works by itself and has no daily budget: only for our own tests.

## Answers

| Status | `error` | When |
|---|---|---|
| 401 | `invalid_token` | A credential is needed, or the one sent is unknown, expired or revoked. A credential that is sent is always checked, also where none is needed |
| 403 | `no_access` | It is good, but its account has no access |
| 429 | a sentence | Past the budget; `Retry-After` |
| 503 | `unavailable` | The store does not answer; `Retry-After`. Not a reason to sign out |

401, 403 and 503 also have a `message` for people. All of them carry the CORS headers.

| | Without a credential | With one |
|---|---|---|
| `check`, `check-decree` | only the site's own `/proveri` | yes |
| `/mcp` | no | yes, not with the plan `free` |
| `/api/v1/me` | no | yes |
| whole files | 404 | keys: yes; applications: `index.json` |
| lists, search, one problem | yes, per address | yes |

`/proveri` asks `GET /api/proveri` for a pass that lasts two hours and sends it as `X-Page`; the browser adds
`Sec-Fetch-Site: same-origin`. Per address: 40 checks a minute and 400 a day, 10 decrees a minute and 50 a
day. `check-decree` with a whole `text` always needs a credential: the site's page sends only the citations
it found on the device.

## A subscription

It is kept apart from the record above ([`BILLING.md`](BILLING.md)), on the account's `billing`: while it is paid,
`entitlement` answers `pro`. `access.mjs revoke` holds against it too, and leaves the subscription to be ended in
Stripe; `revoke --given` takes only what a code or `grant` gave.

## What this does and does not stop

- **A program that imitates the page.** The pass and `Sec-Fetch-Site` stop other sites and careless scripts.
  A program that sets both headers gets the free checks. Then only the budget of its address holds, and
  someone with many addresses has many budgets. One decree may hold up to 1000 citations, so such a program
  gets more from `check-decree` than from `check`. The counters are in memory: a deploy empties them. The
  address is the one Azure's ingress saw; an `X-Forwarded-For` of the client's own changes nothing.
- **A stranger's code.** Someone could send a person a link to `/svurzhi` with the stranger's own code. If
  the person presses „Свържете“, the stranger's application works as theirs until it is ended in the
  profile. The page names the application and asks to compare the code; it shows nothing of the account to
  the application except its name.
- **A stolen token or key** works until it is ended. The store has only SHA-256 of tokens, keys and invite
  codes, so reading the store gives none of them.
- **Tokens are derived from `LAWYER_SECRET`.** Whoever has it and can write to the store can make tokens.
  Changing it ends every linked application and every session.
- **Asking for codes writes nothing**, so it cannot fill the store. Only a signed-in person's confirmation
  is written.
- **One account shared by many people** has one budget and at most 20 applications. Nothing else prevents it.

## Testing on staging

Staging has accounts of its own, in a folder inside the container: they are gone when it scales to zero or
is deployed. `POST /api/test/<op>` does there what a person does with a passkey. It answers 404 without the
secret, and always on a site whose passkeys are bound to `koigonapisa.bg` (`apps/web/lib/test-hook.ts`).

```sh
S=https://koigonapisa-staging.wittypebble-d3e177d8.germanywestcentral.azurecontainerapps.io
curl -sS -X POST "$S/api/test/approve" -H "Content-Type: application/json" \
  -H "X-Test-Secret: $(az containerapp secret show -g koigonapisa -n koigonapisa-staging --secret-name test-hook-secret --query value -o tsv)" \
  -d '{"user_code": "XXXX-XXXX", "account": "test-with-access"}'
```

`approve` confirms a code, `revoke` ends the account's links, `access` (`"access": true|false`) gives or takes
access, `invite` makes a code, `key` an API key, `letter` gives the last letter to `email`, `review` makes the stores' review account. `account` is `test-with-access` or `test-no-access`.
None of them signs a browser in: for a page such as `/sledeni`, register a passkey there and enter a code made by `invite`.
