# AI review of findings against ДВ

The Lean kernel shows that a finding follows from the facts we read. It does not show that we
read them right. Here every finding the kernel flags is read by hand by an AI reviewer
(Claude) against the official ДВ text, and the verdict is recorded in git. A lawyer may confirm
it later.

What a verdict does in the export (`pipeline/src/murtvi/export/aireview.py`):

| verdict | finding that involves an automatic act | curated finding |
|---|---|---|
| `holds` | „Вероятно“, with `review: {by: "ai", date, verdict}` | `review` added, tier unchanged |
| `false` | out of `findings` and the counts, kept in the act's `rejected` list with its reason | same |
| `unsettled` | nothing: it stays „За проверка“ | „За проверка“ at most |

An AI verdict never makes a finding „Потвърдено от юрист“. That tier is for lawyers only. A
range member stays „За проверка“ even when it holds, because ranges are signals by design.

A verdict is **current** only while its `fingerprint` matches the finding. The fingerprint is
a hash of the finding's kind and target, the citing provision's text on the finding's day, and
the target unit's versions. For words in the second unit under a number (`Finding.parallel`) the
citing text is that unit's. If the export changes any of them, the verdict goes stale, is
ignored, and the finding comes back in the next `unreviewed` dossiers.

## 1. Start the dossiers job

Run it on Actions, never on a laptop:

```
gh workflow run scale.yml --ref <branch> -f ref=<branch> -f job=dossiers \
  -f pool=unreviewed [-f release=export-YYYY-MM-DD-<run>] [-f from_run=<scale run>]
```

- `pool` takes one of five values:
  - `unreviewed` (default): findings without a current verdict in `<branch>`'s `data/review/ai`;
  - `automatic`: findings that involve an automatic act;
  - `curated`: the other findings;
  - `all`: every finding.
  - `reread`: every finding and every rejected one, for the second read (§4). These dossiers give
    neither the tier nor the explanation, nor whether the first read rejected the finding.
- `release` defaults to the one named in `data/export.json`. `release=run-<id>` takes the judged
  export of scale run `<id>` before it is certified or published: the verdicts can then go into
  the batch that publishes. The dossiers are only the job's artifact then.
- The recipes and the raw ДВ store come from the `scale-data` artifact of the scale run that
  built the export. That is the run id at the end of the release tag, unless `from_run` names
  another. The artifact is kept for 14 days. After that, rebuild the export with `job=batch`.
- The job writes the artifact `dossiers`, kept for one day and never put on the release. It holds:
  - `batch-0001.md`, `batch-0002.md`, … sorted by citing act, each with at most 25
    findings and at most 150 kB, so one agent can read a whole file;
  - `manifest.jsonl`, with one line per finding: file, id, act, fingerprint.

```
gh run download <run> -n dossiers -D /tmp/review/dossiers
```

## 2. What a reviewer agent does (one batch file)

Brief for each agent: *„Review `/tmp/review/dossiers/batch-NNNN.md` as docs/REVIEW-AI.md §2
says, and write `/tmp/review/out/batch-NNNN.jsonl`.“*

1. Read the batch file from top to bottom. Each `## \`<id>\`` section is one finding. It holds:
   - the finding's kind, date and Lean verdict;
   - the citing provision's text;
   - the target as rebuilt (its history and the article text on that day);
   - the ДВ lines that create, amend, renumber or repeal the target article, each under a
     heading `#### ДВ бр. N/YYYY …` with a link to dv.parliament.bg.
   When findings of one file share a citing provision or a target article, only the first
   shows the text; later ones say „same as `<id>` above“. Quotes from that block count for
   them too. An article with a long history shows its first ДВ blocks; later materials are
   listed only by issue and link.
2. For each finding, answer the checklist using only what the dossier shows. If you need more
   of the ДВ text, open the linked dv.parliament.bg page. Use official sources only
   (dv.parliament.bg, parliament.bg, constcourt.bg).
   1. Is the cited unit really absent, repealed or misdirected on that date?
   2. Is the citation read as the right act? Watch for: another act named before or after the
      list, „от същия закон“, EU acts, annexes, a list under a lead-in that names another law.
   3. Is the right unit meant? Watch for: алинея or точка, a range, a renumbering since the
      words were written, a unit the rebuild missed.
3. Choose a verdict:
   - `holds`: all three answers support the finding.
   - `false`: any one answer shows the finding is wrong. Say which in `reason`.
   - `unsettled`: the dossier and the ДВ pages do not settle it. Say what is missing.
