<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Search

One engine answers the home search bar, the ⌘K palette, the results page `/tarsene` and the API
`/api/v1/search`; the MCP `search` tool uses its citation and full-text part. It is our own code (`apps/web/lib/search*.ts`), runs
in the site's one Node process, keeps the index on disk and needs no service, no dependency and no
spend.

## What a query gets

One call, four groups (`lib/search-engine.ts`):

| Group | What | Examples |
|---|---|---|
| `jump` and `provisions` | the provision a citation names, typed in any order and spelling; then its parts, or the articles that share its number | „чл. 189з ЗДвП“, „189з здвп“, „ЗДвП 189з ал. 2“, „здвп чл 189з, ал 2, т 1“, „§ 5 ПЗР ЗППЦК“, „ЗППЦК § 5 ПЗР“, „chl 45 zzd“, „чл. 45 от Закона за задълженията и договорите“ |
| `acts` | by abbreviation, slug, title words (each a prefix), nickname; with a typo; in Latin letters | „ЗДвП“, „здвп“, „zdvp“, „ЗДПВ“, „закон за движ по път“, „кодекса на труда“, „трудовия кодекс“, „zakon za dvizhenieto“ |
| `findings` | the problem named by its id; the problems of the cited provision or of the act asked for; those whose explanation has the words | „189з здвп“, „ЗДвП“ |
| `hits` | full text of every version of every provision, ranked, with highlighted snippets | „наказателно постановление“, „nakazatelno postanovlenie“, „обжалвне“ (typo), „ЗДвП глоба“ (only in ЗДвП) |

What else a query says (`lib/search-query.ts`, read before anything is searched):

| Field | What | Examples |
|---|---|---|
| `day` | a day beside an act or a citation: the links open the text of that day. A year or a month alone is its last day. Beside plain words only „към“, „в сила“ and „в редакция“ make it a day: then the texts in force on it are searched, and `later` names the acts whose texts here start after it | „здвп към 2015“, „чл. 5 здвп 01.02.2015“, „данъчен кредит към 1.1.2012“ |
| `issue` | an issue of Държавен вестник, with the acts it changed | „ДВ бр. 55 от 2026“, „дв 55/2026“ |
| `layout` + `understood` | typed with the other keyboard layout on (BDS, phonetic, both ways). Taken only when the query as typed has few words of the corpus and the other reading nearly only such | „kewijfxud“ → „неустойка“ |
| `outside` | an act asked for that the corpus does not have (`not-covered`), or has held back (`held-back`, from `index.heldBack`). No other act with the same letters is opened for it | „чл. 79 ЗС“ |
| `provisions` without `jump` | an article with no act: in the acts that have it, the codes first | „чл. 45“ |
| `also` | the law's words searched besides a standard or professional one | „шофьорска книжка“ → „свидетелство за управление“, „цесия“ → „прехвърли своето вземане“ |
| `via` on a hit, `alsoHits` | the hit was found only by the law's words; the best three of those, when the first hits all say what was typed | „заплата“ → КТ чл. 270, by „трудово възнаграждение“ |
| `within` | one act, by its abbreviation or its full name, at the start or the end | „давност в ЗЗД“, „неустойка Търговски закон“ |

Quotes and operators (`readSyntax`):

| Typed | Means |
|---|---|
| „добри нрави“, "добри нрави" | these words side by side (in any inflection); several pairs, all of them. Every provision with the words is read, not only the best ranked |
| "неустойка" | this word: no synonym, no completion, no spelling |
| наем ИЛИ аренда, OR, \| | either |
| кражба -взлом, НЕ взлом, NOT взлом | articles without the word |
| цесия И длъжник, AND, + | both, which is what a query means anyway |

The operators are capitals, so that „или“ and „не“ in a sentence stay words.

An address of this site or a problem's id opens it.

