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
| `unsettled` | nothing | nothing |

An AI verdict never makes a finding „Потвърдено от юрист“. That tier is for lawyers only. A
range member stays „За проверка“ even when it holds, because ranges are signals by design.

A verdict is **current** only while its `fingerprint` matches the finding. The fingerprint is
a hash of the finding's kind and target, the citing provision's text on the finding's day, and
the target unit's versions. If the export changes any of them, the verdict goes stale, is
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
- The job writes the artifact `dossiers` and attaches `dossiers-<release>.tar.gz` to the
  release. The tarball unpacks to `dossiers/`, which holds:
  - `batch-0001.md`, `batch-0002.md`, … sorted by citing act, each with at most 25
    findings and at most 150 kB, so one agent can read a whole file;
  - `manifest.jsonl`, with one line per finding: file, id, act, fingerprint.

```
gh release download <release> -p 'dossiers-*.tar.gz' -D /tmp/review && tar -xzf /tmp/review/dossiers-*.tar.gz -C /tmp/review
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

A transitional rule that can no longer apply to anyone is `unsettled` with `spent: true`: the text
does not say whether that is a problem. A member of a range holds when it is really gone; that the
rest of the range works does not refute it.

One line per finding and read in `data/review/ai2/<act>.jsonl`:

| Field | |
|---|---|
| `id`, `fingerprint`, `verdict`, `date` | as in the first store |
| `read` | `2`, or `3` for the read that settles a disagreement |
| `reason` | one Bulgarian sentence a lawyer can check in a minute |
| `evidence` | `{dv, par, url, quote}`: the issue, the § (or `null`), the page of dv.parliament.bg, the words |
| `meant`, `now` | what the reference was written to reach; where that rule is now, or `null` |
| `since` | the reader's own date since which the reference has not worked, or `null` |
| `source` | `live`: the reader opened the page on dv.parliament.bg; `dossier`: they read the text saved from it |
| `refutation`, `spent` | see above |
| `reviewer`, `model` | `claude` and the exact model |

Then the reads are compared (`aireview.settle`):

1. Two reads that agree stand, in the second one's words: `review.reads: 2, review.agree: true`.
2. When they do not, a third reader reads the finding, without either verdict, and that verdict
   stands: `reads: 3, agree: false`. Until there is a third read, the first one stands.
3. A finding nobody had read before gets two new reads; the first of them goes to `data/review/ai`.

A date is never corrected from here. A wrong `brokenSince` comes from a wrong effective date in an
act's amendment list, and that is where it is fixed.

`python3 scripts/ai-review.py check` checks both stores.
