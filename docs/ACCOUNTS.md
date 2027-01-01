# Accounts and roles

Everyone may have an account; only a verified lawyer may confirm or dispute a problem.

| Role | How | May |
|---|---|---|
| reader | no account | read everything |
| user | an e-mail and a password, or a passkey (`/vlizane`) | use the add-ins ([`ACCESS.md`](ACCESS.md)), take part in the forum when it is on |
| verified lawyer | an account a КЕП sign-in linked to a register number the register or a maintainer confirmed (docs/REVIEW-LAWYERS.md §3) | answer problems: their answers count toward „Потвърдено от юрист“ |
| maintainer | a lawyer pseudonym or account id in `MAINTAINERS` (forum moderation) | hide and delete forum posts |

- **Ways in.** An e-mail and a password (below), a passkey (WebAuthn, checked on our server, `lib/webauthn.ts`)
  or a КЕП. The lawyers' email route („Нямате КЕП?“, the email link, the sign-in link mailed after
  an approval) is gone: a lawyer becomes one only with a КЕП (card or signed file), and after a
  maintainer's approval signs in again with the same КЕП (`kepSignIn`: `returning`). Letters only
  tell: the team's notices, and a lawyer's own request if they gave an address (see „Mail“ below).
- **Counting is unchanged.** `collect-reviews` counts only registry entries `by: maintainer` or
  `by: kep`; a verdict counts only for a pseudonym in that registry. A user's account has no
  lawyer pseudonym, so nothing it does can reach `lawyer-verdicts.json`, and the server refuses
  to file an answer without a lawyer session (`submitVerdict`). AI review never counts.
- **A КЕП makes an account.** A КЕП sign-in that opens a lawyer session puts the lawyer link on the
  signed-in account, or on the account the same КЕП holder linked before, or on a new account. A
  lawyer can then add a passkey in the profile dialog and sign in without the card.

## Storage (no database)

A **private** GitHub repository holds JSON files, read and written through the contents API
(`lib/store.ts`): a write names the version it replaces, so two server instances can't overwrite
each other. Reads by path are direct (no search index).

| File | Holds |
|---|---|
| `accounts/U-xxxxxxxxxx.json` | the pseudonym, the date, passkeys' ids and public keys (SPKI) with their counters, and for a lawyer the lawyer pseudonym, route and КЕП holder key; for a subscription, the ids of its customer and subscription at Stripe, whether and until when it is paid ([`BILLING.md`](BILLING.md)); the ids of the invite codes it has used; for one that opens with an e-mail, the keyed hash of the address |
| `logins/<32 hex digits>.json` | named by the keyed hash of an address: which account it opens, and the password as scrypt leaves it |
| `holders/H-xxxxxxxxxxxxxxxx.json` | which account a КЕП holder key belongs to |
| `watches/U-xxxxxxxxxx.json` | the acts and provisions an account follows, and since which day of the data (below „Followed acts and provisions“) |
| `apikeys/keys.json` | the API keys given by hand: id, SHA-256, whom it is for, dates (below „API keys“) |
| `lawyers/live.json` | lawyers approved and answers given since the last daily collection, the numbers and states of requests, which letters were sent (docs/REVIEW-LAWYERS.md §4 „The live state“) |

No email (only its keyed hash), no name, no ЕГН. Public keys are not secret, but the files are personal data
(pseudonymous), so the repository is private. The profile dialog deletes an account, its holder entry and its list
(the public answers stay under the lawyer pseudonym).

## Sessions and checks

- Cookie `kn_session`: sealed (AES-256-GCM, `LAWYER_SECRET`, purpose `account-v1`), 180 days,
  HttpOnly, Secure, SameSite=Lax. It holds the account id and, for a lawyer, the lawyer pseudonym
  and route. Older `kn_lawyer` cookies no longer open.