Also: `understood` (the query transliterated from Latin letters, or typed on another layout), `suggestion` („Може би …?“, when
a word matched only with a typo), `within` (the act a query was limited to because it started or
ended with the act's abbreviation), `top` (`jump`, `act`, `issue` or `finding`: what Enter opens straight away).

- **Citations** (`lib/search-cite.ts`) are rewritten into the form the strict parser
  (`lib/legal/citation.ts`) reads, then checked against the act's units: when the act has no such
  provision the jump goes to the closest one above it, with `exact: false`. A § without its zone
  finds the one § the act has under that number. The act words go through the act matcher, so
  nicknames and typos work in citations too. Of „т. 1 и 3“, „ал. 1 – 3“, „чл. 45 и сл.“ the first is
  opened; „изр.“, „предл.“ and „пр. 1“ are read over; „78/3 ГПК“ is ал. 3; „чл. 29б“ where there is
  none goes to чл. 29. `/tarsene` redirects an exact citation to the
  provision.
- **Normalisation** (`lib/search-text.ts`): lower case, accents off („ѝ“ → „и“; „й“ stays), the
  Cyrillic look-alikes the ДВ prints inside Latin words, and Latin → Cyrillic by the streamlined
  system read backwards plus the usual informal spellings („j“ ж, „4“ ч, „w“ в, „y“ ъ or й).
  A Latin word is searched both as written (Latin terms in the texts: „IBAN“) and transliterated.
- **Stemming**: Savoy's light stemmer for Bulgarian (articles, plurals, final vowels, the mobile
  ъ/е), applied to the texts and to the query; „търговец“ and „търговци“, „лице“ and „лица“, „съдебен“
  and „съдебния“ meet. A word the texts do not have is searched by the word it is made of
  (`derivedFrom`: „клеветник“ → „клевета“).
- **Typos**: a word with no exact term gets the terms within its edit distance (Damerau, one typo
  up to 7 letters, two above; transliteration pairs а/ъ, у/ъ, ж/й, и/й cost nothing), searched
  in buckets by first and by second letter, so a typo in either is found.
- **As you type** (`mode=instant`): the last word also matches every term it starts (the 12
  commonest).
- **The dictionary** (`data/search-lexicon.json`, read by `lib/search-lexicon.ts`): the words lawyers and
  people use → the words of the law, 170 entries. See „The dictionary“ below.
- **Ranking** (`lib/search-rank.ts`): an article is read as a whole. A query becomes concepts (a word
  with its forms and typos, or a dictionary entry with its alternatives); an article must cover
  enough of them together with its chapter's headings and its act's title, so „глоба“ in ал. 1 and
  „скорост“ in the heading count. Its provisions are then scored by BM25 (k1 1.2, b 0.75) of their
  own text and of the article, times: how typical the topic is of the act, the act's title, in how
  many of the article's provisions the whole query stands, how
  often other provisions cite it; less for automatic and repealed acts, for text not in force, for
  transitional provisions, annexes and headings. „Закон“, „кодекс“ and the like are not searched
  beside other words. Of a provision's versions, the one that says a word
  most counts, so ten amendments do not make it ten times more relevant; and a word only an earlier text has
  weighs half a word of today's, in the match and in the provision's length, so an article amended often is not
  ranked lower as a long one. The first 80 are re-read
  for words side by side and for headings that say the query. A chapter whose heading
  is the question („Подкуп“) puts its first articles forward even where they do not repeat its words,
  the first the most; so does an act whose title is the question. A text that starts by defining the
  words asked for („Данъчен кредит е …“) and a number with its unit („20 на сто“) count more. When nothing covers the whole query the closest come, marked `partial`. The weights (`T`)
  are set by hand: tuning them on the open queries of the evaluation set raised those and lowered
  the holdout. Acts are ranked as before: abbreviation exactly
  (100), slug, abbreviation prefix, one typo (88), among a few words (86), title or nickname (50–80).

## The dictionary

The readers are mostly lawyers, and nobody reviews the list by hand, so it holds only what the acts
themselves can prove. An entry has `from` (matched by stem, the longest first), `to` (phrases of the
law searched besides it), `source` (the provisions, `act/slug`, where a phrase of `to` stands word for
word; their acts rank higher) and `basis`: `law` (the act has both words), `abbreviation` (НП, АУАН, УПИ,
ОВОС), `usage` (the standard word, „шофьорска книжка“, or the professional one, „цесия“, „Павлов иск“)
or `pin`. `tests/search-lexicon.test.ts` reads every source in the certified export: it must exist, be in
force and say the phrase. An amendment that changes the law's words fails the test, and the entry is
then brought in line. No slang, no regional words, no guesses, and no word that has another meaning in
the law.

