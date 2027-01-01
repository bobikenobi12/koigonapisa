#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The curation register (docs/SCALE.md, „What „curated“ means“).

    curation.py check                       every data/curation/<act>.yaml is well formed
    curation.py status --facts facts.jsonl  data/curation/status.json: each act against the
                                            six items, from the facts of an export
                                            (scripts/curation-audit.py) and the register
    curation.py table                       status.json as Markdown

An act's file holds what a reader settled; nothing in it can pass an item the export's own
figures fail. An act without a file has not been read.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / "data" / "curation"
ITEMS = ("issues", "steps", "start", "sample", "problems", "annexes")
#: why a ДВ issue that names the act gives its recipe nothing
ISSUE_KINDS = {"no-change", "corrigendum", "commencement", "other-act", "note-error", "ruling-rejects", "open"}
#: why a step not applied leaves the text right
STEP_KINDS = {"slip", "no-op", "replaced", "annex", "parallel", "open"}
#: only for an instruction the figures call read in part (``partlyRead``): a reader compared the
#: text with ДВ and all of the instruction is in it
WHOLE_KIND = "whole"
#: why a number missing from a run of units is right
GAP_KINDS = {"never-written", "repealed", "replaced", "open"}
#: why a later law's change that an earlier law's wording overwrites is rightly gone
OVERWRITTEN_KINDS = {"contained", "old-wording-only", "open"}
#: why what ДВ applied only until a day that is over (murtvi.bulk.until) still stands in our text:
#: ``written-anew`` by a law after the day; ``limitation``: ДВ does not say what stands after it,
#: and the reason tells what we show. A day moved is read by the check itself, and a provision that
#: ended is ``ends`` in data/bulk/text-readings.yaml instead.
ENDED_KINDS = {"written-anew", "limitation", "open"}
#: a step that changed the first of several places of ДВ's words: ``first`` when a reader found the
#: first to be the one meant. Another place is a reading in data/bulk/text-readings.yaml instead.
#: ``all`` settles a step that struck out or added words at every one of the places, and only that.
PLACE_KINDS = {"first", "all", "open"}
#: a unit that stands where no other of its heading does, and ДВ put it there: the kinds of
#: pipeline/src/murtvi/export/structure.py
STRUCTURE_KINDS = {"parent", "prefix", "dead", "split", "direct", "none", "order", "empty"}
#: the oldest ДВ issue dv.parliament.bg has: an act promulgated before it can reach no further
FIRST_ONLINE = "1989-02-01"
SAMPLE_MIN = 10
#: „passes, with a stated limitation“: some provisions are supported only by the bill as adopted in
#: plenary, not by the promulgated text. Never counted as a plain pass.
LIMITED = "pass-limited"


def load(slug: str) -> dict[str, Any]:
    p = STORE / f"{slug}.yaml"
    return (yaml.safe_load(p.read_text("utf-8")) or {}) if p.exists() else {}


def place_kind(said: list[str]) -> str:
    """The kind of record that settles a step of ``firstPlaces``: what the engine did. Both under
    one key: no record settles it."""
    every = {w.endswith("; all changed") for w in said}
    return "mixed" if len(every) > 1 else "all" if True in every else "first"


