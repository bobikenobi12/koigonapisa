# Lawyers verify findings

The kernel proves that a finding follows from the facts we read. Only a lawyer can say whether
we read them right. This is how a practising lawyer checks one finding on the site, how we know
who they are, and when a finding becomes **„Потвърдено от юрист“**.

Issues: #61 (onboarding and adjudication), #62 (κ and precision), #53 (lawyer pilot), #66 (the
top-10 report needs two lawyer confirmations per item).

## 1. What the lawyer does

1. On any finding page, **„Проверете проблема като юрист“** opens `/za-yuristi/proverka/<finding id>`.
   `/za-yuristi` leads to the same pages: the lawyer may choose an act (`?akt=zdvp`) or an area of law
   (`?oblast=trud`, `lib/practice-areas.ts`); the choice stays in the URL from problem to problem.
2. The page is one claim and one question. The h1 is the finding in plain Bulgarian; under it, side by
   side, the citing words with the citation marked, and what stands where they point: its state, since
   when, the ДВ issue, its text (and, after a renumbering, where the old text went). Folded below: the
   whole citing text **as it stood on that day**, the cited provision's history with its ДВ issues,
   the machine check and the sources.
3. **„Работи ли препратката?“** has three answers. Each button is a whole statement about the
   reference, so it says what is asserted even when read alone; they are the three stored verdicts
   they always were:

   | button | stored verdict |
   |---|---|
   | „Препратката не работи“ | `confirm` |
   | „Препратката работи“ | `dispute` |
   | „Не мога да преценя“ | `unclear` |

   For a signed-in lawyer the first and the third are the whole answer: **one tap** (or the key 1 or 3)
   and the next problem opens. „Препратката работи“ asks one more thing, „Къде е грешката ни?“. The reason is
   kept in the fields the record already has (`REASON_STORED` in `lib/lawyer.ts`):

   | reason | `classification` | put before the note |
   |---|---|---|
   | Разчели сме текста погрешно | `reading-error` | |
   | Разпоредбата е в сила | `other` | „Разпоредбата е в сила.“ |
   | Препраща към друг акт | `reading-error` | „Препратката е към друг акт.“ |
   | Препратката е умишлена | `deliberate` | |
   | Друга разпоредба определя как се чете | `redirect-clause` | |
   | Друго (the note is required) | `other` | |

   The other readings (`obsolete-harmless`, `implicit-amendment`, `drafting-error`) are no longer asked
   for: they changed no outcome. They stay valid in older records. A public note is optional, folded.
   A lawyer with a conflict of interest (drafted the provision, litigates under it now, or advises
   the body that proposed it) ticks the box, folded too; the answer is kept and never counted. The rule
   needs only a conflict to be declared, so the page says once per browser session that an answer
   states there is none, and does not ask again.

   **The outbox** (`lib/lawyer-outbox.ts`). The answer is held 6 seconds with „Отменете“ (or Ctrl+Z),
   then sent to `POST /api/lawyer/answer`; the next answer sends the one before it sooner. It is in the
   browser's localStorage until the server confirms it: a lost connection, a closed tab or an ended
   session delays it and does not lose it. It carries the lawyer's pseudonym and is refused under
   any other (`other-lawyer`). Problems already answered on their present reading are skipped and
   counted („3 от 12 в ЗДвП“); the list marks them, and the answer can be changed.
4. **First time only:** name, register, register number, consent to the privacy note, and, if
   they like, „Съгласявам се името ми да се публикува“. Then one of two proofs:
   - **КЕП (default).** The site shows a short statement with a fresh code (as PDF and as text).
     The lawyer signs it with their qualified electronic signature (the one they use for ЕПЕП:
     token, card or the Evrotrust / B-Trust app) and uploads the signed file. The site checks it
     (§3). If the register lists exactly that full name under the number, they are signed in
     for 180 days at once and the waiting answer is filed. Otherwise nothing is filed and no
     session opens: a maintainer checks (§3), and the answer waits in the approval link. An
     email address is optional for advocates and notaries, required for the others.
   - **КЕП on a card or USB token, no file.** „Карта или USB токен“: the browser goes to
     `kep.<site>`, asks for the certificate and the PIN, and comes back signed in, with the same
     checks and the same register step as a signed file (docs/research-lawyer-auth.md §5). A
     returning lawyer uses „Вход с КЕП“ on /za-yuristi. Shown only when the gateway is set up
     (docs/runbook-kep-gateway.md).
   There is no email route (docs/ACCOUNTS.md): a lawyer is verified only with a КЕП.