- Passkey ceremonies: the challenge (32 random bytes) is sealed in a 5-minute cookie bound to the
  ceremony kind, deleted when used, and refused a second time on the instance. The route
  (`/api/account/passkey`) takes only same-origin JSON (Origin must be the site's), 16 KB, 30 per
  10 minutes per address. Checked: ceremony type, challenge, origin, no cross-origin frame, RP ID
  hash, user presence, the signature with the stored key, and a growing counter when the
  authenticator keeps one. Registration asks for no attestation.
- **Revocation and stale sessions.** A lawyer whose registry entry is labelled `revoked` loses the
  powers on every session at the next deploy (the registry is part of the build). Before an answer
  is filed the server also re-reads the account: it must still carry the link, and the session must
  be of the account's current generation, which goes up when a passkey is removed or the lawyer
  link changes (so a session from a removed passkey can no longer answer). A КЕП joins the
  signed-in account only when the answer form named that account; the returning „Вход с КЕП“ never
  joins one.
- **The last passkey** can't be removed (409 `last-passkey`) from an account without a password: there is no recovery. A
  lawyer whose КЕП has a personal number may, after confirming (`confirm-last`): the КЕП finds the
  account. Decided inside the store's compare-and-swap, so two tabs can't leave an account with none.
- **Unknown is not signed out.** When the store does not answer, `GET /api/account` is 503 and the
  dialog says it could not check; it offers neither a sign-in nor a new profile
  (`lib/account-client.ts`). „Изтрит“ is said only when the account is gone.
- **RP ID** is the site's host: `koigonapisa.bg` since 25.12.2026 (the site moved from
  zakon.alethialabs.io, which now redirects). Passkeys made on the old host no longer work there;
  their owners add a new one. A lawyer can always sign in with the КЕП.

## E-mail and password

`/vlizane`, `POST /api/account/email`, `apps/web/lib/email-login.ts`, `lib/password.ts`. КЕП sign-in and the
lawyers' answers have no part in it.

- **The address is not kept.** The store is a git repository: what is written there stays in its history after an
  account is deleted. So only a keyed hash is written, and a letter goes to what the person has just typed. We
  cannot write to users or list them, and a forgotten address cannot be looked up.
- **The password** is put through HMAC with a key of the server, then scrypt (N = 32768, r = 8, p = 3, 32 MB; Node's own, no
  dependency). Twelve characters at least, five of them different, not the address; nobody outside is asked. At
  most two are worked on at once and thirty wait; more get 429.
- **Three keys**, one for addresses, one for passwords, one for codes, derived from `LAWYER_SECRET` with HKDF and a label each: none
  leads to another or to the secret. **`LAWYER_SECRET` cannot be changed**: every address and password here depends on
  it, and after a change nobody with an e-mail could sign in or get a new password.
- **The code** (eight letters and digits of `ALPHABET` in `lib/codes.ts`, so 32⁸ of them; fifteen minutes) is stored nowhere. Its keyed hash waits in a sealed cookie of the browser that asked, bound
  to the address and to what it is for. It works once on every server: a sign-up's dies because the address
  then has an account, a reset's because it names the password it replaces. Five wrong tries end it: the cookie
  carries the count, and each server remembers it. Whoever keeps the first cookie and sends it again to another server
  gets five more there: of 32⁸ codes that is nothing.
- **Who has an account is not told.** The answers, the cookie's length and the work done are the same; the letter goes
  after the answer. An address that has one gets a letter that says so, one that has none gets nothing when a new password is asked for.
- **Counted**, in each server's memory: 40 requests in 10 minutes and 20 letters an hour from one network address; for one
  e-mail 10 passwords in 15 minutes, 5 letters an hour and 10 a day, 20 codes an hour; in all 200 letters really sent an hour, and 200
  addresses looked up in 15 minutes, known or not. The last one is for GitHub: an unknown address is one of the 5000 requests an hour the whole store
  has, and when it is used up nobody gets in for the rest of the 15 minutes except with a passkey. Somebody who knows
  an address can keep its holder from the password for a while; a passkey still opens the account.
- **A mailbox is no proof of a lawyer.** A session opened with a password, a code or Google never carries the lawyer
  link, also when the account has one: it cannot answer a problem, and its forum posts have no lawyer's mark. The КЕП gives the link, and a passkey added in a session
  that has it. A passkey added in a session opened by e-mail is marked `mail` and opens one like it, whenever the КЕП came; after the КЕП the same device can be added again.
