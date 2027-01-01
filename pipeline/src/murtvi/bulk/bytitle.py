# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What the ДВ materials order about an act, found by the words of its title alone.

The recipe of an act comes from the mentions of the law index (:mod:`murtvi.bulk.scan`): a
name, then its history note. A name that reader cannot read is an amendment nobody misses:
„Закона за изпълнение на Регламент на Съвета (ЕО) № 1236/2005 …“ was amended three times and
repealed (ДВ бр. 82/2020, § 3), and the brackets of its title hid all four. This module is the
check on it, and shares nothing with it but the
pages: the titles are known, so each line of each material is
searched for their words, whatever stands around them, and what is ordered there is compared
with what the act got. Nothing here changes an act; it only lists passages for a reader.

* :func:`passages`: the lines of a material that repeal or amend an act of a known title;
* :func:`unanswered`: those of them that gave the act no step.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from murtvi.sources import dv
from murtvi.store import Manifest, RawStore

_WORD_RE = re.compile(r"\w+")
_HEADS = {
    "закон": "закон", "закона": "закон", "законът": "закон",
    "кодекс": "кодекс", "кодекса": "кодекс", "кодексът": "кодекс",
    "конституцията": "конституция", "конституция": "конституция",
    "правилник": "правилник", "правилника": "правилник", "правилникът": "правилник",
    "наредба": "наредба", "наредбата": "наредба",
}  # fmt: skip
#: the endings of an adjective that leads a title („Търговския закон“, „Семейния кодекс“)
_ADJ_RE = re.compile(r"(?:ският|ския|ски|йният|йния|ният|ния|ен|а)$")
_CHANGES_RE = re.compile(
    r"\bсе\s+(?:правят|прави|изменя|изменят|допълва|допълват|създава|създават|отменя|отменят|"
    r"заменя|заменят|заличава|заличават|добавя|добавят|преномерира|преномерират)\b|"
    r"\b(?:отменя|отменят|изменя|допълва)\s+(?:се\b|[Зз]акон|[Кк]одекс|чл\.|§)",
    re.I,
)
_LIST_HEAD_RE = re.compile(
    r"(?:\bсе\s+(?:правят|изменя|изменят|допълва|допълват|отменя|отменят|заменя|заменят|заличава|"
    r"заличават|създава|създават|добавя|добавят)\b|\bотменя(?:т)?(?:\s+се)?\b).*:\s*$",
    re.I,
)
_PROVISION_RE = re.compile(
    r"^\s*(§\s*\d+[а-я]?|Параграф\s+единствен|Член\s+единствен|Чл\.\s*\d+[а-я]?)", re.I
)
_ITEM_RE = re.compile(r"^\s*(?:\(\d+\)\s*)?(?:(?:\d+[а-я]?\.|[а-я]\))\s*)?")
#: the words that say where in an act something changes: „в преходните и заключителните
#: разпоредби на“, „член 5, ал. 2, т. 3, буква „а“ от“
_PLACE_RE = re.compile(
    r"в|във|и|или|на|от|към|до|с|навсякъде|член(?:ове)?|чл|параграф\w*|единствен\w*|алине[яи]|ал|"
    r"точк[аи]|т|букв[аи]|подбукв[аи]|изречени\w+|приложени\w+|глав[аи]|раздел\w*|дял\w*|част\w*|"
    r"наименовани\w+|заглави\w+|преходн\w+|заключителн\w+|допълнителн\w+|разпоредб\w+|текст\w*|"
    r"основн\w+|първ\w+|втор\w+|трет\w+|четвърт\w+|пет\w+|шест\w+|\d+[а-я]*|[а-я]|[ivxіх]+"
)


#: the act is the object of the command: „В Закона за X“, „Навсякъде в Закона …“, „В чл. 3 от
#: преходните разпоредби на Закона …“, „Член 5 от Закона … се отменя“; or it leads the line
def _is_place(text: str) -> bool:
    return all(_PLACE_RE.fullmatch(w.lower()) for w in _WORD_RE.findall(text))


