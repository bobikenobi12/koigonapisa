<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Site map

Generated from `apps/web/e2e/routes.ts`, `surfaces.ts` and `scripts/site-map.ts` by `pnpm --filter web e2e:map`;
do not edit by hand. `tests/site-map.test.ts` fails when a page or a handler of `app/` is missing here.

45 pages, 72 addresses and 143 states. Every address is opened by `smoke`, `a11y`, `design`,
`responsive` and `visual`, every state by `a11y`, `design` and the pictures of `preview.yml`: the test ids are
`<spec>/<id>` and `<spec>/state-<id>`. „Also in“ names the specs that test what the page does. The addresses are
examples; the tests take theirs from the data.

## Pages

### / and the shell

Home: search, the three questions, one real problem shown whole, the map of the curated acts. Also in: `home`, `data`, `search`, `keyboard`.

| Id | Address or state | |
| --- | --- | --- |
| `home` | `/` |  |
| `state-menu` | the phone's menu | phone |
| `state-words-home` | the home page with „Без съкращения“ |  |
| `state-suggestions` | the home search, as you type |  |
| `state-suggestions-failed` | the home search when the server fails |  |
| `state-palette` | the search dialog, just opened |  |
| `state-palette-found` | the search dialog with rows |  |
| `state-palette-none` | the search dialog without a result |  |
| `state-palette-waiting` | the search dialog, waiting |  |
| `state-palette-limited` | the search dialog after too many tries |  |
| `state-palette-offline` | the search dialog without a network |  |
| `state-profile-waiting` | the profile, finding out who is signed in |  |
| `state-profile-out` | the profile, signed out |  |
| `state-profile-out-forum` | the profile, signed out, with the forum on |  |
| `state-profile-failed` | the profile when the server fails |  |
| `state-profile-reader` | a reader's profile |  |
| `state-profile-devices` | a profile with linked applications |  |
| `state-profile-email` | a profile with an e-mail, without a passkey |  |
| `state-profile-lawyer` | a lawyer's profile, with the way to delete it open |  |
| `state-profile-last-key` | removing a lawyer's last passkey |  |
| `state-going` | another page is on its way |  |
| `state-plain-404` | a missing file, outside the site's shell (app/not-found.tsx) |  |
| `state-home-nojs` | the home page without JavaScript | no JavaScript |

### /vlizane

Sign-in with an e-mail and a password or a passkey; a new profile; a new password (docs/ACCOUNTS.md). Also in: `accounts`, `access`.

| Id | Address or state | |
| --- | --- | --- |
| `sign-in` | `/vlizane` | not indexed |
| `sign-up` | `/vlizane?vid=nov` | not indexed |
| `new-password` | `/vlizane?vid=parola` | not indexed |
| `state-sign-in-wrong` | a wrong password |  |
| `state-sign-in-google-refused` | an address whose account Google does not open |  |
| `state-sign-in-limited` | too many tries |  |
| `state-sign-in-inside` | signed in already |  |
| `state-sign-up-weak` | a password that is easy to guess |  |
| `state-sign-up-code` | a new profile, waiting for the code |  |
| `state-sign-up-code-wrong` | a wrong code |  |
| `state-new-password-code` | a new password, with the code |  |

### /dostup

An invite code gives the account access (docs/ACCESS.md). Also in: `access`.

| Id | Address or state | |
| --- | --- | --- |
| `state-access-code` | signed in, without access |  |
| `state-access-have` | signed in, with access |  |

### /svurzhi

Links the Word or Outlook pane, the extension or the Google Docs add-on to the account, by the code it shows. Also in: `access`.

| Id | Address or state | |
| --- | --- | --- |
| `connect` | `/svurzhi` | not indexed |
| `connect-old` | `/svurzhi?code=AAAA-AAAA` | not indexed |

### /tarsene

Search results over acts, provisions, problems and issues of ДВ. Also in: `search`, `data`, `nojs`, `states`.

