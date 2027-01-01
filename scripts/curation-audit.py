#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What the curation checklist (docs/SCALE.md, „What „curated“ means“) needs to know about an
act, read from a published export and the work data of the scale run that built it.

Usage (from pipeline/, on a runner; .github/workflows/curation.yml):
  uv run python ../scripts/curation-audit.py facts  --export E --data W --index laws.jsonl --out F
  uv run python ../scripts/curation-audit.py sample --export E --data W --acts "a b" --out DIR
  uv run python ../scripts/curation-audit.py steps  --export E --acts "a b" --out FILE.md
  uv run python ../scripts/curation-audit.py issues --export E --data W --index laws.jsonl \
      --facts F [--acts "a b"] --out FILE.md

``facts``: one JSON line an act. (a) the ДВ issues its history notes, the law index and, for
1989 - 2002, the issues' own texts (data/bulk/pre2003-named.json, bulk.early) name that no
material of its recipe comes from, and the materials of the recipe that gave no step; and,
independent of both, every passage of every stored ДВ material that amends the act by its title and
gave it no step, or repeals it (murtvi.bulk.bytitle);
(b) the amendment steps not applied and not superseded, each with a key, those applied to the
first of several places where ДВ's words do not say which (``firstPlaces``), the instructions of which
a part was applied and a part is in no step (``partlyRead``, murtvi.amend.accounted), the changes
of a later law that an earlier one's wording overwrites (``overwritten``), and what ДВ applied only
until a day that is over and the act still shows (``ended``, murtvi.bulk.until); (c) where its history
starts; (e) its findings and which have a current AI verdict; (f) its annexes; and the figures
the ranking uses (references of other acts to it, amended provisions).

``sample``: the provisions item (d) reads. The seed is the slug, so a second run draws the
same. Ten provisions (articles and §§): seven among those ever amended, three among the others;
and those a ДВ issue of the last three years changed, at most twenty, drawn at random. For
each: the text on the day as rebuilt, the steps on it, and the ДВ lines that name it since it
was last written whole (what came before does not reach today's text).
An act that has rounds in data/curation/<act>.yaml gets its next one: what an earlier round found
wrong, older or unsettled, what ``--also`` names (act/provision), and ten provisions not read yet.
Nothing here judges; the reader does.
"""

from __future__ import annotations

import argparse
import hashlib
import importlib.util
import json
import random
import re
import sys
from collections import Counter, defaultdict
from collections.abc import Callable
from functools import partial
from itertools import pairwise
from pathlib import Path
from typing import Any

import yaml
from murtvi.amend.accounted import partly_read
from murtvi.amend.forms import capitals_standing, left_standing
from murtvi.bulk import bytitle
from murtvi.bulk import census as census_mod
from murtvi.bulk import early
from murtvi.bulk import recipes as recipes_mod
from murtvi.bulk import scan as scan_mod
from murtvi.bulk import until
from murtvi.export import aireview, attention, textbasis
from murtvi.legal.alphabet import index_letter, suffix_slug
from murtvi.parse.amending import mask_quotes
from murtvi.sources.fetcher import Fetcher
from murtvi.sources.http import PoliteClient
from murtvi.store import RawStore

_spec = importlib.util.spec_from_file_location("dossiers", Path(__file__).with_name("dossiers.py"))
assert _spec and _spec.loader
ds = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ds)
ps = ds.ps

EARLY = Path(__file__).resolve().parents[1] / "data" / "bulk" / "pre2003-named.json"
WHOLE = {"replace", "insert"}
RECENT_YEARS = 3
N_AMENDED, N_OTHER, N_RECENT = 7, 3, 20


def step_key(s: dict[str, Any]) -> str:
    """A failed step's name in data/curation/<act>.yaml: what it says, not why it failed."""
    op = s["op"]
    parts = [s["dv"], s["instruction"], op.get("kind") or "",
             ",".join(t["slug"] for t in op.get("targets") or []),
             op.get("old") or op.get("anchor") or "", op.get("raw") or ""]  # fmt: skip
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:10]


#: the engine's words for a choice ДВ did not make: the unit has the words more than once
_FIRST_PLACE = re.compile(r"\d+ occurrences of .*; (?:the first changed|comma after the first)$", re.S)
#: … or it struck out, or added to, every one of them, and ДВ did not say „навсякъде“
_ALL_PLACES = re.compile(r"\d+ occurrences of .*; all changed$", re.S)


def first_places(steps: list[dict[str, Any]]) -> dict[str, list[str]]:
    """The applied steps that changed the first of several places of the words ДВ names, by key,
    with the engine's words. A reading that names the place (data/bulk/text-readings.yaml) takes
    a step out of here; so does a reader's record under ``places`` that the first is meant. The
    steps that struck out or added words at all of several places are here too: ``all`` settles
    those."""
    out: dict[str, list[str]] = {}
    for s in steps:
        said = [w for w in s.get("warnings") or [] if _FIRST_PLACE.search(w) or _ALL_PLACES.search(w)]
        if s["ok"] and said:
            out.setdefault(step_key(s), []).extend(w for w in said if w not in out.get(step_key(s), []))
    return out


def load(p: Path) -> Any:
    return json.loads(p.read_text("utf-8"))


def issue_of(dv: str) -> tuple[int, int] | None:
    m = re.match(r"бр\. (\d+)/(\d{4})", dv)
    return (int(m.group(1)), int(m.group(2))) if m else None


def held_seconds(step: dict[str, Any], units: dict[str, dict[str, Any]]) -> list[str]:
    """The second units of a step that ДВ gave numbers already taken, when the export holds
    everything the step creates, or moves to such a number (ППЗЛОД чл. 108: „Досегашната ал. 4
    става ал. 5“, with an ал. 5 there): each unit from that issue, at least one of them
    ``parallel``. Else nothing: the step is not applied."""
    op, issue = step["op"], issue_of(step["dv"])
    made = [x["slug"] for x in op.get("to" if op.get("kind") == "renumber" else "targets") or []]
    if step["ok"] or op.get("kind") not in ("insert", "renumber") or not made:
        return []

    def of_it(versions: list[dict[str, Any]] | None) -> bool:
        return any((v["cause"].get("dv") or {}).get("number") == issue[0]
                   and (v["cause"].get("dv") or {}).get("year") == issue[1]
                   for v in versions or []) if issue else False

    second = [s for s in made if of_it((units.get(s) or {}).get("parallel"))]
    rest = [s for s in made if s not in second]
    return second if second and all(of_it((units.get(s) or {}).get("versions")) for s in rest) else []


def tops(act: dict[str, Any]) -> dict[str, list[dict[str, Any]]]:
    out: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for u in act["units"]:
        out[top_of(u["slug"])].append(u)
    return out


def top_of(slug: str) -> str:
    """„chl-5/al-2“ → „chl-5“; a § keeps its zone: „pzr/par-5/t-1“ → „pzr/par-5“."""
    parts = slug.split("/")
    if parts[0].startswith(("chl-", "pril-")) or len(parts) == 1:
        return parts[0]
    return "/".join(parts[:2])


def is_provision(top: str) -> bool:
    return top.startswith("chl-") or "/par-" in top


#: letters ДВ leaves out of a lettered run (чл. 9и, чл. 9к; чл. 260щ, чл. 260ю)
SKIPPED_LETTERS = "йъь"


