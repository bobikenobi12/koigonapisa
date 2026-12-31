<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# koigonapisa.bg · Къде води законът?

**Проверяваме всяка препратка в българското законодателство.** Кой член сочи към отменена,
несъществуваща или обявена за противоконституционна разпоредба, от кога, и кой брой на
Държавен вестник я е счупил. Текстовете сглобяваме от ДВ, а където първата публикация не е достъпна,
от официален консолидиран текст. Всеки вероятен проблем е проверен от ядрото на Lean 4.

**We check every cross-reference in Bulgarian law.** For each one we show which article points
to a repealed, non-existent or unconstitutional provision, since when, and which issue of the
official gazette (Държавен вестник) broke it. Texts are rebuilt from the official gazette or, where the
original publication is not available, from an official consolidated text. The Lean 4 kernel checks every
probable finding.

The figures of the day (acts, references, problems) are on the [home page](https://koigonapisa.bg) and,
with every denominator, on [/danni#broene](https://koigonapisa.bg/danni#broene). They are of the acts that pass
the whole curation checklist, counted in [`data/curation/status.json`](data/curation/status.json) (`curated`; what it
means: [docs/SCALE.md](docs/SCALE.md)): the site calls them „с проверена история“. A problem is „Вероятно“ when the
kernel checked it and no lawyer has confirmed it yet, and „За проверка“ when the evidence is weaker.

The checking is done with AI assistance; no separate human check is on record. For some acts the list of amendments
was written and reviewed act by act, for the others (laws and implementing regulations, правилници за прилагане) a
program made it; both go through the same checklist. Where the text of an act starts, from its promulgation or from
an official consolidated text, is on [/pokritie](https://koigonapisa.bg/pokritie).

## Why it matters

**LLMs make up Bulgarian law.** We asked Claude Opus 5.5 about 174 citations: real, repealed,
voided by the Constitutional Court, and invented.

| | Accuracy | Invented provisions called real | Repealed ones called in force | Voided ones recognised |
|---|---|---|---|---|
| Opus 5.5 alone | 36% | 38 of 56 | 49 of 49 | 0 of 13 |
| Opus 5.5 + our `check_citation` tool | **100%** | 0 | 0 | 13 of 13 |

Method, eval set and raw answers: [`apps/web/bench/`](apps/web/bench/results.md).

## Use it

| You are | Start here |
|---|---|
| **Fined?** (наказателно постановление, фиш) | [`/proveri/np`](https://koigonapisa.bg/proveri/np): paste the decree, and we check every provision it cites on the day of the violation. The text stays in your browser. |
| **A lawyer, journalist or MP** | Findings with ДВ evidence on [`/za-yuristi`](https://koigonapisa.bg/za-yuristi). A cleanup list per parliamentary committee: `GET /api/v1/digest?committee=<id>`. |
| **Building legal AI** | An MCP server at `https://koigonapisa.bg/mcp` (needs a key: inquiry@koigonapisa.bg). Add it to any MCP client: `{"mcpServers":{"koigonapisa":{"url":"https://koigonapisa.bg/mcp"}}}`. REST and OpenAPI: [`docs/USING.md`](docs/USING.md). |
| **Working with data** | Data published up to 29.12.2026 is CC0. After that all rights are reserved: no bulk reuse without permission. New exports are not published for download: write to inquiry@koigonapisa.bg. What the data is: [`docs/DATASET.md`](docs/DATASET.md). |
| **Tracking a bill** | `murtvi blast <bill id> --slug <act>`: which references a draft bill on parliament.bg would break. See [`docs/BLAST-RADIUS.md`](docs/BLAST-RADIUS.md). |
| **Contributing** | [`CONTRIBUTING.md`](CONTRIBUTING.md). Found a wrong finding? [Report it](../../issues/new?template=wrong-finding.yml): every correction is logged publicly at [`/metodologia#popravki`](https://koigonapisa.bg/metodologia#popravki). |

## How it works

```
Държавен вестник, parliament.bg, constcourt.bg       official sources only, every fetch hashed
        │  pipeline/ (Python)
        ▼
every act rebuilt point in time from its amending laws    data/registry/consolidation.yaml
references extracted and resolved on every day            „чл. 6, ал. 1 от ЗДвП“ → unit
        │  kernel/ (Lean 4)
        ▼
one theorem per probable finding, by the kernel           no sorry, standard axioms only
        │  data/export/ (JSON)
        ▼
apps/web/ (Next.js)   site · REST API · MCP server · fine checker
```

**It stays current.** Every morning a watcher on GitHub Actions reads the new ДВ issue. When a
law amends an act of the corpus, it adds the law to the act's recipe, rebuilds and re-certifies
the act, and opens a pull request that says which findings appeared or healed, to be reviewed
against the ДВ before it is merged ([`watch-dv.yml`](.github/workflows/watch-dv.yml)).

**Lean proves the rule; the pipeline proves the reading.** Every finding says which part rests on
which, with the ДВ material it came from. Method: [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md).

## Repository

| Path | What | License |
|---|---|---|
| [`apps/web`](apps/web) | Site, API, MCP server, fine checker, benchmark | AGPL-3.0-only |
| [`pipeline`](pipeline) | Fetch, rebuild, extract, judge, certify (`murtvi` CLI) | Apache-2.0 |
| [`kernel`](kernel) | Lean 4 semantics and proofs | Apache-2.0 |
| [`packages/schema`](packages/schema) | JSON Schema of the export | Apache-2.0 |
| [`data`](data) | Registry, recipes, fetch manifests | Up to 29.12.2026: CC0-1.0; later: [all rights reserved](LICENSES/LicenseRef-koigonapisa-data.txt) |
| [`docs`](docs) | Method, dataset card, design notes ([index](docs/README.md)) | CC0-1.0 |

The text of Bulgarian normative acts is not subject to copyright (ЗАПСП чл. 4, т. 1).
[REUSE](https://reuse.software) compliant: see [`REUSE.toml`](REUSE.toml).

## Quick start (developers)

```sh
pnpm install && pnpm --filter web dev        # site on http://localhost:3020, on demo data without data/export
cd pipeline && uv sync && uv run pytest -q   # pipeline tests
uv run murtvi blast 167643 --slug zdvp       # a live bill against the corpus
```

Heavy jobs (Lean certification, production builds, Lighthouse) run on GitHub Actions, not on
your laptop: see [`CONTRIBUTING.md`](CONTRIBUTING.md#heavy-jobs).

## Cite

See [`CITATION.cff`](CITATION.cff), or use GitHub's "Cite this repository" button.

---

Made by **Borislav Borisov**, in partnership with [Alethia Labs](https://alethialabs.io) (hosting and support).

Contact and personal data: inquiry@koigonapisa.bg · security: security@koigonapisa.bg ([`SECURITY.md`](SECURITY.md)).