def problems_of(slug: str, d: dict[str, Any]) -> list[str]:
    """What is wrong with the file itself."""
    bad: list[str] = []
    extra = set(d) - {"act", "read", "export", "issues", "issuesRead", "steps", "places", "gaps", "overwritten", "ended", "structure", "start", "sample", "annexes", "notes"}
    if extra:
        bad.append(f"unknown fields {sorted(extra)}")
    if d.get("act") != slug:
        bad.append(f"act is {d.get('act')!r}")
    for f in ("read", "export"):
        if not d.get(f):
            bad.append(f"no {f}")
    for name, kinds in (("issues", ISSUE_KINDS), ("steps", STEP_KINDS | {WHOLE_KIND}), ("places", PLACE_KINDS), ("gaps", GAP_KINDS),
                        ("overwritten", OVERWRITTEN_KINDS), ("ended", ENDED_KINDS), ("structure", STRUCTURE_KINDS)):  # fmt: skip
        for k, v in (d.get(name) or {}).items():
            if v.get("kind") not in kinds:
                bad.append(f"{name} {k}: kind {v.get('kind')!r}")
            if len(str(v.get("why") or "")) < 15:
                bad.append(f"{name} {k}: no reason")
            if name != "issues" and v.get("kind") != "open" and not re.search(r"\d+/\d{4}", str(v.get("why"))):
                bad.append(f"{name} {k}: the reason names no ДВ issue")
            if name == "issues" and not re.fullmatch(r"\d+/\d{4}", str(k)):
                bad.append(f"issues {k!r}: not number/year")
    for i, r in enumerate(d.get("sample") or [], 1):
        if set(r) - {"round", "export", "read", "wrong", "unsettled", "older"} or r.get("round") != i:
            bad.append(f"sample round {i}: fields or number")
        if not isinstance(r.get("read"), list) or not r["read"]:
            bad.append(f"sample round {i}: nothing read")
        for w in [*(r.get("wrong") or []), *(r.get("unsettled") or []), *(r.get("older") or [])]:
            if w not in (r.get("read") or []):
                bad.append(f"sample round {i}: {w}")
    if (s := d.get("start")) and not (s.get("from") and s.get("why") and s.get("needs")):
        bad.append("start: from, why, needs")
    for k, x in ((d.get("start") or {}).get("sources") or {}).items():
        lack = {"kind", "what", "date", "url", "sha256", "read", "independent", "compared"} - set(x)
        if lack:
            bad.append(f"start: sources {k}: no {', '.join(sorted(lack))}")
    return bad


def second_read(key: str, f: dict[str, Any], d: dict[str, Any]) -> bool:
    """A step that creates a unit under a number already taken counts as applied only when the
    export holds that second unit (the figures say so, not the reader) and the last round that
    read its provision found nothing wrong or unsettled in it."""
    units = (f.get("secondUnits") or {}).get(key)
    if not units:
        return False
    for u in units:
        parts = u.split("/")
        top = parts[0] if parts[0].startswith(("chl-", "pril-")) else "/".join(parts[:2])
        last = next((r for r in reversed(d.get("sample") or []) if top in r["read"]), None)
        if last is None or top in [*(last.get("wrong") or []), *(last.get("unsettled") or [])]:
            return False
    return True


def lacking(basis: dict[str, Any], promulgated: str, *, applied: bool) -> dict[str, Any]:
    """What an act promulgated before 1989 lacks to pass ``start`` by its table of
    data/textbasis: nothing, when no provision in force rests on the consolidated copy alone, the
    start day is stated, every amendment after it is applied and the result was compared with
    the latest official text."""
    out: dict[str, Any] = {k: basis[k] for k in ("copyUnits", "noText", "stale", "unlisted") if basis[k]}
    out = {k: {"n": len(v), "first": v[:20]} for k, v in out.items()}
    if not promulgated or promulgated >= FIRST_ONLINE:
        out["promulgated"] = "after ДВ is online: its own text is to be read"
    if not basis["start"]:
        out["day"] = "the start day is not stated"
    if not basis["latest"]:
        out["latest"] = "not compared with the latest official text"
    if not applied:
        out["amendments"] = "an issue or a step is open"
    return out


def unanswered(f: dict[str, Any], d: dict[str, Any]) -> list[str]:
    """What a material orders of the act by its title and the act did not get (`byTitle`, the
    check on the mention reader). A record of the issue settles it only when its reason names the
    very provision: „16/2026: no-change“ was written of a law whose § 8 amended the КЗ."""
    if "byTitle" not in f:
        return ["the materials were not searched for its title: run the facts again"]
    out = []
    for x in f["byTitle"]:
        rec = (d.get("issues") or {}).get(x["dv"]) or {}
        named = re.search(rf"{re.escape(x['unit'])}(?![\dа-я])", " ".join(str(rec.get("why") or "").split()))
        if rec.get("kind", "open") == "open" or not named:
            out.append(f"{x['dv']} {x['unit']} (idMat {x['idMat']}): {x['kind']}")
    return sorted(set(out))


