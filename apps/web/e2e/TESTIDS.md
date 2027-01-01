<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Stable names for the tests

The suite finds things by role, label, address and form field name, so a redesign can move and restyle
anything. The few things that have no such handle carry a `data-testid`. Keep the name when you redraw the
part; nothing in CSS or code may depend on it. All of them are read in [`hooks.ts`](hooks.ts), which also
knows the markup from before the redesign, so nothing breaks until a page is redone.

## Shell (every page)

| `data-testid` | On | Without it the test looks for |
| --- | --- | --- |
| `search-open` | the control in the bar that opens the search dialog | `header a[href="/tarsene"][aria-haspopup="dialog"]` |
| `account-open` | the control that opens the profile dialog | `header button[aria-haspopup="dialog"]` |
| `menu-open` | the phone menu's button | `header details > summary` |
| `filters-open` | „Филтри“ of a `FilterBar`, on a phone: a list page's filters are folded under it | |
| `google` | „Вход с Google“ on `/vlizane` | `signin.google` |
| `passkey-create`, `passkey-login`, `sign-out` | the three buttons of the profile dialog | their labels in `messages/bg.json` (`account.*`) |

## States (any page or dialog)

| `data-testid` | On | Also accepted |
| --- | --- | --- |
| `error-state` | the message that something failed; after a 429 it says the seconds of `Retry-After` | `role="alert"` with text |
| `retry` | its „try again“ button, if there is one | the test repeats the action itself |
| `pending` | a skeleton, bar or busy region, visible within a second and gone once the answer is in | `aria-busy="true"`, `role="progressbar"`, or the pressed button disabled |
| `empty-state` | „nothing here“, in words, with a way on | |
| `notice` | a line saying the page shows something other than the address asked for: a day we do not have, a page past the last | |
| `nojs-note` | a visible note, inside `<noscript>`, where a part cannot work without JavaScript | |

## Pages

| `data-testid` | On |
| --- | --- |
| `results` | the list of rows on a list page: only the rows, no „start here“ links or facets |
| `provision-text` | on `/akt/x/chl-y`: the text in force on the chosen day, and only that version |
| `refs-in`, `refs-out` | on a provision: the provisions that cite it, and those it cites |
| `compare`, `compare-answer` | on a provision with three texts or more: the form that compares two, and its answer |
| `problem-count` | on an act: the number of its problems, every tier, each range once |
| `trust-boundary` | on a problem: what Lean proved and what it did not; visible without a click |
| `follow` | „Следете“ / „Спрете“ on an act or a provision; `data-on` says which. Not there for whoever may not follow |
| `followed` | on `/sledeni`: the list of what is followed; its news have `data-issue` and `data-follow` |
| `dynamic` | whatever differs between two runs on the same data (relative times, forum lists): masked in pictures |

## Handles that are not test ids

These are part of the site's contract already, so the suite relies on them:

- `main` with `id="main"`, a skip link to `#main`, one `h1`, `footer` last in the page.
- Forms are real forms: `form[action="/tarsene"]` with `q`; `form[action="/proveri"]` with `q` and `den`;
  the acts filter `form[action="/aktove"]` with `q`, `problemi`, `vid`, …; fields keep their `name`.
- Suggestions are a `combobox` with `option`s and `aria-activedescendant`.
- A modal is a `<dialog>` opened with `showModal()`, or `role="dialog" aria-modal="true"`, with a name.
- Pages of a list are links with `str=` (`page=` on the search page).