#: the name is a part of another act's: „Правилника за прилагане на Закона …“, „Закона за
#: изменение и допълнение на Закона …“
_RULES_OF_RE = re.compile(r"(?:прилагане(?:то)?|приложение)\s+на\s+$", re.I)
_AMENDING_LAW_RE = re.compile(
    r"\b(?:закон\w*|кодекс\w*|правилник\w*)\s+(?:за\s+)?(?:изменение|допълнение|изменения)"
    r"(?:\s+и\s+допълнени[ея])?\s+(?:на|в)\s+$",
    re.I,
)
#: „В Закона за X (…) в § 16 от преходните разпоредби на Закона за изменение на Закона за X“:
#: the rules of the amending law, no unit of X
_ITS_AMENDING_LAW_RE = re.compile(
    r"^\s*,?\s*(?:в|във)\s[^„“:]{0,160}?\s(?:на|от)\s+Закона\s+за\s+(?:изменение|допълнение)", re.I
)
_NOTE_RE = re.compile(r"\s*\(\s*(?:обн|ДВ|изв|загл|попр)[^()]*(?:\([^()]*\)[^()]*)*\)", re.I)
_ISSUES_RE = re.compile(r"бр\.\s*((?:\d+\s*(?:,|и)\s*)*\d+)\s+от\s+(?:\d{1,2}\.\d{1,2}\.)?(\d{4})")
#: said of the whole act, before its name or after it
_REPEALS_BEFORE_RE = re.compile(r"(?:\bотменя(?:т)?(?:\s+се)?|\bсе\s+отменя(?:т)?)\s*:?\s*$", re.I)
_REPEALS_AFTER_RE = re.compile(r"^\s*(?:,\s*[^„“]{0,80},?\s*)?се\s+отменя(?:т)?\b", re.I)
_REPEAL_LIST_RE = re.compile(r"(?:\bсе\s+отменят?|\bотменя(?:т)?(?:\s+се)?)\s*:\s*$", re.I)
#: „Отменят се: 1. Законът за X (…); 2. Законът за Y (…).“ on one line
_IN_REPEAL_LIST_RE = re.compile(
    r"(?:\bсе\s+отменят?|\bотменя(?:т)?(?:\s+се)?)\s*:.*(?:^|[\s;:])\d+[а-я]?\.\s*$", re.I
)


#: the kinds of a passage that orders something of the act itself
_ORDERS = ("repeal", "amend")


def words(title: str) -> tuple[str, ...]:
    """The words of a title, the same in every case form of its head."""
    out: list[str] = []
    done = False
    for w in (x.lower() for x in _WORD_RE.findall(title)):
        if not done and w in _HEADS:
            out.append(_HEADS[w])
            done = True
        else:
            out.append(w if done else _ADJ_RE.sub("", w))
    return tuple(out)


@dataclass(frozen=True)
class Passage:
    """A line of a material that repeals or amends the act of ``title``."""

    title: tuple[str, ...]
    #: ``repeal``: the whole act; ``amend``: the act or a part of it; ``law``: an amending law
    #: of it („В § 5 от Закона за изменение на Закона за X“), its own rules; ``name``: named,
    #: nothing ordered
    kind: str
    #: „§ 32“: the provision of the material, „“ before the first
    unit: str
    line: int
    text: str
    #: the issues of the history note printed after the name
    issues: tuple[tuple[int, int], ...] = ()


class Titles:
    """The known titles, found in a line by their words; the longest that fits is the one."""

    def __init__(self, titles: Iterable[str]) -> None:
        self.by: dict[tuple[str, ...], list[tuple[str, ...]]] = defaultdict(list)
        for t in {words(x) for x in titles}:
            if len(t) > 1 or t == ("конституция",):
                self.by[t[:2]].append(t)
        for v in self.by.values():
            v.sort(key=len, reverse=True)

    def find(self, line: str) -> list[tuple[int, int, tuple[str, ...]]]:
        """(start, end, title) of each title in ``line``, left to right, none within another."""
        toks = [(m.start(), m.end(), m[0].lower()) for m in _WORD_RE.finditer(line)]
        low = [w for _, _, w in toks]
        out: list[tuple[int, int, tuple[str, ...]]] = []
        i = 0
        while i < len(toks):
            # an adjective, two at most, may lead the title: „Гражданския процесуален кодекс“
            head = next((k for k in range(i, min(i + 4, len(low))) if low[k] in _HEADS), None)
            hit = None
            if head is not None and line[toks[i][0]].isupper():
                got = [
                    _HEADS[w] if k == head else (w if k > head else _ADJ_RE.sub("", w))
                    for k, w in enumerate(low[i : i + 90], i)
                ]
                for t in [*self.by.get(tuple(got[:2]), []), *self.by.get(tuple(got[:1]), [])]:
                    if tuple(got[: len(t)]) == t:
                        hit = t
                        break
            if hit is None:
                i += 1
                continue
            out.append((toks[i][0], toks[i + len(hit) - 1][1], hit))
            i += len(hit)
        return out


def _mask(line: str) -> str:
    """``line`` with what stands in quotes blanked, the length kept."""
    out, depth = [], 0
    for ch in line:
        if ch == "„":
            depth += 1
            out.append("„" if depth == 1 else " ")
        elif ch == "“":
            out.append("“" if depth == 1 else " ")
            depth = max(0, depth - 1)
        else:
            out.append(" " if depth else ch)
    return "".join(out)


