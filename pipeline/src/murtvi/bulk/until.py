# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What ДВ applies only until a day: „§ 11. Параграфи 1 и 2 се прилагат до 31 декември 2022 г.
включително“ (ДВ бр. 107/2020). No later law strikes such a provision, so nothing in the steps
of an act tells that it is over; today's text went on showing it.

:func:`clauses` reads them from a law's lines, :func:`moved` the later laws that give another day
(„в § 11 … думите „31 декември 2021 г.“ се заменят с „31 декември 2022 г.““), and
:func:`standing` says which of them are over while the act still shows what they limit. What is
found is an open point for a reader (scripts/curation-audit.py): the provision ends
(``ends`` in data/bulk/text-readings.yaml), or the record of the act says why it does not.

Only a day is read. „До влизането в сила на наредбата“, „до отмяна на извънредното положение“
name an event, and ДВ's words do not say when it came."""

from __future__ import annotations

import re
from collections.abc import Iterable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from murtvi.legal.paths import path_slug
from murtvi.parse.amending import _citations, _expand, mask_quotes
from murtvi.sources import dv
from murtvi.store import Manifest, RawStore

_MONTHS = (
    "януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември",
    "октомври", "ноември", "декември",
)  # fmt: skip
_DAY = r"(?P<d>\d{1,2})\s*(?P<mon>" + "|".join(_MONTHS) + r")\s+(?P<y>\d{4})"
_SECTION_RE = re.compile(r"^\s*„?(?:§\s*(\d+[а-я]?)|Параграф\s+(единствен))\b")
#: The provisions, and nothing but them, before „се прилага до“: „Разпоредбите на чл. 6, ал. 3,
#: т. 1 и чл. 12б, ал. 1, т. 2“, „Параграф 14 и § 62, т. 1, букви „б“ и „в“ влизат в сила от 1
#: декември 2020 г. и“. A right, a rate or a list „се прилага до“ is a rule of its own, with the
#: day in its words.
_CLAUSE_RE = re.compile(
    r"^(?>(?:„?§\s*\d+[а-я]?\.\s*)?)(?>(?:„?\(\d+\)\s*)?)(?>(?:\d+[а-я]?\.\s*)?)"
    r"(?P<what>(?:Разпоредбата|Разпоредбите|Параграф|Параграфи|Член|Членове|Чл\.|§)\s"
    r"[^;:]{1,400}?)"
    r"(?:,?\s*(?:които\s+|който\s+|която\s+)?влизат?\s+в\s+сила\s+от\s+[^;:]{3,80}?\s+и)?"
    r"(?<!\sне)\s+(?:се\s+прилагат?|са\s+в\s+сила|е\s+в\s+сила|действат?)\s+(?:само\s+)?до\s+"
    + _DAY,
    re.I,
)
_ISSUE_RE = re.compile(r"бр\.\s*(\d+)\s+от\s+(\d{4})\s*г")
_NEW_DAY_RE = re.compile(r"„[^“]*?\d{4}[^“]*“\s+се\s+замен\w+\s+(?:със|с)\s+„[^“\d]*" + _DAY, re.I)
#: „… в § 9 думите „…““; „В Закона за … (ДВ, бр. 105 от 2020 г.) § 70 от преходните …“
_IN_SECTION_RE = re.compile(r"(?:\bв|\))\s+§\s*(\d+[а-я]?)\b", re.I)


@dataclass(frozen=True)
class Until:
    """``unit``: the § that says so; ``sections``: §§ of the law it stands in, as the steps name
    them („§ 62, т. 1, б. „б““); ``targets``: provisions of an act, by slug."""

    unit: str
    day: str
    text: str
    sections: tuple[str, ...] = ()
    targets: tuple[str, ...] = ()
    #: the clause is words a law puts into another one („§ 70 … се изменя така: „§ 70. …““)
    quoted: bool = False


def _iso(m: re.Match[str]) -> str:
    return f"{m['y']}-{_MONTHS.index(m['mon'].lower()) + 1:02d}-{int(m['d']):02d}"