| Id | Address or state | |
| --- | --- | --- |
| `search` | `/tarsene` | not indexed |
| `search-words` | `/tarsene?q=наказателно постановление` | not indexed |
| `search-page-2` | `/tarsene?q=наказателно постановление&page=2` | not indexed |
| `search-typo` | `/tarsene?q=наказателно постановлние` | not indexed |
| `search-empty` | `/tarsene?q=ксилофонщъх` | not indexed |
| `search-closest` | `/tarsene?q=чл. 99999 ЗЗД` | not indexed |
| `search-issue` | `/tarsene?q=ДВ, бр. 64 от 2025 г.` | not indexed |
| `search-filtered` | `/tarsene?q=наказателно постановление&kind=zakon&status=in-force` | not indexed |
| `search-day` | `/tarsene?q=наказателно постановление&den=2015-01-01` | not indexed |
| `state-search-broken` | the search page when it breaks (error.tsx) | runner only |
| `state-search-nojs` | the results without JavaScript | no JavaScript |

### /aktove

Every act, with filters and sorting. Also in: `nojs`, `states`, `ui`.

| Id | Address or state | |
| --- | --- | --- |
| `acts` | `/aktove` |  |
| `acts-page-2` | `/aktove?vid=kurirani,avtomatichni&str=2` |  |
| `acts-filtered` | `/aktove?problemi=veroyatno,za-proverka&vid=kurirani&ot=1990&do=2010` |  |
| `acts-sorted` | `/aktove?podredba=references&red=desc` |  |
| `acts-empty` | `/aktove?q=нямаматакъв` |  |
| `state-acts-filter-open` | a filter of the acts, open |  |
| `state-acts-busy` | the acts while a filter is on its way |  |
| `state-acts-notice` | an address with an unknown filter |  |
| `state-acts-print` | the acts on paper | paper |
| `state-acts-nojs` | the acts without JavaScript | no JavaScript |

### /akt/[slug]

An act: its problems and its whole text, on any day, in parts. Also in: `act`, `data`.

| Id | Address or state | |
| --- | --- | --- |
| `act` | `/akt/zdvp` |  |
| `act-automatic` | `/akt/naredba` |  |
| `act-largest` | `/akt/nk` |  |
| `act-day` | `/akt/zdvp?den=2015-01-01` |  |
| `act-part` | `/akt/nk?chast=2` |  |
| `act-whole` | `/akt/zdvp?den=2015-01-01&chast=vsichki` |  |
| `missing/act` | `/akt/nyama-takav-akt` | 404 |
| `missing/act-part` | `/akt/nyama-takav-akt?chast=2` | 404 |
| `missing/act-day` | `/akt/nyama-takav-akt?den=2026-12-01` | 404 |
| `state-act-missing` | an act there is not |  |
| `state-act-too-early` | an act on a day before our texts |  |
| `state-act-bad-day` | an act on a day that is not one |  |
| `state-act-print` | an act on paper | paper |
| `state-act-nojs` | an act without JavaScript | no JavaScript |
| `state-act-words` | an act with „Без съкращения“ |  |
| `state-act-follow` | an act for a reader who may follow it | runner only |

### /akt/[slug]/[...path]

A provision: its text on any day, every citation in it, what cites it, its versions. Also in: `provision`, `data`.

| Id | Address or state | |
| --- | --- | --- |
| `provision` | `/akt/zzd/chl-45` |  |
| `provision-day` | `/akt/zzd/chl-45?den=2010-01-01` |  |
| `state-provision-problem` | a provision with a problem in it |  |
| `state-provision-inspect` | the panel of a citation |  |
| `state-provision-inspect-waiting` | the panel, waiting |  |
| `state-provision-inspect-failed` | the panel when the server fails |  |
| `state-provision-compare` | two texts of a provision compared |  |
| `state-provision-struck` | a repealed or voided provision |  |
| `state-provision-hollow` | an article made of алинеи |  |
| `state-provision-missing` | a provision there is not |  |
| `state-provision-too-early` | a provision on a day before our texts |  |
| `state-provision-print` | a provision on paper | paper |
| `state-provision-nojs` | a provision without JavaScript | no JavaScript |
| `state-provision-words` | a provision with „Без съкращения“ |  |
| `state-provision-follow` | a provision that is followed | runner only |
| `state-provision-follow-full` | a provision that no longer fits in the list | runner only |

### /akt/[slug]/izmenenia

The issues of ДВ that changed an act. Also in: `nojs`.

| Id | Address or state | |
| --- | --- | --- |
| `changes` | `/akt/zdvp/izmenenia` |  |
| `missing/changes-act` | `/akt/nyama-takav-akt/izmenenia` | 404 |

### /akt/[slug]/izmenenia/[issue]

What one issue changed in the act, word by word. Also in: `search`.