4. Write one JSON line per finding to your batch's `.jsonl`. Start from the dossier's
   „Verdict line“ and keep `id` and `fingerprint` exactly as given:

   ```json
   {"id": "zevi-pzr-par-25-t-4--r5", "fingerprint": "3f9c0a1b2c3d4e5f", "verdict": "holds", "reason": "ЗЕВИ чл. 23 е отменен с ДВ бр. 86/2023, § 30, а § 25, т. 4 още препраща към него.", "evidence": [{"dv": "ДВ бр. 86/2023", "quote": "§ 30. Член 23 се отменя."}], "reviewer": "claude", "date": "2026-12-16"}
   ```

   - `reason`: one or two plain sentences.
   - `evidence`: at least one item for `holds` or `false`. Each item has:
     - `dv`: the issue exactly as a heading of this finding's dossier gives it
       (`ДВ бр. N/YYYY`). The citing provision's heading and the article text's heading name
       an issue too.
     - `quote`: verbatim text from a block under that heading, at most 200 characters.
       Differences in white space are allowed; nothing else is.
   - `date`: today's date.
5. Check the file and fix every error before handing it back:

   ```
   python3 scripts/ai-review.py check --dossiers /tmp/review/dossiers /tmp/review/out/batch-NNNN.jsonl
   ```

   Quote checks need only the standard library. Where an unpacked export is at hand (on a
   runner, not the Mac), add `--export <dir>` and run with the pipeline's Python to also flag
   unknown or stale ids as warnings.

Agents never edit `data/review/ai` themselves, so parallel agents never conflict.

## 3. Merge (one person or agent, on a branch)

```
python3 scripts/ai-review.py merge --dossiers /tmp/review/dossiers /tmp/review/out/*.jsonl
python3 scripts/ai-review.py check          # the whole store; must report 0 errors
git add data/review/ai && git commit -m "review: AI verdicts on <release>, batches …"
```

`merge` runs the same checks as `check` and writes nothing if any check fails. It appends each
line to `data/review/ai/<act>.jsonl`, taking the act from the manifest. Lines already in the
store are skipped. A later line for the same id supersedes an earlier one, so a second reading
of a finding is a new line, never an edit. The pipeline's tests check the store's schema
(`tests/test_aireview.py::test_the_store_is_valid`).

The next export (heavy.yml, or scale.yml `export`/`batch`) reads the store and applies the
verdicts. Its judge shards check out `data/review`. Then run `job=dossiers` again with the
default pool to get what is left: new findings, and findings whose verdict went stale.

## 4. The second read (`data/review/ai2`)

The first read asks whether the text supports the finding. The second one is another reader's, and
it starts from the other end: it tries to refute the finding, and it does not know what the first
read said. Its dossiers (`pool=reread`) hold the findings the first read rejected among the others,
because a wrong rejection hides a real problem.

For each finding the reader goes through the ways a claim can fail, and names the one that succeeds
in `refutation`:

| `refutation` | The claim fails because |
|---|---|
| `wrong-act` | the words cite another act (one named before or after a list, an EU act, an annex) |
| `wrong-unit` | another алинея, точка, буква or § is meant |
| `target-exists` | the target is there on the day; the rebuild missed it |
| `still-reaches` | the words were written for the new numbering, or the text under the number still is the rule meant |
| `deliberate` | the text names the repealed provision on purpose |
| `transitional` | the citing rule is about a past moment and refers to the text as it then stood |
| `quotation` | the words are an amending law's, not a live reference |
| `rebuild-error` | our text of the citing provision is not the one in force |

A transitional paragraph can be `spent`: the reference is broken on paper, but nobody has to apply
it. It leaves the findings and the counts, and stays in the act's `rejected` list with
`verdict: "spent"` and `until`. When in doubt, the finding stays. Only two kinds are `spent`:

- **A.** A clause that only says when something enters into force, when that day has passed and the
  thing did enter into force. One repealed before that day, or on it, never did: it stays.
- **B.** A rule whose own words confine it to a closed period or to an act that is complete by its
  nature: a named year, a named election, „се прилага до 31 декември 2012 г.“.

Not `spent`:

- **C.** A duty with a term („наредбата се издава в 6-месечен срок“). The term has run out; whether
  the duty was carried out is not known. The line is `holds` with `"lapsed": true`; the finding stays
  at `signal`, never higher, and its explanation says that the term has passed.
- **D.** What opens a period and does not close it („се осъществява от 1 януари 2001 г.“).
- **E.** What is over only by a date that neither the paragraph nor ДВ gives, or whose effect goes on.

