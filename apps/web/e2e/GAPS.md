<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Gaps: what the redesign still has to bring

Generated from [`gaps.ts`](gaps.ts) by `pnpm --filter web e2e:gaps`; do not edit by hand.

Each line is a test that exists and is switched off (`test.fixme`) because the site does not do it yet.
Build it, delete its entry in `gaps.ts`, run the command above and push. The freeze needs this list empty
(docs/TESTING.md).

**69 open.**

| Page or part | Open |
| --- | --- |
| About | 1 |
| Act | 5 |
| Citation check | 4 |
| Data | 1 |
| Decree check | 2 |
| Decree report | 5 |
| Every page | 1 |
| Forum | 3 |
| Home | 5 |
| Lawyer: check a problem | 5 |
| Lists: filters | 9 |
| Problem | 3 |
| Profile dialog | 9 |
| Provision | 4 |
| Review queue | 3 |
| Search dialog | 5 |
| Search results | 1 |
| Support | 3 |

## About

- [ ] `a11y/about`: the partner's mark: contrast 4.23, and a link name that differs from its text

## Act

- [ ] `states/day-malformed.act`: a day that is not a date silently shows another day (`notice`)
- [ ] `states/day-impossible.act`: 31 February silently shows another day (`notice`)
- [ ] `states/day-before.act`: a day before the first version silently shows another day (`notice`)
- [ ] `states/day-future.act`: a day in the future silently shows another day (`notice`)
- [ ] `nojs/act-day`: the day control needs JavaScript: no form with `den`

## Citation check

- [ ] `states/check.429`: says it is too many, not when to try again (Retry-After)
- [ ] `states/check.slow`: aria-busy is on an empty box: nothing visible while waiting, the button stays active
- [ ] `states/check.double`: the button asks again although the same check is under way
- [ ] `smoke/check-answer`: BUG on the live site: check-result.tsx reads the `decree` messages, /proveri provides only `check` (MISSING_MESSAGE in the console)

## Data

- [ ] `a11y/data` (mobile): the MCP example scrolls sideways but cannot be reached with the keyboard

## Decree check

- [ ] `states/decree.429`: says it is too many, not when to try again (Retry-After)
- [ ] `nojs/decree-note`: does not say that it needs JavaScript (`nojs-note`)

## Decree report

- [ ] `states/decree-report.500`: the failure is a quiet role=status line, not an error
- [ ] `states/decree-report.offline`: the failure is a quiet role=status line, not an error
- [ ] `states/decree-report.429`: does not say when to try again (Retry-After)
- [ ] `states/decree-report.slow`: „зарежда се“ is plain text: no busy region or skeleton
- [ ] `smoke/decree-report`: without a check in the address the page has no h1

## Every page

- [ ] `states/navigation.slow`: a link to a slow page shows nothing until it is there

## Forum

- [ ] `accounts/reply.shown`: the new answer is missing for a while after posting: the server action and the page keep separate caches (lib/forum-store.ts)
- [ ] `accounts/thread.double`: no pending state: a double click posts twice
- [ ] `accounts/reply.double`: no pending state: a double click posts twice

## Home

- [ ] `states/search-home.500`: a failed search looks like no results: no message
- [ ] `states/search-home.offline`: a failed search looks like no results: no message
- [ ] `states/search-home.429`: does not say when to search again (Retry-After)
- [ ] `states/search-home.slow`: nothing visible while the answer is on its way
- [ ] `states/search-submit.double`: the search button opens the results twice on a double click

## Lawyer: check a problem

- [ ] `states/lawyer.500`: a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)
- [ ] `states/lawyer.offline`: a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)
- [ ] `states/lawyer.recover`: a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)
- [ ] `smoke/lawyers-verify`: the page has no h1
- [ ] `a11y/lawyers-verify` (mobile): a preformatted text (<pre>) scrolls sideways but cannot be reached with the keyboard

## Lists: filters

- [ ] `a11y/acts` (desktop): the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name
- [ ] `a11y/acts-page-2` (desktop): the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name
- [ ] `a11y/acts-sorted` (desktop): the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name
- [ ] `a11y/acts-empty` (desktop): the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name
- [ ] `a11y/committees` (desktop): the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name
- [ ] `a11y/coverage` (desktop): the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name
- [ ] `a11y/coverage-figures` (desktop): the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name
- [ ] `a11y/acts-filtered` (desktop): as above, and a chosen filter's name („Вид: курирани“) differs from its text
- [ ] `a11y/committees-filtered` (desktop): as above, and a chosen filter's name („Вид: курирани“) differs from its text

## Problem

- [ ] `data/problem-probable-trust`: what Lean proved and what it did not is folded away
- [ ] `data/problem-signal-trust`: what Lean proved and what it did not is folded away
- [ ] `data/problem-proven-trust`: what Lean proved and what it did not is folded away

## Profile dialog

- [ ] `states/account.500`: a failed request looks like „not signed in“
- [ ] `states/account.429`: a failed request looks like „not signed in“
- [ ] `states/account.offline`: a failed request looks like „not signed in“
- [ ] `states/account.slow`: nothing visible while finding out who is signed in
- [ ] `states/account-sign-in.429`: does not say when to try again (Retry-After)
- [ ] `states/account-sign-out.429`: does not say when to try again (Retry-After)
- [ ] `states/account-sign-out.500`: a failed sign-out is a quiet role=status line, not an error
- [ ] `states/account-sign-out.offline`: a failed sign-out is a quiet role=status line, not an error
- [ ] `nojs/account-note`: the avatar does nothing without JavaScript and does not say so (`nojs-note`)

## Provision

- [ ] `states/day-malformed.provision`: a day that is not a date silently shows another day (`notice`)
- [ ] `states/day-impossible.provision`: 31 February silently shows another day (`notice`)
- [ ] `states/day-before.provision`: a day before the first version silently shows another day (`notice`)
- [ ] `states/day-future.provision`: a day in the future silently shows another day (`notice`)

## Review queue

- [ ] `states/review.500`: a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)
- [ ] `states/review.offline`: a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)
- [ ] `a11y/review-one`: dt/dd two divs deep in a dl; aria-controls names an element that is not there

## Search dialog

- [ ] `states/search-dialog.500`: a failed search looks like no results: no message
- [ ] `states/search-dialog.offline`: a failed search looks like no results: no message
- [ ] `states/search-dialog.429`: does not say when to search again (Retry-After)
- [ ] `states/search-dialog.slow`: nothing visible while the answer is on its way
- [ ] `a11y/search-dialog`: the „Esc“ and shortcut keys are labelled with other words than they show

## Search results

- [ ] `states/beyond-last.search`: a page past the last is an empty page without a word

## Support

- [ ] `states/donate.429`: does not say when to try again (Retry-After)
- [ ] `states/donate-stop.429`: does not say when to try again (Retry-After)
- [ ] `seo/sitemap.support`: indexable, but not in the sitemap