| Id | Address or state | |
| --- | --- | --- |
| `changes-issue` | `/akt/zdvp/izmenenia/2025-64` |  |
| `state-changes-missing` | an issue that did not change the act |  |

### /akt/[slug]/izmenenia/mezhdu

What changed in the act between two days. Also in: `nojs`.

| Id | Address or state | |
| --- | --- | --- |
| `changes-between` | `/akt/zdvp/izmenenia/mezhdu?ot=2015-01-01&do=2026-12-01` | not indexed |
| `state-changes-between-empty` | two days to choose |  |
| `state-changes-between-wrong` | two days in the wrong order |  |

### /problemi

Every problem, with filters. Also in: `states`, `nojs`.

| Id | Address or state | |
| --- | --- | --- |
| `problems` | `/problemi` |  |
| `problems-page-2` | `/problemi?str=2` |  |
| `problems-filtered` | `/problemi?akt=zdvp&problemi=veroyatno,za-proverka&podredba=stari` |  |
| `problems-empty` | `/problemi?ot=1880&do=1881` |  |
| `state-problems-nojs` | the problems without JavaScript | no JavaScript |

### /nahodka/[id]

One problem: both texts, how sure we are and what is not proved, how to cite it. Also in: `data`, `states`.

| Id | Address or state | |
| --- | --- | --- |
| `problem` | `/nahodka/zdvp-chl-189--r1` |  |
| `problem-signal` | `/nahodka/zdvp-chl-190--r1` | when there is one |
| `problem-proven` | `/nahodka/zdvp-chl-191--r1` | when there is one |
| `missing/problem` | `/nahodka/nyama-takav-problem--r1` | 404 |
| `missing/problem-gone` | `/nahodka/zdvp-chl-99999--r1` | 404 |
| `state-problem-day` | a problem asked about on an earlier day |  |
| `state-problem-gone` | a problem no longer listed |  |
| `state-problem-word` | a word of the dictionary, explained |  |
| `state-problem-print` | a problem on paper | paper |
| `state-problem-nojs` | a problem without JavaScript | no JavaScript |
| `state-problem-words` | a problem with „Без съкращения“ |  |

### /proveri

Is a cited provision in force on a day. Also in: `check`, `states`, `data`, `ui`.

| Id | Address or state | |
| --- | --- | --- |
| `check` | `/proveri` |  |
| `check-answer` | `/proveri?q=чл. 45 ЗЗД&den=2010-01-01` | not indexed |
| `check-unparsed` | `/proveri?q=няма препратка тук` | not indexed |
| `state-check-in-force` | a citation in force today |  |
| `state-check-absent` | a citation of a provision there is not |  |
| `state-check-struck` | a citation of a repealed provision |  |
| `state-check-waiting` | a citation being checked |  |
| `state-check-failed` | a citation the server failed to check |  |
| `state-check-bad-day` | a day that is not one |  |
| `state-check-nojs` | an answer without JavaScript | no JavaScript |

### /proveri/doklad

The report of a check that is not of a decree, for paper; the add-ins open it. Also in: `check`.

| Id | Address or state | |
| --- | --- | --- |
| `document-report` | `/proveri/doklad` | not indexed |
| `state-document-report-print` | the report of one citation, on paper | paper |

### /proveri/np

Checks every citation of a penal decree; the words of the decree never leave the browser. Also in: `check`.

| Id | Address or state | |
| --- | --- | --- |
| `decree` | `/proveri/np` |  |
| `state-decree-answer` | a decree checked, with every kind of row |  |
| `state-decree-none` | a decree without a citation |  |
| `state-decree-empty` | nothing pasted |  |
| `state-decree-failed` | a decree the server failed to check |  |
| `state-decree-waiting` | a decree being checked |  |
| `state-decree-broken-link` | a damaged link to a check |  |
| `state-decree-nojs` | the decree check without JavaScript | no JavaScript |

### /proveri/np/doklad

The report of such a check, for paper. Also in: `check`.

| Id | Address or state | |
| --- | --- | --- |
| `decree-report` | `/proveri/np/doklad` | not indexed |
| `state-report-full` | the report of a check |  |
| `state-report-print` | the report on paper | paper |

### /dobavki

The checker in Word, Google Docs and the browser, and how to start.

| Id | Address or state | |
| --- | --- | --- |
| `addins` | `/dobavki` |  |

### /komisii

Problems by the parliamentary committee they fall to. Also in: `nojs`.

