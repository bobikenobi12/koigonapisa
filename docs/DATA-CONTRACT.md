# Data contract

What the site's data looks like, where each piece comes from and which page uses it. A redesign
works on top of this contract and leaves it alone. The page layer may change freely; the entities,
field names, endpoints and URLs below stay stable. Anything that changes them is versioned (a new
field or a `/api/v2/…`), and the old form keeps working.

The normative definitions are machine-readable, and this document follows them:

| What | Where |
| --- | --- |
| Export schema (every entity below) | [`packages/schema/murtvi.schema.json`](../packages/schema/murtvi.schema.json), served at [`/api/v1/schema.json`](https://koigonapisa.bg/api/v1/schema.json). TypeScript and zod mirror: `@murtvi/schema` (`packages/schema/src`) |
| HTTP API | [`/api/openapi.json`](https://koigonapisa.bg/api/openapi.json) (OpenAPI 3.1, `apps/web/lib/openapi.ts`) |
| MCP tools | `apps/web/app/mcp/route.ts` (input schemas), `apps/web/lib/mcp-tools.ts` (outputs) |
| Server-side accessors used by the pages | `apps/web/lib/data.ts` |
| Bulgarian labels for every enum | `apps/web/messages/bg.json` (`tier.*`, `status.*`, `kind.*`, `actKind.*`, `check.verdict.*`). Tier labels and definitions are also in `apps/web/lib/trust.ts` |
| Checks on every PR and every deploy | `scripts/smoke-api.mjs`, run by `.github/workflows/web.yml` (on the built site, with schema validation) and by `scripts/smoke-site.sh` (image, staging, production) |

## Ground rules

- **Terms.** Data published up to 28.12.2026 is CC0. Later data is open to read, quote and link;
  copying the collection needs consent ([`/usloviya`](https://koigonapisa.bg/usloviya)). Every
  endpoint and `/mcp` have limits per IP, and a key lifts them ([`USING.md`](USING.md#limits-and-keys)).
- **One dataset, one day.** Everything is read from the static export (`data/export/`, pinned by
  `data/export.json`). `index.json` gives `asOf`, the day every verdict is computed for (the
  "dataset date"), and `generatedAt`. Nothing changes between deploys, so data can be cached until
  the next deploy.
- **Curated and automatic acts.** `ActSummary.curation` is `curated` (a person wrote and checked
  the recipe) or `automatic` (generated, unchecked, findings capped at probable). **Headline counts
  are over curated acts only** (`index.totals`); automatic acts are counted in `totalsAutomatic`
  and must be labelled wherever they appear. On 28.12.2026: **49** curated acts, **62 604**
  references, **178** „Вероятно“, 115 „За проверка“ (`signal`; each range once they are **65**, `signalRanges`,
  the number the site shows), 0 „Потвърдено от юрист“. The index lists 395
  acts in all.
- **Tiers.** Every finding has exactly one tier, and the tier is shown with it every time.

  | `tier` | Label on the site | URL filter value (`problemi=`) | Meaning |
  | --- | --- | --- | --- |
  | `proven` | „Потвърдено от юрист“ | `yurist` | Kernel-checked, and two lawyers, each verified in a public register, confirmed it against ДВ. None dispute it |
  | `probable` | „Вероятно“ | `veroyatno` | Kernel-checked, but at least one fact comes from our consolidation rather than verbatim from ДВ, or lawyers have not yet confirmed enough of this kind |
  | `signal` | „За проверка“ | `za-proverka` | Heuristic only, not kernel-checked |

  **Trust boundary.** Lean proves that the rule, given the recorded facts, returns the verdict. It
  does not prove that the facts were read correctly. Every API and MCP answer that carries a
  finding also carries this sentence (`trustBoundary`). Pages show it next to the finding.
- **Demo mode.** `index.demo: true` means fictional acts. Every page then shows a banner, and every
  API/MCP answer carries `demo: true` and a `notice`.
- **Slugs are ASCII.** Act slugs are transliterated abbreviations (`zzd`, `zdvp`, `ppzdds`,
  `ppzds1996`). Provision slugs are paths: `chl-45/al-2`, `chl-189z` (чл. 189з),
  `chl-151/al-1/t-7`, `pzr/par-5` (§ 5 ПЗР), `chl-171/t-1/b-z` (б. „з“). The Cyrillic citation
  is in `label` („чл. 45, ал. 2 от ЗЗД“). The search API also takes Cyrillic and Latin queries.
  `/akt/<cyrillic>` is not a route.
- **Renamed acts keep their URLs.** `index.formerSlugs` maps old → new. `/akt/<old>…`,
  `/akt/<old>.md` and `/api/v1/acts/<old>.json` answer 308 to the new slug.

## Entities

Types use the schema's names. `Date` is `YYYY-MM-DD`. `?` marks a field that may be absent.

### Act (`Act`, light form `ActSummary`)

An act of law in the corpus: a code, law, amending law, regulation (правилник, наредба) or
Constitutional Court decision.

`ActSummary` (in `index.json`, in `/api/v1/acts`, and as `summary` of the full act):

| Field | Type | Notes |
| --- | --- | --- |
| `slug` | `ActSlug` | Stable id and URL segment |
| `kind` | `konstitutsiya \| kodeks \| zakon \| zid \| pravilnik \| naredba \| postanovlenie \| reshenie-ks \| other` | Label: `actKind.*` |
| `title`, `short`, `titleEn?` | string | „Закон за задълженията и договорите“, „ЗЗД“ |
| `promulgated?`, `lastAmended` | `DvIssue` | See ДВ issue |
| `status?` | `in-force \| repealed \| pending` | |
| `consolidation` | `complete \| partial` | `partial`: some amendment step could not be applied |
| `curation?` | `curated \| automatic` | Absent = curated |
| `health` | `Health` | `score` (0–100), `references`, `findings {proven, probable, signal}`, `labyrinth?` |
| `kernel?` | `ActKernel` | How many references the Lean kernel judged on `asOf`: `checked, ok, inactive, defect, outOfScope, unchecked`, `modules`, `lemma`, `leanVersion` |
| `coverage?` | `Coverage` | Denominators: `extracted = inScope + outside + wholeAct + spent`, `steps`, `failedSteps`, `signalRanges`, `deliberate`, … |

`/api/v1/acts` items also carry `committee` (lead committee id or `null`), `source`
(`dv | seed | unknown`: the base text, which is the `izvor` filter), `url` (`/akt/<slug>`) and
`json` (`/api/v1/acts/<slug>.json`).

Full `Act` (`/api/v1/acts/<slug>.json`, 0.1–6 MB): `summary`, `timeline` (ДВ issues),
`units` (provisions with every version), `references`, `findings`, `deliberate?`, `rejected?`.

```json
{"slug":"apk","kind":"kodeks","title":"Административнопроцесуален кодекс","short":"АПК",
 "promulgated":{"year":2006,"number":30,"date":"2006-04-11"},
 "lastAmended":{"year":2026,"number":17,"date":"2026-02-13","idObj":12382},
 "status":"in-force","consolidation":"complete",
 "health":{"score":99.7,"references":485,"findings":{"proven":0,"probable":2,"signal":0}},
 "kernel":{"asOf":"2026-12-19","checked":494,"ok":390,"inactive":102,"defect":2,"outOfScope":110,"unchecked":0,
           "modules":["Corpus.ApkRefs0"],"lemma":"Murtvi.ok_of_map","leanVersion":"4.36.0"},
 "coverage":{"extracted":604,"inScope":494,"outside":0,"wholeAct":110,"steps":304,"failedSteps":0,
             "failedAnnexSteps":0,"signalRanges":0,"deliberate":0}}
```

### Provision (`Unit`, `Version`)

One structural unit of an act (глава, чл., ал., т., б., §, приложение, table row or cell) with its
whole history.

| Field | Type | Notes |
| --- | --- | --- |
| `slug` | string | `chl-45/al-2`. Unique within the act |
| `path` | `Segment[]` | `{t, n, s?, sup?, zone?}`: `t` ∈ `part division chapter section art para item letter sec annex row col`; `s` is the Cyrillic letter suffix as an index (а=1, б=2 …), so чл. 12а = `{t:"art",n:12,s:1}`; `zone` ∈ `dr pr zr pzr pdr dzr` for § units |
| `label` | string | „чл. 45, ал. 2“ |
| `heading?`, `parent?` | string | Heading of a chapter or article; parent unit slug |
| `versions` | `Version[]` | Non-overlapping, in time order |
| `parallel?` | `Version[]` | A second unit under the same number while a ДВ numbering clash lasts |

A version's `text` may hold a table (the speed limits of чл. 21, ал. 1 ЗДвП): each row is a line of its
own (`\n`), its cells separated by ` | `. Two or more such lines, one right after another, are a table;
a line with a bar by itself is prose. Every row of a table has a cell for every column. The version's
`tables` lists them, so nothing about them has to be guessed:

| Field of `tables[]` | Notes |
| --- | --- |
| `line` | The first row's place among the lines of `text`, from 0 (`text.split("\n")[line]`) |
| `rows`, `columns` | How many. Rows are the lines `line` … `line + rows - 1` |
| `header` | How many of the first rows name the columns: `0` (ЗКПО чл. 260я17 begins with `2023 \| 10,0 на сто`: the columns have no names and none are made up), `1`, or `2` when a merged name has its parts under it |

`tables` is absent when the text has none, and in exports made before 28.12.2026.

- **An empty cell** is nothing between its bars, with one space: `А | | 90`. At the edge of the line the
  bar stands first or last: `| 50 | 80`, `А | 50 |`. So a bar counts when it has a space or the line's
  edge on both sides; a line with no such bar is prose. No line starts or ends with a space.
- **A merged cell** has its words in the first of the places it covers (the leftmost, the topmost); the
  others are empty cells. A heading over two columns is `Ниво | Допуск | | Вид`, a row merged over the
  whole width `Раздел I | | |`. So a merged row never ends the table, and an empty cell may be either
  empty in ДВ or part of the merged cell beside it; the text does not say which.
- **A number alone in its cell** (`1. | Иван Петров`) numbers the row; it does not begin a point.
- **Two tables one after another** have an empty line between them (`\n\n`), so rows are of one table
  only when nothing stands between them.

`murtvi.parse.normalize.table_row` writes a row, `is_table_row` tells one and `text_tables` lists the
tables.

`Version`: `span` (`{from, to?}`, half-open, open-ended when `to` is absent), `status`
(`live | repealed | voided | pending`, labels `status.*`), `cause` (`{type, dv?, by?, ruling?, from?}`
with `type` ∈ `enacted amended inserted renumbered repealed ks-voided lapsed seed`), `text?`,
`published?`, `consolidation?` (`verbatim` from an official text, `derived` by applying
amendments, `partial`, `ai` from a gated AI proposal), `lineage?` (content identity across
renumbering).

**A provision on a day** is the version whose span contains the day. When no version does, the
status is `absent` („Няма редакция“). The pages, `/api/v1/check` and the MCP tools
`get_provision`/`resolve_citation` all apply this rule.

```json
{"slug":"chl-45/al-2","label":"чл. 45, ал. 2","status":"live","date":"2024-01-01",
 "text":"Във всички случаи на непозволено увреждане вината се предполага до доказване на противното.",
 "versionSpan":{"from":"2021-06-02"}}
```

(The shape above is MCP `get_provision`'s. The export carries the raw `versions`.)

### Reference (`Reference`)

One citation in a provision's text that points to another provision or act.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | `zdvp-chl-1-al-1--r1`. Stable |
| `src`, `tgt` | `UnitRef` | `{act, path, label, slug}`. `slug: ""` = the whole act |
| `kind` | `explicit \| self \| definition \| delegation \| deadline` | |
| `quote`, `start?`, `end?` | string, int | The citing words and their offsets in the source text |
| `live` | `Interval` | When the citing text is in force |
| `intended?`, `carriedFrom?`, `waitsFrom?` | int, Date, Date | Renumbering and same-issue details |
| `kernel?` | `RefKernel` | `theorem`, `index`, `verdict` (`ok`, `inactive`, `defect:<kind>`), or `scope` (`outside`, `act`, `spent`), or `unchecked` |

The citation graph (`/api/v1/graph.json`, 25 MB) flattens all references:
`nodes: [{id:"apk/chl-6/al-4", act, label, inDegree}]` and
`edges: [{source, target, status, live}]`.

### Finding („проблем“, `Finding`)

A reference that leads, on `asOf`, to something that does not work: a provision that never
existed, was repealed or voided, is not yet in force, sits in a repealed act, or moved after
renumbering. The page is `/nahodka/<id>`.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | `zdvp-chl-151-al-1-t-7--r1`. **Stable and citable** |
| `act`, `reference` | string | Citing act and reference id |
| `src`, `tgt` | `UnitRef` | Citing and cited provision |
| `kind` | `DefectKind` | `dangling absent repealed act-repealed pending ks-voided ks-partial misdirected ambiguous orphan-delegation expired-deadline cycle`. Labels `kind.*` |
| `tier` | `proven \| probable \| signal` | Always shown |
| `asOf` | Date | |
| `brokenSince?` | `{date, cause?}` | The day the reference stopped working, and the ДВ change that did it (`cause.dv`, `cause.by`) |
| `explanation` | `{bg, en}` | One-paragraph plain explanation |
| `anchors` | `Anchor[]` | Where each fact was read: `{source: dv\|parliament\|constcourt\|derived, url, sha256?, quote?, fact?}` |
| `proof?` | `Proof` | `{module, theorem, statement, source, axioms, checked, leanVersion}`: the Lean theorem |
| `timing?` | `{case, enacted?}` | `ended-after-source`, `born-broken`, `before-coverage`, `undetermined` |
| `basis?`, `lexifinaKind?`, `range?` | | How it is known. `range`: the shared key of a signal range, counted once |
| `review?` | `Review` | AI check against ДВ: `{by:"ai", date, verdict, reason}`. Can only lift a finding to „Вероятно“ |
| `lawyers?` | `LawyerReview` | See Lawyer opinion |

Lists (`/api/v1/findings`) return a flat form, oldest break first:
`{id, act, src, tgt (labels), kind, tier, asOf, brokenSince, theorem, dv (ДВ URL), url, json}`.
The full form (`/api/v1/findings/<id>.json`) adds `trustBoundary {bg, en}`, `permalink` and
`opinions`. MCP returns `presentFinding`: `claim`/`claimBg`, `source`/`target` labels, `tierLabel`
("Probable / Вероятно"), `tierMeaning`, `trustBoundary`/`trustBoundaryBg`, `permalink`.

**Deliberate references** (`Act.deliberate`, `Deliberate`) are references the rule judges
defective but that the legislator wrote on purpose (for example a range that skips a voided
provision). They are listed apart and never counted as findings: `{reference, src, tgt, quote,
kind, rule, brokenSince?, reason {bg, en}}`.

### Lawyer opinion

Two separate things. Neither is private.

1. **`Finding.lawyers`** (`LawyerReview`): verdicts of verified lawyers (signed with КЕП, matched
   to the bar register, no conflict declared). Only these can make a finding
   „Потвърдено от юрист“: `{status, confirm, dispute, unclear, reviewers: string[], names?:
   string[], date?}`. `status` is `confirmed` when the rule in `docs/REVIEW-LAWYERS.md` is met.
2. **Open-form opinions** (`data/reviews/opinions.json`, public GitHub issues labelled
   `legal-review`): `{counts: {confirm, dispute, unclear}, opinions: [{issue, url, date, verdict:
   confirm|dispute|unclear, reading, facts: yes|no|unclear, role, conflict}]}`. They are shown on
   the finding page and never change the tier. They are served as `opinions` in
   `/api/v1/findings/<id>.json`. The list is empty as of 26.12.2026.

Accounts, passkeys, lawyer sessions, КЕП certificates, register numbers and forum identities are
private. They are not in the export, the API or MCP. `/api/account`, `/api/account/passkey` and
`/api/lawyer/*` serve the site's own forms and are not part of this contract (no CORS).
The same holds for `/api/inspect` (the panel beside a citation) and `/api/versii` (two texts of a
provision compared): their form follows the page and may change any day.

### ДВ issue (`DvIssue`) and act timeline

`{year, number, date, idObj?}`: an issue of Държавен вестник. `idObj` is dv.parliament.bg's issue
id (the same as parliament.bg's `L_Act_dv_ID`). Finding anchors (`anchors[].url`) and the `dv`
field of list items link to the exact official material on dv.parliament.bg. Display form: „ДВ,
бр. 15 от 2021 г.“

`Act.timeline`: one entry per issue that changed the act, oldest first:
`{dv: DvIssue, change: "Изменен с ЗДБРБ: 1 приложени промени", units?: string[]}`. The page for
one issue is `/akt/<slug>/izmenenia/<year>-<number>`. Changes between two days are at
`/akt/<slug>/izmenenia/mezhdu?ot=YYYY-MM-DD&do=YYYY-MM-DD`.

### Day (point in time)

Every act and provision can be viewed on any day: `/akt/<slug>?den=YYYY-MM-DD`,
`/akt/<slug>/<unit…>?den=…`, and a part of a long act's text at
`/akt/<slug>?den=…&chast=N` (`chast=vsichki` for all of it; `/akt/<slug>/tekst` answers 308). Internally this is the cached
route `/akt/<slug>/den/<day>/…`, which redirects to the public `?den=` URL. MCP: `date` on
`get_act`, `get_provision`, `resolve_citation`, `list_findings`, `validate_citations`. API:
`/api/v1/check?date=`. The Markdown twin of a provision takes `?den=` as well. A finding is active
on a day per `findingActiveAt` (lib/legal/timeline.ts). Seeded acts are known only from
`knownFrom(act)`: before that day, answers are `before-seed`/`unchecked`, never a verdict.

**What can be said about a day** (`lib/legal/day-scope.ts`, `dayKnowledge`). Problems are judged on
one day, `asOf`:

- `as-of`: the judged day;
- `past`: today's problems wound back. A problem already fixed before `asOf` is not in the data, so
  an empty list on a past day does not mean there was none, and the pages and MCP
  (`findingsNote`) say so;
- `before-coverage` (before `knownFrom`), `before-act` (before the act's first provision took
  effect) and `after-data` (after `asOf`): no text and no list of problems is shown, only the reason
  and the nearest known day.

Changed in December 2026: a day after `asOf` used to be answered like `asOf` itself. Now
`/api/v1/check` answers `after-data`; MCP `get_act`, `get_provision` and `resolve_citation` answer
`status: "unknown"` with `reason` (`after-data` or `before-coverage`), `nearestKnownDay` and `note`,
without text or findings; `list_findings` answers an `error` for a day after `asOf` and leaves out
acts not yet known on the day. Without a date, a check runs on today or on `asOf`, whichever is
earlier.

### Committee

The lead committee of the National Assembly for an act, from parliament.bg
(`data/registry/committees.json`). `/api/v1/digest?committees` →
`{assembly: "52-ро Народно събрание", committees: {<id>: {name, url, assembly, current}}, acts:
{<slug>: {committee: <id>, evidence: string[]}}}`. In lists: `committee` on act items and the
`komisia=<id>` filter. Page: `/komisii`. A committee's digest (`digest?committee=<id>`) holds every
problem of its acts; the cap of 500 entries cuts only the oldest ДВ issues.

### Coverage

What the corpus holds and what it does not. Per act: `ActSummary.coverage`, `ActSummary.kernel`,
and `source` on list items. For the corpus: `index.totals` (curated), `index.totalsAutomatic`, and
`index.heldBack` (laws in force not published, each with `{slug?, title, short, reason:
failed-steps|no-html-base|no-base|build-error, steps?, failedSteps?, detail?}`). The `/pokritie`
page also reads each act's consolidation summary (`getConsolidation`: `seed`, `baseInForce`,
`unknownBase`, `annexes`, `steps`). The API exposes only the resulting `source`.

### Check results

`/api/v1/check?q=<citation>&date=` and the „Провери“ page return `result.type` ∈ `empty unparsed
bad-date no-act uncovered ambiguous before-seed after-data verdict`. A `verdict` carries `verdict` (`ok
act-repealed dangling repealed ks-voided pending absent ambiguous`, labels `check.verdict.*`),
`tier` (the backing finding's tier, else `signal`), `text`, `version`, `source`, `href` (page on
that day), `kernel {theorem, lemma, verdict, agrees}` and `trustBoundary`. `uncovered` means the act
is outside the corpus: nothing is claimed. `after-data` (`{date, asOf, act, label, href}`) means
the day is after the data's: nothing is claimed either. `POST /api/v1/check-decree {text, date?}` applies this
to every citation in a penalty decree: `result {type: decree, date, dateSource, dates, links:
[{citation, count, result, later}]}`. The text is at most 20,000
characters, as in the form and MCP `check_decree`; a longer one is a 413 (until December 2026 text
of up to 40,000 was cut to the first 20,000). The text is never logged or stored.

### Search results

`/api/v1/search?q=&limit=&offset=|page=&mode=instant` (docs/SEARCH.md): `jump` (a citation →
`{act, slug, label, exact, url}`), `acts`, `findings` (first page only), `hits` (`{act, short,
slug, label, snippet, marks: [[start, end]], historic, day?, url}`;
a `historic` hit's `url` opens the provision on `day`, when its words were in force), `total`, `understood`,
`suggestion`, `within`. Every item has an absolute `url`.

Optional parameters: `act`, `kind` (each may repeat, or commas), `status=in-force|historic`,
`problems=1`, `group=article`. Added fields: `page`, `pages`, `day`, `issue {year, number, date, acts}`,
`layout`, `outside [{short, title, reason: held-back|not-covered}]`, `also`, `inActs [{act, short,
count}]`, `findingsTotal`; on a hit `day`, `status`, `trail [{slug, label, heading}]`, `more`,
`problems`, `via` (the law's phrase that found it, when it does not say what was typed); on a provision
`status`. `alsoHits` (at most three hits with `via`, when the first hits all say what was typed) and
`later [{act, short, from}]` (with a day: acts whose texts here start after it). `den=YYYY-MM-DD`
searches the texts in force on that day. `top` may also be `issue` or `finding`. The `url` of a historic
hit, and of everything when the query names a day, carries `?den=`.

## Public surfaces

| Surface | URL | Returns | Cache | Limit / min |
| --- | --- | --- | --- | --- |
| Index | `/api/v1/index.json` | `Index` | static until deploy | none |
| Act | `/api/v1/acts/<slug>.json` | `Act`; 404 `{error}` | static | none |
| Finding | `/api/v1/findings/<id>.json` | `{finding, demo, trustBoundary, permalink, opinions}`; 404 `{error}` | static | none |
| Graph | `/api/v1/graph.json` | `Graph` | static | none |
| Schema | `/api/v1/schema.json` | JSON Schema 2020-12 | static | none |
| OpenAPI | `/api/openapi.json` | OpenAPI 3.1 | static | none |
| Acts list | `/api/v1/acts?q&vid&problemi&defekt&komisia&tip&izvor&ot&do&podredba&red&limit&offset` | `{demo, asOf, filter, total, limit, offset, acts}` + `Link` | 5 min / CDN 1 h | 120 |
| Findings list | `/api/v1/findings?akt&komisia&vid&problemi&defekt&ot&do&limit&offset` | `{demo, asOf, filter, total, limit, offset, findings}` + `Link` | 5 min / CDN 1 h | 120 |
| Search | `/api/v1/search` | see above | 5 min | 120 |
| Check | `/api/v1/check` | see above | 1 min | 60 |
| Decree | `POST /api/v1/check-decree` | see above | no-store | 20 |
| Digest | `/api/v1/digest?since&lang&format=md\|json&committee` | Markdown or `{since, entries: [{kind, id, date, title, summary, url}]}` | 5 min | 120 |
| MCP | `/mcp` (Streamable HTTP, JSON-RPC, no auth) | 8 tools, below | none | 60 |
| Markdown twins | `/akt/<slug>.md`, `/akt/<slug>/<unit>.md[?den=]`, `/nahodka/<id>.md` | `text/markdown` | CDN 1 day | none |
| LLM files | `/llms.txt`, `/llms-full.txt` | plain text: totals, tiers, interfaces, acts (+ every finding) | static | none |
| Feeds | `/feed.xml`, `/feed-en.xml` | Atom | — | none |
| Bulk data | GitHub releases `data-vYYYY.MM.DD`: export tar, sources tar, SQLite (`acts, units, versions, refs, findings, meta`), `DATASET.md`, `SHA256SUMS`. Mirrored to Hugging Face `alethialabs/koigonapisa` (Parquet). `export-*` pre-releases are the store the site reads, not data releases | | | none |

Common to all JSON endpoints: CORS `*` (preflight allows `Content-Type`; `Link`, `RateLimit-*`
and `Retry-After` are exposed). Errors are `{"error": "<sentence>"}` with 400, 404, 413 or 429.
Unknown paths under `/api/v1` are also JSON 404s. Rate-limited answers carry `RateLimit-Limit`,
`RateLimit-Remaining` and `RateLimit-Reset`. A refusal is 429 with `Retry-After`. List paging:
`limit` 1–500 (default 100; invalid values fall back to the default), `offset` ≥ 0, and an RFC 8288
`Link` header (`first, prev, next, last`). Act and finding pages advertise their twins with
`<link rel="alternate" type="application/json|text/markdown">`.

### MCP tools

`initialize` → `serverInfo {name: "koigonapisa", version}`, `instructions` (quote the tier and
trust boundary). Every tool is read-only. Answers come as `structuredContent` plus the same JSON
as text. An answer with `error` (unknown act, unreadable path …) has `isError: true`.

| Tool | Input | Output (top-level keys) |
| --- | --- | --- |
| `search` | `query`, `limit?` (≤ 50) | `{query, results: [{type: act\|finding\|provision, id, title, snippet?, url, tier?, trustBoundary?}], total}` |
| `get_act` | `slug`, `date?` | `{summary, date, timeline, provisions: [{slug, label, heading, status}], findings, url}` |
| `get_provision` | `act` (slug or abbreviation), `path` (slug or „чл. 5, ал. 1“), `date?` | `{exact, act, actTitle, actShort, provision, slug, date, status, text, versionSpan, references, findings, findingsCitingThis, url}` |
| `resolve_citation` | `text`, `date?` | `{input, date, parsed, resolved, exact?, leadsTo, reason?, …provision fields}` |
| `check_decree` | `text`, `date?` | `{result}` as `/api/v1/check-decree` |
| `validate_citations` | `text`, `date?` | `{date, citations: [{citation, flag: ok\|invented\|repealed\|act-repealed\|ks-voided\|pending\|absent\|uncovered\|unchecked, reason?, theorem?, url}], problems, note}` |
| `list_findings` | `act?`, `tier?`, `kind?`, `curated?`, `date?`, `limit?` (≤ 200), `offset?` | `{date, total, offset, limit, findings}`. Pass `curated: true` to match the headline totals |
| `get_finding` | `id` | `{finding}` (full: with `proof`, `anchors`, `brokenSinceCause`, `reference`) |

## Stable URLs

These never change meaning. A redesign may restyle them but keeps them working; when one has to
move, it gets a 308 redirect (`lib/redirects.ts`).

| URL | What |
| --- | --- |
| `/` | Home |
| `/akt/<slug>` | Act (`?den=` for a day) |
| `/akt/<slug>/<unit…>` | Provision, e.g. `/akt/zdvp/chl-189z`, `/akt/zzd/chl-45/al-2` (`?den=`) |
| `/akt/<slug>/tekst` | 308 to `/akt/<slug>`, which holds the text (`?chast=`) |
| `/akt/<slug>/izmenenia`, `/akt/<slug>/izmenenia/<year>-<number>`, `/akt/<slug>/izmenenia/mezhdu?ot=&do=` | ДВ timeline, one issue, changes between two days |
| `/nahodka/<id>` | Finding (the permalink in every API answer) |
| `/aktove` | Acts with the list filters |
| `/tarsene?q=` | Search |
| `/proveri?q=&den=`, `/proveri/np` | Check a citation, check a penalty decree |
| `/komisii`, `/pokritie`, `/metodologia`, `/rechnik`, `/danni`, `/za-proekta`, `/za-yuristi`, `/forum`, `/podkrepa` | See the page inventory |
| `*.md`, `/api/v1/*`, `/mcp`, `/llms*.txt`, `/feed*.xml` | Machine surfaces above |

English pages were removed. `/en/...` answers 308 to the Bulgarian URL (`lib/single-locale.ts`).

## Page inventory

The pages are server components that read the export through `apps/web/lib/data.ts`. They do not
call the HTTP API, but the API returns the same data. "Endpoint" names the public equivalent for
each page's data.

| Route | Data it needs (lib/data.ts and helpers) | Public endpoint / tool |
| --- | --- | --- |
| `/` | `getIndex()` totals, curated findings by age (`latestBreaks`, `broken-age`, `buckets`) | `index.json`; `findings?vid=kurirani` |
| `/aktove` | `getIndex().acts`, filters (`list-query`, `act-facets`), sort columns (`leaderboard`) | `/api/v1/acts` (same filters and `podredba`) |
| `/akt/<slug>` | `getAct`/`getActLight`, `findingsForUnit`, committee, consolidation, day (`?den`), the text by parts (`?chast`, `reader-html`) | `acts/<slug>.json`; MCP `get_act`; `/akt/<slug>.md` |
| `/akt/<slug>/<unit…>` | `getUnit`, `childUnits`, references, `findingsForUnit`, findings citing it, version on the day | `acts/<slug>.json` (units, references); MCP `get_provision`; `.md?den=` |
| `/akt/<slug>/izmenenia[/<issue>\|/mezhdu]` | `getAct` timeline, versions by cause (`legal/changes`) | `acts/<slug>.json` (`timeline`, `versions[].cause.dv`) |
| `/nahodka/<id>` | `getFinding`, `getAct` (source and target text), `lawyer-dossier` (target history), `opinionsFor`, range siblings, trust sentence | `findings/<id>.json`; MCP `get_finding`; `/nahodka/<id>.md` |
| `/problemi` | `getActsLight` findings (`lib/problem-list`, shared with the API), a range once, curated acts by default | `/api/v1/findings` with the same parameters |
| `/tarsene` | `searchEverything` | `/api/v1/search` |
| `/proveri` | `getDataset`, `checkCitation` | `/api/v1/check`; MCP `resolve_citation` |
| `/proveri/np`, `/proveri/np/doklad` | `getActsLight`, `knownFrom`, decree reader (runs in the browser; only citations and dates are sent) | `POST /api/v1/check-decree`; MCP `check_decree` |
| `/komisii` | `getActsLight`, `committees` | `/api/v1/digest?committees`; `acts?komisia=` |
| `/pokritie` | `getActsLight`, `getConsolidation`, `index.heldBack`, `totals` (`lib/coverage`) | `index.json`; `acts?izvor=` (`source`) |
| `/metodologia` | one real problem as the example (`lib/method`), deliberate references, `data/registry/corrections.json` (`lib/corrections`) | `findings?vid=kurirani`; `acts/<slug>.json` (`deliberate`); the corrections: the file in the repository and the data release |
| `/danni` | `getIndex()` totals and coverage, `data/export.json`, `lib/rate-limit` | `index.json` |
| `/rechnik` | `lib/glossary/terms.json` | none: the file in the repository |
| `/za-proekta`, `/podkrepa[/blagodarim\|/sprete]` | static, `lib/support`, `lib/donate-cancel` | none |
| `/za-yuristi`, `/za-yuristi/vhod`, `/za-yuristi/odobri`, `/za-yuristi/proverka/<id>` | lawyer sign-in and review (private: `lib/lawyer*`, `accounts`); the public part is `getAllFindings`/`getFinding` | none (private) |
| `/forum`, `/forum/novo`, `/forum/t/<id>`, `/forum/problem/<id>` | forum store (accounts), `getFinding` for the problem thread | none (private, `NEXT_PUBLIC_FORUM`) |
| `/opengraph-image` and per-page images | totals, act and finding summaries | none |

## Changing the contract

- Adding a field or an endpoint is allowed. Document it in `openapi.ts` and here, and extend
  `scripts/smoke-api.mjs`.
- Renaming or removing a field, changing a type or the meaning of a value, or moving a URL needs
  a new version (`/api/v2/…`, a new MCP tool name, or a 308). The old form keeps working.
- The export schema changes in `packages/schema` together with the pipeline (`pipeline/`). The
  site parses every act with the zod mirror, so a break fails the build instead of rendering
  garbage.