5. From then on an answer is one tap: it is filed at once. The КЕП sign-in also makes (or
   joins) an account, to which the lawyer can add a passkey (docs/ACCOUNTS.md).

## 2. When a finding is „Потвърдено от юрист“

Counted: verdicts of **verified** lawyers (§3), without a declared conflict, given on the reading
the export still has (§4). Each lawyer's **latest** verdict counts once; „не мога да преценя“
counts for neither side.

- **No dispute:** two confirmations → **confirmed**. Fewer → open.
- **A dispute** (a „Препратката работи“ while someone said „Препратката не работи“): the finding is **contested** and goes to
  a **third lawyer**, as in review/README.md §5. The site shows the next lawyer who has not
  answered that finding both sides, with their notes, and marks their answer as an
  adjudication. It decides:
  - the third lawyer says „Препратката не работи“ → confirmed (there are two confirmations now);
  - says „Препратката работи“ → **disputed**: the dispute is upheld. A maintainer handles it as a
    correction (entry in /metodologia#popravki, fix, regression test; METHODOLOGY §7).
  - A dispute filed after an adjudication reopens it: it waits for another third lawyer.
- Two disputes and no confirmation → disputed.
- An adjudication counts only from a lawyer whose first answer on the finding it is, and only from a
  page that showed both sides (the form's `seen`): a dispute that began while the page was open is
  not settled by someone who has not read it.
- The queue: curated acts strictly before automatic ones; within each, disputes waiting for a third
  lawyer, then findings one confirmation short, then oldest, then most cited. Each item says which
  it is („акт с проверена история“ or „автоматично“).

A **confirmed** finding becomes „Потвърдено от юрист“ (`tier: proven`) in the next export when the
kernel checks it (every finding of a kind the kernel models), it is not a member inside a range
(those are signals by design) and it rests on no AI-applied step (docs/AI-STEPS.md). Every
finding with a counted verdict gets `lawyers` in the export: status, counts, the pseudonymous
ids, and the names of the confirming lawyers who opted in. AI review never makes a finding
„Потвърдено от юрист“.

The rule is `pipeline/src/murtvi/lawyers.py` (`decide`), applied by
`pipeline/src/murtvi/export/lawyerreview.py`; the site uses a line-for-line port
(`apps/web/lib/lawyer.ts`) for the queue and the third-lawyer view. Both are tested on the same
cases (`pipeline/tests/fixtures/lawyers/cases.json`).

## 3. Who counts as a lawyer

A lawyer gives a register and the number it lists them under:

| route | register | check with a КЕП | (email route: removed) |
|---|---|---|---|
| `advocate` | Единен регистър на адвокатите, Висш адвокатски съвет (bar-register.bg) | site, at sign-in | maintainer |
| `magistrate` | Висш съдебен съвет | maintainer | maintainer |
| `notary` | Нотариална камара (notary-chamber.bg) | site, at sign-in | maintainer |
| `academic` | Регистър на академичния състав, НАЦИД | maintainer | maintainer |

- **КЕП check** (`apps/web/lib/lawyer-kep.ts`, in memory, nothing logged or kept). The upload is
  accepted only if all of this holds, else it is refused with the reason:
  1. at most 5 MB; a CMS signature (.p7s: attached or detached; DER, PEM or base64) over the
     statement, or a PDF with exactly one signature (PAdES) whose byte range covers the whole
     file (nothing after it);
  2. the signed content is **exactly** the statement for this sign-in: its code, name, register,
     number and expiry come from a token sealed with `LAWYER_SECRET` (30 minutes), and the code
     is bound to the browser that asked for it (a sealed cookie). For a PDF: either our exact PDF
     with only a signature appended (no page, content, font or object of ours touched:
     `signatureOnlyUpdate`), or, when the signing tool re-saved the file (rewritten, object
     streams, recompressed), a document whose pages show the statement's lines, code included,
     read by PDF.js with scripts and fonts off and a 10 s limit (`pdfShowsStatement`);
  3. the CMS signature verifies, signed attributes and message digest included;
  4. the signer's certificate chains, signature by signature (intermediates only from the
     file), to a CA that the **Bulgarian Trusted List** lists as a granted „CA/QC“ service for
     e-signatures. The list is `apps/web/data/kep-trusted-list.json`, written weekly by
     `.github/workflows/trusted-list.yml` (`scripts/update-trusted-list.py`): it checks the EU
     LOTL's XML signature against the Commission certificates pinned in
     `scripts/data/lotl-signers.pem`, then the Bulgarian list's signature against the
     certificates the LOTL names for it;
  5. every certificate in the chain is valid now, the signer's also at the claimed signing time,
     and that time falls inside the sign-in's window;
  6. the signer's key usage allows signatures (digitalSignature or nonRepudiation), and it is
     not a CA;
  7. the certificate is qualified for e-signatures: QC statements QcCompliance and QcType esign
     (a qualified seal is refused);
  8. it is not revoked: the CA's OCSP responder says „good“, in an answer signed by the CA or its
     delegated responder, about this certificate, and fresh. No answer refuses the sign-in.
     This is the only request the check makes, and only after 1–7 hold: to the http(s) URL in
     the validated certificate, on a default port, never to a private, loopback, link-local or
     IPv4-carrying IPv6 address (mapped, compatible, 6to4, NAT64, Teredo; `lib/safe-fetch.ts`),
     sent to the very address checked (no second DNS answer), no redirects, 10 s, at most 64 KB.
     An answer signed by the CA itself with no certificate attached is checked with the CA's key.

  **Replays.** A code is refused a second time on the same server instance, unless the same
  browser (the sealed cookie bound to the code) sends a file that proves the same person again:
  then the first reply was lost on the way, and the sign-in finishes. Across instances no
  shared store is needed: a replay needs the same browser's sealed cookie (deleted on success)
  within the same 30 minutes, and it is idempotent: the same certificate and number give the
  same pseudonym and session, a second registry issue changes nothing (the first check stands)
  and a second verdict issue is the same lawyer's latest answer, counted once.

  **One КЕП is enough** (`lib/kep-grant.ts`). An accepted КЕП is remembered for this browser for 30
  minutes, in a sealed HttpOnly cookie (`kn_kep_ok`): the name in it, the holder key, the provider;
  never the ЕГН, the file or the certificate. It opens nothing by itself: every use goes through
  the same name check and register step (`finishKep`). So a mistyped name is corrected, a newcomer
  who tapped „Вход с КЕП“ gives register and number (`registerLawyer`, on `/za-yuristi/vhod`), and a
  failure of GitHub or the account store is retried, all without signing again. It is dropped when
  the sign-in or the notice to the team is done, on sign-out, and by „Използвайте друг КЕП“. The
  registry record is filed before the session opens, so no session exists whose answers would
  never count. A request sent to the team leaves another sealed cookie for 24 hours (`kn_kep_asked`),
  with its number only, so that `/za-yuristi/vhod` loaded again says it waits; it goes with a new КЕП,
  a sign-in and a sign-out.

  **Nothing typed is lost** (`lib/lawyer-draft.ts`). The answer stays in the browser's
  localStorage, per problem, up to 7 days; the identity fields and the statement being signed in
  sessionStorage, until the tab closes. Both go when the server confirms. Each sending carries an
  id (`attempt`), so a retry after a lost reply does not file the answer twice (`lib/once.ts`, per
  instance).

  The file goes to its own route, `POST /api/lawyer/kep` (same origin only; the body is read with
  a 5 MB + 64 KB cap before parsing), so server actions keep Next's 1 MB limit. Rate limits for
  the КЕП sign-in count by the address the Azure ingress appended to
  X-Forwarded-For (the last entry), which a client can't forge.

  From the certificate the site reads only the holder's name, the fuller of CN and givenName +
  surname; never the serialNumber, which carries the ЕГН (`PNOBG-…`). A certificate that names a
  pseudonym (2.5.4.65) is refused. The name typed in the form must be the КЕП's (Cyrillic and
  Latin are compared by the official transliteration, `lib/lawyer-names.ts`). A re-saved PDF's
  text is read only now, after signature, chain, qualification and key usage have passed, by
  PDF.js in a worker thread (128 MB heap, terminated after 10 s).

  **Who may then act under the number** (`kepSignIn` in `lib/lawyer.ts`). The pseudonym is the
  register number's, so a session under it is opened only when:
  - the number is already verified for this very person: the registry keeps `holder`, a keyed
    HMAC (its own key derived from `LAWYER_SECRET`, `personKey`) of the certificate's personal
    number (subject serialNumber, `PNOBG-…`) and the holder's name. It is computed in memory
    during the check; the ЕГН itself is never logged, stored or returned, and nobody can test a
    guessed ЕГН against the hash without the secret. A namesake has another number, so another
    key; a certificate without a serialNumber is never „the same person“. Or
  - **one register lookup** (`lib/lawyer-register.ts`; two hosts fixed in the code, redirects
    may not leave them, pages over 2 MB are not read) lists exactly this full name, all three
    names in order, under the number, as a practising advocate (bar-register.bg, by „личен
    номер“) or a notary (notary-chamber.bg, by number). Two of three names never pass: a
    namesake could share them. The site files a public `lawyer-registry` issue with `by: kep`,
    the pseudonym, the route, `holder`, and the name only if opted in.

  Anything else (a mismatch, a register that does not answer, a number verified for someone
  else, magistrates and academics) opens **no session** and files **nothing**: the team gets the
  maintainer check below, with the КЕП's name and the register's answer, and the answer waits
  sealed in the approval link.