def gaps(act: dict[str, Any]) -> list[str]:
    """The units missing from a numbered run: чл. 48а and 48в with no чл. 48б, ал. 2 with no
    ал. 1. A repealed unit keeps its place in the rebuild, so a hole is a unit that a step not
    read should have made (ЗЧРБ чл. 48б: ДВ бр. 108/2026, § 23 amends it and we had none)."""
    runs: dict[tuple[str, str], dict[tuple[int, int], str]] = defaultdict(dict)
    for u in act["units"]:
        last = u["path"][-1]
        if last["t"] in ("art", "para", "item", "sec") and not last.get("sup"):
            parent = u["slug"].rpartition("/")[0]
            runs[(parent, last["t"])][(last["n"], last["s"])] = u["slug"].rpartition("/")[2]
    out = []
    for (parent, t), have in runs.items():
        pre = {"art": "chl", "para": "al", "item": "t", "sec": "par"}[t]
        lead = f"{parent}/" if parent else ""
        nums = sorted({n for n, _ in have})
        if t in ("para", "item") and nums[0] > 1:
            out += [f"{lead}{pre}-{n}" for n in range(1, nums[0])][:3]
        for x, y in pairwise(nums):
            out += [f"{lead}{pre}-{n}" for n in range(x + 1, y)][:3]
        for n in nums:
            suffix = {s for m, s in have if m == n and s}
            # a doubled letter (т. 27аа of the ДР of ЗЕ) is put between two units already
            # lettered: it follows its letter, and closes no run
            suffix = {s for s in suffix if s <= 30}
            out += [f"{lead}{pre}-{n}{suffix_slug(s)}" for s in range(1, max(suffix, default=0))
                    if s not in suffix and index_letter(s) not in SKIPPED_LETTERS]
    return sorted(out)


_TITLE_RE = re.compile(
    r"(?:наименованието|заглавието)\s+на\s+(?:закона|кодекса|правилника|наредбата)\b", re.I
)


def title_behind(title: str, steps: list[dict[str, Any]], as_of: str) -> list[str]:
    """The steps on „наименованието на закона“ in force by the day whose words the act's title does
    not show: the act was renamed and data/bulk/census-facts.yaml has no entry for it."""
    out: list[str] = []
    ours = norm(title)
    done = [s for s in steps if not s["op"].get("targets") and s["inForce"] <= as_of
            and _TITLE_RE.search(mask_quotes(s["op"].get("raw") or ""))]  # fmt: skip
    for k, s in enumerate(done):
        op = s["op"]
        new, old = (
            norm((op.get("new") or "").strip(" ,„“.")),
            norm((op.get("old") or "").strip(" ,")),
        )
        # a later step of the same kind may have changed the words again
        later = " ".join(norm(json.dumps(x["op"], ensure_ascii=False)) for x in done[k + 1 :])
        # "Наименованието на закона се изменя така: „Закон за …“": the whole title
        if (
            w := re.search(r"се\s+изменя\s+така\s*:\s*„(.+)“", op.get("raw") or "", re.S)
        ) and k == len(done) - 1:
            new = norm(w[1].strip(" .;"))
        if (new and new not in ours and new not in later and k == len(done) - 1) or (
            old and not new and old in ours
        ):
            out.append(f"{s['dv']} {s['instruction']}: {op.get('raw')}"[:400])
    return out