def passages(lines: list[str], titles: Titles) -> list[Passage]:
    """Every line that repeals or amends an act of a known title, or only names it with its
    history note. New text in quotes is not the material's own: a line that opens a quote it
    does not close starts one, and it ends with the quote."""
    out: list[Passage] = []
    unit = ""
    head = ""  # the line of the provision that opens a list: „§ 9. Отменят се:“
    quoted = False
    last: tuple[str, int] | None = None
    for i, ln in enumerate(_joined(lines)):
        # the quote is over at the next provision of the material, whatever its marks say: one
        # never closed („… отпуск“ with no end) would hide the rest of the material
        n = _number(ln)
        if quoted and not (n and last and n[0] == last[0] and n[1] == last[1] + 1):
            quoted = ln.count("“") <= ln.count("„")
            continue
        if m := _PROVISION_RE.match(ln):
            unit, head = " ".join(m[1].split()), ""
            last = n or last
        masked = _mask(ln)
        quoted = ln.count("„") > ln.count("“") and bool(
            re.search(r"[:„]\s*(?:„?(?:Чл\.|§|\(\d|\d+\.|[А-Я]))", ln)
        )
        found = titles.find(ln)
        for start, end, title in found:
            if masked[start:end].strip() == "" and _quotes_whole(ln, start):
                continue
            pre = masked[:start]
            note = _NOTE_RE.match(ln, end)
            tail = masked[note.end() if note else end :]
            issues = tuple(
                (int(n), int(x[2])) for x in _ISSUES_RE.finditer(note[0]) for n in
                re.split(r"\s*(?:,|и)\s*", x[1])
            ) if note else ()  # fmt: skip
            body = _ITEM_RE.sub("", _PROVISION_RE.sub("", pre, count=1).lstrip(" .")).strip()
            if _RULES_OF_RE.search(pre):
                continue
            law = bool(_AMENDING_LAW_RE.search(pre))
            whole = body == "" or bool(_REPEALS_BEFORE_RE.search(pre))
            if not law and (
                (whole and _REPEALS_AFTER_RE.match(tail))
                or _REPEALS_BEFORE_RE.search(pre)
                or (body == "" and _REPEAL_LIST_RE.search(head))
                or _IN_REPEAL_LIST_RE.search(pre)
            ):
                kind = "repeal"
            elif _is_place(_unquoted(body)) and (
                _CHANGES_RE.search(tail)
                or head
                or (tail.rstrip().endswith(":") and re.match(r"(?:В|Във|Навсякъде)\s", body))
            ):
                own_rules = _ITS_AMENDING_LAW_RE.match(tail)
                kind = "law" if law or own_rules else "amend"
            else:
                kind = "law-name" if law else "name"
            out.append(Passage(title, kind, unit, i, ln, issues))
        if _LIST_HEAD_RE.search(masked) and not (found and found[0][0] < 60):
            head = masked
    return out


def _number(line: str) -> tuple[str, int] | None:
    """(„§“, 12) of „§ 12. …“, („чл“, 5) of „Чл. 5. …“."""
    m = re.match(r"^\s*(§|Чл\.)\s*(\d+)[а-я]?\.", line)
    return (m[1].lower().rstrip("."), int(m[2])) if m else None


def _unquoted(text: str) -> str:
    """„В чл. 5, буква „   “ от“ → „В чл. 5, буква от“."""
    return re.sub(r"„\s*“", " ", text)


def _quotes_whole(line: str, start: int) -> bool:
    """Is the name at ``start`` within a quote, and not a title with a quote of its own?"""
    before = line[:start]
    return before.count("„") > before.count("“")


def _joined(lines: list[str]) -> list[str]:
    """The lines, a history note or the rest of a name on a line of its own put to the line
    before it."""
    out: list[str] = []
    for ln in lines:
        s = ln.strip()
        if out and s and (
            re.match(r"^\((?:обн|ДВ)", s)
            or (re.match(r"^[а-я(]", s) and not re.match(r"^[а-я]{1,2}\)", s)
                and not re.search(r"[.;:]\s*$", out[-1]))
        ):  # fmt: skip
            out[-1] = out[-1].rstrip() + " " + s
        else:
            out.append(ln)
    return out


@dataclass(frozen=True)
class Own:
    """An act as this check knows it."""

    slug: str
    #: its titles, today's and the former
    titles: tuple[str, ...]
    #: its promulgation: issue number, year
    promulgated: tuple[int, int] | None
    #: the last issue its base holds (a seed's ``through``), else its promulgation: number, year
    since: tuple[int, int]