- **Maintainer check** (every КЕП sign-in the register did not confirm):
  the team gets a private email with the details and an approval link; a number already
  verified for someone else is flagged in the subject and the text. The maintainer looks the
  person up in the public register and confirms with the lawyer through the contact details the
  register lists, then opens the link and presses „Да, одобрете“. The site files the public
  `lawyer-registry` issue (`by: maintainer`, the pseudonym, the route, `holder` for a КЕП, the
  name if opted in), puts the lawyer **in force at once** (§4 „The live state“) and files the answer that
  waited. The lawyer signs in once more with the same КЕП, which the holder key now recognises. Or the
  maintainer presses „Не, откажете“ with a reason: nothing becomes public, the lawyer reads the reason
  in a letter (if they gave an address) and at their next КЕП, and may ask again. An approval of a
  number verified for someone else moves it to the new holder: the later maintainer record's `holder`
  wins, in the site and in `collect-reviews`.
- **Letters** (`lib/lawyer-mails.ts`, sent by `lib/lawyer-mailer.ts`): plain text and the same words in
  HTML, one link each, each sent once for its key however often the request is repeated:

  | to | when | subject |
  |---|---|---|
  | the team | a КЕП the register did not confirm | „Юрист с КЕП за проверка: L-… (KN-…)“ |
  | the lawyer | right after that | „Получихме заявката ви (KN-…)“ |
  | the lawyer | approved | „Вписването ви е потвърдено“ |
  | the lawyer | not approved | „Не успяхме да потвърдим вписването ви (KN-…)“ |
  | the lawyer | they ask for the day's list of answers | „Отговорите ви от <дата> г.“ |

  Only to an address typed in this flow. It is in the team's letter and, sealed, in its approval link;
  the site's store never has it. The page says „Изпратихме ви имейл“ only when SES took it: until
  then the letter is only claimed (`sending` in the live state), and a claim older than 30 seconds, of a
  server that stopped half-way, is sent again. If the
  team's letter can't be sent, nothing was asked and the lawyer is told so; if only the lawyer's
  can't, the request stands and the page says to keep the number.