def overwritten(steps: list[dict[str, Any]], units: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Changes of a law adopted later that the wording of an earlier law overwrites: ДВ бр.
    34/2006, § 31, wrote ЗСБТ чл. 18 anew from 1.01.2008; ДВ бр. 85/2006, § 16, changed its words
    from 20.10.2006, and on 1.01.2008 they were gone, though the later law had the new wording
    before it. Not when the change is carried out again on that day (``timeline._everywhere_again``,
    ``again`` in text-readings.yaml), when the new wording says it already, or when words of a
    provision change that the earlier law repeals. Each with a key for ``overwritten`` in
    data/curation/<act>.yaml, where a reader settles it. A change not applied counts too: words
    it does not find may be those of the wording to come."""
    whole = [(j, x, [t["slug"] for t in x["op"].get("targets") or []]) for j, x in enumerate(steps)
             if x["ok"] and x["op"]["kind"] in ("replace", "repeal")
             and "redundant" not in (x["op"].get("note") or "")
             and not x["op"].get("heading") and issue_of(x["dv"])]  # fmt: skip
    def order(s: dict[str, Any]) -> str:
        # the words replaced may be read as the wording to come has them
        return step_key({**s, "op": {**s["op"], "old": s["op"].get("new"), "anchor": None}})

    done: dict[str, list[str]] = defaultdict(list)
    for s in steps:
        done[order(s)].append(s["inForce"])

    def text(slug: str, day: str) -> str:
        v = ps.at(units.get(slug) or {"versions": []}, day)
        return f"{v.get('heading') or ''} {v.get('text') or ''}" if v and v["status"] == "live" else ""

    out: dict[str, dict[str, Any]] = {}
    for j, x, heads in whole:
        n, y = issue_of(x["dv"]) or (0, 0)
        for s in steps[:j]:
            got = issue_of(s["dv"])
            if got is None or (got[1], got[0]) <= (y, n) or s["inForce"] >= x["inForce"]:
                continue
            op = s["op"]
            named = [t["slug"] for t in op.get("targets") or []]
            # an insertion also moves the units after it: only what it names
            hit = sorted({u for u in (named if op["kind"] == "insert" or not s["ok"] else s["touched"])
                          # a sentence written anew leaves the points under it
                          if any(u == h or (u.startswith(h + "/") and not x["op"].get("sentence"))
                                 for h in heads)})  # fmt: skip
            if not hit or op["kind"] in ("set-in-force", "renumber", "ks-void", "revive"):
                continue
            words = op["kind"].endswith("-words")
            if words and x["op"]["kind"] == "repeal":
                continue
            key = step_key(s)
            if any(d >= x["inForce"] for d in done[order(s)]):
                continue
            now = " ".join(text(u, x["inForce"]) for u in sorted(units)
                           if any(u == h or u.startswith(h + "/") for h in heads))  # fmt: skip
            old, new, anchor = op.get("old"), op.get("new"), op.get("anchor")
            if op["kind"] == "replace-words" and old and old not in now and (
                op.get("everywhere") or (new and new in now)
            ):
                continue
            if op["kind"] == "delete-words" and old and old not in now:
                continue
            if op["kind"] == "insert-words" and anchor and new and re.search(
                re.escape(anchor) + r"[\s,]*" + re.escape(new), now
            ):
                continue
            both = hashlib.sha256(f"{key}|{step_key(x)}".encode()).hexdigest()[:10]
            row = out.setdefault(both, {
                "key": both, "units": [], "by": f"{n}/{y} {x['instruction']}", "from": x["inForce"],
                "lost": f"{got[0]}/{got[1]} {s['instruction']}", "since": s["inForce"],
                "kind": op["kind"], "applied": s["ok"], "raw": ps.cut(op.get("raw") or "", 300)})  # fmt: skip
            row["units"] = sorted({*row["units"], *hit})
    return sorted(out.values(), key=lambda r: (r["from"], r["units"]))


def first_text(mats: Any, data: Path, rec: dict[str, Any], title: str) -> list[str] | None:
    """The lines of the text an act's history starts from: its seed's, or ДВ's."""
    if rec.get("seed"):
        return (data / rec["seed"]["text"]).read_text("utf-8").splitlines()
    base = rec.get("base") or {}
    got = mats.get(base, title) if base.get("idMat") or base.get("pdf") else None
    return None if got is None or isinstance(got, str) else got[0]


def headings_ahead(
    units: list[dict[str, Any]], steps: list[dict[str, Any]], as_of: str,
    written: Callable[[], list[str] | None] = lambda: None,
) -> list[dict[str, Any]]:
    """Units shown on ``as_of`` under a heading of a later day (ДВ бр. 27/2026, § 79, КСО чл. 178,
    from 1.01.2027). An export keeps one heading a unit, which must be its day's. A later step on the
    heading itself tells: the heading has its new words, or lacks those it struck. A later new text
    of the whole unit prints a heading too, mostly the old one again; it tells when no earlier step
    and no line of the act's first text (``written``; None: it cannot be read) has that heading."""
    def norm_(x: str) -> str:
        return " ".join(re.sub(r"[„“]", " ", x).split()).rstrip(" .").lower()

    def prints(s: dict[str, Any]) -> set[str]:
        return {norm_(x) for x in [*(s["op"].get("payload") or []), *re.findall(r"„([^“]+)“", s["op"].get("raw") or "")]}

    def puts(s: dict[str, Any], head: str) -> bool:
        op = s["op"]
        old, new = norm_(op.get("old") or ""), norm_(op.get("new") or "")
        if op["kind"] == "replace":
            return head in prints(s)
        if op["kind"] == "delete-words":
            return bool(old) and old not in head
        return bool(new) and new in head and not (old and old not in new and old in head)

    on: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for s in steps:
        if s["ok"]:
            for k in {*(s.get("touched") or []), *(t["slug"] for t in s["op"].get("targets") or [])}:
                on[k].append(s)
    out = []
    for u in units:
        head = norm_(u.get("heading") or "")
        later = [s for s in on.get(u["slug"], []) if s["inForce"] > as_of]
        if not head or not later or not any(
            v["span"]["from"] <= as_of and v["status"] != "pending" for v in u["versions"]
        ):
            continue
        by = next((s for s in later if s["op"].get("heading") and puts(s, head)), None)
        if by is None and (by := next((s for s in later if not s["op"].get("heading") and (
            head in prints(s) if s["op"].get("payload") else s["op"].get("everywhere") and puts(s, head)
        )), None)) is not None:
            first = written()
            if first is None or head in {norm_(x) for x in first} or any(
                # words changed in the heading: what it became is printed nowhere (КСО чл. 122д)
                head in prints(s) or (s["op"].get("heading") and s["op"]["kind"].endswith("-words"))
                for s in on[u["slug"]] if s["inForce"] <= as_of
            ):
                by = None
        if by:
            out.append({"unit": u["slug"], "dv": by["dv"], "instruction": by["instruction"],
                        "inForce": by["inForce"], "heading": u["heading"]})
    return out


def changed_in(us: list[dict[str, Any]]) -> set[tuple[int, int]]:
    out = set()
    for u in us:
        for v in u["versions"]:
            dv = v["cause"].get("dv") or {}
            if v["cause"]["type"] not in ("enacted", "seed") and dv.get("year"):
                out.add((int(dv["year"]), int(dv["number"])))
    return out


def live(us: list[dict[str, Any]], day: str) -> bool:
    return any((v := ps.at(u, day)) and v["status"] == "live" and v.get("text") for u in us)


def norm(title: str) -> str:
    return " ".join(title.lower().split())


def issue_no(p: dict[str, Any] | None) -> tuple[int, int] | None:
    return (int(p["number"]), int(p["year"])) if p and p.get("number") and p.get("year") else None


def act_titles(s: dict[str, Any], c: Any, g: dict[str, Any]) -> tuple[str, ...]:
    """The titles of an act: the export's, the registry's, the census's, today's and the former."""
    out = {s["title"], *(g.get("forms") or [])}
    out |= {f if isinstance(f, str) else f["title"] for f in g.get("former") or []}
    if c is not None:
        out |= {*c.names, *c.former, *(x for x in (c.title, c.current) if x)}
    return tuple(sorted(out))


def titles_read(data: Path, exported: list[dict[str, Any]], acts: list[Any], reg: dict[str, Any],
                by: dict[int, dict[str, Any]]) -> tuple[list[Any], list[Any]]:
    """What every stored ДВ material orders of an act of a known title (murtvi.bulk.bytitle),
    and the promulgations of each title. The check needs every material of the law index: with
    one missing nothing is said, and the audit stops."""
    known = {t for s in exported for t in act_titles(s, None, reg.get(s["slug"]) or {})}
    known |= {t for x in acts for t in act_titles({"title": x.title or x.key}, x, {})}
    found, missing = bytitle.read_store(data, bytitle.Titles(known), by)
    if missing:
        sys.exit(f"{len(missing)} materials of the law index are not in {data}/raw: {missing[:10]}")
    others = [(bytitle.words(t), x.base) for x in acts if x.base and not x.misprint_of
              for t in act_titles({"title": x.title or x.key}, x, {})]
    return found, others


def words_left(step: dict[str, Any], units: list[dict[str, Any]]) -> dict[str, str]:
    """„Навсякъде в закона думите „X“ се заменят …“ that changed nothing, while the act of that day
    has X: in what units, in what form. Such a step is applied („no occurrence“) and nothing else
    tells it from one that had nothing to do. Not what the same issue wrote with those words.

    A step that did change something is asked only for the words in capitals: „МИТНИЦА“ of a form,
    which „митница“ → „териториална дирекция“ passed by while it changed the articles (ДВ
    бр. 25/2019, § 59, ППЗАДС)."""
    op, issue, day = step["op"], issue_of(step["dv"]), step["inForce"]
    old = op.get("old")
    if (not step["ok"] or not op.get("everywhere") or op.get("targets") or not old
            or op.get("kind") not in ("replace-words", "delete-words")):  # fmt: skip
        return {}
    stands = capitals_standing if step["touched"] else left_standing
    out_of = [x["slug"] for x in op.get("exclude") or []]
    got: dict[str, str] = {}
    for u in units:
        if any(u["slug"] == x or u["slug"].startswith(x + "/") for x in out_of):
            continue
        vs = [v for v in u["versions"] if v["status"] == "live" and v["span"]["from"] <= day]
        if not vs or not live([u], day):
            continue
        last = vs[-1]
        dv = last["cause"].get("dv") or {}
        texts = [last]
        if issue and (dv.get("number"), dv.get("year")) == issue:
            texts = vs[-2:]  # the issue changed the unit too: words it had before and has still
            if len(texts) < 2:
                continue
        found = [
            stands(f"{v.get('heading') or ''}\n{v.get('text') or ''}", old, op.get("new") or "",
                   op.get("raw") or "")
            for v in texts
        ]  # fmt: skip
        if all(found) and found[-1]:
            got[u["slug"]] = found[-1]
    return got


def cmd_facts(a: argparse.Namespace) -> None:
    index = load(a.export / "index.json")
    as_of = index["asOf"]
    recs = [r for r in scan_mod.load(a.index) if (r.get("date") or "") <= as_of]
    by = {r["id_mat"]: r for r in recs}
    # a decree of the Council or a ruling of ВАС is not in the laws' index: its issue by idObj
    listed = a.index.parent / "issues.jsonl"
    of_issue = {i["id_obj"]: (i["number"], i["year"])
                for i in map(json.loads, listed.read_text("utf-8").splitlines())
                } if listed.exists() else {}  # fmt: skip
    ks = [r for r in recs if r["kind"] == "ks"]
    first = min((r for r in recs if r.get("date")), key=lambda r: r["date"])
    html_from = (first["year"], first["number"])
    acts = census_mod.build(recs)
    registry = yaml.safe_load((a.data / "registry" / "acts.yaml").read_text("utf-8"))["acts"]
    reg = {x["slug"]: x for x in registry}
    recipes = yaml.safe_load((a.data / "registry" / "consolidation.yaml").read_text("utf-8"))["acts"]
    batch = load(a.data / "batch.json") if (a.data / "batch.json").exists() else {}
    ids = {x["slug"]: x.get("id") for x in batch.get("added") or []}
    by_id = {x.id: x for x in acts}
    verdicts = aireview.load(a.review)
    seconds = aireview.load(a.review.parent / "ai2")
    by_title = titles_read(a.data, index["acts"], acts, reg, by)
    cache: dict[str, Any] = {}

    def act_of(slug: str) -> dict[str, Any]:
        d = ps.load_act(a.export, slug, cache)
        if d is not None and "_by_slug" not in d:
            d["_by_slug"] = {u["slug"]: u for u in d["units"]}
        return d

    def units_of(slug: str) -> dict[str, Any] | None:
        d = act_of(slug)
        return d["_by_slug"] if d else None

    cited: Counter[str] = Counter()
    citers: dict[str, set[str]] = defaultdict(set)
    for s in index["acts"]:
        for r in act_of(s["slug"])["references"]:
            t = (r.get("tgt") or {}).get("act")
            if t and t != s["slug"]:
                cited[t] += 1
                citers[t].add(s["slug"])
    early_named = early.load(EARLY)
    mats = ds.Materials(Fetcher(RawStore(a.data / "raw"), a.data / "manifests", PoliteClient(min_interval=2.5),
                                refetch_missing=True), a.data, 40)  # fmt: skip
    recent_from = f"{int(as_of[:4]) - RECENT_YEARS}{as_of[4:]}"
    terms = until.read_store(a.data, {
        int(m[1]) for s in index["acts"]
        for x in load(a.export / "consolidation" / f"{s['slug']}.json")["steps"]
        if (m := re.search(r"idMat=(\d+)", x.get("url") or ""))})  # fmt: skip
    last_days = until.last_days(terms.values())
    with a.out.open("w", encoding="utf-8") as out:
        for s in index["acts"]:
            slug = s["slug"]
            act, con = act_of(slug), load(a.export / "consolidation" / f"{slug}.json")
            rec, g = recipes.get(slug) or {}, reg.get(slug) or {}
            seed = rec.get("seed")
            # (a) what the notes and the index name, and what the recipe has
            c = by_id.get(ids.get(slug) or "") or recipes_mod.find_act(
                acts, s["title"], s.get("promulgated") or g.get("promulgated") or {})
            have_mat = {int(x["idMat"]) for x in rec.get("amendments") or [] if x.get("idMat")}
            have = {(by[i]["number"], by[i]["year"]) for i in have_mat if i in by}
            have |= {of_issue[x["idObj"]] for x in rec.get("amendments") or []
                     if x.get("idMat") and int(x["idMat"]) not in by and x.get("idObj") in of_issue}
            have |= {(x["pdf"]["number"], x["pdf"]["year"]) for x in rec.get("amendments") or [] if x.get("pdf")}
            from_pdf = {(x["pdf"]["number"], x["pdf"]["year"], norm(x.get("act") or ""))
                        for x in rec.get("amendments") or [] if x.get("pdf")}
            log = con["steps"]
            stepped = {i for x in log if (i := issue_of(x["dv"]))}
            have |= stepped
            lo = (0, 0)
            if seed:
                t = seed.get("through") or {}
                lo = (int(t.get("year", 0)), int(t.get("number", 0)))
            elif s.get("promulgated"):
                lo = (int(s["promulgated"]["year"]), int(s["promulgated"]["number"]))
            missing, before, extra = [], [], []
            if c is not None:
                gen = recipes_mod.generate(c, by, ks, through=as_of)
                named = set(c.note_issues) | {(e["number"], e["year"]) for e in gen.amendments}
                for n, y in sorted(named - have, key=lambda i: (i[1], i[0])):
                    (missing if (y, n) > lo else before).append(f"{n}/{y}")
                extra = [{"idMat": e["idMat"], "dv": f"{e['number']}/{e['year']}", "act": e["act"]}
                         for e in gen.amendments
                         if e["idMat"] not in have_mat and (e["year"], e["number"]) > lo
                         # read from its issue's PDF: the page of the material is empty
                         and (e["number"], e["year"], norm(e["act"])) not in from_pdf]
            # independent of the mentions: what a material orders of the act by its title
            own = bytitle.Own(slug, act_titles(s, c, g), issue_no(s.get("promulgated") or g.get("promulgated")),
                              (lo[1], lo[0]))
            unread = bytitle.unanswered(own, by_title[0], log, by_title[1])
            # what the issues of 1989 - 2002 themselves say amends it: an act nothing amended since
            # 2002 has no note that would count them (ЗАВОИ, ДВ бр. 9 and 34/2000)
            for r in early.silent(early_named.get(slug) or [], have, (lo[0], lo[1])):
                if (i := f"{r['number']}/{r['year']}") not in missing:
                    missing.append(i)
            silent = sorted({f"{n}/{y}" for (n, y) in have - stepped if (y, n) > lo})
            # (b)
            bad = [x for x in log if not x["ok"]]
            opened = [x for x in bad if not x.get("superseded")]
            # (c)
            starts = [v["span"]["from"] for u in act["units"] for v in u["versions"][:1]
                      if v["cause"]["type"] in ("enacted", "seed")]
            # (e)
            fs = []
            for f in act["findings"]:
                fp = aireview.finding_fingerprint(f, units_of)
                got = verdicts.get(slug, {}).get(f["id"])
                again = seconds.get(slug, {}).get(f["id"])
                cur = aireview.standing(got, again, fp)
                stands = (f.get("review") or {}).get("verdict")  # of both stores, at the build
                fs.append({"id": f["id"], "tier": f["tier"], "kind": f["kind"],
                           "range": bool(f.get("range")),
                           "verdict": stands or (cur["verdict"] if cur else None), "stale": bool(got or again) and not cur and not stands,
                           # read since the export was built, and not there: shown until the next one
                           "refuted": not stands and bool(cur) and cur["verdict"] in ("false", "spent")
                           and (f["tier"] == "probable" or bool(f.get("range")))})
            groups = tops(act)
            prov = [t for t in groups if is_provision(t)]
            recent = [t for t in prov
                      if any(v["span"]["from"] >= recent_from and v["cause"]["type"] not in ("enacted", "seed")
                             for u in groups[t] for v in u["versions"])]
            in_part = sorted({top_of(u["slug"]) for u in act["units"]
                              if (v := ps.at(u, as_of)) and v.get("consolidation") == "partial"})
            ai = sorted({top_of(u["slug"]) for u in act["units"]
                         if (v := ps.at(u, as_of)) and v.get("consolidation") == "ai"})
            row = {
                "slug": slug, "short": s["short"], "title": s["title"], "kind": s["kind"],
                "curation": s.get("curation", "curated"), "partialAct": bool(s.get("partial")),
                "promulgated": s.get("promulgated"), "lastAmended": s.get("lastAmended"),
                "base": "seed" if seed else "unknown" if con.get("unknownBase")
                        else "pdf" if (rec.get("base") or {}).get("pdf") else "html",
                "seedThrough": (seed or {}).get("through"), "seedPublisher": (seed or {}).get("publisher"),
                "start": min(starts, default=None), "inCensus": c is not None,
                # promulgated before 2003 and not looked for in the issues of those years
                "earlyUnread": (s.get("promulgated") or {}).get("year", 9999) <= early.LAST_YEAR
                and slug not in early_named,
                "issues": len({i for i in have if (i[1], i[0]) > lo}),
                "missingIssues": missing, "beforeStart": before, "silentIssues": silent,
                "missingMaterials": extra, "byTitle": unread,
                "steps": len(log), "failed": len(bad), "open": len(opened),
                "openBody": sum(1 for x in opened if x["scope"] == "body"),
                "openAnnex": sum(1 for x in opened if x["scope"] == "annex"),
                "openKeys": sorted({step_key(x) for x in opened}),
                "secondUnits": {step_key(x): u for x in opened if (u := held_seconds(x, act["_by_slug"]))},
                "firstPlaces": first_places(log),
                "partlyRead": {p.key: {"dv": p.steps[0]["dv"], "unit": p.steps[0]["op"].get("unit"),
                                       "lost": [ps.cut(x, 120) for x in p.lost]}
                               for p in partly_read(log, act["_by_slug"], as_of)},
                "wordsLeft": {step_key(x): w for x in log if (w := words_left(x, act["units"]))},
                "gaps": gaps(act),
                "overwritten": overwritten(log, act["_by_slug"]),
                "ended": until.standing(act, log, terms, last_days, as_of),
                # a commencement clause no rule read: the date of what it names is a default
                "unreadInForce": con.get("unreadInForce") or [],
                "titleSteps": title_behind(s["title"], log, as_of),
                "headingsAhead": headings_ahead(act["units"], log, as_of, partial(first_text, mats, a.data, rec, s["title"])),
                "aiSteps": sum(1 for x in log if x.get("by") == "ai"),
                "annexesModelled": con.get("annexes"),
                "annexes": sorted({t for t in groups if t.startswith("pril")}),
                "partialTops": in_part, "aiTops": ai,
                "provisions": len(prov), "amendedProvisions": sum(1 for t in prov if changed_in(groups[t])),
                "recentProvisions": len(recent),
                "refs": len(act["references"]), "citedBy": cited[slug], "citingActs": len(citers[slug]),
                "findings": fs, "rejected": len(act.get("rejected") or []),
                "units": len(act["units"]),
            }  # fmt: skip
            if (table := textbasis.load(slug)) is not None:
                row["textBasis"] = textbasis.judge(table, act["units"], as_of)
            out.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"{len(index['acts'])} acts, html from {html_from}", file=sys.stderr)