def unanswered(
    own: Own,
    found: Iterable[tuple[dict[str, Any], list[Passage]]],
    steps: Iterable[dict[str, Any]],
    others: Iterable[tuple[tuple[str, ...], tuple[int, int]]] = (),
) -> list[dict[str, Any]]:
    """The passages that repeal the act, and those that amend it and gave it no step.

    ``found``: each material (``id_mat``, ``number``, ``year``) with its :func:`passages`;
    ``steps``: the act's consolidation log; ``others``: the promulgations of other acts of a
    title it bears (the law it replaced), whose passages are not its own."""
    names = {words(t) for t in own.titles}
    not_mine = {b for t, b in others if t in names and b != own.promulgated}
    by_mat: dict[int, set[str]] = defaultdict(set)
    by_issue: dict[tuple[int, int], set[str]] = defaultdict(set)
    for s in steps:
        if m := re.search(r"idMat=(\d+)", s.get("url") or ""):
            by_mat[int(m[1])].add(s["instruction"])
        elif m := re.match(r"бр\. (\d+)/(\d{4})", s["dv"]):
            by_issue[int(m[1]), int(m[2])].add(s["instruction"])
    out: list[dict[str, Any]] = []
    for r, ps in found:
        if r.get("kind") == "ks":
            continue  # what a ruling voids is read from its operative part (recipes.voids)
        issue = (int(r["number"] or 0), int(r["year"] or 0))
        if (issue[1], issue[0]) <= (own.since[1], own.since[0]):
            continue
        for p in ps:
            if p.title not in names or p.kind not in _ORDERS:
                continue
            if p.issues and p.issues[0] in not_mine:
                continue
            got = by_mat.get(int(r["id_mat"]), set()) | by_issue.get(issue, set())
            if p.kind == "amend" and any(_same_unit(p.unit, i) for i in got):
                continue
            out.append(
                {"dv": f"{issue[0]}/{issue[1]}", "idMat": r["id_mat"], "unit": p.unit,
                 "kind": p.kind, "text": _short(p.text)}
            )  # fmt: skip
    return out


def _same_unit(unit: str, instruction: str) -> bool:
    """The parser calls the only paragraph of a law („Параграф единствен“) „§ 1“."""
    unit, instruction = (re.sub(r"(?i)единствен", "1", x) for x in (unit, instruction))
    n = re.search(r"\d+[а-я]?", unit)
    m = re.search(r"\d+[а-я]?", instruction)
    return bool(n and m and n[0] == m[0])


def _short(text: str) -> str:
    text = _NOTE_RE.sub(" (…)", text)
    return text if len(text) <= 400 else text[:400] + " …"


def read_store(
    data: Path, titles: Titles, known: dict[int, dict[str, Any]], jobs: int = 4
) -> tuple[list[tuple[dict[str, Any], list[Passage]]], list[int]]:
    """The :func:`passages` of every ДВ material page in the raw store ``data/raw``, and the
    materials of the law index (``known``, by idMat) the store does not hold: what is not read
    is said, never passed over."""
    want: dict[int, tuple[str, str | None]] = {}
    store = RawStore(data / "raw")
    for e in Manifest(data / "manifests" / "dv.jsonl").entries():
        m = re.search(r"[?&]idMat=(\d+)", e.url)
        if m and int(m[1]) not in want and store.has(e.sha256):
            want[int(m[1])] = (e.sha256, e.content_type)
    out: list[tuple[dict[str, Any], list[Passage]]] = []
    with ProcessPoolExecutor(jobs, initializer=_start, initargs=(data, titles)) as pool:
        for i, issue, ps in pool.map(_read_one, want.items(), chunksize=20):
            r = known.get(i) or {"id_mat": i, "number": issue[0], "year": issue[1], "kind": "other"}
            out.append((r, ps))
    return out, sorted(set(known) - set(want))


_job: tuple[RawStore, Titles] | None = None


def _start(data: Path, titles: Titles) -> None:
    global _job  # noqa: PLW0603 — one per worker process
    _job = (RawStore(data / "raw"), titles)


def _read_one(
    item: tuple[int, tuple[str, str | None]],
) -> tuple[int, tuple[int, int], list[Passage]]:
    assert _job is not None
    id_mat, (sha, ctype) = item
    mat = dv.parse_material(dv.decode_html(_job[0].get(sha), ctype))
    issue = (mat.issue_number or 0, int((mat.issue_date or "0")[:4]))
    return id_mat, issue, [p for p in passages(mat.lines, _job[1]) if p.kind in _ORDERS]
