#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What the search log says (docs/SEARCH.md, "The log").

Reads the days' files of the private log repository (`searchlog/YYYY-MM-DD.json`, written by
apps/web/lib/search-log.ts) and writes, next to them:

- `report.md`: the searches a day, the share that found nothing, the queries that found nothing and
  those that found only some of their words, the most frequent first;
- `eval-candidates.json`: the same queries as cases for apps/web/tests/fixtures/search-eval.json,
  without those already in it and without an expectation: a person fills in `art` and `why`.

`--keep N` deletes the files of days older than N. The queries go to these files only: this script
prints counts, for the log of a workflow in a public repository is public.

    python3 scripts/search-log-report.py <dir with searchlog/> [--days 30] [--keep 90] [--today YYYY-MM-DD]
"""

import argparse
import datetime as dt
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EVAL = ROOT / "apps/web/tests/fixtures/search-eval.json"
DAY = re.compile(r"^(\d{4}-\d{2}-\d{2})\.json$")


def norm(q: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[„“”\"«»?!,;]+", " ", q.lower())).strip()


def cell(q: str) -> str:
    return q.replace("|", "\\|").replace("`", "'")


def report(folder: Path, days: int, today: dt.date, known: set[str]) -> tuple[str, list[dict], Counter]:
    since = today - dt.timedelta(days=days)
    total: Counter = Counter()
    nothing: Counter = Counter()
    partial: Counter = Counter()
    seen: dict[str, set[str]] = {}
    answers: Counter = Counter()
    per_day = []
    for f in sorted(folder.glob("*.json")):
        m = DAY.match(f.name)
        if not m or not since < dt.date.fromisoformat(m[1]) <= today:
            continue
        d = json.loads(f.read_text(encoding="utf8"))
        n = {k: int(d.get(k, 0)) for k in ("found", "partial", "nothing", "unkept")}
        total.update(n)
        per_day.append((m[1], n))
        for q, c in d.get("queries", {}).items():
            nothing[q] += c.get("nothing", 0)
            partial[q] += c.get("partial", 0)
            seen.setdefault(q, set()).add(m[1])
        answers.update(d.get("answers", {}))

    searches = total["found"] + total["partial"] + total["nothing"]

    def share(n: int) -> str:
        return f"{100 * n / searches:.1f}%" if searches else "–"

    out = [
        f"# Searches, {days} days to {today}",
        "",
        f"{searches} searches: {total['found']} found ({share(total['found'])}), {total['partial']} found only some of the words "
        f"({share(total['partial'])}), {total['nothing']} found nothing ({share(total['nothing'])}). "
        f"Of the last two, {total['unkept']} were counted without their words.",
    ]
    for title, c in (("Found nothing", nothing), ("Found only some of the words", partial)):
        rows = [(q, n) for q, n in c.most_common() if n][:100]
        out += ["", f"## {title}", "", "| Query | Times | Days |", "| --- | --- | --- |"]
        out += [f"| {cell(q)} | {n} | {len(seen[q])} |" for q, n in rows]
    out += ["", "## What came first when something was found", "", "| Act or article | Times |", "| --- | --- |"]
    out += [f"| {a} | {n} |" for a, n in answers.most_common(50)]
    out += ["", "## By day", "", "| Day | Found | Partly | Nothing |", "| --- | --- | --- | --- |"]
    out += [f"| {d} | {n['found']} | {n['partial']} | {n['nothing']} |" for d, n in per_day]

    candidates = []
    # Asked more than once, or on two days: one person's slip is not a case.
    for q in sorted(seen, key=lambda q: (-(2 * nothing[q] + partial[q]), q)):
        times = nothing[q] + partial[q]
        if times < 2 or "[" in q or norm(q) in known:
            continue
        candidates.append({"cat": "log", "q": q, "art": [], "why": "", "times": times, "outcome": "nothing" if nothing[q] >= partial[q] else "partial"})
        if len(candidates) == 200:
            break
    return "\n".join(out) + "\n", candidates, total


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("dir", type=Path)
    p.add_argument("--days", type=int, default=30)
    p.add_argument("--keep", type=int)
    p.add_argument("--today", type=dt.date.fromisoformat, default=dt.datetime.now(dt.timezone.utc).date())
    a = p.parse_args()
    folder = a.dir / "searchlog"
    if not folder.is_dir():
        print("no searchlog/ yet")
        return 0
    gone = 0
    if a.keep is not None:
        if a.keep < a.days:
            p.error("--keep must not be less than --days")
        for f in folder.glob("*.json"):
            m = DAY.match(f.name)
            if m and dt.date.fromisoformat(m[1]) <= a.today - dt.timedelta(days=a.keep):
                f.unlink()
                gone += 1
    known = {norm(c["q"]) for c in json.loads(EVAL.read_text(encoding="utf8"))["cases"]}
    text, candidates, total = report(folder, a.days, a.today, known)
    (a.dir / "report.md").write_text(text, encoding="utf8")
    (a.dir / "eval-candidates.json").write_text(json.dumps(candidates, ensure_ascii=False, indent=1) + "\n", encoding="utf8")
    print(f"{sum(total[k] for k in ('found', 'partial', 'nothing'))} searches, {total['nothing']} found nothing, {len(candidates)} candidate cases, {gone} old days deleted")
    return 0


if __name__ == "__main__":
    sys.exit(main())