def judge(f: dict[str, Any], d: dict[str, Any]) -> dict[str, Any]:
    """The six items for one act: ``pass``, ``fail`` or, where a reader is needed and there is
    no record, ``unread``; with what is open."""
    out: dict[str, Any] = {}
    why: dict[str, Any] = {}

    said = {k for k, v in (d.get("issues") or {}).items() if v["kind"] != "open"}
    flagged = {*f["missingIssues"], *f["silentIssues"], *(m["dv"] for m in f["missingMaterials"])}
    left = sorted(flagged - said) + unanswered(f, d)
    # a commencement clause no rule and no reading reads: our day for it is only the default
    left += [f"{dv}: commencement of {x['unit']} not read" for x in f.get("unreadInForce") or []
             if (dv := x["dv"].removeprefix("бр. ")) not in said]  # fmt: skip
    # a heading that is not in force yet is shown as today's: a fault of the export
    left += [f"heading of {x['unit']} is of {x['inForce']} ({x['dv']}, {x['instruction']})"
             for x in f.get("headingsAhead") or []]  # fmt: skip
    # the act was renamed and our title is the old one: no record settles it
    left += [f"title: {x[:120]}" for x in f.get("titleSteps") or []]
    # a file with nothing but places is no reading of the act's issues
    d_read = set(d) - {"act", "read", "export", "places"}
    known = (f["inCensus"] or bool(d.get("issuesRead"))) and not f.get("earlyUnread")
    out["issues"] = "pass" if not left and known else "fail" if d_read or not known else "unread"
    if left or not known:
        why["issues"] = left or (
            "not looked for in the issues of 1989 - 2002 (bulk early)" if f.get("earlyUnread")
            else "not in the law index: its history note was not compared")  # fmt: skip

    settled = {k for k, v in (d.get("steps") or {}).items() if v["kind"] not in ("open", "parallel")}
    partly = [k for k in f.get("partlyRead") or {} if k not in settled]
    said = {k for k in settled if d["steps"][k]["kind"] != WHOLE_KIND}
    said |= {k for k, v in (d.get("steps") or {}).items() if v["kind"] == "parallel" and second_read(k, f, d)}
    keys = [k for k in f["openKeys"] if k not in said]
    holes = [g for g in f.get("gaps") or [] if (d.get("gaps") or {}).get(g, {}).get("kind", "open") == "open"]
    kept = {k for k, v in (d.get("overwritten") or {}).items() if v["kind"] != "open"}
    lost = [f"{r['key']} {r['units'][0]}" for r in f.get("overwritten") or [] if r["key"] not in kept]
    told = {k for k, v in (d.get("ended") or {}).items() if v["kind"] != "open"}
    over = [f"{r['key']} {r['units'][0]}" for r in f.get("ended") or [] if r["key"] not in told]
    firsts = [k for k, said_of in (f.get("firstPlaces") or {}).items()
              if (d.get("places") or {}).get(k, {}).get("kind", "open") != place_kind(said_of)]
    # applied „everywhere“ with nothing changed, while the act of that day has the words: as a step
    # not applied, until the record says why nothing had to change
    stand = [k for k in f.get("wordsLeft") or {} if k not in said and k not in keys]
    open_steps = {"missingUnits": holes[:20], "overwritten": lost[:20], "placeNotSettled": firsts[:20],
                  "wordsLeft": stand[:20], "partlyRead": partly[:20], "ended": over[:20]}  # fmt: skip
    out["steps"] = "pass" if not keys and not any(open_steps.values()) else "fail"
    if out["steps"] == "fail":
        why["steps"] = {"notApplied": len(keys), **{k: v for k, v in open_steps.items() if v}}

    prom = (f.get("promulgated") or {}).get("date") or ""
    if f["base"] in ("html", "pdf"):
        out["start"] = "pass"
    else:
        reach = f["start"] and (f["start"] <= FIRST_ONLINE) and prom < FIRST_ONLINE
        basis = f.get("textBasis")
        lack = lacking(basis, prom, applied=out["issues"] == "pass" and not keys) if basis else None
        out["start"] = ("pass" if reach else "fail" if lack != {}
                        else LIMITED if (basis or {}).get("adopted") else "pass")  # fmt: skip
        if out["start"] == "fail":
            why["start"] = f["start"] if lack is None else {"from": f["start"], **lack}
        elif out["start"] == LIMITED:
            why["start"] = {"adopted": basis["adopted"]}

    rounds = d.get("sample") or []
    if not rounds:
        out["sample"] = "unread"
    else:
        last = rounds[-1]
        clean = not last.get("wrong") and not last.get("unsettled")
        need = min(SAMPLE_MIN, f["provisions"])
        day = re.search(r"\d{4}-\d\d-\d\d", last["export"])
        fresh = not day or (f["lastAmended"].get("date") or "") <= day.group(0)
        out["sample"] = "pass" if clean and len(last["read"]) >= need and fresh else "fail"
        if out["sample"] == "fail":
            why["sample"] = {"wrong": last.get("wrong") or [],
                             "unsettled": last.get("unsettled") or [],
                             "read": len(last["read"]), "fresh": fresh}  # fmt: skip

    none = [x["id"] for x in f["findings"] if x["verdict"] not in ("holds", "false", "spent") or x.get("refuted")]
    out["problems"] = "pass" if not none else "fail"
    if none:
        why["problems"] = none

    marked = d.get("annexes") or {}
    need_mark = {t for t in f["partialTops"] if t.startswith("pril")}
    if f["openAnnex"] and not need_mark:
        need_mark = {"*"}
    if f["annexesModelled"] == "not-modelled":
        need_mark |= set(f["annexes"])
    lack = sorted(t for t in need_mark if t not in marked and "*" not in marked)
    out["annexes"] = "pass" if not lack else "fail"
    if lack:
        why["annexes"] = lack
    plain = all(out[i] == "pass" for i in ITEMS)
    limited = not plain and all(out[i] in ("pass", LIMITED) for i in ITEMS)
    return {"curated": plain, **({"limited": True} if limited else {}), **{i: out[i] for i in ITEMS},
            **({"open": why} if why else {})}  # fmt: skip