def cmd_steps(a: argparse.Namespace) -> None:
    """Every step not applied and not superseded of the acts, with its key and ДВ words; then those
    that changed the first, or all, of several places."""
    md = []
    for slug in a.acts.split():
        con = load(a.export / "consolidation" / f"{slug}.json")
        opened = [s for s in con["steps"] if not s["ok"] and not s.get("superseded")]
        md.append(f"\n# {slug}: {len(opened)} open of {len(con['steps'])}")
        seen: set[str] = set()
        for s in opened:
            k = step_key(s)
            if k in seen:
                continue
            seen.add(k)
            op = s["op"]
            ts = ",".join(t["slug"] for t in op.get("targets") or [])
            ai = (s.get("ai") or {}).get("outcome")
            md.append(f"\n## {k} {s['dv']} {s['instruction']} {op.get('kind')} [{ts}] {s['scope']} "
                      f"in force {s['inForce']}" + (f" ai:{ai}" if ai else ""))  # fmt: skip
            md.append(f"reason: {ps.cut(str(s['reason']), 300)}")
            for q in ("old", "anchor", "new"):
                if op.get(q):
                    md.append(f"{q}: „{ps.cut(op[q], 200)}“")
            md.append(f"> {ps.cut(op.get('raw') or '', 500)}")
            md.append(f"<{s['url']}>")
        firsts = first_places(con["steps"])
        md.append(f"\n# {slug}: {len(firsts)} applied to the first, or all, of several places")
        for s in con["steps"]:
            if (said := firsts.pop(step_key(s), None)) is None:
                continue
            md.append(f"\n## {step_key(s)} {s['dv']} {s['instruction']} {s['op'].get('kind')} in force {s['inForce']}")
            md += [ps.cut(w, 300) for w in said]
            md.append(f"> {ps.cut(s['op'].get('raw') or '', 500)}")
            md.append(f"<{s['url']}>")
        units = load(a.export / "acts" / f"{slug}.json")["units"]
        partly = partly_read(con["steps"], {u["slug"]: u for u in units})
        md.append(f"\n# {slug}: {len(partly)} read in part")
        for p in partly:
            s = p.steps[0]
            at = ", ".join(dict.fromkeys(t for x in p.steps for t in x["touched"][:3]))
            md.append(f"\n## {p.key} {s['dv']} {s['op'].get('unit')} READ IN PART [{at}] in force {s['inForce']}")
            md.append(f"in no step: {'; '.join(p.lost)}")
            md.append(f"> {ps.cut(s['op'].get('raw') or '', 500)}")
            md.append(f"<{s['url']}>")
        # applied, but nothing changed while the act of that day has the words (``words_left``)
        for s in con["steps"]:
            if (k := step_key(s)) in seen or not (left := words_left(s, units)):
                continue
            seen.add(k)
            md.append(f"\n## {k} {s['dv']} {s['instruction']} WORDS LEFT, in force {s['inForce']}")
            md.append(f"old: „{ps.cut(s['op']['old'], 200)}“ new: „{ps.cut(s['op'].get('new') or '', 200)}“")
            md.append("; ".join(f"{u} „{w}“" for u, w in list(left.items())[:20]))
            md.append(f"> {ps.cut(s['op'].get('raw') or '', 500)}")
            md.append(f"<{s['url']}>")
    a.out.write_text("\n".join(md) + "\n", "utf-8")