- **A new password ends every session**, and a session that was ended (also by a removed passkey) is signed out everywhere: before, it could still add a passkey. Linked applications and passkeys stay: each is ended by itself in the profile.
- **Not there:** changing the address of an account, adding an e-mail to an account made with a passkey, a letter that a password was changed.

### Sign-in with Google

`POST /api/account/google` gives the address at Google, `/api/account/google/callback` is where the browser comes back; `apps/web/lib/google-signin.ts`.
OpenID Connect, authorization code with PKCE, scopes `openid email`, no library.

- **Settings:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Without either there is no button, and the route answers 404.
  Redirect address of the client: `<WEBAUTHN_ORIGIN>/api/account/google/callback`, one for the site and one for staging.
- **Checked:** state, nonce and the PKCE verifier (sealed in a cookie for ten minutes, used once); of the id_token the signature against Google's keys
  (RS256 only), issuer, audience, time, nonce, `email_verified`.
- **Kept:** the keyed hash of the address, as for a password, and a keyed hash of Google's number of the person. No token, no address.
- **One person, one account:** the address leads to the same `logins/<hash>.json`. Google opens an account made with a password only
  when Google itself gives the address out (`@gmail.com`, or `hd` in the token). Of any other address Google knows only that somebody
  once held it, so the password is asked for. An account whose address now belongs to another person at Google stays shut, and a new password
  by letter undoes the tie with Google; the next sign-in makes it again where the address is Google's own.
- **A new account** is made only when sign-up is open or the address is let in, as with a letter.
- **Not there:** tying Google to an account made with a passkey, untying it in the profile. The stores' review account does not open with Google.

### Opening sign-up

`SIGNUP_OPEN=<day>` on the container app opens it from that day for everyone; `/usloviya` and `/poveritelnost` then say what
changes, with that day as their date. Without it nobody can make an account with an e-mail, and the page offers a passkey as before.
Before that day `SIGNUP_ALLOW=<hash>,<hash>` lets single addresses in, on `/vlizane?vid=nov`; any other address gets the same answer there, and no letter. The hash of an
address (read without showing it):

```sh
read -rs EMAIL && export EMAIL
LAWYER_SECRET="$(az containerapp secret show -g koigonapisa -n koigonapisa --secret-name lawyer-secret --query value -o tsv)" \
  node scripts/email-account.mjs hash
```

To close it again remove `SIGNUP_OPEN`: whoever has an account goes on signing in. What a new account may do is the plan `free` in
`apps/web/lib/plans.ts` ([`ACCESS.md`](ACCESS.md)); the numbers are only there.

### The stores' review account

Reviewers of the add-ins sign in with an e-mail and a password, without a letter. The account has the plan `invite`, works also while sign-up is
closed, and cannot be deleted from the site. Once more with the same address: a new password, and every session, passkey and linked application ends. No
passkey can be added to it, and no КЕП joins it.

```sh
read -rs EMAIL && read -rs REVIEW_PASSWORD && export EMAIL REVIEW_PASSWORD
# staging
TEST_HOOK_SECRET="$(az containerapp secret show -g koigonapisa -n koigonapisa-staging --secret-name test-hook-secret --query value -o tsv)" \
  node scripts/email-account.mjs review --site https://koigonapisa-staging.wittypebble-d3e177d8.germanywestcentral.azurecontainerapps.io
# production
ACCOUNTS_REPO=bobikenobi12/koigonapisa-accounts \
LAWYER_SECRET="$(az containerapp secret show -g koigonapisa -n koigonapisa --secret-name lawyer-secret --query value -o tsv)" \
  node scripts/email-account.mjs review
```

## Owner setup

1. Create a private repository, e.g. `bobikenobi12/koigonapisa-accounts` (empty, private).
2. Create a fine-grained token limited to that repository, permission **Contents: read and write**
   only, expiry as long as the org allows; note to renew it.