| Id | Address or state | |
| --- | --- | --- |
| `committees` | `/komisii` |  |
| `committees-one` | `/komisii?komisia=3793` |  |
| `committees-filtered` | `/komisii?komisia=3793&problemi=veroyatno&ot=2015` |  |
| `state-committees-nojs` | the committees without JavaScript | no JavaScript |

### /pokritie

What is checked, what is not and why. Also in: `states`, `nojs`.

| Id | Address or state | |
| --- | --- | --- |
| `coverage` | `/pokritie` |  |
| `coverage-held` | `/pokritie?vid=zadarzhani` |  |
| `coverage-empty` | `/pokritie?q=нямаматакъв` |  |
| `state-coverage-nojs` | coverage without JavaScript | no JavaScript |

### /metodologia

How the problems are found, what is not proved, corrections. Also in: `reading`.

| Id | Address or state | |
| --- | --- | --- |
| `method` | `/metodologia` |  |
| `state-method-corrections` | the method with everything open |  |
| `state-method-print` | the method on paper | paper |

### /danni

The data, the API, the machine-readable files, use with an AI. Also in: `reading`.

| Id | Address or state | |
| --- | --- | --- |
| `data` | `/danni` |  |

### /rechnik

The words the site uses, explained. Also in: `reading`.

| Id | Address or state | |
| --- | --- | --- |
| `glossary` | `/rechnik` |  |
| `state-glossary-found` | a word being looked up |  |
| `state-glossary-empty` | a word the dictionary does not have |  |

### /za-proekta

Who makes it, contact, how to help, press kit.

| Id | Address or state | |
| --- | --- | --- |
| `about` | `/za-proekta` |  |

### /usloviya

Terms of use: what is free for everyone, profiles and access by invitation, what needs our consent. Also in: `reading`.

| Id | Address or state | |
| --- | --- | --- |
| `terms` | `/usloviya` |  |

### /poveritelnost

Privacy: what is kept about a person, where and for how long. Also in: `reading`.

| Id | Address or state | |
| --- | --- | --- |
| `privacy` | `/poveritelnost` |  |

### /za-yuristi

Lawyers: sign in with КЕП, the queue of problems to judge. Also in: `lawyers`.

| Id | Address or state | |
| --- | --- | --- |
| `lawyers` | `/za-yuristi` |  |
| `lawyers-act` | `/za-yuristi?akt=zdvp` |  |
| `lawyers-done` | `/za-yuristi?gotovo=1` |  |
| `state-lawyers-in` | the lawyers' page, signed in | runner only |
| `state-lawyers-more` | how to sign and what we keep, open |  |
| `state-lawyers-finished` | nothing left for this lawyer in what they chose | runner only |

### /za-yuristi/proverka/[id]

One problem judged by a lawyer: with a КЕП, or in one press when signed in. Also in: `lawyers`, `states`.

| Id | Address or state | |
| --- | --- | --- |
| `lawyers-verify` | `/za-yuristi/proverka/zdvp-chl-189--r1` | not indexed |
| `missing/lawyers-verify` | `/za-yuristi/proverka/nyama-takav-problem--r1` | 404 |
| `state-verify-dispute` | „no“, before the КЕП: the whole form |  |
| `state-verify-invalid` | a form with fields to put right |  |
| `state-verify-sign` | the statement to sign | runner only |
| `state-verify-no-file` | the statement, sent without a file | runner only |
| `state-verify-quick` | a signed-in lawyer's three buttons | runner only |
| `state-verify-quick-no` | a signed-in lawyer's „no“, without a reason | runner only |
| `state-verify-outbox` | the next problem, with the last answer still to be undone | runner only |
| `state-verify-outbox-failed` | an answer that did not go out | runner only |
| `state-verify-nojs` | a problem to judge without JavaScript | no JavaScript |

### /za-yuristi/vhod

What came of a sign-in with a card.

| Id | Address or state | |
| --- | --- | --- |
| `lawyers-outcome` | `/za-yuristi/vhod?e=expired` | not indexed |
| `state-card-in` | a card accepted | runner only |
| `state-card-pending` | a lawyer who waits for approval | runner only |
| `state-card-refused` | a card refused, started from a problem | runner only |
| `state-card-limited` | a card, too many tries |  |
| `state-card-register` | a card nobody is registered with | runner only |
| `state-card-resume` | a card accepted, the store silent | runner only |

