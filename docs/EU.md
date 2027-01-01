# EU acts

What the site knows about the regulations, directives, decisions and framework decisions of the EU that Bulgarian
texts cite, and where it comes from: the data, how a citation is read, and what is answered.

## Source and terms

CELLAR, the repository of the Publications Office of the European Union, through its public
SPARQL endpoint `https://publications.europa.eu/webapi/rdf/sparql` (no registration;
`robots.txt` allows it).

Read on 1.01.2027 from the official pages:

| Page | What it says |
| --- | --- |
| EU data catalogue, record of the endpoint (`data.europa.eu`, dataset `sparql-cellar-of-the-publications-office`) | Publisher: Publications Office. Access: public. Licence of the SPARQL endpoint: „European Commission reuse notice“, `http://data.europa.eu/eli/dec/2011/833/oj` |
| Commission Decision 2011/833/EU (text served by CELLAR, CELEX 32011D0833) | Art. 4: reuse for commercial or non-commercial purposes, without charge, without an individual application. Art. 6(2): conditions may include acknowledging the source, not distorting the original meaning, and the Commission's non-liability. Art. 2(4): no reuse „calculated to deceive“ |
| Commission legal notice (`commission.europa.eu/legal-notice_en`) | The reuse policy is implemented by that decision; content owned by the EU is under CC BY 4.0 unless otherwise indicated: credit is given and changes are indicated. „Only the Official Journal of the European Union … is authentic and produces legal effects“ |
| Publications Office copyright notice (`op.europa.eu`, Legal notices: Copyright) | For EUR-Lex content, see EUR-Lex's own notice. For „the conditions under which the content of the CELLAR … may be re-used“, it gives a contact address and states no conditions |

The EUR-Lex legal notice (`eur-lex.europa.eu/content/legal-notice/legal-notice.html`) answers
a plain client with a challenge page (HTTP 202, empty); nobody worked around it. The project's
coordinator read it in a browser on 1.01.2027. What it says:

- The reuse policy is Decision 2011/833/EU. „Unless otherwise specified, you can re-use the
  legal documents published in EUR-Lex for commercial or non-commercial purposes“. Special
  conditions hold only for some documents (for example International Accounting Standards)
  and are named in the document itself.
- Editorial content, summaries and consolidated texts are under CC BY 4.0: acknowledge the
  source, indicate changes.
- „EUR-Lex metadata is dedicated to the public domain“ under CC0 1.0.
- The EUR-Lex logo needs prior consent. We never use it.
- Only the Official Journal is authentic.
- It asks for no particular wording of the credit.

**Not stated either way:** the page does not name the national transposition measures. We
treat them as metadata (CC0) and show them with the same credit, labelled as what Bulgaria
notified.

No one was written to: the Publications Office's contact address for CELLAR reuse was not used.

What we do, which satisfies every condition read above:

- Every copy of the snapshot carries the credit (`attribution` in `meta.json` and
  `data/eu.json`): the Publications Office, CELLAR, © European Union, reused under Decision
  2011/833/EU, selected and restructured by us, only the Official Journal is authentic.
- The site shows a one-line credit in Bulgarian wherever an answer comes from it
  (`attributionBg`), the day of the snapshot, and a link to the act on EUR-Lex.
- Nothing is stated that CELLAR does not state (below).

## The snapshot

`murtvi eu-snapshot --out <dir>` (`pipeline/src/murtvi/sources/cellar.py`), run nightly by
`.github/workflows/eu-snapshot.yml`. Several hundred small queries, one a second, generic
User-Agent. A user's citations are never sent to the endpoint: answers come only from the
snapshot.

`acts.jsonl`, one act a line in CELEX order; a field with no value is absent:

