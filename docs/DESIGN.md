# Site design system: „Вестник“

How koigonapisa.bg (`apps/web`) looks and behaves. The living copy is **`/dizain`**
(`app/[locale]/dizain/page.tsx`): every part below in every state, in both themes. If this file and the
page differ, fix one of them in the same commit.

Where things are:

| What | Where |
|---|---|
| Colours, type, space, motion, layers | `app/globals.css` |
| Components | `components/ui/*.tsx`, drawn in `components/ui/ui.css` (`k-*`) |
| Their pure helpers | `lib/ui/*.ts` |
| Their words | `messages/bg.json`, namespace `ui` |
| Fonts and their licences | `assets/fonts/README.md`, `lib/fonts.ts` |
| Copy rules | `lib/glossary/style.json`, dictionary in `lib/glossary/terms.json` |
| Test ids | `e2e/TESTIDS.md` |

## Principles

1. **The law is the page.** Serif for headlines and for the words of the law, a plain sans for the
   interface around them. No hero, no introduction: the answer is on the first screen.
2. **Red says „не работи“.** A dead reference, a repealed or voided text, a try that failed. Never
   decoration, never a primary button, never „important“.
3. **Shape and word first, colour last.** Tiers are diamonds, states are circles, both always with
   their word. A page printed in grey says the same.
4. **The law's words are untouched.** We underline, ring and strike them; we never expand, explain
   or shorten them. Our own words stand beside them, in the sans, in the margin.
5. **Every state is designed**: waiting, nothing, failed, too many tries, no JavaScript, no text for
   that day.
6. **The URL is the state.** Day, filters, sort, page and view are in the address. Links are links,
   forms are GET forms, and both work without JavaScript.
7. **One place for each thing.** Method on /metodologia, the API on /danni.
8. **The figures are of the acts with „проверена история“ only** (`indexHeadline`). A total over other acts says so.
9. **One drawing per page.** The map is only on the home page, the broken link only on a problem.

## Colour

Each name is a CSS variable and a Tailwind colour (`bg-news`, `text-ink-2`, `border-rule`). Nothing
else exists: Tailwind's own palette is switched off, a hex in a component is a mistake.

| Token | Light | Dark | For |
|---|---|---|---|
| `paper` | `#fafaf8` | `#121417` | the page |
| `sheet` | `#ffffff` | `#1b1e23` | cards, fields, dialogs |
| `news` | `#eceee9` | `#1a1d21` | bands, hover, the footer |
| `ink` | `#14171c` | `#edede7` | text, primary button, thick rules |
| `ink-2` | `#474d56` | `#b7bbc1` | second text |
| `ink-3` | `#5a6069` | `#9a9fa7` | small labels, placeholders |
| `on-ink` | `#ffffff` | `#121417` | text on `ink` |
| `rule` | `#d3d6cf` | `#343940` | hairlines (decorative) |
| `line` | `#7b8087` | `#747a83` | edges of controls (3:1) |
| `red`, `red-soft` | `#c0141b`, `#fbe8e6` | `#ff7a6e`, `#371c1b` | does not work, removed, failed |
| `blue`, `blue-soft` | `#1b4cae`, `#e5ecfa` | `#a0bfff`, `#1b2840` | works, link that acts, chosen, focus, added |
| `amber`, `amber-soft` | `#7d4a00`, `#fbf0d9` | `#eeb25c`, `#33270f` | not yet in force, careful |
| `mark` | `#ffe88c` | `#524206` | the word that was searched, the row in question |
| `map-1…3` | greys | greys | the patches of the map |

By meaning: `live` = blue, `dead` and `void` = red, `soon` = amber, `check` = `ink-2`; `add` = blue,
`del` = red.

**Contrast** (WCAG AA) is held by `tests/design-tokens.test.ts`, in both themes: `ink` on every
ground; `ink-2` on paper, sheet, news and the blue and amber softs; `ink-3`, `red`, `blue`, `amber` on
paper, sheet, news (and the last three on their own soft) at 4.5; `line` on paper, sheet, news and `red`
on the map greys at 3. A pair not in the test is not allowed: add it there first.

**Themes.** `<html data-theme="light|dark">` is set before the first paint by a script in `<head>`
(`lib/ui/prefs.ts`), from the reader's choice (localStorage `theme`). Without a choice, and without
JavaScript, the site is light, whatever the system's theme. Pages are the same for everyone, so they
stay cached; never read the theme on the server. You never write a rule for dark: use the tokens. (`dark:` exists for a
picture that has two versions.) `data-theme` on any element makes that part light or dark.

## Type