def cmd_silent(a: argparse.Namespace) -> None:
    """Instructions with a part dropped without a failed step (``partlyRead`` of the facts), and
    marks of the same kind of loss in the texts. A list to read."""
    acts = a.acts.split() or [x["slug"] for x in load(a.export / "index.json")["acts"]]
    rows = []
    for slug in acts:
        units = {u["slug"]: u for u in load(a.export / "acts" / f"{slug}.json")["units"]}
        for p in partly_read(load(a.export / "consolidation" / f"{slug}.json")["steps"], units):
            op = p.steps[0]["op"]
            at = ",".join(dict.fromkeys(t for x in p.steps for t in x["touched"][:2]))
            tail = re.sub(r"\((?:обн|ДВ)[^()]*\)", "", op.get("raw") or "")
            rows.append(f"- {p.key} {slug} {p.steps[0]['dv']} {op.get('unit')} [{at}] read: "
                        f"{', '.join(sorted(x['op']['kind'] for x in p.steps))}; in no step: "
                        f"{'; '.join(p.lost)}\n  > {tail[-420:]}")  # fmt: skip
    # words added after every place of an anchor that stands more than once, still in the text of
    # the day (ДВ бр. 79/2024, § 78 on ЗНФОИСУ чл. 89: „след думата „срок“ се добавя …“, there twice)
    many = []
    for slug in acts:
        units = {u["slug"]: u for u in load(a.export / "acts" / f"{slug}.json")["units"]}
        for s in load(a.export / "consolidation" / f"{slug}.json")["steps"]:
            op = s["op"]
            if not s["ok"] or op["kind"] != "insert-words" or not op.get("new") or op.get("everywhere"):
                continue
            for t in s["touched"]:
                vs = (units.get(t) or {}).get("versions") or [{}]
                text = vs[-1].get("text") or ""
                n = text.count(op["new"].strip(" ,"))
                if vs[-1].get("status") == "live" and n > 1 and len(op["new"].strip(" ,")) > 3:
                    raw = re.sub(r"\((?:обн|ДВ)[^()]*\)", "", op.get("raw") or "")
                    many.append(f"- {slug}/{t} {s['dv']} {s['instruction']}: {n} times „{ps.cut(op['new'], 80)}“\n"
                                f"  > {raw[-300:]}\n  = {text[:1500]}")  # fmt: skip
    # a word ДВ's page breaks at the end of a line and the rebuild keeps so („серви-тут“, ЗЕ): the
    # joined word stands elsewhere, the broken one hardly
    words: Counter[str] = Counter()
    broken: dict[str, list[str]] = defaultdict(list)
    for x in load(a.export / "index.json")["acts"]:
        for u in load(a.export / "acts" / f"{x['slug']}.json")["units"]:
            v = (u.get("versions") or [{}])[-1]
            if v.get("status") != "live":
                continue
            text = f"{v.get('heading') or ''} {v.get('text') or ''}".lower()
            words.update(re.findall(r"[а-я]+(?:-[а-я]+)*", text))
            for w in set(re.findall(r"(?<![а-я-])[а-я]{2,}-[а-я]{2,}(?![а-я-])", text)):
                broken[w].append(f"{x['slug']}/{u['slug']}")
    # the material's own number, the last line of ДВ's page, kept as text („… на сключения с тях
    # договор. 6525“, ДВ бр. 20/2012, ППЗРВСРБ § 7 of ПЗР)
    numbered = [f"- {slug}/{u['slug']}: …{ps.cut(text[-60:], 80)}"
                for slug in acts for u in load(a.export / "acts" / f"{slug}.json")["units"]
                for text in dict.fromkeys(v.get("text") or "" for v in u.get("versions") or [])
                if re.search(r"[.:“”)]\s+\d{4,6}$", text)]  # fmt: skip
    split = [f"- {w} ({words[w]}, joined {words[w.replace('-', '')]}): {' '.join(at[:6])}"
             for w, at in sorted(broken.items()) if words[w] <= 3 and words[w.replace("-", "")] >= 3]
    many.append(f"\n## {len(split)} words broken by a hyphen\n" + "\n".join(split))
    many.append(f"\n## {len(numbered)} texts that end with a number\n" + "\n".join(numbered))
    a.out.write_text(f"{len(rows)} instructions\n" + "\n".join(rows) + f"\n\n## {len(many) - 2} additions that "
                     "stand more than once\n" + "\n".join(many) + "\n", "utf-8")  # fmt: skip
    print(f"{len(rows)} instructions with a part not read, {len(many) - 2} repeated", file=sys.stderr)