### /za-yuristi/odobri

The maintainer approves or declines a lawyer, from a mailed link.

| Id | Address or state | |
| --- | --- | --- |
| `lawyers-approve` | `/za-yuristi/odobri` | not indexed |
| `state-approve-form` | the owner, approving a lawyer | runner only |
| `state-approve-decline` | the owner, saying why not | runner only |

### /forum

The forum's list (off until switched on: NEXT_PUBLIC_FORUM). Also in: `accounts`.

| Id | Address or state | |
| --- | --- | --- |
| `forum` | `/forum` | when there is one |
| `forum-new` | `/forum?podredba=novi` | when there is one |
| `state-forum-in` | the forum, signed in | runner only |
| `state-forum-error` | the forum after a refused vote |  |

### /forum/novo

A new thread. Also in: `accounts`.

| Id | Address or state | |
| --- | --- | --- |
| `state-thread-new` | a new thread | runner only |
| `state-thread-new-error` | a new thread, refused | runner only |

### /forum/t/[id]

A thread and its answers. Also in: `accounts`.

| Id | Address or state | |
| --- | --- | --- |
| `missing/forum-thread` | `/forum/t/nyama` | 404 |
| `state-thread` | a thread | runner only |
| `state-thread-in` | a thread, signed in, answering | runner only |
| `state-thread-team` | a thread for whoever looks after the forum | runner only |
| `state-thread-missing` | a thread there is not |  |

### /forum/problem/[...id]

The thread of one problem. Also in: `states`.

| Id | Address or state | |
| --- | --- | --- |
| `forum-problem` | `/forum/problem/zdvp-chl-189--r1` | not indexed, when there is one |
| `missing/forum-problem` | `/forum/problem/nyama-takav-problem--r1` | 404 |

### /podkrepa

