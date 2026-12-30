<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# koigonapisa.bg: dataset card

Bulgarian acts rebuilt point in time from the official Държавен вестник (ДВ), the
cross-references between their provisions, and the references that lead nowhere, checked
by the Lean 4 kernel.

Data published up to 29.12.2026 is CC0-1.0. After that all rights are reserved: no bulk reuse without permission. New exports are not published for download: write to
inquiry@koigonapisa.bg.

## Files of an export

| File | What it is |
| --- | --- |
| `koigonapisa-export-<tag>.tar.gz` | The JSON export (`data/export`): `index.json`, one file per act (units, every version with its ДВ cause, references, findings), `graph.json`, consolidation logs, kernel timelines. Schema: `packages/schema/murtvi.schema.json`. |
| `koigonapisa-<tag>.sqlite.gz` | The same data as SQLite: tables `acts`, `units`, `versions`, `refs`, `findings`, `meta`. Nested fields are kept as JSON columns. |
| `koigonapisa-sources-<tag>.tar.gz` | Where every fact came from: fetch manifests (URL, time, sha256 of the bytes), the act registry, consolidation recipes and pinned seeds. |
| `SHA256SUMS` | Checksums of all of the above. |

Example: the status of ГПК чл. 78а on 15 January 2025.

```sql
SELECT status, dv_year, dv_number FROM versions
WHERE act = 'gpk' AND unit = 'chl-78a'
  AND valid_from <= '2025-01-15' AND (valid_to IS NULL OR '2025-01-15' < valid_to);
```

## How it was made

- **Sources.** Official only: dv.parliament.bg (promulgated and amending acts), parliament.bg
  (which law is in which issue), constcourt.bg (rulings). Where an act's original promulgation is
  not available as text, an official consolidated text published by a public authority is used as
  a pinned seed; findings that depend on it are capped at „Вероятно“. No commercial database
  (lex.bg, Ciela, APIS) is used.
- **Consolidation.** Every amendment is applied in order of entry into force. Each act's
  consolidation log lists every step, its ДВ material and the instruction applied; what could not
  be applied is logged, never guessed.
- **References.** Explicit citations are parsed from the text of every version.
- **Checking.** For each reference and day, a rule decides where it leads: in force, repealed,
  declared unconstitutional, not yet in force, or nowhere. The pipeline predicts the verdict; the
  Lean 4 kernel confirms it (`kernel/`). Only standard axioms are allowed.
- Full method: `docs/METHODOLOGY.md`.

## Trust boundary

Lean proves: given these facts, the rule returns the verdict. Lean does not prove that the facts
were read correctly from ДВ; that is checked against the sources (each finding links its ДВ
material and the sha256 of the bytes read) and by human review. Always quote a finding's tier
with it:

- **Потвърдено от юрист / Proven:** kernel-checked, and two independent lawyers, each checked against a
  public register, confirmed the finding against ДВ, with no dissent left unsettled. No finding has
  this tier yet (28.12.2026).
- **Вероятно / Probable:** kernel-checked, but a fact comes from our consolidation, and two lawyers
  have not yet confirmed it.
- **За проверка / Signal:** weaker evidence: a provision inside a range that otherwise works, or a
  reading we are less sure of. 349 of the 376 are kernel-checked; the 27 that cite an act repealed as
  a whole, whose text we do not hold, have no proof (28.12.2026).

The consolidated texts are ours, not official. When in doubt, check ДВ.

## Coverage and limits

Only the acts listed in `index.json`. A citation of any other act is outside the corpus: the
data says nothing about it. Amendments made through the transitional provisions of other acts
after an act's recorded completeness date may be missing. See `/pokritie` on the site.

## License

Data published up to 29.12.2026: CC0-1.0. Data published after 29.12.2026: all rights reserved, no bulk
reuse without permission (inquiry@koigonapisa.bg). Statute texts are not subject to copyright (ЗАПСП чл. 4). Code: AGPL-3.0 (web),
Apache-2.0 (pipeline, kernel).