- **No CI check counts.** `by: register` (a typed name and number that CI found in the register)
  proves nobody's identity: the site no longer files it, and `collect-reviews` counts only
  `by: maintainer` and `by: kep`. A verdict counts only for an id in that registry.
- **Revoking:** add the label `revoked` to any of the lawyer's `lawyer-registry` issues. Their
  verdicts stop counting at the next collection.

A lawyer is never signed in under a register number before that number is verified for them;
an answer given before that is filed only on approval.

## 4. Storage

**The live state** (`lib/lawyer-live.ts`, rules in `lib/lawyer-overlay.ts`). The public issue is always
filed first and stays the record; the daily collection still writes `data/reviews/*.json`, and only
the export changes a tier. What happened since the last collection is also written to one file in the
private store of the accounts (`lawyers/live.json`): checked lawyers, answers, the requests' numbers
and states, and which letters were sent. The site lays it over the collected files, so an approval or
an answer counts at once in sign-in, the queue, disputes and „остава още едно потвърждение“. The
collected files win, a revocation above all; an entry is dropped once collected, and stops counting
after 7 days if the collection never confirms it (an issue closed as not planned). Requests and
letter keys go after 60 days. No name (unless opted in to be public), number or address is in it.
Another server instance sees a change within 10 seconds. Without a store (`ACCOUNTS_REPO`) approvals
and answers take effect after the daily collection, as before, and the pages say so.