| Field | From (CDM property) | Note |
| --- | --- | --- |
| `celex` | `resource_legal_id_celex` | sector 3, types R, L, D, F. **Corrigenda are left out**: each is a separate work (`…R(01)`) without validity data, not an act |
| `kind`, `year`, `number` | the CELEX number | `R` regulation, `L` directive, `D` decision, `F` framework decision. The mapping from a citation is by type and number only; a title can confirm it, never decide it |
| `types` | `work_has_resource-type` | `REG`, `REG_IMPL`, `REG_DEL`, `DIR`, `DEC` … |
| `title` | `expression_title` of the Bulgarian expression | absent for acts never published in Bulgarian |
| `eli` | `resource_legal_eli` | the link to the act |
| `inForce` | `resource_legal_in-force` | **absent on most older acts: then there is no data. Never read as in force** |
| `entryIntoForce` | `resource_legal_date_entry-into-force` | a list: 32016R0679 has 2016-05-24 and 2018-05-25 (entry into force and application). CELLAR does not say which is which, and neither do we |
| `endOfValidity` | `resource_legal_date_end-of-validity` | the **last day** in force: „действа до 24.05.2018“, „не действа от 25.05.2018“ |
| `openEnded` | the same, value 9999-12-31 | no end is set |
| `endsStated`, `conflicts` | | CELLAR holds two values: both are kept, none is chosen; the answer is „няма данни“ |
| `repealedBy`, `implicitlyRepealedBy`, `replacedBy` | `resource_legal_repeals_resource_legal`, `…_implicitly_repeals_…`, `…_replaces_…`, read from the other act | CELEX numbers. Says that the other act repeals it, not whether wholly |
| `measures` | `measure_national_implementing_*`, country BGR | directives only: `id`, `title`, `type`, `journal`, `number`, `date` (of the ДВ issue), `notified`, `url`. As Bulgaria notified them; not a statement that the directive is transposed |

`meta.json`: `takenAt`, `endpoint`, `licence`, `attribution`, `attributionBg`, `partial`,
`totals` (per kind: acts, in force, not in force, no flag, with a Bulgarian title).

Checks in the run: two known answers (32016R0679 in force with no end; 31995L0046 ended on
2018-05-24, repealed by 32016R0679), and the count of acts of each kind within 3 % of the
published snapshot's. A full snapshot that fails either exits with an error, the nightly run
opens an issue, and nothing is published. The run's summary lists the acts whose validity
changed since the published snapshot.

## Where it lives

Not in git. As with the export (`data/export.json`, docs/SCALE.md): the file
`eu-acts.jsonl.gz` is an asset of a draft release `eu-YYYY-MM-DD-<run>`, and git holds
`data/eu.json` (release, sha256 of the asset and of the acts, `takenAt`, totals, credit).
`scripts/eu-store.py fetch` downloads and verifies it into `data/eu/`. The snapshot is taken
every night and kept as an artifact of the run for 14 days; it is published once a week (the
Monday run), and only when publishing is switched on (the variable `EU_SNAPSHOT_PUBLISH`, or
the workflow's `publish` input by hand).

## Reading a citation

`apps/web/lib/legal/eu-cite.ts` (documents, on the device) and
`pipeline/src/murtvi/legal/eucite.py` (acts, in the pipeline) are two readers and stay two. Both
pass `data/citation-cases/eu.json`: excerpts of provisions of acts of the corpus with the acts a
reader must find in each. A citation gives type, year and number, and so a CELEX number
(`3` + year + type + number in four digits). Directives and decisions written „2005/909/ЕО“
are year/number; regulations until 2014 are „№ number/year“; from 2015 every act is
year/number; years before 1999 have two digits. When both numbers can be a year and both
readings fit („Решение № 87/95/ЕИО“), the second is kept as `alt`.

## The answer

`apps/web/lib/legal/eu-status.ts`, read from `data/eu/shards/` by `apps/web/lib/eu.ts`:

| Said | When |
| --- | --- |
| „действа“ | the flag is set, and the end is open or not before the day |
| „действа до D“ | the same, and CELLAR names a last day D |
| „не действа от D+1“ | the flag is not set and the last day D is before the day |
| „още не е в сила“ | the day is before the first entry-into-force day |
| „в CELLAR има два края: D1 и D2“ | CELLAR states two different last days; both are shown, none chosen |
| „няма данни дали действа“ | no flag; two flags; no end stated; a past day with no first day; the flag and the end disagree on the day of the snapshot |
| „не разпознахме акта“ | the snapshot has no act of that type and number, or both readings of the numbers are acts (a title never decides) |

Always with the day of the snapshot, the credit and a link to the act on EUR-Lex. For a
directive, the measures Bulgaria notified, labelled as notified.

Not answered: whether an article of the act is in force or what it said; whether a directive
is fully or correctly transposed; whether a regulation applies to a case; partial repeals (the
repealing acts are listed as CELLAR links them).