def clauses(lines: Iterable[str]) -> list[Until]:
    out: list[Until] = []
    unit = ""
    for raw in lines:
        line = " ".join(raw.split())
        # „„§ 70. …“ is another law's §: the instruction that puts it there is this one's
        if (m := _SECTION_RE.match(line)) and line[0] != "„":
            unit = f"§ {m[1]}" if m[1] else "§ 1"
        c = _CLAUSE_RE.match(line)
        if c is None:
            continue
        what = re.sub(r"\bПараграфи?\b", "§", c["what"])
        paths = _expand(_citations(what))
        secs: list[str] = []
        units: list[str] = []
        for p in paths:
            (secs if p[0].t == "sec" else units).append(path_slug(p))
        if paths:
            out.append(Until(unit, _iso(c), line, tuple(secs), tuple(units), line[0] == "„"))
    return out


def moved(lines: Iterable[str]) -> list[tuple[tuple[int, int], str, str]]:
    """The days a law gives a clause of another: the other's issue (the first its title is given
    with), the § and the new day; no day where the § is written anew („§ 70 … се изменя така:
    „§ 70. …““): the new words are a clause of their own."""
    out = []
    issue: tuple[int, int] | None = None
    sec: str | None = None
    for raw in lines:
        line = " ".join(raw.split())
        quoted = line.startswith("„")
        if _SECTION_RE.match(line) and not quoted:
            issue, sec = None, None
        if not quoted and (m := _ISSUE_RE.search(line)):
            issue = (int(m[1]), int(m[2]))
        if not quoted and (m := _IN_SECTION_RE.search(mask_quotes(line))):
            sec = f"§ {m[1]}"
        if issue is None or sec is None:
            continue
        if m := _NEW_DAY_RE.search(line):
            out.append((issue, sec, _iso(m)))
        elif quoted and _CLAUSE_RE.match(line) and line.startswith(f"„{sec}."):
            out.append((issue, sec, ""))
    return out


_ACT_NAMED_RE = re.compile(
    r"\bот\s+((?:Закона|Кодекса|Правилника|Наредбата)\s+за\s+[^()]+|[А-Я][\w-]*\s*кодекс\w*)", re.I
)


def _words(t: str) -> list[str]:
    return [w[:5] for w in re.findall(r"\w+", t.lower())]


def _names(title: str, clause: str) -> bool | None:
    """Whether the clause names the act by its title („… чл. 26а от Закона за мерките …“); None
    where it names none."""
    m = _ACT_NAMED_RE.search(_CLAUSE_RE.match(clause)["what"])  # type: ignore[index]
    if m is None:
        return None
    a, b = _words(title), _words(m[1])
    k = min(len(a), len(b), 6)
    return a[:k] == b[:k]


def _amends(law: str, title: str) -> bool:
    """„Закон за изменение и допълнение на Закона за X“ and „Закон за X“."""
    m = re.search(r"(?:изменение|допълнение)\s+на\s+(.*)", law, re.I | re.S)
    want = _words(title)
    return m is not None and _words(m[1])[: len(want)] == want


def _at(unit: dict[str, Any], day: str) -> dict[str, Any] | None:
    return next((v for v in unit["versions"] if v["span"]["from"] <= day
                 and (v["span"].get("to") is None or day < v["span"]["to"])), None)  # fmt: skip


def _below(slug: str, top: str) -> bool:
    return slug == top or slug.startswith(top + "/")


def _section(unit: str) -> str:
    """„§ 62, т. 1, б. „б““ of a step's log as the slug :func:`clauses` gives."""
    paths = _expand(_citations(unit.replace("б. ", "буква ")))
    return path_slug(paths[0]) if paths else ""