**What was typed comes first.** A hit that says every word of the query is always before one found
through the dictionary, however well that one scores. A dictionary hit carries `via`, the phrase that
found it.

**Three pins** remain, provisions put first because the data keeps them from being found: ЗАНН чл. 82
and чл. 34 (давност; their text is missing in the export) and чл. 59 (обжалване на наказателно
постановление; it says „актовете по чл. 58д“ and the export has it under no chapter). Remove each when
the data has it.

`core` lists the codes and laws most cited, `outside` acts people ask for that the corpus may not have;
one that it has by now is skipped. Abbreviations in use that are not the corpus's own („ЗДС“, „ЗАПСП“,
„ЗКНВП“) are in `ABBREVIATIONS` (`lib/search-acts.ts`), the act usually meant first.

## The index

Built by the site, not by the export, in the one pass over the acts that writes the data layer's
cache (`lib/data.ts`, docs/RENDERING.md): `next build` writes it into `MURTVI_CACHE_DIR`, and the
Dockerfile ships that directory in the image, so a new container answers its first query without
reading an act. Files (`lib/search-disk.ts`): `terms.json` (the sorted vocabulary, each term's
postings range, document count and commonest written form), `postings.bin` (doc id, weight
pairs), `lengths.bin`, `docs.bin` + `offsets.bin` (what a hit shows, every text it had and when), `meta.bin` + `meta.json` (each
provision's parent, article, whether it is in force and how often it is cited) and
`units/<act>.json` (each act's units in document order, for citations).

In memory: the term dictionary and vocabulary, document lengths and offsets, a 24 MB LRU of
postings and a 256-entry LRU of ranked lists (so the next page and the same query typed again are
free). Texts are read from disk for the hits shown.

A query's time does not grow with the length of one provision. ППЗДДС приложение № 12 has 47 000
characters and 17 texts, and every query that met it read and stemmed them all. So `docs.bin` keeps
each document in two parts, today's text and all it ever had, and the second is read only when today's
text does not answer. For a text longer than `LONG` (8 000 characters) the index also has its words
and where each first stands; the re-ranking reads its first piece, and the excerpt is cut where the
first of the words is. Only words between quotes still need the whole text, and of a long one only
when it has all of them. `tests/search-long.test.ts` counts the characters stemmed.

## Engine choice

The constraints: one Azure Container App with 1 vCPU and 2 GiB, Node with a 1 GiB heap that the
page cache and the act LRU already share, the web-memory budget (docs/RENDERING.md), 396 acts and
315 279 provisions with every historical version (28.12.2026), the index built in CI and shipped in the image,
no service and no spend. And the quality bar above: Bulgarian stemming, citations, transliteration,
typos.

Measured by `.github/workflows/search-bench.yml` (`apps/web/bench/search-engines.ts`): every
engine gets the same documents (every searchable unit, the stemmed text of all its versions), the
same queries (the golden set's 61 at the time, the last word completed as in a search box) and a V8 heap limit; GitHub Actions runner, 24 December 2026.

| Engine | heap limit | build | index | heap after GC | peak RSS | p50 | p95 | queries answered |
|---|---|---|---|---|---|---|---|---|
| **ours** (on disk) | 256 MB | 23 s | 272 MB on disk (texts included) | **27 MB** | 490 MB | 3.0 ms | 9.7 ms | **54/61** |
| ours | 1 GB | 23 s | 272 MB | 38 MB | 524 MB | 2.7 ms | 9.6 ms | 54/61 |
| SQLite FTS5 (`node:sqlite`) | 1 GB | 30 s | 169 MB (no texts to show) | 10 MB | 393 MB | 0.09 ms | 12 ms | 26/61 |
| MiniSearch 7 | 1 GB | 36 s | 63 MB serialised | 455 MB | 1 199 MB | 11 ms | 544 ms | 36/61 |
| Orama 3 | 1 GB | – | – | out of memory | – | – | – | – |
| Orama 3 | 6 GB | 49 s | 416 MB serialised | 1 547 MB | 2 807 MB | 60 ms | 71 s | 53/61 |
| FlexSearch 0.7 | 1 GB | 38 s | 169 MB exported | 593 MB | 1 622 MB | 0.3 ms | 63 ms | 44/61 |

289 213 documents (every searchable unit of the 356 acts of that day; the export of 28.12.2026 has 396). Peak RSS includes reading the export's
acts, which every engine does once. „Queries answered“ counts golden queries with at least one
result; the others are citations and act names, which only ours reads — FTS5, MiniSearch and
FlexSearch get the same stemmed words and still miss the typos and Latin spellings. Run
[51490686476](https://github.com/bobikenobi12/koigonapisa/actions/runs/51490686476); an earlier run on a
faster runner ([51487096856](https://github.com/bobikenobi12/koigonapisa/actions/runs/51487096856)) gave the same order with every time about a third lower (ours: build 13 s, p95 5.8 ms).

- **Ours** (`lib/search-disk.ts`): the inverted index the site already had (#137), extended. On
  disk, so the heap holds only the dictionary; the build is part of the data layer's one pass.
- **SQLite FTS5** (`node:sqlite`, built into Node 24, no package): on disk too and the fastest
  per query, but it has no Bulgarian stemmer (we would feed it pre-stemmed text, as here), no typo
  tolerance (spellfix1 is not in Node's build), no transliteration, and `snippet()` would highlight
  the stemmed text, not the text people read. Everything that makes search good here would still
  be our code around it, plus a second store of the texts and an experimental Node API.
- **MiniSearch, Orama, FlexSearch**: in memory. They hold the whole corpus's postings (and
  MiniSearch and Orama their documents) on the heap the pages need, rebuilt or deserialised at
  every start; with the site's 1 GB heap Orama runs out of memory, and MiniSearch and FlexSearch would take half of it (455–593 MB kept after GC) before the first page is drawn; their p95 on our queries is 63–544 ms. Their typo and prefix features are
  what we added in ~200 lines.
- **Meilisearch, Typesense, Tantivy (as a server)**: a second process or container, its own
  memory (Meilisearch maps the index and wants more RAM than the container has to spare), an
  indexing job and a deploy of their own. Not measured: they fail the single-container,
  no-service constraint before quality is asked.
- **Algolia** and other hosted search: paid, and the corpus would leave our infrastructure.

So we kept the lightest engine that meets the bar: ours, on disk, no dependency.

## Quality: the golden set

`apps/web/tests/fixtures/search-golden.json`: 62 queries people type — citations (20), abbreviations
(9), typos (6), transliteration (6), nicknames (7), full text (11), as you type (3) — each with what
must come first (the jump, the first act, an act among the first hits, the suggestion).
`tests/search-golden.test.ts` runs them on the certified export in CI (`web.yml`, every push), with
the warm-path latency: p95 of the best of three rounds, within 75 ms on
the usual runner (scaled by a calibration loop, never over 112 ms). A case is skipped only when an act it names is not in the
export.

On the certified export of 24.12.2026 (356 acts then, 396 now; run [51487257482](https://github.com/bobikenobi12/koigonapisa/actions/runs/51487257482)):
**all pass**; the whole engine (all four groups, the ranked-list cache off) answers in
7–9 ms at the median and 20–50 ms at p95 over every query plain and as typed (runner to runner).
On the site's one vCPU expect about twice that.

## Quality: the evaluation set

The golden set says what must never break; `apps/web/tests/fixtures/search-eval.json` says how good
the search is: 854 queries of 22 kinds, each with the article, act or answer it should find and why
(checked against the corpus). A topic query passes when an expected article is among the first five
different articles, or in `alsoHits`, which is shown beside them. `tests/search-eval.test.ts` runs them on the certified export and fails when a
kind falls under its floor (`FLOOR`); a floor is raised when the engine improves and lowered only knowingly, with the reason beside it.
A third of the queries are a holdout: tune on the others, look only at the holdout's rate.
`node bench/search-eval.ts <site> <cache dir>` (through jiti) asks a running site instead.

On the certified export of 27.12.2026 (380 acts then, 396 now), the same 854 queries against the engine before the lawyer-first
work ([52100323657](https://github.com/bobikenobi12/koigonapisa/actions/runs/52100323657)) and now
([52101681353](https://github.com/bobikenobi12/koigonapisa/actions/runs/52101681353)):

| Kind | Queries | Before | Now |
|---|---|---|---|
| citation | 150 | 86% | 99% |
| citation without an act | 8 | 100% | 100% |
| act by name or abbreviation | 90 | 84% | 100% |
| phrase in quotes | 17 | 100% | 100% |
| ДВ issue | 13 | 85% | 100% |
| professional term | 117 | 62% | 69% |
| quotes with operators | 10 | 50% | 90% |
| inside one act | 15 | 93% | 100% |
| words in force on a day | 5 | 0% | 80% |
| number with its unit | 10 | 80% | 90% |
| topic („срок за обжалване …“) | 174 | 78% | 78% |
| question | 20 | 65% | 70% |
| everyday words | 78 | 80% | 71% |
| typo | 16 | 81% | 81% |
| inflection | 11 | 91% | 100% |
| transliteration | 33 | 88% | 91% |
| wrong keyboard layout | 21 | 95% | 86% |
| all | 854 | 81% | 86% |
| the holdout alone | 299 | 77% | 83% |

Everyday words and the wrong layout (whose queries use such words) lost on purpose: the slang and the
entries no act proves are out of the dictionary. Their floors were lowered that once. A topic query now
also passes through `alsoHits`, which the engine before did not have.

The export of #271 (six acts with their texts since the promulgation) lost two transliterated queries. The cause was
BM25's length, which took a provision for as long as all its versions' words together: ЗУТ чл. 148 went from 685 words
to 919 with not a word of it changed today ([52909492437](https://github.com/bobikenobi12/koigonapisa/actions/runs/52909492437),
one mechanism switched at a time). With earlier texts at half weight (#276) the same export gives 30 of 33 again, and
744 of 856 in all, where it gave 739.

„Разрешение за строеж“ did not have ЗУТ чл. 148 among its first five. An article now gains by the number of its
provisions that say the whole query, and a paragraph that begins with the query's words gains more
([52990475742](https://github.com/bobikenobi12/koigonapisa/actions/runs/52990475742), fourteen settings on the export of
28.12.2026): 748 of 856 instead of 742, the holdout 254 of 299 instead of 250, no kind lower. ЗУТ чл. 54 and 153 still
stand before чл. 148; the settings that moved it further lost other queries.

The golden set passes, p50 15 ms and p95 63 ms on the runner. The queries were written by the author
of the engine, not taken from what visitors type; the log below is to change that. Still weak: topics
whose main article does not say the topic („предварителен договор за имот“, „регистрация на марка“),
long questions („кога трябва да ми платят заплатата“), and terms of doctrine the codes do not use
(„установителен иск“, „солидарна отговорност“).

The same test prints the articles in force without a word of text in any version (90 on that export:
КТК 33, ЗАНН 20, ЗОСИ 17 and others). No search can find those.

## The log

What people search and do not find is the best list of what to improve. The log is off unless
`SEARCH_LOG=on`. It needs no token and no store of its own.

**What is counted** (`lib/search-log.ts`): a finished search, the first page of `/tarsene` or of
`/api/v1/search` without `mode=instant`. Never the box while someone types, and never the text of a
checked decree or citation (`/api/v1/check*`): those pages promise that nothing is kept, and their code
does not call the log.

**What is kept**: for each day, the number of searches that found something, found only some
of the words, or found nothing; what kind of thing came first (`text`, `provision`, `act`, `issue`, `problem`;
what the reader then opened is not known), which act or article it was; how many results there were
and how long they took, both in steps (`<10`, `<100`; `<50` ms, `<100` ms …); and the words of the searches
that found nothing or only some words, with how many times each. No address, browser, cookie, session, account or
hour: a count is only of a day. **The words of a search that found what it asked for are not kept**: the privacy
notice says so. The words are kept folded, at most 80 characters (a longer text is only counted), after
`maskQuery` (`lib/search-log-mask.ts`) replaces e-mail and web addresses, streets, dates, number plates,
numbers of five digits or more (ЕГН, ЛНЧ, ЕИК, telephones, accounts), names after „г-н“, „г-жа“, „адв.“
and the like, and names by their capitals or surname ending when the acts do not have the word. A query that is only
such things is not kept. A mask is not a proof: a surname that is also a word of the law can pass, which
is why the log is private and short-lived.

**Where**: the counts are held in memory and printed on the container's standard output as lines of JSON
(`{"event":"search-log","day":…}`) at 00, 06, 12 and 18 o'clock UTC and when the server stops, never at the
moment of a search, so that the time Azure adds to a line is not the time of one. A server that is
killed loses at most six hours. At most 2000 different queries a day for each server. Azure keeps the lines only when the
Container Apps environment sends them to a Log Analytics workspace; **on 28.12.2026 it sends them
nowhere** (`appLogsConfiguration.destination` is null), and then the log is lost however `SEARCH_LOG` is set.

**Switching it on** (once; the workspace takes the console lines of every app of the environment, not
only these):

```sh
az monitor log-analytics workspace create -g koigonapisa -n koigonapisa-logs -l germanywestcentral --retention-time 30 --quota 0.1
az containerapp env update -g koigonapisa -n koigonapisa-env --logs-destination log-analytics \
  --logs-workspace-id "$(az monitor log-analytics workspace show -g koigonapisa -n koigonapisa-logs --query customerId -o tsv)" \
  --logs-workspace-key "$(az monitor log-analytics workspace get-shared-keys -g koigonapisa -n koigonapisa-logs --query primarySharedKey -o tsv)"
az containerapp update -g koigonapisa -n koigonapisa --set-env-vars SEARCH_LOG=on
```

Off again: `--remove-env-vars SEARCH_LOG`. The first 5 GB a month of an Azure billing account and the first 31 days of
keeping are free; these lines are a few megabytes, and the quota stops the workspace at 0.1 GB a day.

**Retention**: the workspace's, 30 days. Never more than 90, which is what the privacy notice promises.

**What it gives**: `node scripts/search-log-report.mjs [--days 30]`, for whoever is signed in with `az`: how many searches
found nothing, the most frequent queries without a result, all the kept queries, what came first, by day. It
prints people's words: run it on your own machine, never in a workflow of this public repository.

The privacy notice („Защита на личните данни“, `messages/bg.json`) says all this in three sentences. Change both
together.

## API

`GET /api/v1/search?q=…&limit=20&offset=0` (or `&page=`), `&mode=instant` for as-you-type. Rate
limit 120 a minute per client. Filters of the hits: `act` and `kind` (repeat or commas),
`status=in-force|historic`, `problems=1`; `den=YYYY-MM-DD` (the texts in force on that day);
`group=article` gives one hit per article with `more`, and
`inActs` the acts with most hits. A `page` past the last is the last (`page`, `pages` in the answer).
A hit whose words are not in today's text links to a day they were in force (`?den=`). Every item carries a `url`. An article whose text is
in its paragraphs shows the text of one of them, named in `part` („ал. 2“): in a hit the one that says most of
the words, for a citation the first. Described in `/api/openapi.json` and
`/llms.txt`. Example: `/api/v1/search?q=189з+здвп`.

## Interface

Code: `apps/web/components/search/`. One panel (`search-panel.tsx`) draws the answer under the field of
the home page, of `/tarsene` and of the palette; `options.ts` puts the answer in order.

- The field is a GET form to `/tarsene` that works without JavaScript. With it, results as you type:
  120 ms after the last key, the request before cancelled, answers kept for the visit, 12 s at most.
- ⌘K / Ctrl+K / „/“: the palette, the same results plus the site's places and a problem by its id. It
  stays open, busy, until the chosen page is here.
- ↑/↓ choose, Enter opens the chosen row or the results page, Esc closes. A row is chosen from the
  start only when the query clearly names one thing (`top`). Rows are links: ⌘ or Ctrl + click opens a tab.
- Recent searches are kept in the browser only (`localStorage`, six), shown on an empty field and
  cleared with „Изчистете“.
- Failures are said, never shown as „no results“: no network (asked again when it is back), an error,
  over 12 s, and a 429 with its seconds, after which it asks again once.
- A pasted text over 200 characters is not put in the field, sent or written in an address: the reader
  is pointed to `/proveri/np`.
- `/tarsene?q=&page=` with the filters of the API under the same names (`act`, `kind`, `status`,
  `problems`, `den`): the exact things, then the text hits, one per article, 20 a page. Hits with
  `alsoHits` stand apart under „Търсихме и: „…““; a hit with `via` among the others says „намерено по“.
  `later` is one notice with the acts and the days they start; `outside` is one with a link to
  `/pokritie`. An exact citation is a 307 to the provision, so the route has no `loading.tsx`.
  `str` (the old page parameter) is still read.