3. On the container app:
   ```
   az containerapp secret set -g koigonapisa -n koigonapisa --secrets accounts-token=<token>
   az containerapp update -g koigonapisa -n koigonapisa \
     --set-env-vars ACCOUNTS_REPO=bobikenobi12/koigonapisa-accounts ACCOUNTS_TOKEN=secretref:accounts-token
   ```
Until 3 is done the profile dialog says profiles are not on yet, and a КЕП sign-in still opens a lawyer
session (with no account), as before.

## Access, API keys and linked applications

In [`ACCESS.md`](ACCESS.md). `RATE_LIMIT_KEY=<per minute>` changes the budget of a key without an account;
`RATE_LIMIT_ACT_FILE=20/500` that of an endpoint (per minute / per day; `apps/web/lib/rate-limit.ts` has the
names). The table on `/danni` is written at build time, so change the code when a new budget is to stay.

## Followed acts and provisions

`/sledeni` shows what an account follows and what each issue of ДВ changed in it over the last year. „Следете“
stands on the pages of acts and provisions only for an account with access ([`ACCESS.md`](ACCESS.md));
others see nothing of it, and `/sledeni` sends them to `/dostup`.

- **Kept**: `{ v: 1, id, items: [{ act, slug, since }] }`; `slug: ""` is the whole act. At most 200 places,
  or what the plan says. The list shows what a lawyer works on: it is in no log and no commit message.
- **Computed when the page is opened** by `newsFor` (`apps/web/lib/legal/watch.ts`), from the ДВ issue every
  version names, never by comparing two exports: a correction of our own reading is no news. It reads the small
  `changes/<act>.json` of the followed acts (docs/RENDERING.md „Memory“) and the problems already in memory.
- **A renumbered provision is followed to its new number**: `since` tells which numbering the slug is of.
- **Solved** is said only of a citation the issue took out of a text while the provision it led to was already
  repealed or voided. A repealed provision that was written anew, or a wrong number put right, shows as a change.
- **No letters.** A job that sends them would call `newsFor` for the issues after the last one sent and keep that
  issue and a confirmed address in the same file, beside `items`.

## Mail

Set up on 25.12.2026, when the site moved to koigonapisa.bg.

- **Receiving.** Cloudflare Email Routing forwards `inquiry@`, `privacy@`, `security@`, `abuse@`,
  `postmaster@` and `noreply@koigonapisa.bg` to the maintainer's inbox. Nothing is stored at
  Cloudflare. The site and the repository name two of them: `inquiry@` (general and personal data: /za-proekta,
  /poveritelnost, /za-yuristi, README, llms.txt, the OpenAPI contact, the outreach templates) and `security@` (SECURITY.md and `/.well-known/security.txt`,
  served by `app/.well-known/security.txt/route.ts`, Expires a year after each deploy).
- **Sending.** Amazon SES in eu-central-1 (Frankfurt), production access granted, domain identity
  `koigonapisa.bg` with Easy DKIM, custom MAIL FROM `mail.koigonapisa.bg`, SPF and DMARC
  `p=reject`. The container app's `LAWYER_MAIL_FROM` is `koigonapisa.bg <noreply@koigonapisa.bg>`.
  SES's account-level suppression list keeps bounce and complaint addresses.
  DMARC is strict and the MAIL FROM is a subdomain, so a letter passes by DKIM alone. The server's log
  has `mail-sent` with SES's id for each letter of the lawyer channel (never the address), or `mail-failed`: the id is the start of the letter's Message-ID.
- **What is sent.** Only transactional mail. To whoever makes a profile with an e-mail or replaces a password: the code (above „E-mail and password“). To the team (`REVIEW_NOTIFY_TO`): a lawyer's details
  when a maintainer must check them (with the approval link), and forum reports. To a lawyer who typed an address in the КЕП form: that their request
  is received, and that it was approved or not (docs/REVIEW-LAWYERS.md §3 „Letters“); and the day's
  list of answers, only when they ask for it. Nothing else goes to visitors, and there is no
  newsletter. The three kinds to lawyers reply to `inquiry@koigonapisa.bg`.