def standing(
    act: dict[str, Any],
    steps: list[dict[str, Any]],
    read: dict[int, Read],
    days: dict[tuple[tuple[int, int], str], str],
    as_of: str,
) -> list[dict[str, Any]]:
    """The clauses of a day that is over on ``as_of`` while the act shows what they limit, as it
    was written before the day. ``read``: the laws that amend the act, by idMat; ``days``:
    :func:`last_days` of them and of every other law read."""
    units = {u["slug"]: u for u in act["units"]}
    title = act["summary"]["title"]
    out: list[dict[str, Any]] = []

    def shown(top: str, day: str) -> list[str]:
        got = []
        for s, u in units.items():
            v = _at(u, as_of) if _below(s, top) else None
            if v and v["status"] == "live" and v.get("text") and v["span"]["from"] <= day:
                got.append(s)
        return got

    def put(key: str, c: Until, day: str, found: list[str]) -> None:
        if found and not any(x["key"] == key for x in out):
            out.append({"key": key, "day": day, "units": sorted(set(found)), "text": c.text[:200]})

    by_mat: dict[int, list[dict[str, Any]]] = {}
    for s in steps:
        if s["ok"] and (m := re.search(r"idMat=(\d+)", s.get("url") or "")):
            by_mat.setdefault(int(m[1]), []).append(s)
    for id_mat, mine in by_mat.items():
        law = read.get(id_mat)
        if law is None or not law.clauses:
            continue
        own = _amends(law.title, title)
        n, y = (int(x) for x in mine[0]["dv"].removeprefix("бр. ").split("/"))
        for c in law.clauses:
            day = days.get(((n, y), c.unit), c.day)
            if not day or day > as_of:
                continue
            found: list[str] = []
            for sec in c.sections if not c.quoted else ():
                for s in mine:
                    if not _below(_section(s["op"].get("unit") or s["instruction"]), sec):
                        continue
                    new = (s["op"].get("new") or "").strip(" ,.;:")
                    for t in s["touched"]:
                        v = _at(units[t], as_of) if t in units else None
                        if v is None or v["cause"]["type"] == "lapsed":
                            continue
                        same = v["span"]["from"] <= day
                        words = len(new) > 8 and new in " ".join((v.get("text") or "").split())
                        stands = v["status"] == "live" or s["op"]["kind"] == "repeal"
                        if (same and stands) or words:
                            found.append(t)
            named = _names(title, c.text)
            # words put into the act's own §§ are read where the act shows them, below
            if named or (named is None and own and not c.quoted):
                found += [x for t in c.targets for x in shown(t, day)]
            put(f"{n}/{y} {c.unit}", c, day, found)
    # the act's own §§, as it shows them: „§ 6. (1) Член 15 се прилага до 1 януари 2007 г.“
    for s, u in units.items():
        v = _at(u, as_of)
        if v is None or v["status"] != "live" or not v.get("text") or "/par-" not in f"/{s}":
            continue
        for c in clauses([v["text"]]):
            if c.day <= as_of and _names(title, c.text) is not False:
                put(s, c, c.day, [x for t in c.targets for x in shown(t, c.day)])
    return out


@dataclass(frozen=True)
class Read:
    """What one material says: its title, its issue (year, number) and the two readings."""

    title: str
    issue: tuple[int, int]
    clauses: list[Until]
    moved: list[tuple[tuple[int, int], str, str]]


def last_days(read: Iterable[Read]) -> dict[tuple[tuple[int, int], str], str]:
    """The day each clause has by the latest law that moves it."""
    rows = sorted((r.issue, x) for r in read for x in r.moved)
    return {(issue, sec): day for _, (issue, sec, day) in rows}


def _read_one(item: tuple[int, str, str | None, Path]) -> tuple[int, Read]:
    id_mat, sha, ctype, data = item
    mat = dv.parse_material(dv.decode_html(RawStore(data / "raw").get(sha), ctype))
    issue = (int((mat.issue_date or "0")[:4]), mat.issue_number or 0)
    return id_mat, Read(mat.title or "", issue, clauses(mat.lines), moved(mat.lines))


def read_store(data: Path, ids: set[int], jobs: int = 4) -> dict[int, Read]:
    """The materials named, those of them the raw store ``data/raw`` holds."""
    want: dict[int, tuple[int, str, str | None, Path]] = {}
    store = RawStore(data / "raw")
    for e in Manifest(data / "manifests" / "dv.jsonl").entries():
        m = re.search(r"[?&]idMat=(\d+)", e.url)
        if m and int(m[1]) in ids and int(m[1]) not in want and store.has(e.sha256):
            want[int(m[1])] = (int(m[1]), e.sha256, e.content_type, data)
    with ProcessPoolExecutor(jobs) as pool:
        return dict(pool.map(_read_one, want.values(), chunksize=20))