(The first read's rounds counted all of these as `holds`, docs/SCALE.md.) A member of a range holds when it is really gone; that the
rest of the range works does not refute it.

The reader's sentence, quotes and sources are not in this repository. Here is only the outcome, one
line per finding and read in `data/review/ai2/<act>.jsonl`:

```json
{"id": "…", "fingerprint": "…", "read": 2, "verdict": "holds", "date": "2026-12-30"}
```

A `spent` line also has `until`. `read` is `2`; `3` for the read that settles a disagreement; `1` for the first of two new reads of a
finding nobody had read before. Then the reads are compared (`aireview.settle`):

1. Two reads that agree stand: `review.reads: 2, review.agree: true`.
2. When they do not, a third reader reads the finding, without either verdict, and that verdict
   stands: `reads: 3, agree: false`. Until there is a third read, the first one stands. A further read
   (`read: 4` and on) stands over the earlier ones.
3. **„Вероятно“ needs at least two reads that hold and no „false“ on the present text** (`aireview.firm`, from
   1.01.2027). One „false“ puts the finding at „За проверка“, until a further read resolves it: a blind one
   first, and then one by a reader who is given the „false“ read's reasons and answers them. Only a `holds`
   with `"answers": "false"` lifts it again; a „false“ that stands takes it out. `spent` and `unsettled` among
   the reads are not „false“, and are not among the two that hold.

   Applied to the 561 findings at „Вероятно“ in wave 14, rule 3 touched six. A fourth blind read and the answers
   left one (ППЗОВСРБ чл. 71ж, ал. 1) and took out five.

A date is never corrected from here. A wrong `brokenSince` comes from a wrong effective date in an
act's amendment list, and that is where it is fixed.

`python3 scripts/ai-review.py check` checks both stores.

**The read of 29.12.2026** covered all 1,049 findings and the 102 rejected ones. In the export of scale
run 52641031707: 859 findings, 97 of them with a term that has passed; 144 `spent` (A 104, B 40); 149
`false`. Four rejections were wrong and came back. The two reads differed on 50 of 1,045 findings when
`spent`, new with this read, is left out. Five findings are unsettled, and one, found by a corrected
date, has a single read. All readers are the same model.

## 5. A problem shown despite a deliberate-reference rule (`data/review/broken-despite-rule.jsonl`)

Some defective references are taken for deliberate ones and are not findings (docs/METHODOLOGY.md §3a).
The rules are general and can be wrong about one reference. They are never switched off. One reference is
put back among the findings by an entry of its own:

```json
{"id": "…", "fingerprint": "…", "rule": "repealed-together", "date": "2026-12-31"}
```

- Two blind reads must say that the reference is broken although the rule covers it. The question is put to
  the readers in those words. Both outcomes are in `data/review/ai2` (reads 1 and 2, `holds`), on the same
  fingerprint. The rows with reasons and quotes are in the private repository.
- The entry works for that id, that rule and that fingerprint only. When the citing text or the target
  changes, the entry is void and the rule applies again.
- The finding then has the tier its facts give it, never above „Вероятно“. For `predecessor-act` the day it
  broke is marked as not known: the words worked while the former act was in force.
- `python3 scripts/ai-review.py check` fails on an entry without two such reads.
- An entry is added by decision, one at a time.

On 31.12.2026 there are two: ТЗ чл. 47, ал. 5 → чл. 4 (`repealed-together`: ДВ бр. 38/2006 repealed чл. 4 and
amended чл. 47, and left „в срока по чл. 4“) and ТЗ чл. 262р, ал. 2 → чл. 488а ГПК (`predecessor-act`: the
words are of 2003, and the ГПК of 2007 has no чл. 488а).

## 6. A problem withheld until the next export (`data/review/withheld.jsonl`)

One line per problem a later reading refuted while the next export is hours away: `{"id": "…", "fingerprint": "…", "date": "YYYY-MM-DD", "reason": "one line, English"}` (`fingerprint` is optional).
The site reads the file where it opens the export (`apps/web/lib/withheld.ts`, `lib/data.ts`) and, by id alone (the export does not carry fingerprints), leaves those problems out of every page, list, count, check, feed, API and MCP answer.
It can only hide: it adds no problem and changes no tier, and an id that is not in the export does nothing.
A line that does not parse fails `apps/web/tests/withheld.test.ts`; the running site skips it. A change of the file deploys the site (`deploy-azure.yml`).
The lasting fix is in the pipeline: the export check (with the next data batch) removes a line once the export no longer has its problem, or has it with another fingerprint.