def cmd_issues(a: argparse.Namespace) -> None:
    """For each ДВ issue item (a) flags: what the index holds of it that names the act, and
    the ДВ lines. ``a.facts`` is the facts file; ``a.acts`` empty means every act."""
    recs = list(scan_mod.load(a.index))
    of_issue: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
    for r in recs:
        of_issue[(r["number"], r["year"])].append(r)
    acts = census_mod.build(recs)
    batch = load(a.data / "batch.json")
    ids = {x["slug"]: x.get("id") for x in batch.get("added") or []}
    by_id = {x.id: x for x in acts}
    fx = Fetcher(RawStore(a.data / "raw"), a.data / "manifests", PoliteClient(min_interval=2.5),
                 refetch_missing=True)  # fmt: skip
    mats = ds.Materials(fx, a.data, 40)
    early_named = early.load(EARLY)
    want = set(a.acts.split())
    md: list[str] = []
    for ln in a.facts.read_text("utf-8").splitlines():
        row = json.loads(ln)
        slug = row["slug"]
        flagged = [("missing", i) for i in row["missingIssues"]] + [("silent", i) for i in row["silentIssues"]]
        flagged += [("missing", m["dv"]) for m in row["missingMaterials"] if m["dv"] not in row["missingIssues"]]
        if not flagged or (want and slug not in want):
            continue
        c = by_id.get(ids.get(slug) or "") or recipes_mod.find_act(
            acts, row["title"], row.get("promulgated") or {})
        md.append(f"\n# {row['short']} ({slug}): {row['title']}")
        if c is not None and c.last_note:
            md.append(f"latest note ({c.last_note[0]}): {ps.cut(str(c.last_note[1]), 900)}")
        for what, i in flagged:
            n, y = (int(x) for x in i.split("/"))
            md.append(f"\n## {slug} {what} бр. {i}")
            for r in early_named.get(slug) or []:
                if (r["number"], r["year"]) == (n, y):
                    md.append(f"- the issue's PDF: {r['where']} of {r['material']}")
            roles = {m: r for _, m, r in (c.seen if c else [])}
            mine = [r for r in of_issue.get((n, y), []) if r["id_mat"] in roles]
            if not mine:
                titles = [r["title"][:80] for r in of_issue.get((n, y), [])]
                md.append(f"no material of the index names the act; {len(titles)} laws and rulings in the issue: "
                          + "; ".join(titles[:12]))
            for r in mine[:4]:
                md.append(f"- idMat {r['id_mat']} ({r['kind']}, role {roles[r['id_mat']]}): {r['title'][:160]}")
                got = mats.get({"idMat": r["id_mat"]}, row["title"])
                if isinstance(got, str):
                    md.append(f"  {got}")
                    continue
                hint = ps.name_hint(row["title"])[:34]
                hits = [b for b in ps.blocks(got[0], articles=False) if hint in "\n".join(b)]
                for b in hits[:3]:
                    at = "\n".join(b).find(hint)
                    t = "\n".join(b)
                    md.append(f"  > {ps.cut(t[:160] if at > 300 else '', 160)} … {ps.cut(t[max(0, at - 160):], 700)}")
    a.out.write_text("\n".join(md) + "\n", "utf-8")


def since_whole(steps: list[dict[str, Any]], top: str) -> str:
    """The day of the last applied step that wrote the provision whole ("" : none)."""
    day = ""
    for s in steps:
        if s["ok"] and s["op"].get("kind") in WHOLE and not s["op"].get("heading"):
            if any(t["slug"] == top for t in s["op"].get("targets") or []):
                day = max(day, s["inForce"])
    return day