def cmd_check() -> int:
    n = 0
    for p in sorted(STORE.glob("*.yaml")):
        for e in problems_of(p.stem, yaml.safe_load(p.read_text("utf-8")) or {}):
            print(f"{p.name}: {e}")
            n += 1
    print(f"{len(list(STORE.glob('*.yaml')))} files, {n} errors")
    return 1 if n else 0


def cmd_status(facts: Path, export: str) -> int:
    rows = [json.loads(x) for x in facts.read_text("utf-8").splitlines()]
    acts = {f["slug"]: {"recipe": f["curation"], **judge(f, load(f["slug"]))} for f in rows}
    count = {i: dict(sorted(Counter(a[i] for a in acts.values()).items())) for i in ITEMS}
    doc = {"$comment": "Generated by scripts/curation.py from an export; docs/SCALE.md, „What „curated“ means“.",
           "export": export, "acts": len(acts), "curated": sum(a["curated"] for a in acts.values()),
           "curatedWithLimitation": sum(a.get("limited", False) for a in acts.values()),
           "items": count}  # fmt: skip
    head = json.dumps(doc, ensure_ascii=False, indent=1)[:-2]
    lines = ",\n".join(f"  {json.dumps(s)}: {json.dumps(a, ensure_ascii=False)}" for s, a in sorted(acts.items()))
    (STORE / "status.json").write_text(f'{head},\n "byAct": {{\n{lines}\n }}\n}}\n', "utf-8")
    print(json.dumps({k: doc[k] for k in ("export", "acts", "curated", "curatedWithLimitation", "items")}, ensure_ascii=False))
    return 0


def said(a: dict[str, Any]) -> str:
    return "yes" if a["curated"] else "passes, with a stated limitation" if a.get("limited") else "no"


def cmd_table() -> int:
    doc = json.loads((STORE / "status.json").read_text("utf-8"))
    print("| act | recipe | curated | " + " | ".join(ITEMS) + " |\n|---|---|---|" + "---|" * len(ITEMS))
    for s, a in doc["byAct"].items():
        print(f"| {s} | {a['recipe']} | {said(a)} | " + " | ".join(a[i] for i in ITEMS) + " |")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["check", "status", "table"])
    ap.add_argument("--facts", type=Path)
    ap.add_argument("--export", default=json.loads((ROOT / "data" / "export.json").read_text("utf-8"))["release"])
    a = ap.parse_args()
    if a.cmd == "status":
        return cmd_status(a.facts, a.export)
    return cmd_check() if a.cmd == "check" else cmd_table()


if __name__ == "__main__":
    sys.exit(main())