| Class | Size (phone – desktop) | Face | For |
|---|---|---|---|
| `text-display` | 24 – 46 px | serif 640 | the `h1` |
| `text-title` | 21 – 27 | serif 640 | the head of a section, of a dialog |
| `text-item` | 19 – 21 | serif 640 | the name of a row, a tile |
| `text-figure` | 28 – 32 | serif 640 | a number that is an answer |
| `text-deck` | 17.5 – 19 | sans | one line under the `h1` |
| `text-law`, `text-law-sm` | 18.5 – 20, 17.5 | serif 400 | the words of the law; in cards and side by side |
| `text-ui` | 17 | sans | everything else (the body's size) |
| `text-small` | 15 | sans | dates, hints, labels |
| `text-tiny` | 14 | sans | years on an axis, blame. Nothing is smaller, except `text-code` |
| `text-code` | 13.5 | mono | ids, addresses, Lean |

- `font-serif`, `font-sans`, `font-mono`. **Mono is for machine strings only**, not for numbers, dates or labels.
- `h1`–`h4` are serif by themselves; a serif `text-*` on another element needs `font-serif`.
- No capitals for style, no letter-spacing of your own, no italics (the fonts have none).
- Reading measure: `max-w-[42em]`. Numbers under each other: `tabular`.
- The faces show Bulgarian letterforms through `lang="bg"`; do not set `font-feature-settings`
  without `"locl"`.

## Space, edges, motion, layers

- `wrap`: the column, 1200 px of content, gutters 16 – 36 px. Between sections 48 px (`Section` does it).
- **A phone column is `grid grid-cols-1`**, never a bare `grid`: a bare one grows with its widest word.
- A thick ink line (2 px) opens a section, a hairline separates rows. Cards only for one object
  (a text, a form), never for a list. Radius 3 px, chips round. Shadow only on what floats (`shadow-float`).
- Anything you press is 44 px high; 36 px (`size="sm"`) only inside a row of the same thing.
- Motion 160 ms (`--dur-1`, `--ease`): colour and small moves. `prefers-reduced-motion` stops all of it.
- Layers: `z-bar` (20), `z-float` (40), toasts 60, skip link 99. Popovers and dialogs are in the browser's top layer.
- Breakpoints: Tailwind's. `sm` 640: a phone ends. `lg` 1024: two columns, blame and margin beside the text, the inspector at the side.

## The logo

A § whose lower loop has come off: a reference that leads nowhere. The body is `ink`, the loop is `red`.

- **In code**: `SiteMark` (`components/site-mark.tsx`, S) draws it from `lib/logo.ts`; `logoSvg(ink, red)` gives a file for a share card. In the bar it stands before the name (`.k-brand`): 1.25 of the name's size, the body on the line of the name, the loop below it. On a screen under 360 px the bar shows the name alone.
- **One red.** The „?“ of the name is ink. Red at both ends of the name pulls the eye from one to the other.
- **Clear space**: the width of the mark (half its height) on every side. **Smallest**: 20 px high; below that the icon's cut (`symbol-16.svg`). The name: 21 px.
- **One colour** (stamp, fax, engraving): all of it ink. The gap still shows the break.
- **Not**: another colour, a shadow, a frame, a tilt; the loop put back or used alone; the mark as a sign of a problem in text (that is `StateMark`); the partner's bracketed point as a sign of this site.
- **Icons**: their own cut at every size: two open hooks of one §, the lower one red, dropped and a pixel to the right, so it reads as § at 16 px. It is not used beside the name. `app/icon.svg` (follows the system's theme, not the site's switch), `app/favicon.ico` (16, 32, 48 on paper), `app/apple-icon.png`, `app/manifest.ts` with `public/icons/`. All come from `assets/logo/src`; its README says how.

## The shell

- **Bar** (`components/site-header.tsx`): the logo with the name „Кой го написа?“, the four places **Актове, Проблеми,
  Проверка, За юристи**, search (⌘K, `/`), „Без съкращения“, the theme, the profile avatar. Below 1280 px
  the switch, below 1024 px the places and the theme move into the menu, a `<details>`.
- **Footer** (`site-footer.tsx`): not an official site; everything else in three groups; the licence; the maker and the partner's lockup.
- `lib/nav.ts` is the one list for the bar, the menu, the footer and the palette.
- Who is signed in comes from `/api/account` after load; no page reads the session. `#profil` opens the profile dialog on any page; signing in is `/vlizane`.
- The page itself is `<main id="main">` from the layout: do not add another `main`, header or footer.

## „Без съкращения“

The switch sets `html[data-words=full]` (localStorage `words`). Both forms are in the HTML and CSS shows
one, so pages stay cached.

- Every citation and act name **the site writes** goes through `CiteText`, `ActName` or, for any other pair, `Words`.
- „§ 1 от ДР **на** ЗПП“, „Приложение № 1 **към** ЗОП“, everything else **от** (`partOf` in `lib/ui/cite-words.ts`).
- `CiteText label="чл. 45" act={{ short, title }}` → „чл. 45 ЗЗД“ / „член 45 от Закона за задълженията и договорите“. A label from the data with „от ЗЗД“ at its end is fine.
- `ActName definite` after „от“, „на“, „в“, „към“.
- Not in `<title>`, `aria-label`, share texts, or what „Копирайте цитата“ copies: those keep the short form.
- Never on the words of the law.

## Components

Import each from its own file (`@/components/ui/button`); there is no index, on purpose (it would
pull client code into every page). **S** = server or client, no JavaScript of its own; **C** = client;
**SO** = server only.

### Structure (`layout.tsx`, S)

| Component | Props | Rules |
|---|---|---|
| `Wrap`, `Band` | `className` | Every direct part of a page is one of them. `Band` (grey stripe) for tools: a timeline, a filter. Never for text to read. |
| `ListHead` | `title`, `count`, `active` = `ActiveFilters`, `aside?`, children = `FilterBar`, `TabLinks` | The head of a list page: the filters right under the bar, then one line with the small `h1` and the number of rows. No opening words; what needs explaining stands in small type under the list. |
| `PageHead` | `title`, `deck?`, `trail?`, `aside?`, children = actions | The only `h1`. `deck` is one sentence that answers, or nothing. |
| `Section` | `title`, `id`, `action?`, `level?` | `id` gives the anchor and the label. `action`: one link to all of it. |
| `Columns` | `split` `main` \| `half` | One column below 1024. |
| `Rows` | `tight?`, `ordered?`, `testId?` | A list. `testId="results"` on the list of a list page. Children are `<li>`. |
| `Meta` | | The small line under a row's name: marks, then facts. No „·“ between them: space does it. |
| `Prose` | | Our long texts (method, project). |
| `Breadcrumb` (`navigation.tsx`) | `items` | Parents only, not the page itself. |

### Actions

| Component | Props | Rules |
|---|---|---|
| `Button` S | `variant` primary · secondary · quiet · danger, `size`, `icon?`, `wide?`, `state` idle · pending · success · failed, `stateLabel` | Label: a polite imperative, two words. One `primary` in view. `pending` disables it and sets `data-testid="pending"`; give `stateLabel` („Проверяваме…“). |
| `SubmitButton` C | `pendingLabel` | In a form with a server action. |
| `ButtonLink` S | `href` + the look | Goes somewhere. A `Button` never navigates, a `ButtonLink` never changes data. |
| `IconButton`, `IconLink` S | `icon`, `label` (required), `framed?`, `tipEnd?` | `label` is the name and the hover text. Only for ✕, arrows, play, copy, print. |
| `TextLink` S | `look` text · action · quiet, `mono?`, `download?`, `prefetch?` | In a sentence; on its own line; a headline that is a link. ↗ comes by itself for other sites and stays with the last word. A file, an address of the API and `#place` come out as a plain `<a>`; `mono` for paths and file names. |
| `CopyButton`, `ShareButton`, `PrintButton` C (`copy-button.tsx`) | `text`; `url`, `title`; `disabled?` | Copy says „Копирано“ on itself; refused, it shows the text to copy by hand. |

### Fields (`field.tsx` S, `textarea.tsx` C, `filter-bar.tsx` C, `switch.tsx` C)

| Component | Props | Rules |
|---|---|---|
| `Field` | `label`, `hint?`, `error?`, `optional?`, children `(ids) => control` | Spread the ids on the control: they tie label, hint and error. The error replaces the hint and says what to do. A placeholder is an example, never the label. |
| `Input`, `Select` | as the element | |
| `DateField` C (`date-field.tsx`) | `label`, `name`, `day` or `defaultDay`, `min`, `max`, `onDay`, `error?`, `hint?`, `inline?`, `hideLabel?` | Every day on the site; never `<input type="date">`, which follows the browser's language. Shows дд.мм.гггг, reads also „12.5.2020“, „12052020“, „12 май 2020“; gives and takes `ГГГГ-ММ-ДД`. Says itself what is wrong with a day and stops the form. Without JavaScript the written day is sent and `proxy.ts` puts it right (`lib/ui/day-text.ts`). |
| `SearchInput` | `label`, `big?`, children = a button inside | `big`: home, /tarsene, 404. The placeholder is a short example that fits a phone whole (`e2e/lint.ts` measures it). |
| `FileField` | `button`, `empty`, then as an `input` | A file to send, in our words and not the browser's. The real field lies over the drawn one, unseen. |
| `Textarea` | `maxLength`, `defaultValue` | Not controlled: read it from the form. Counts when a fifth is left. Never cuts what is pasted: past the limit it says by how much and the form is not sent. |
| `Checkbox`, `Radio`, `ChoiceGroup` | `hint?`, `box?`; `legend`, `error?`, `row?` | `box` for the main question of a form. |
| `Switch` | `checked`, `onChange` | Acts at once. In a form use `Checkbox`. |
| `FilterBar` | `action`, `label`, `lead`, `count` | GET form; a choice applies at once, words on Enter; folds on a phone, `lead` stays. |
| `MultiSelect` | `name`, `label`, `options`, `selected` | Inside a `FilterBar`. Applies when it closes. Works without JavaScript. |

What was typed is never lost: on an error the form comes back filled in, the first wrong field gets the focus.

### Marks (`marks.tsx`, S)

| Component | Props | Rules |
|---|---|---|
| `TierMark` | `tier` | Diamond and word. Never write a tier without it. |
| `StateMark` | `state`, children = another word | Circle and word. States: live, repealed, absent, never, voided, moved, ambiguous, pending, unknown. From data: `stateOfKind`, `stateOfVersion` (`lib/ui/state.ts`). „отменен“ for an act goes in the children. |
| `Badge` | `look` plain · count · red | The kind of an act, a count. Not for states or tiers. |
| `Stamp` | `grey?` | The reason and the issue of ДВ. One per page, under the dead text. |
| `RedRing` | `text` | The exact words that send the reader wrong. Up to 26 letters a ring, longer a wavy line. |
| `Strike` | `text` | Dead text, always with a `Stamp` or `StateMark`. Over 220 letters it greys instead. |

### Words (`term.tsx` SO, `cite.tsx` S, `popover.tsx` S)

| Component | Props | Rules |
|---|---|---|
| `GlossaryTerm` | `id`, children = the form in the sentence | Tap for the plain explanation. |
| `Explained` | `text`, `seen` | Finds the terms itself, each once; pass one `new Set()` for the whole page. In our sentences only: not in headings, buttons, links or the law. |
| `CiteText`, `ActName`, `Words` | see „Без съкращения“ | They wrap like any text; only „чл. 5“, „ал. 1“, „§ 9“ stay whole. |
| `Whole` | a string | A sentence of the site with a citation or a number of a request or profile (KN-…, L-…) in it: neither parts at the end of a line. Headings and links do it for citations by themselves. |
| `CiteLink` | `href`, `state?`, `inspect?` | The law's own citing words. Solid blue works, wavy red does not, dashed amber not yet, dotted grey unknown, thin grey unchecked. |
| `CiteChip` | the same | A citation as an object: in a list, above a text. |
| `Popover` | `trigger`, `title?` | Any small explanation. Nothing the reader must know. |

### The law

| Component | Props | Rules |
|---|---|---|
| `ProvisionText` S (`law.tsx`) | `rows`: `id`, `marker`, `text`, `items?`, `blame?`, `note?`, `target?` | One row per алинея. `blame` on the rows makes the „Кой го написа“ column (`same: true` when the issue is the one above; `age` from `ageOf`); `note` makes the margin. Sets `provision-text`. |
| `LawQuote` S | `small?`, `label?` | A piece of the law on its own. A plain text shows the tables in it. |
| `LawText` S (`law-text.tsx`) | `text`, `draw?`, `label?` | The one way the words of a provision are drawn: a table in the text (docs/DATA-CONTRACT.md, read by `lib/legal/text-table.ts`) becomes a `<table>`; the version's `tables` say how many rows name the columns (none, one, or two with a merged name over its parts) and `versionText(version)` carries that in the text, so take a version's words through it; a listed row with only its first cell spans the whole width (`fullRows`; not in a blank form). Without `tables` the head is guessed: one whose first row holds values or is shorter than the rest has none; `draw(from, to)` draws references, marks or a strike inside its words and cells. From four columns on the table has the width its words need (`tableWidth`): it grows past the measure of the text up to the nearest `k-room` (put it on the full-width element around the text), then scrolls in its own box; `table-hint.tsx` measures and says so exactly when it does. `lib/reader-html.ts` writes the same markup as a string. Not inside a `<p>`. Cut such a text only with `cutText`, and say it in one line with `inWords`. |
| `Inspect` C (`inspector.tsx`) | `items`, `src?` | Wraps the text. A `CiteLink inspect="key"` opens the panel: at the side from 1024, a bottom sheet below. `items` for up to about 30 citations; otherwise `src="/api/…/{id}"` answering an `InspectItem` as JSON. Without JavaScript the citation is a link. |
| `Compare` S | `from`, `to`, `broken`, `then?` | The two texts and the link between them, crossed out when broken. Only on a problem and in the answer of a check. |
| `InForceStrip` S | `rows` of spans, `from`, `to`, `mark?` | When each text was in force. Two to four rows. |
| `TimelineScrubber` C | `stops`, `from`, `asOf`, `path`, `day?` | On a `Band`. Writes `?den=`. On a static page wrap it in `DayScope asOf`; on a page drawn per day pass `DayScope asOf day`. |
| `WordDiff` S, `DiffLegend` | `before`, `after` or `blocks` | Legend once per page. In a table the change is marked in its cell. |
| `RefMap` S | `acts: MapAct[]` | See „The map“. |

### Numbers and lists

| Component | Props | Rules |
|---|---|---|
| `Figures`, `Figure` S (`figure.tsx`) | `value`, `href?`, `tone="dead"?` | Two to four. A figure links to what it counts. |
| `BarList` S | `items`, `tone` | Counts compared; the number is always written. |
| `Facts` S | `items` | Name and value. |
| `Table` S | `caption`, `columns` (`num`, `sort`), `rows`, `foot?`, `mobile` stack · scroll | The first cell names the row. Sort headers are links; stacked on a phone, the same links stand above it under „Подредени по“. On paper it always keeps its columns. With `width` on the columns of figures a long table does not move while it loads. `scroll` only where comparing across is the point. `testId="results"` on list pages. |
| `Pagination` S (`navigation.tsx`) | `paged` from `paginate`, `href` | Under every list over one page. |
| `ActiveFilters` S | `items`, `clearHref` | What is chosen, each with ×. |
| `TabLinks` S, `Segmented` S | `items`, `current`, `label` | Views with an address. Five at most, one or two words; they wrap, they never scroll. |
| `Tabs` C (`tabs.tsx`) | `items` | Only inside a dialog or a tool. |
| `ChipLink` S | `current?`, `count?` | A ready choice in one tap. |
| `Disclosure` S | `summary`, `note?`, `row?` | Closed parts; `row` for questions. Never hide the answer or the trust boundary in one. |
| `Card`, `EntryTile` S (`card.tsx`) | `icon`, `title` | Tiles are questions: „Получихте ли глоба?“ |
| `Code` S | `label` | Lean, JSON. The one thing that may scroll sideways, inside itself. |

Numbers go through `num()` („62 545“) and `percent()` (`lib/ui/num.ts`), days through `formatDate`.

### Messages and windows

| Component | Props | Rules |
|---|---|---|
| `Notice` S (`notice.tsx`) | `tone` plain · info · warning, `title?`, `testId?` | `testId="notice"` when the page shows something other than the address asked for. |
| `TrustBoundary` S | `title` | What is proved and what is not. Beside every problem and every check, open, in full. Sets `trust-boundary`. |
| `NoJs` S | | Where a part cannot work without JavaScript. Put a `<style>` in it that hides the part itself; a button of the header gets `data-js` and disappears. |
| `SkeletonBlock`, `Skeleton` S (`states.tsx`) | `shape` text · rows · table · figures, `count` | In the shape of what comes. |
| `Busy` S | `on` | Old content stays, dimmed, while the new loads. |
| `EmptyState` S | `title`, `good?`, `actions` | Always a way on. `good` for „Няма открити проблеми.“ |
| `ErrorState` C (`error-state.tsx`) | `reason`, `retryAfter?`, `onRetry` or `retryHref`, `inline?`, `busy?` | `reasonOf(responseOrError)` gives the first two. Counts down after a 429. |
| `Dialog`, `DialogButton` C | `title`, `foot`, `sheet?` | To answer or decide. The main button first, „Отказ“ after. |
| `toast()` C | text, `action?` | It was done. Never an error. The `Toaster` is in the layout. |
| `VisuallyHidden`, `Kbd` S (`a11y.tsx`), `Tooltip` S (`button.tsx`) | | Words only for a screen reader; a key; a short hover text, never the only place something is said. |
| `Icon` S | `name` | The only icons. `s-*` and `t-*` only through the marks. |

## The map

`RefMap` draws every reference of the acts the figures count as one cell: a patch is an act, a red square a
problem in its real place in the text. It is drawn **on the server**: a curve that fills the plane
(`lib/ui/gilbert.ts`) gives the cells, `layoutMap` turns each act into one outline, and the page gets two
SVGs (wide and narrow) of outlines and squares, not the references.

- **It adds up to the headline.** Only references in the text on the day of the data (`inText`, the export's own
  rule), so cells = the headline's `references`; solid squares = its `defects`, hollow = its `signals` (a range once).
- **One stop of the Tab key.** The picture is for the eye and the mouse and hidden from screen readers. The table under
  it says the same and links every act and, on `/problemi`, its problems.
- **A square never covers a name.** Those that would go along the act's own cells to the nearest clear one: the order in
  the text stays. A name too small to read is left out; the act is in the tooltip and in the table.

Data: `curatedMap()` (`lib/ui/ref-map-data.ts`) reads the export once per process. Call it only from
a page that is prerendered or cached.

## Page templates

**List** (/aktove, /problemi, /komisii, /pokritie): `Wrap` › `ListHead` (`FilterBar` with `lead` = `SearchInput`, then the
small title, the count and `ActiveFilters` on one line) › `Table` or `Rows` with `results` › `Pagination` › notes.
Nothing found: `EmptyState` with „Изчистете“ in place of the list, filters stay.

**Detail** (act, problem): `PageHead` with `trail` › the answer (for an act `Figures`, for a problem `Compare` and
`Stamp`) › one row of actions › `TrustBoundary` (problem) › the rest in `Section`s, most asked first.

**Reading** (provision, act text, changes): `PageHead` › `Band` with `TimelineScrubber` › `Inspect` › `ProvisionText`
with `blame` › changes with `WordDiff`.

**Tool** (/proveri, /tarsene, decree): `PageHead` › the field, large › the answer right under it. The question stays
in the field and in the address. Before the first question: examples as `ChipLink`.

**Flow** (/za-yuristi, donation, sign-in): one question per screen or per `Card` › one `primary` button ›
what happens next in one line. Leaving and coming back keeps what was typed.

## States

| Case | Do |
|---|---|
| Navigation between pages | Nothing to do: links prefetch, and after 0.3 s `Going` (`going.tsx`, in the bar) draws a line under the bar and says „Зарежда се…“. |
| New filter, page, day | `Busy` (or the `FilterBar`'s own line): the old rows stay. |
| A part that loads in the browser | `SkeletonBlock` within 100 ms, its shape = the answer's. |
| A button that asks the server | `state="pending"`, then `success`, or `ErrorState inline` beside it. |
| Fetch failed, offline, timeout, 429, 503 | `ErrorState` + `reasonOf`. Every fetch has a timeout. What was typed stays. |
| The page itself broke | `app/[locale]/error.tsx` does it. The shell broke: `app/global-error.tsx`. |
| No such act, provision, problem | On a **cached** route `return <MissingPage />` and `missingMeta()` (`components/missing-page.tsx`), never `notFound()`. A page with its own words: `<MissingPage>…</MissingPage>`; they stay when the browser takes over. |
| The day is outside what we have | The nearest day we have, and `Notice testId="notice"`. |
| Nothing found | `EmptyState`. |

**`loading.tsx`**: it sends a 200 before the page knows whether it exists, so a 404 or a 308 turns into a 200.
**Never** in or above `akt`, `nahodka`, `izmenenia`, `za-yuristi/proverka`, `forum`, and never in `app/[locale]`
itself. Allowed only in a leaf route that always answers 200 (`tarsene`, `pokritie`).

## Copy

- `lib/glossary/style.json` has the standard sentence for every state and every button. Use it word for word;
  `tests/glossary.test.ts` and `tests/copy-terms.test.ts` refuse the banned words.
- **Buttons are polite imperatives**: „Проверете“, „Копирайте цитата“, „Изтеглете“. Progress is „Проверяваме…“.
- „ – “ and „…“, never „—“ or "…". No „мъртва препратка“, „находка“, „доказано“ as a tier.
- One idea per sentence. If the thing shows it, do not say it.
- Texts of `ui.*` are the components' own. A page's texts go in the page's namespace.

## Accessibility checklist

Before a page is done:

- [ ] One `h1`; headings go down by one. `Section` for every part.
- [ ] All of it with the keyboard only; focus is always seen; a closed window gives the focus back.
- [ ] Marks have words; pictures (`RefMap`, strips, bars) have the same in text.
- [ ] Every control has a name; an icon alone has `label`.
- [ ] Results that change without a new page are in a live region (`aria-live="polite"`) with their count.
- [ ] 320 px wide and 200 % text: nothing cut, nothing scrolls sideways.
- [ ] Both themes looked at. Reduced motion looked at.
- [ ] Without JavaScript the text, the links, the search and the filters work.

## Rules for the page lanes

1. **Yours**: the page folder(s) you were given under `app/[locale]/`, the components used by no other
   lane's page, new files in `components/<your page>/`, your namespace in `messages/bg.json`.
2. **Not yours**: `components/ui/**`, `lib/ui/**`, `app/globals.css`, the layouts, `site-header`, `site-footer`,
   `lib/nav.ts` (except „Проблеми“, for its lane), `lib/fonts.ts`, `package.json`, the namespace `ui`. Something missing or wrong
   there: tell the coordinator; do not copy a component and do not write `k-*` classes in a page.
3. **Shared by several pages** (`components/day.tsx`, `problem-compare.tsx`, `search/*` …): make the new
   part beside it and leave the old file for the lanes that still use it; delete it when `grep` finds no user.
4. **Nothing of the old design is left** (`legacy.css`, `vx-*`, `mc-*`, `text-text-primary`, `lucide-react`, `@alethialabs/ui`). `e2e/tests/design.spec.ts`
   fails on a class that no rule draws.
5. **Messages**: add keys only inside your namespace, at its end, so that merges stay clean; remove the ones nothing uses. A client component's
   namespace must reach the browser: `lib/client-messages.ts` lists the common ones, `ScopedMessages` sends the others from your page. Large copy stays on the server.
6. **Server first.** `"use client"` only on the smallest part that needs it. No data in props that the page does not show.
   Never import `components/ui/term.tsx` from a client component: it would send the whole dictionary.
7. **Test ids** as in `e2e/TESTIDS.md`; the components set `error-state`, `retry`, `pending`, `empty-state`, `nojs-note`, `provision-text`,
   `trust-boundary`, `filters-open` (the phone's „Филтри“); you set `results`, `notice`, `problem-count` and, on parts that change by themselves, `dynamic`.
8. **A new page** gets a line in `e2e/routes.ts`, its metadata through `lib/meta.ts`, a place in `lib/sitemap.ts`. **A merged page** gets a
   308 in `lib/redirects.ts` with its test, and its line in `e2e/routes.ts` moves to `REDIRECTS`.
9. Done = lint, types, tests and e2e green; looked at in both themes at 1440 and 390; the checklist above.

## Pages

Accepted on 27.12.2026. Until a lane has done its part the old page stays.

| Page | What happens to it |
|---|---|
| `/` | What the site does, the search, the three questions, four figures; one problem shown whole and four more, chosen by rule (`lib/striking.ts`); the map |
| `/aktove` | List; the acts with „проверена история“ by default, the others by a filter |
| `/problemi` | **New**: the list of all problems, in the bar |
| `/akt/<act>` | Act page and full-text reader become one page; `/akt/<act>/tekst` → 308 |
| `/akt/<act>/<provision>`, `…/izmenenia…` | Reading template |
| `/nahodka/<id>` | Detail template |
| `/proveri`, `/proveri/np`, `/tarsene` | Tool template |
| `/za-yuristi` | Takes in `/pregled` (308: `?target=<problem>` → its question, `?target=<act or provision>` and `?akt=` → that act's list); the automatic acts are in the lawyers' queue |
| `/metodologia` | Takes in `/popravki` as a section (308) |
| `/pokritie` | One table |
| `/komisii`, `/danni`, `/za-proekta` | Kept, in the footer |
| `/rechnik` | **New**: the dictionary, one anchor per word, in the footer |
| `/podkrepa…` | Off (404) unless the card form or `SUPPORT_GITHUB_SPONSORS=1` is on |
| `/forum` | Off at launch; lawyers' profiles stay. `/forum/novi` → `/forum?podredba=novi` (308) |
| `/dizain` | This system; noindex, linked from nowhere |

## Time machine

Every act, provision and problem can be seen as it stood on a day: `?den=ГГГГ-ММ-ДД` (`components/day.tsx`). Links from
such a page carry the day on (`DayLink`). A day outside our texts shows the nearest one and says so.

## Filters and query parameters

Bulgarian transliteration, short, shared across pages. A multi-value parameter is written
comma-separated (`?komisia=pravni,byudzhet`) and is also read repeated (`?komisia=a&komisia=b`,
what a form without JavaScript sends). An old single-value URL is a one-value list, so every
link from before the redo keeps working.

| Parameter | Meaning | Values | Multi | Pages |
|---|---|---|---|---|
| `q` | name of the act (lists) or words (search) | text | – | /aktove, /pokritie, /tarsene |
| `vid` | curation | `kurirani` („проверена история“: passes the curation checklist, `data/curation/status.json`, the acts the figures count; `provereni` is the same), `avtomatichni` (all the others); on /pokritie also `zadarzhani` (held back) | yes | /aktove (without it: `kurirani`), /problemi (without it: `kurirani`, unless `akt` names an act), /pokritie (without it: all) |
| `problemi` | problems by tier | `da` (any), `yurist`, `veroyatno`, `za-proverka`, `ne` | yes | /aktove, /pokritie, /problemi and /komisii (tiers only) |
| `defekt` | kind of problem | `dangling`, `repealed`, `pending`, `ks-voided`, … (the export's kinds) | yes | /aktove, /problemi, /komisii |
| `komisia` | committee of the National Assembly | registry id | yes | /aktove, /problemi, /pokritie, /komisii |
| `tip` | kind of act | `konstitutsiya`, `kodeks`, `zakon`, `pravilnik`, `naredba`, … | yes | /aktove, /pokritie |
| `izvor` | where the base text comes from | `dv`, `seed`, `unknown` | yes | /aktove, /pokritie |
| `akt` | one or more acts | slug | yes | /problemi, /komisii (one committee) |
| `ot`, `do` | year range (promulgation for acts; the reference stopped working, for problems) | `ГГГГ` | range | /aktove, /problemi, /pokritie, /komisii |
| `godina` | one year (before the redo) | `ГГГГ` | read as `ot=do=` | all three |
| `podredba`, `red` | sort column, direction | column id; `asc`, `desc` | – | /aktove; /problemi takes `podredba` = `novi`, `stari`, `akt` |
| `str` | page | 2… | – | lists |
| `den` | the day the law is shown at | `ГГГГ-ММ-ДД`; `12.05.2020` is sent on to it | – | act, provision, finding |

## Redirects

All permanent (308), in `apps/web/proxy.ts` via `lib/redirects.ts`, with tests. `?den=` is
carried along.

| Old URL | New URL |
|---|---|
| `/labirint` | `/aktove` |
| `/labirint?from=<act>` | `/akt/<act>` |
| `/labirint?from=<act>/<provision path>` | `/akt/<act>/<provision path>` |
| `/labirint?from=<finding id>` | `/nahodka/<finding id>` |
| `/popravki` | `/metodologia#popravki` |
| `/prinos` | `/za-proekta#zadachi` |
| `/vklyuchete-se` | `/za-proekta#zadachi` |
| `/profil`, `/vhod` | `/#profil` (opens the profile dialog) |
| `/za-ai` | `/danni#ai` |
| `/pokritie?izgled=znamenateli`, `/pokritie#denominators` | `/danni#broene` |
| `/pokritie?izgled=umishleni`, `/pokritie#deliberate` | `/metodologia#umishleni` |
| `/komisii#k-<id>` | `/komisii?komisia=<id>` (in the browser: a fragment never reaches the server) |
| `/en/…` | `/…` |

## AI readiness

- `/llms.txt` (short: what the site is, the tiers, the trust boundary, links) and
  `/llms-full.txt` (every finding as Markdown), both built from the export.
- Every page has a Markdown twin: add `.md` to the URL. Act and finding pages also point to their
  JSON (`/api/v1/acts/<act>.json`, `/api/v1/findings/<id>.json`) with `<link rel="alternate">`.
- **JSON-LD** (schema.org): `Legislation` on an act (with its amendments as
  `legislationChanges`), `LegislationObject` on a provision (`isPartOf` the act, with
  `legislationIdentifier` „ЗЗД, чл. 45“), `Claim` on a finding (`about` the provision), `Dataset`
  on /danni, `WebSite` with a `SearchAction` on the home page.
- **REST API** `/api/v1` described by `/api/openapi.json` (OpenAPI 3.1) and documented on
  /danni#api. **MCP** at `/mcp` (streamable HTTP, read only), documented on /danni#mcp.
- **Stable URLs**: `/akt/<act>`, `/akt/<act>/<provision>`, `/nahodka/<id>`, plus `?den=` for a
  day. Renamed acts keep their old slugs through `formerSlugs` (308).
- Fast: the list pages and the act pages are cached at the CDN (`lib/cdn-cache.ts`); the
  palette loads its act list once, lazily, from a small cached route.

## Performance budget

- Total blocking time under 150 ms on the home and act pages (Lighthouse, mobile).
- Two fonts are preloaded, 117 KB together; the mono and the lockup load where they are used.
- Client JavaScript only where a page is interactive. Lists, figures, tables and the map arrive as HTML.
- No client-side data that the server could render.

## Shareability

- `next/og` cards for the site, every act and every problem (`lib/og-card.tsx`, `opengraph-image.tsx`): paper, the
  logo and the name over a thick rule, a serif headline; the site's has the map, an act's its two figures, a problem's the tier mark,
  the drawn broken link and the day. Always light. 1200 × 630.
- Every page sets its own `og:title`, `og:description` and `og:url` (and `twitter:`), with
  `og:locale` `bg_BG`; nothing inherits the site's.
- Titles: the home page „Кой го написа?“ alone; „<what> · Кой го написа?“; act „ЗЗД – Закон за задълженията и договорите“; finding
  „ЗЗД, чл. 45 → чл. 12 – вероятно неработеща“. Descriptions are one plain sentence built from
  the data, never the site's tagline.
- Sitemap: an index of parts (web-launch lane, `app/sitemap.xml`).

## Print

One stylesheet for every page: the end of `app/globals.css` (A4, black on white whatever the theme; the dark tokens
are inside `@media screen`) and of `components/ui/ui.css` (no bar, footer, buttons or forms; tables keep their columns
and repeat their head; rows and cards are not split). A page adds only what is its own.

## Support (`/podkrepa`)

The link in the footer is decided in one place, `supportInFooter()` in `lib/support.ts`: a page written by the build,
which does not know the running server's switches, is written once more by the server on its first visits. No page
needs a `revalidate` for it.

The card form is the site's own, not a Stripe page: no redirect to Stripe Checkout or a Payment Link
(owner's decision, 26.12). `components/support/donate-form.tsx`, top to bottom, in one card:

1. „Колко често“: „Еднократно“ / „Всеки месец“, two boxed radios.
2. „Сума“: 5, 10, 25, 50 € as boxed radios, and „Друга сума в евро“ for any amount from 1 to 5000 €
   (`lib/donation.ts`; the server checks again).
3. „Имейл за разписката“.
4. „Карта“: Stripe's Payment Element (card, Apple Pay, Google Pay; never Link: card only on both
   sides, `allowed_payment_method_types` and the subscription's `payment_method_types`,
   `lib/donate-elements.ts`), themed from the site's tokens (`cardAppearance`: the same border, ring, label and error as `Field`) and again when the reader switches between
   light and dark; Sofia Sans served from `/api/donate/font/sofia-sans.woff2` (Stripe's frame cannot
   see the page's fonts).
5. One primary button „Дарете 25 €“ (monthly: „Дарете 25 € всеки месец“), and under it who gets the
   money and where the card's data go.

Beside it GitHub Sponsors, when on, and „Спрете месечното дарение“ whenever stopping works, also with
the form taken down.

| State | What the reader sees |
| --- | --- |
| The card fields are loading | A skeleton in their place; the button is off |
| They did not come in 10 s | The error, what may block them, „Опитайте отново“, GitHub |
| Amount or e-mail refused | The words under that field, which takes the focus |
| Offline, 429, 5xx before the payment | The error with „Картата не е таксувана“; 429 counts the seconds |
| Card declined | Why, beside the field (Stripe's frame) or under the card, once, and „Картата не е таксувана“; the form and the same payment stay |
| Outcome unknown | Only „Проверете плащането“, never a second payment; a reload comes back here (`lib/donate-draft.ts`) |
| Bank still processing | „Банката още обработва плащането“, no thanks yet |
| Paid | Thanks with the amount, the plan and the e-mail; monthly: how to stop |

Flow: Elements start without a payment (Stripe's deferred intent), so amount and plan change
freely. On submit Stripe checks the fields, then `POST /api/donate/intent` creates a PaymentIntent
(once) or a Customer and an incomplete Subscription priced inline against the product
`koigonapisa-donation-monthly` (monthly), and the browser confirms it with `redirect: "if_required"`.
Success shows inline; 3-D Secure or a redirect-based method returns to
`/podkrepa/blagodarim`, where the server asks Stripe about the payment in the address (never trusting
`redirect_status`) and the secret is dropped from the address; without a payment it leads to `/podkrepa`. Card data never reaches our server (PCI SAQ-A). The API
checks the origin, the body and the amount, has its own rate limit (10 a minute per client) and
logs no e-mail and no key. `/podkrepa` allows frames from Stripe only (next.config.ts).
The receipt: a one-off payment and the first monthly one carry `receipt_email`, so Stripe mails it in live
mode; for the next months „Successful payments“ must be on in the Stripe account's customer e-mails.
„Дарете отново“ starts a new round of the form (a new Payment Element, a new try id).

Stopping a monthly donation is on the site too, never Stripe's hosted portal (`lib/donate-cancel.ts`):
a small „Спрете месечното дарение“ link under the form → `/podkrepa/sprete` takes the e-mail →
`POST /api/donate/cancel` answers 202 the same for every address, then (after the answer) finds that
address's live subscriptions with `metadata.purpose=koigonapisa-donation` and, only if there are
some, mails a link (SES, the lawyers' mailer; one per address per 10 minutes). The link carries a
sealed token (AES-GCM, `DONATE_CANCEL_SECRET` or `LAWYER_SECRET`, one hour) naming those
subscriptions; opening it changes nothing, its button `POST /api/donate/cancel/confirm` cancels each
at the end of the paid month (at once when the last payment failed, and its open invoice is voided, so Stripe cannot charge it later). The page first shows the amount, since when and until when it is paid. It
needs Stripe's secret key, SES and a sealing secret, not the card form.

## Decisions

1. **„Вестник“** with the best of the other three directions: the blame column, the inspector, the strip and the timeline of В; the map
   and the drawn link of Г; „Без съкращения“ and the questions of Б (owner, 27.12.2026).
2. **Both themes**, the system's by default.
3. **Own fonts**, renamed where the licence reserves the name (`assets/fonts/README.md`).
4. **The profession's red pencil is the only red.** No green: „works“ is blue, readable for the colour-blind beside red.
5. **Filters apply when the multi-select closes**: one navigation per choice. Values are written comma-separated and read repeated too.
6. **Plain `<details>`, `popover`, `<dialog>`** instead of a component package: keyboard, Esc and focus come from the browser.
7. **The site says openly that an AI compared the texts with ДВ** and that no lawyer has yet.
8. **Committees of an earlier assembly are marked, not hidden** (#192).
9. **API lists read the same query parameters as the pages.**