def pick(slug: str, act: dict[str, Any], as_of: str) -> list[tuple[str, str]]:
    """(provision, why): ``amended``, ``unamended`` or ``recent``."""
    groups = tops(act)
    prov = sorted(t for t in groups if is_provision(t) and live(groups[t], as_of))
    amended = [t for t in prov if changed_in(groups[t])]
    other = [t for t in prov if not changed_in(groups[t])]
    recent_from = f"{int(as_of[:4]) - RECENT_YEARS}{as_of[4:]}"
    recent = [t for t in amended
              if any(v["span"]["from"] >= recent_from and v["cause"]["type"] not in ("enacted", "seed")
                     for u in groups[t] for v in u["versions"])]  # fmt: skip
    rng = random.Random(f"curation-{slug}")
    first = rng.sample(amended, min(N_AMENDED, len(amended)))
    first += rng.sample(other, min(N_AMENDED + N_OTHER - len(first), len(other)))
    if len(first) < N_AMENDED + N_OTHER:
        rest = [t for t in amended if t not in first]
        first += rng.sample(rest, min(N_AMENDED + N_OTHER - len(first), len(rest)))
    more = [t for t in recent if t not in first]
    more = rng.sample(more, min(N_RECENT, len(more)))
    return [(t, "amended" if t in amended else "unamended") for t in first] + [(t, "recent") for t in more]


def pick_again(slug: str, act: dict[str, Any], rounds: list[dict[str, Any]], also: list[str], as_of: str) -> list[tuple[str, str]]:
    """The next round: ``again`` (was not right, or named) and ten ``amended``/``unamended`` more."""
    groups = tops(act)
    redo = [str(w) for r in rounds for k in ("wrong", "older", "unsettled") for w in r.get(k) or []]
    redo = [t for t in dict.fromkeys([*redo, *also]) if t in groups]
    seen = {t for r in rounds for t in r["read"]} | set(redo)
    prov = sorted(t for t in groups if is_provision(t) and live(groups[t], as_of) and t not in seen)
    amended = [t for t in prov if changed_in(groups[t])]
    other = [t for t in prov if not changed_in(groups[t])]
    rng = random.Random(f"curation-{slug}-{len(rounds) + 1}")
    new = rng.sample(amended, min(N_AMENDED, len(amended)))
    new += rng.sample(other, min(N_AMENDED + N_OTHER - len(new), len(other)))
    rest = [t for t in amended if t not in new]
    new += rng.sample(rest, min(N_AMENDED + N_OTHER - len(new), len(rest)))
    return [(t, "again") for t in redo] + [(t, "amended" if t in amended else "unamended") for t in new]


def cmd_sample(a: argparse.Namespace) -> None:
    as_of = load(a.export / "index.json")["asOf"]
    recipes = yaml.safe_load((a.data / "registry" / "consolidation.yaml").read_text("utf-8"))["acts"]
    fx = Fetcher(RawStore(a.data / "raw"), a.data / "manifests", PoliteClient(min_interval=2.5),
                 refetch_missing=True)  # fmt: skip
    mats = ds.Materials(fx, a.data, a.live)
    a.out.mkdir(parents=True, exist_ok=True)
    manifest = []
    for slug in a.acts.split():
        act = load(a.export / "acts" / f"{slug}.json")
        steps = load(a.export / "consolidation" / f"{slug}.json")["steps"]
        rec, title = recipes[slug], act["summary"]["title"]
        groups = tops(act)
        md = [f"# {act['summary']['short']} ({slug}): {title}", f"as of {as_of}", ""]
        store = a.curation / f"{slug}.yaml"
        rounds = ((yaml.safe_load(store.read_text("utf-8")) or {}).get("sample") or []) if store.exists() else []
        also = [x.split("/", 1)[1] for x in a.also.split() if x.split("/", 1)[0] == slug]
        for top, why in pick_again(slug, act, rounds, also, as_of) if rounds else pick(slug, act, as_of):
            us = groups[top]
            label = next((u["label"] for u in us if u["slug"] == top), top)
            since = since_whole(steps, top)
            md += [f"## `{slug}/{top}` ({why}) {label}", "", f"### Rebuilt text on {as_of}", ""]
            # the second unit ДВ gave a number already taken, right after the first
            both = [(u, no) for u in us for no in ("", " [втора под този номер]") if not no or u.get("parallel")]
            for u, no in both:
                v = ps.at({**u, "versions": u["parallel"]} if no else u, as_of)
                if not v or (v["status"] == "live" and not v.get("text")):
                    continue
                mark = no if v["status"] == "live" else f"{no} [{v['status']}]"
                if v.get("consolidation") in ("partial", "ai"):
                    mark += f" [{v['consolidation']}]"
                dv = v["cause"].get("dv") or {}
                md.append(f"- {u['label']}{mark} (от {v['span']['from']}, ДВ {dv.get('number')}/{dv.get('year')}): "
                          + ps.cut(v.get("text") or "", 2500))
            md += ["", "### Steps on it" + (f" since it was written whole ({since})" if since else ""), ""]
            mine = [s for s in steps if s["inForce"] >= since and any(
                t == top or t.startswith(top + "/")
                for t in [*(x["slug"] for x in s["op"].get("targets") or []),
                          *(x["slug"] for x in s["op"].get("to") or []), *s["touched"]])]
            for s in mine[-40:]:
                md.append(f"- {s['dv']} {s['instruction']} {s['op'].get('kind')} "
                          f"[{', '.join(t['slug'] for t in s['op'].get('targets') or [])}] in force {s['inForce']}"
                          + ("" if s["ok"] else f" — NOT APPLIED: {ps.cut(str(s['reason']), 160)}"))
            md += ["", "### ДВ", ""]
            md += evidence(mats, rec, title, label, since)
            md.append("")
            manifest.append({"act": slug, "provision": top, "why": why})
        (a.out / f"{slug}.md").write_text("\n".join(md) + "\n", "utf-8")
        print(slug, sum(len(x.encode()) for x in md), "bytes", file=sys.stderr)
    (a.out / "manifest.jsonl").write_text(
        "".join(json.dumps(m, ensure_ascii=False) + "\n" for m in manifest), "utf-8")


def evidence(mats: Any, rec: dict[str, Any], title: str, label: str, since: str) -> list[str]:
    """The ДВ blocks that name the provision: the text it was promulgated with (unless written
    whole later) and every amending § since."""
    pats = ps.art_patterns(label)
    base = rec.get("base") or {}
    entries = [("base", base)] if not since and (base.get("idMat") or base.get("pdf")) else []
    entries += [("amend", x) for x in rec.get("amendments") or []]
    hint = ps.name_hint(title)
    is_sec = label.startswith("§")
    out: list[str] = []
    if not since and rec.get("seed"):
        out.append(f"(starts from the consolidated text of {rec['seed'].get('publisher')}, not from ДВ)")
    for role, e in entries:
        got = mats.get(e, title)
        if isinstance(got, str):
            out.append(f"- (not read: {got})")
            continue
        lines, number, date, m_title, url = got
        # a law in force later than it was promulgated: a year of slack before ``since``
        if since and date < f"{int(since[:4]) - 1}{since[4:]}":
            continue
        own = role == "base" or title.split(" ", 2)[-1][:30] in (e.get("act") or "")
        hits = []
        for b in ps.blocks(lines, articles=role == "base"):
            text = "\n".join(b)
            if role == "base":
                if any(p.match(b[0].replace("Чл.", "чл.")) for p in pats):
                    hits.append(text)
            elif (b[0].startswith("§") and (own or hint in text)
                  and any(p.search(unquoted(text)) for p in pats)):  # fmt: skip
                hits.append(text)
        if is_sec:  # „§ 5“ is in every law: only blocks that name a provision of this act's ПЗР, ДР
            hits = [h for h in hits if role == "base" or re.search(r"разпоредб|ДР|ПЗР", h)]
        for h in hits[:3]:
            out += [f"#### ДВ бр. {number}/{date[:4]} от {date}: {m_title[:90]}", f"<{url}>", "",
                    *ds.quote_block(excerpt(h, pats)), ""]
    return out or ["(no ДВ material of the recipe names this provision)"]