There is no database. Everything public goes through GitHub issues filed by the site's own
token (`GITHUB_REVIEW_TOKEN`, as the open review form does), and the daily
`collect-reviews` job turns them into files in git:

| What | Where | Public? |
|---|---|---|
| Verdict: finding, answer, legal reading, note, pseudonym, fingerprint | issue labelled `lawyer-verdict` → `data/reviews/lawyer-verdicts.json` | yes, CC0 |
| Verified lawyer: pseudonym, route, date, how checked, name if opted in | issue labelled `lawyer-registry` → `data/reviews/lawyers.json` | yes, CC0 |
| κ, per-kind precision (Wilson 95%), statuses, legal readings | `review/rounds/lawyers/score.json` (`murtvi review lawyers`) | yes, CC0 |
| Name, register, number, email, the opt-in | the team's mailbox only (`REVIEW_NOTIFY_TO`), and only when a maintainer must check | no |
| What happened since the last collection (above) | `lawyers/live.json` in the private accounts repository | no |
| The signed file, the certificate, the ЕГН in it | nowhere: read in memory during the check | no |
| Session | a sealed cookie holding the pseudonym, 180 days | no |

- `collect-reviews` counts only issues whose author is the site's login (repository variable
  `REVIEW_BOT_LOGIN`); anyone else's issue with the same marker is ignored.
- **Pseudonym:** `L-` and ten hex digits of an HMAC (key: `LAWYER_SECRET`) of the route and the
  register number. One lawyer gets one id on every device, so two confirmations can't come from
  one person; nobody can work back from the id to the number. Never rotate the secret: every id
  would change.