Donations by card (shown when Stripe's keys are set). Also in: `states`.

| Id | Address or state | |
| --- | --- | --- |
| `support` | `/podkrepa` | when there is one |
| `state-support-invalid` | an amount out of bounds |  |
| `state-support-loading` | the card fields on their way |  |
| `state-support-load-failed` | card fields that did not come |  |
| `state-support-declined` | a declined card |  |
| `state-support-limited` | a donation after too many tries |  |
| `state-support-unknown` | a payment nobody knows about yet |  |
| `state-support-done` | thanks for a monthly donation |  |
| `state-support-nojs` | the donation page without JavaScript | no JavaScript |

### /podkrepa/blagodarim

What came of a donation.

| Id | Address or state | |
| --- | --- | --- |
| `support-return` | `/podkrepa/blagodarim?payment_intent=pi_e2e&payment_intent_client_secret=pi_e2e_secret_e2e` | not indexed, when there is one |
| `state-support-return-done` | back from the bank: paid | runner only |
| `state-support-return-processing` | back from the bank: the bank is not ready | runner only |
| `state-support-return-failed` | back from the bank: not paid | runner only |

### /podkrepa/sprete

Stops a monthly donation, by a mailed link. Also in: `states`.

| Id | Address or state | |
| --- | --- | --- |
| `support-stop-expired` | `/podkrepa/sprete?t=star` | not indexed, when there is one |
| `support-stop` | `/podkrepa/sprete` | not indexed, when there is one |
| `state-support-stop-confirm` | stopping a monthly donation | runner only |
| `state-support-stop-sent` | the letter that stops a donation is sent |  |

### /sledeni

The acts and provisions an account follows, and what each issue of ДВ changed in them. Also in: `watch`.

| Id | Address or state | |
| --- | --- | --- |
| `state-followed` | what is followed, and what changed in it | runner only |
| `state-followed-broken` | references that stopped leading to what is followed | runner only |
| `state-followed-quiet` | nothing changed in what is followed | runner only |
| `state-followed-empty` | nothing followed yet | runner only |
| `state-followed-failed` | the list when the store is silent | runner only |

### /dizain

The design system, live; not linked, not indexed. Also in: `ui`.

| Id | Address or state | |
| --- | --- | --- |
| `style-guide` | `/dizain` | not indexed |
| `state-window` | a window that asks |  |
| `state-law-table` | a table in the law's text |  |
| `state-law-table-print` | a table in the law's text | paper |
| `state-toast` | a short message |  |

### /[...rest]

The designed 404 of every unknown address. Also in: `routes`.

| Id | Address or state | |
| --- | --- | --- |
| `not-found` | `/nyama-takava-stranitsa` | 404, not indexed |
| `missing/page` | `/nyama-takava-stranitsa` | 404 |
| `missing/page-deep` | `/nyama/takava/stranitsa` | 404 |
| `missing/provision` | `/akt/zdvp/chl-99999` | 404 |
| `missing/provision-day` | `/akt/zdvp/chl-99999?den=2026-12-01` | 404 |
| `missing/changes-issue` | `/akt/zdvp/izmenenia/1800-1` | 404 |
| `missing/changes-issue-malformed` | `/akt/zdvp/izmenenia/nyama` | 404 |

## Internal pages

Drawn under another address; asked for directly they redirect.

- `/akt/[slug]/den/[day]`: `?den=` is rewritten to it, asked for directly it redirects
- `/akt/[slug]/den/[day]/[...path]`: as above
- `/akt/[slug]/chast/[part]`: `?chast=` is rewritten to it
- `/akt/[slug]/den/[day]/chast/[part]`: as above
- `/akt/[slug]/izmenenia/[issue]/str/[page]`: `?str=` is rewritten to it

## Everything else the site answers

| Address | What it is | Tested by |
| --- | --- | --- |
| `/opengraph-image` | Share card of the site | seo |
| `/akt/…/opengraph-image` | Share card of an act | seo |
| `/nahodka/…/opengraph-image` | Share card of a problem | seo |
| – | A page that broke, inside the site's shell | search |
| – | A search that broke: the words stay | search |
| – | The designed 404 | routes |
| `/nyama.txt` | 404 of an address outside the shell; a plain page in the site's look | design |
| – | The layout itself broke; the same plain page. Not reachable in a test | – |
| `/manifest.webmanifest` | Name, colours and icons for a phone's home screen | seo |
| `/robots.txt` | What crawlers may read | seo |
| `/sitemap.xml` | Index of the sitemaps | seo |
| `/sitemap/….xml` | One part of the sitemap | seo |
| `/sitemap/pages.xml` | The sitemap of the site's own pages | seo |
| `any page + .md` | Markdown twin of a page, rewritten here by proxy.ts | seo |
| `/llms.txt` | The site for language models | seo |
| `/llms-full.txt` | The same, longer | seo |
| `/feed.xml` | Atom feed of what changed | seo |
| `/feed-en.xml` | The feed in English | seo |
| `/join.txt` | How to contribute, for a terminal | seo |
| `/.well-known/security.txt` | Where to report a hole | seo |
| `/mcp` | Read-only MCP server | scripts/smoke-api.mjs |
| `/api/v1/acts` | The acts, with the filters of /aktove | scripts/smoke-api.mjs |
| `/api/v1/acts/….json` | One act | scripts/smoke-api.mjs |
| `/api/v1/findings` | The problems, filtered | scripts/smoke-api.mjs |
| `/api/v1/findings/….json` | One problem | scripts/smoke-api.mjs |
| `/api/v1/search` | The search | search, states |
| `/api/v1/check` | Is a citation in force | check, states |
| `/api/v1/check-decree` | Every citation of a decree | check, states |
| `/api/v1/me` | Whose token this is and what it may do | access |
| `/api/v1/device/start` | An application asks for a code to show | access |
| `/api/v1/device/token` | The application takes its token, or ends it | access |
| `/api/proveri` | The pass of the check pages (the site's own) | access, check |
| `/api/test/…` | What a person does with a passkey, for tests; 404 on production | access |
| `/api/v1/digest` | What changed since a day, for a newsletter | scripts/smoke-api.mjs |
| `/api/v1/index.json` | The figures of the export | data |
| `/api/v1/graph.json` | Which act refers to which | scripts/smoke-api.mjs |
| `/api/v1/schema.json` | JSON Schema of the export | scripts/smoke-api.mjs |
| `/api/v1/…` | 404 as JSON | scripts/smoke-api.mjs |
| `/api/openapi.json` | OpenAPI description | scripts/smoke-api.mjs |
| `/api/inspect` | What a citation's panel shows (the site's own) | provision, act, states |
| `/api/versii` | Two texts of a provision compared (the site's own) | provision, states |
| `/api/version` | The commit the server runs, for deploys | scripts/smoke-pages.mjs |
| `/api/account` | Who is signed in; sign out, name, delete | accounts, states |
| `/api/sledeni` | What the signed-in account follows; follow, stop | watch, states |
| `/api/account/email` | Signs in with an e-mail and a password, makes a profile, replaces a password | accounts, access |
| `/api/account/google` | Where „Вход с Google“ sends the browser | accounts |
| `/api/account/google/callback` | Google sends the browser back here | accounts |
| `/api/account/passkey` | Passkey ceremonies | accounts |
| `/api/lawyer/answer` | A signed-in lawyer's answer | lawyers |
| `/api/lawyer/kep` | A statement signed with a КЕП | states |
| `/api/lawyer/kep-tls` | The card gateway's answer | unit tests |
| `/api/donate/intent` | Starts a payment | states |
| `/api/donate/webhook` | Stripe's messages | unit tests |
| `/api/stripe/webhook` | Stripe's messages | unit tests, billing-sandbox |
| `/api/billing` | The account's subscription (docs/BILLING.md) | unit tests, billing-sandbox |
| `/api/donate/cancel` | Mails the link that stops a donation | states |
| `/api/donate/cancel/confirm` | Stops it | states |
| `/api/donate/font/…` | Our typeface for Stripe's card fields | seo |

## Old addresses

Each leads to the page that took over (`redirect/<id>`).

| Id | From | To |
| --- | --- | --- |
| `prinos` | `/prinos` | `/za-proekta#zadachi` |
| `vklyuchete-se` | `/vklyuchete-se` | `/za-proekta#zadachi` |
| `za-ai` | `/za-ai` | `/danni#ai` |
| `popravki` | `/popravki` | `/metodologia#popravki` |
| `support-thanks-claimed` | `/podkrepa/blagodarim?redirect_status=succeeded` | `/podkrepa` |
| `support-thanks-bare` | `/podkrepa/blagodarim` | `/podkrepa` |
| `profil` | `/profil` | `/#profil` |
| `access-app-code` | `/dostup?code=AAAA-AAAA` | `/svurzhi?code=AAAA-AAAA` |
| `followed-signed-out` | `/sledeni` | `/dostup` |
| `vhod` | `/vhod` | `/#profil` |
| `pregled` | `/pregled` | `/za-yuristi` |
| `pregled-problem` | `/pregled?target=zdvp-chl-189--r1` | `/za-yuristi/proverka/zdvp-chl-189--r1` |
| `pregled-act` | `/pregled?akt=zdvp` | `/za-yuristi?akt=zdvp` |
| `pregled-provision` | `/pregled?target=zzd/chl-45` | `/za-yuristi?akt=zzd` |
| `forum-novi` | `/forum/novi` | `/forum?podredba=novi` |
| `labirint` | `/labirint` | `/aktove` |
| `labirint-act` | `/labirint?from=zdvp` | `/akt/zdvp` |
| `labirint-provision-day` | `/labirint?from=zzd/chl-45&den=2010-01-01` | `/akt/zzd/chl-45?den=2010-01-01` |
| `labirint-problem` | `/labirint?from=zdvp-chl-189--r1` | `/nahodka/zdvp-chl-189--r1` |
| `coverage-figures` | `/pokritie?izgled=znamenateli` | `/danni#broene` |
| `coverage-deliberate` | `/pokritie?izgled=umishleni` | `/metodologia#umishleni` |
| `english-home` | `/en` | `/` |
| `english-act` | `/en/akt/zdvp` | `/akt/zdvp` |
| `uppercase` | `/akt/ZDVP` | `/akt/zdvp` |
| `trailing-slash` | `/aktove/` | `/aktove` |
| `day-route` | `/akt/zdvp/den/2015-01-01` | `/akt/zdvp?den=2015-01-01` |
| `act-text` | `/akt/zdvp/tekst` | `/akt/zdvp` |
| `act-text-day` | `/akt/zdvp/tekst?den=2015-01-01&chast=vsichki` | `/akt/zdvp?den=2015-01-01&chast=vsichki` |
| `part-route` | `/akt/zdvp/chast/2` | `/akt/zdvp?chast=2` |
| `former-act` | `/akt/star` | `/akt/nov` |
| `former-act-json` | `/api/v1/acts/star.json` | `/api/v1/acts/nov.json` |
| `search-citation` | `/tarsene?q=чл. 45 ЗЗД` | `/akt/zzd/chl-45` |
| `forum-post-signed-out` | `/forum/novo` | `/forum#profil` |