def unquoted(text: str) -> str:
    """An instruction without the new text it quotes: „Чл. 5 …“ inside a new article is no
    amendment of чл. 5."""
    out, depth = [], 0
    for ch in text:
        if ch == "„":
            depth += 1
        elif ch in "“”" and depth:
            depth -= 1
        elif not depth:
            out.append(ch)
    return "".join(out)


def excerpt(text: str, pats: list[re.Pattern[str]], cap: int = 1800) -> str:
    """The block, or when it is long its head and the lines around each naming of the provision."""
    if len(text) <= cap:
        return text
    lines = text.splitlines()
    keep: set[int] = {0}
    for i, ln in enumerate(lines):
        if any(p.search(ln) for p in pats):
            keep |= set(range(max(0, i - 1), min(len(lines), i + 14)))
    out, last = [], -1
    for i in sorted(keep):
        if i != last + 1:
            out.append("[…]")
        out.append(lines[i])
        last = i
    return ps.cut("\n".join(out), 2 * cap)


def cmd_look(a: argparse.Namespace) -> None:
    """The lines of ДВ materials that match ``--grep``, each with its neighbours: what a reader
    needs of a material the run's own store does not hold."""
    from murtvi.export.build import _material_reads
    from murtvi.sources.dv import fetch_material

    a.data.mkdir(parents=True, exist_ok=True)
    fx = Fetcher(RawStore(a.data / "raw"), a.data / "man", PoliteClient(min_interval=2.5),
                 refetch_missing=True)  # fmt: skip
    ids: list[int] = []
    for w in a.mats.split():
        lo, _, hi = w.partition("-")
        ids += range(int(lo), int(hi or lo) + 1)
    out: list[str] = []
    for i in ids:
        try:
            m = fetch_material(fx, i)[1]
        except Exception as e:  # a number with no material behind it
            out.append(f"## {i}: {type(e).__name__} {str(e)[:120]}\n")
            continue
        out.append(f"## {i}: бр. {m.issue_number}, {m.issue_date}: {' '.join(m.lines[:3])[:200]}\n")
        # the readings this repo gives the material, each of which must find its words once
        text = "\n".join(m.lines)
        for r in _material_reads().get(i) or []:
            if (n := text.count(r["was"])) != 1:
                out.append(f"!! reading found {n} times: {r['was'][:300]}")
            else:
                text = text.replace(r["was"], r["read"])
        hit = [k for k, x in enumerate(m.lines) if re.search(a.grep, x)]
        keep = sorted({j for k in hit for j in range(max(0, k - 1), min(len(m.lines), k + a.after + 1))})
        out += [m.lines[j][:4000] for j in keep]
        out.append("")
    a.out.write_text("\n".join(out), encoding="utf-8")


def cmd_reads(a: argparse.Namespace) -> None:
    """Every visible problem whose current reads do not carry it (``aireview.firm``: two that hold,
    no „false“ unanswered), with the reads the stores hold for it, stale ones marked. The verdicts
    are this checkout's, the problems the export's: what must be read again before it is published.
    Then the withheld ids (a line „error:“ stops curation.yml) and the visible problems whose cited
    provision has a version to come, or whose citation leaves out a level (``attention``)."""
    first, second = aireview.load(), aireview.load(aireview.second_dir())
    units: dict[str, dict] = {}

    def units_of(slug: str) -> dict | None:
        p = a.export / "acts" / f"{slug}.json"
        if slug not in units:
            units[slug] = {u["slug"]: u for u in load(p)["units"]} if p.exists() else {}
        return units[slug] or None

    out: list[str] = []
    n: Counter[str] = Counter()
    file = aireview.second_dir().parent / "withheld.jsonl"
    hidden = [json.loads(x) for x in file.read_text("utf-8").splitlines() if x.strip()] if file.exists() else []
    ids = {v["id"] for v in hidden}
    there: dict[str, tuple[str, str]] = {}
    visible: list[dict] = []
    for p in sorted((a.export / "acts").glob("*.json")):
        for f in load(p).get("findings") or []:
            if f["id"] in ids:
                there[f["id"]] = (aireview.finding_fingerprint(f, units_of), f["tier"])
            if f["tier"] != "probable" and not f.get("range"):
                continue
            n["visible"] += 1
            visible.append(f)
            fp = aireview.finding_fingerprint(f, units_of)
            lines = [*(first.get(p.stem, {}).get(f["id"], [])), *(second.get(p.stem, {}).get(f["id"], []))]
            now = [v for v in lines if v["fingerprint"] == fp]
            by_read = {v.get("read", 1): v for v in now}
            if aireview.firm(*(by_read[k] for k in sorted(by_read))):
                continue
            n["short"] += 1
            said = ", ".join(f"{v.get('read', 1)}:{v['verdict']}{'' if v in now else ' (stale)'}" for v in lines)
            out.append(f"{f['id']} {fp} {f['tier']}{' range' if f.get('range') else ''} [{said}]"
                       f" export: {(f.get('review') or {}).get('reads', 1 if f.get('review') else 0)}")
    errors, gone = attention.withheld(hidden, there)
    for f in visible:
        units_of(f["tgt"]["act"])
    out += ["", f"withheld: {len(hidden)}, gone from this export (take the line out once it is live): {len(gone)}",
            *gone, *(f"error: {e}" for e in errors)]
    for title, rows in (("a version of the cited provision is to come", attention.coming(visible, units)),
                        ("the citation leaves out a level", attention.skipped(visible, units))):
        out += ["", f"{title}: {len(rows)}", *(" ".join(r) for r in rows)]
    a.out.write_text("\n".join([f"{n['visible']} visible, {n['short']} whose current reads do not carry them", *out]) + "\n",
                     encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    for name in ("facts", "sample", "steps", "issues", "silent", "reads"):
        p = sub.add_parser(name)
        p.add_argument("--export", type=Path, required=True)
        p.add_argument("--out", type=Path, required=True)
        p.add_argument("--acts", default="")
        if name not in ("steps", "silent", "reads"):
            p.add_argument("--data", type=Path, required=True)
        if name in ("facts", "issues"):
            p.add_argument("--index", type=Path, required=True)
        if name == "issues":
            p.add_argument("--facts", type=Path, required=True)
        if name == "facts":
            p.add_argument("--review", type=Path, default=aireview.review_dir())
        if name == "sample":
            p.add_argument("--live", type=int, default=60)
            p.add_argument("--also", default="")
            p.add_argument("--curation", type=Path, default=Path(__file__).resolve().parents[1] / "data" / "curation")
    p = sub.add_parser("look")
    p.add_argument("--mats", required=True, help="idMat numbers and ranges, space-separated")
    p.add_argument("--grep", required=True)
    p.add_argument("--after", type=int, default=6)
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    a = ap.parse_args()
    {"facts": cmd_facts, "sample": cmd_sample, "steps": cmd_steps, "silent": cmd_silent,
     "issues": cmd_issues, "reads": cmd_reads, "look": cmd_look}[a.cmd](a)
    return 0


if __name__ == "__main__":
    sys.exit(main())