- **Fingerprint:** each verdict carries the hash the AI review uses (the citing text on the day,
  the target's versions, kind and target). When the export's reading changes, the verdict stops
  counting and the finding comes back to the queue.
- **Sessions** are account sessions (`kn_session`, purpose `account-v1`, docs/ACCOUNTS.md); before that, sessions sealed `session-v2` (and those opened by the email link before
  this rule (when it signed in before any check) no longer open.
- **Tokens:** the approval link, the КЕП statement's token, its browser binding
  and the session cookie are AES-256-GCM sealed with `LAWYER_SECRET`, each with its purpose and
  expiry, so the personal data in them is unreadable in logs and can't be forged.

## 5. Owner setup

Nothing new on Azure beyond settings on the existing container app. Three things to add:

1. **`LAWYER_SECRET`**: a random value of at least 32 characters, as a secret on the container
   app. Generate it once and never change it (§4):
   ```
   az containerapp secret set -g koigonapisa -n koigonapisa --secrets lawyer-secret="$(openssl rand -hex 32)"
   az containerapp update -g koigonapisa -n koigonapisa --set-env-vars LAWYER_SECRET=secretref:lawyer-secret
   ```
2. **Email** (to the team, and to a lawyer who gave an address) through Amazon SES (the SDK the review form already uses): verify the sending
   domain or address in SES (eu-central-1), create an IAM user limited to `ses:SendEmail`, and
   set on the container app:
   `SES_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (as secrets), `LAWYER_MAIL_FROM`
   (`koigonapisa.bg <noreply@koigonapisa.bg>` since 25.12.2026), `REVIEW_NOTIFY_TO` (the team
   mailbox that receives the private details and the approval links). Replies to the lawyers' letters
   go to `inquiry@koigonapisa.bg`. The full mail setup (SES production access, DKIM, DMARC, the forwarded addresses) is
   in docs/ACCOUNTS.md „Mail“.
3. **Repository variable `REVIEW_BOT_LOGIN`**: the GitHub login that owns
   `GITHUB_REVIEW_TOKEN` (today `bobikenobi12`, which is the
   default). The token needs Issues: read and write on this repository, as now.

Until 1 is set (and the GitHub token), the form says „Проверката от юристи не работи в момента“
and sends nothing. Without 2 the КЕП sign-in works only for those the register confirms at once: anyone
else is told that nothing was sent and keeps the answer (`no-team`), magistrates and academics before
they sign. The server says what is missing when it starts (`config-warning` in the log,
`lib/lawyer-config.ts`).
The trusted list refreshes itself (`trusted-list` workflow, Mondays). When the Commission rotates
its LOTL keys, the job follows the pivot LOTLs the LOTL lists, each verified with keys already
trusted (an offline self-test of this runs on every change to the script). If the refresh fails
anyway, the job opens an issue and the site keeps the last good list; once that list is past its
own next-update date, the server logs a warning on each start's first КЕП sign-in. Update
`scripts/data/lotl-signers.pem` from the Official Journal only if the pivots can't be followed.

### How lawyers sign (shown on /za-yuristi, „Как да подпишете“)

- USB token or card: sign the PDF in Adobe Acrobat Reader or Foxit, or sign the text file with the
  provider's tool (e.g. B-Trust BISS), which writes a .p7s; upload that.
- Cloud КЕП (Evrotrust, B-Trust Mobile): sign the PDF in the app, upload the signed PDF.
- Fallback for any tool the check refuses: sign the .txt and upload the .p7s.

These routes follow the formats the check accepts; they were tested with generated test
certificates and PDFs re-saved like a signing tool would (`tests/fixtures/kep/make.py`), not yet
with each vendor's tool and a real КЕП. The register parsers are tested on the markup the two
registers served for one real search each (`tests/fixtures/registers`, people replaced).
`LAWYER_DRY_RUN=<dir>` (preview and local only, never production) writes mails and issues as
files instead of sending them; the preview workflow takes the first answer up to the КЕП step that way.

## 6. Privacy note (shown on /za-yuristi)

Minimum data: name, register, number, and an email if given. They reach the team by email (only
when a maintainer must check) and are never published. The number is checked in the public
register, by hand or by one automatic search for that lawyer. With a КЕП, the signature is
checked and only the name is taken from it; the signed file, the certificate and the ЕГН in it
are not kept. To recognise the same person next time we keep only a keyed hash of the personal
number in the certificate (and the name), never the number itself. Public: the answer, the note and the pseudonym; the name only with consent. The
CC0 data has no personal data. The cookie holds only the sealed pseudonym. We write to a
lawyer only if they give an address: that we got the request, and what we decided; the list of the
day's answers only when asked. The address is not in the site's store. For 60 days we keep the
request's number, pseudonym, register, КЕП hash and decision. Deletion: from the profile; the answers stay under the pseudonym. Controller: Borislav Borisov
personally (privacy@koigonapisa.bg); basis: consent (GDPR Art. 6(1)(a)).
