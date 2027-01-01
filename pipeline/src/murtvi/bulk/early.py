# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What the ДВ issues of 1989 – 2002 say amends each act we publish.

An act nothing has amended since 2002 has no history note that would count its issues, so an
amending law missing from its recipe was silent: ЗАВОИ lacked ДВ бр. 9/2000, § 13, and бр.
34/2000 (30.12.2026). This reads the texts of every issue of those years (:mod:`murtvi.bulk.sweep`
keeps them) and lists, per act, each issue with a provision that changes it: an amending law by
its title, a § or an article of another law („В чл. 5, ал. 1 от Закона за …“, „Отменят се: … чл.
9 от Закона за …“), a ruling of the Конституционен съд that voids a provision, a „Поправка“. The
list is committed (``data/bulk/pre2003-named.json``); ``scripts/curation-audit.py facts`` holds
it against the recipe, and an issue no material of the recipe comes from stays open in the
„issues“ item until it is added or settled with its reason.

Only a provision's own words count: a name inside „…“ is new or old text of another act.
"""

from __future__ import annotations

import gzip
import json
import re
from bisect import bisect_right
from collections.abc import Iterable
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

from murtvi.parse.normalize import normalize_inline

#: a law's title and its УКАЗ stand in the first letters of it
TITLE_WITHIN = 1500
#: how far before a name its „Отменят се: …“ is looked for
REACH = 6000
#: the last year ДВ is published as PDF only
LAST_YEAR = 2002

_ORDER_RE = re.compile(r"Да\s+се\s+обнародва")
_LAW_START_RE = re.compile(r"Да\s+се\s+обнародва|(?<![а-яА-Я-])(?:ЗАКОН|КОДЕКС)(?=\s+за\s)")
_CHAIR_RE = re.compile(
    r"(?:Председател|ПРЕДСЕДАТЕЛ|(?:[Зз]ам\.|[Зз]аместник|За)\s*[-–—]?\s*председател)\s+[нк]а\s+(?:Великото\s+)?[Нн]ародно(?:то)?\s+събрание"
)
_DECREE_START_RE = re.compile(r"(?<![а-яА-Я-])ПОСТАНОВЛЕНИЕ\s+\S{0,3}\s*\d+\s+(?:ОТ|от)\s")
_DECREE_END_RE = re.compile(
    r"[Мм]инистър[-–\s]*председател\s*:|Председател\s+на\s+Министерския\s+съвет\s*:"
)
_RULING_RE = re.compile(
    r"Р\s?Е\s?Ш\s?Е\s?Н\s?И\s?Е\s*\S{0,3}\s*(\d+)\s*(?:от|ОТ)\s[^:]{0,60}?по\s+конституционно\s+дело"
)
_OPERATIVE_RE = re.compile(r"Р\s?Е\s?Ш\s?И\s*:")
_CORRECTION_RE = re.compile(r"Поправк[аи]\s*[.:]\s")
#: what stands between „Поправка.“ and the corrected act („В § 1 от Постановление № 250 … на“)
_CORRECTED_RE = re.compile(
    r"^(?!.*\b(?:обявлени|заповед|наредба|тарифа|решение|по\s+чл|прилагане)).*\b(?:В|в|на|от)\s+$",
    re.DOTALL | re.IGNORECASE,
)
_UNIT_RE = re.compile(
    r"(?<![\w(„])(?<!\bна\s)(?<!\bот\s)(?<!\bи\s)(?<!\bпо\s)(?<!\bв\s)"
    r"(?:§\s*(?P<s>\d+)[а-я]?\s*\.|Чл\.\s*(?P<a>\d+)[а-я]?\s*\.|Параграф\s+единствен\s*\.)\s"
    # a scan's „§ 40. В …“ read as „6 40. В …“, „840. В …“
    r"|(?<=[.“”:;]\s)[68&]\s?(?P<o>\d{1,3})\s?\.\s(?=[А-Я])"
)
_NOTE_RE = re.compile(r"^\s*,?\s*\((?:[^()]|\([^()]*\)){0,1500}\)?")
_VERB_RE = re.compile(
    r"\bсе\s+(?:правят|прави|изменя|отменя|създава|заменя|допълва|заличава|добавя|прибавя|чете|четат)"
    r"|\bда\s+се\s+чет|\b(?:думите|думата|изразът|текстът|цифрата|числото|накрая)\b|\bстава\b"
)
_TITLE_LEAD_RE = re.compile(
    r"[Зз]а\s+(?:изменение|допълнение|изменение\s+и\s+допълнение|частично\s+изменение|"
    r"тълкуване|поправка)\s+(?:на|в)\s*(?:чл\.\s*\d+[^„“]{0,40}?от\s+)?$",
    re.IGNORECASE,
)
_PART = (
    r"(?:чл|член|ал|алинея|т|точка|буква|§+|параграф|глава|раздел|дял|част|приложени|преходн|"
    r"заключител|допълнител|кра[яй]|начало|наименовани|заглави|текста|изречение|таблица)"
)
#: „В чл. 5, ал. 1 от Закона за …“, „В Закона за …“, „1. В § 6 от … на Закона за …“
_IN_RE = re.compile(
    rf"(?:^|[.:;)]\s*|\b\d+\.\s*|\b[а-я]\)\s*)[Вв]ъ?в?\s*(?:{_PART}\w*[^:;]{{0,330}})?$"
)
#: „Член 49, ал. 2 от Закона за … се изменя така“
_OF_RE = re.compile(
    rf"(?:^|[.:;)]\s*)(?:{_PART})\w*[\s.][^:;]{{0,330}}\b(?:от|на)\s*$", re.IGNORECASE
)
#: a verb before the list of what it changes („Отменят се: 1. … чл. 9 от …“, „думата „глоба“ се
#: заменя с „…“ в: … 5. в чл. 8, ал. 2 от Закона за …“)
_LIST_RE = re.compile(
    r"(?:отменят?\s+се|се\s+отменят?|закон(?:ът)?\s+отменя)\b"
    r"|\bсе\s+(?:заменят?|изменят?|заличават?|правят|добавя)\b[^;]{0,300}?:\s*(?=1\s*\.|а\))",
    re.IGNORECASE,
)
_ITEM_RE = re.compile(
    rf"(?:^|[:;,.)]|\bи|\bсе)\s*(?:в\s+)?{_PART}\w*[\s.][^:;]{{0,250}}\b(?:от|на)\s*$"
    r"|(?:^|[;:.)]\s*)\d+\s*\.\s*(?:в\s+)?$",
    re.IGNORECASE,
)
#: outside a law or a decree only „В чл. 9 от Закона за … (обн., ДВ, …) …“ is an amendment
_NOTED_RE = re.compile(r"\s*\(\s*(?:обн|ДВ|попр)", re.IGNORECASE)
#: what may follow a title that is whole: not „… и ползването на земеделските земи“
_WHOLE_RE = re.compile(
    r"^\s*(?:$|[(,;:.„“]|(?:се|думите|думата|след|накрая|в|чл|ал|т|приет\w*|който|обн|навсякъде|текстът|числото|алине\w+|изречение|точк[аи]|параграф|буква|се\s+изменя)\b"
    r"|и\s+(?:в\s+|на\s+|от\s+)?(?:Закон|Кодекс|чл|§))"
)
_ABBREVIATED_RE = re.compile(r"\s*\((?:[А-Я]+\s)?([А-Я]{3,})[,)\s]")
_VOIDS_RE = re.compile(
    r"(?:Обявява|Установява)[^.]{0,40}(?:противоконституц|чл|§|разпоред|параграф)", re.I
)


@dataclass(frozen=True)
class Named:
    """An issue that changes an act: where it says so and in which material."""

    act: str
    number: int
    year: int
    #: „title“, „§ 45“, „чл. 2“, „Решение № 8“, „Поправка“
    where: str
    material: str


def joined(text: str) -> str:
    """An issue's lines as one line, words broken at a line's end put together."""
    out: list[str] = []
    for x in text.replace("\f", "\n").split("\n"):
        s = x.strip()
        if not s:
            continue
        if out and out[-1].endswith("-") and re.match(r"[а-я]", s):
            out[-1] = out[-1][:-1] + s
        else:
            out.append(s)
    return normalize_inline(" ".join(out))


def name_pattern(names: Iterable[str]) -> re.Pattern[str]:
    """The names of an act in any case form, spacing or hyphenation."""
    alts = set()
    for n in names:
        words = re.findall(r"[^\W_]+", re.sub(r"\(.*?\)", "", n))
        if not words or len("".join(words)) < 9:
            continue
        parts = []
        for i, w in enumerate(words):
            lw = w.lower()
            if i == 0 and lw.startswith(("закон", "кодекс", "правилник")):
                stem = next(x for x in ("закон", "кодекс", "правилник") if lw.startswith(x))
                parts.append(stem + r"(?:а|ът|ъ)?")
            elif len(lw) >= 6:
                parts.append(re.escape(lw[:-2]) + r"[а-я]{1,5}")
            else:
                parts.append(re.escape(lw))
        alts.add(r"[\s\-–„“\",.]*".join(parts))
    if not alts:
        return re.compile(r"(?!)")
    return re.compile(
        r"(?<![а-я])(?:" + "|".join(sorted(alts, key=len, reverse=True)) + r")(?![а-я])",
        re.IGNORECASE,
    )


@dataclass(frozen=True)
class ActName:
    """How an act is found: the stems a text must hold at all, and the pattern of its names."""

    stems: tuple[tuple[str, ...], ...]
    rx: re.Pattern[str]

    def in_(self, letters: str) -> bool:
        """A quick look: some name has all its long words in the text's letters."""
        return any(all(s in letters for s in name) for name in self.stems)


def act_name(names: Iterable[str]) -> ActName:
    names = [re.sub(r"\(.*?\)", "", n) for n in names]
    stems = {tuple(sorted({w[:-2] for w in re.findall(r"[а-я]+", n.lower()) if len(w) >= 6}))
             for n in names}  # fmt: skip
    return ActName(tuple(sorted(stems)), name_pattern(names))


def _letters(text: str) -> str:
    return re.sub(r"[^а-я]", "", text.lower())


def _quoted(text: str) -> bool:
    """Whether the end of ``text`` stands inside „…“."""
    return text.rfind("„") > text.rfind("“")


def _spans(t: str, start: re.Pattern[str], end: re.Pattern[str]) -> list[tuple[int, int]]:
    # a law ends at its chair's line, or where the next УКАЗ promulgates another one
    ends = sorted([m.end() for m in end.finditer(t)] + [m.start() for m in _ORDER_RE.finditer(t)])
    out: list[tuple[int, int]] = []
    for m in start.finditer(t):
        e = next((x for x in ends if x > m.start()), len(t))
        if out and m.start() < out[-1][1]:
            continue
        out.append((m.start(), e))
    return out


def _title_of(block: str) -> str:
    m = re.search(
        r"(?:Законът|Кодексът|ЗАКОН|КОДЕКС)\s+(за\s.{5,300}?)(?:,?\s+приет|\s*\(|\s§|\sЧл\.|\sГлава)",
        block,
    )
    if m:
        return "Закон " + m[1].strip()
    m = re.match(r"ПОСТАНОВЛЕНИЕ\s+\S{0,3}\s*(\d+)", block)
    return f"ПМС № {m[1]}" if m else ""


def _named(text: str, acts: Iterable[tuple[str, re.Pattern[str]]]) -> list[tuple[str, int, int]]:
    """The places of ``text`` that name each act, not those inside a longer title of another
    („Закон за възстановяване собствеността върху … и Закона за собствеността“ is not the ЗС)."""
    got = [(k, m.start(), m.end()) for k, rx in acts for m in rx.finditer(text)]
    return [(k, a, b) for k, a, b in got
            if not any(x <= a and b <= y and y - x > b - a for _, x, y in got)]  # fmt: skip


def changed_at(unit: str, start: int, end: int) -> bool:
    """Whether a § or an article changes the act it names at ``start`` – ``end``."""
    before, after = unit[max(0, start - REACH) : start], unit[end : end + REACH]
    if _quoted(before) or not _WHOLE_RE.match(after):
        return False
    rest = _NOTE_RE.sub("", after, count=1)
    near = before[-400:]
    if (_IN_RE.search(near) or _OF_RE.search(near)) and _VERB_RE.search(rest[:260]):
        return True
    lead = _LIST_RE.search(before)
    return bool(lead and _ITEM_RE.search(before[max(lead.end(), len(before) - 400) :]))


def read_issue(text: str, number: int, year: int, acts: dict[str, ActName]) -> list[Named]:
    """Every act of ``acts`` (slug → :func:`act_name`) the issue's text changes."""
    t = joined(text)
    whole = _letters(t)
    acts = {k: a for k, a in acts.items() if a.in_(whole)}

    def present(part: str) -> list[tuple[str, re.Pattern[str]]]:
        letters = _letters(part)
        return [(k, a.rx) for k, a in acts.items() if a.in_(letters)]

    out: dict[tuple[str, str, str], Named] = {}

    def add(act: str, where: str, material: str) -> None:
        out.setdefault((act, where, material), Named(act, number, year, where, material[:160]))

    blocks = _spans(t, _LAW_START_RE, _CHAIR_RE) + _spans(t, _DECREE_START_RE, _DECREE_END_RE)
    # what stands outside them (a law whose beginning a scan's page order loses): no titles there
    edges = [0, *(x for b in sorted(blocks) for x in b), len(t)]
    gaps = [(a, b) for a, b in zip(edges[::2], edges[1::2], strict=True) if b - a > 200]
    for lo, hi in [*blocks, *gaps]:
        block = t[lo:hi]
        outside = (lo, hi) in gaps
        title = "" if outside else _title_of(block)
        cuts = [(m.start(), m.end(), m) for m in _UNIT_RE.finditer(block)]
        head = block[: cuts[0][0]] if cuts else block
        law = not block.startswith("ПОСТАНОВЛЕНИЕ")
        starts = [a for a, _, _ in cuts]
        for act, lo_, hi_ in _named(block, present(block)):
            if not law and "правилник" not in acts[act].rx.pattern:
                continue  # a decree of the Министерски съвет changes no law
            k = bisect_right(starts, lo_) - 1
            if k < 0:
                if outside:
                    continue
                if (
                    lo_ < TITLE_WITHIN
                    and _TITLE_LEAD_RE.search(head[max(0, lo_ - 200) : lo_])
                    and _WHOLE_RE.match(head[hi_:])
                ):
                    add(act, "title", title)
                continue
            _, e, m = cuts[k]
            unit = block[e : starts[k + 1] if k + 1 < len(cuts) else len(block)]
            if outside and not (_NOTED_RE.match(block, hi_) and _IN_RE.search(block[e:lo_][-400:])):
                continue
            if changed_at(unit, lo_ - e, hi_ - e):
                para = m["s"] or m["o"]
                where = f"§ {para}" if para else f"чл. {m['a']}" if m["a"] else "§ единствен"
                add(act, where, title)
    before = 0
    for o in _OPERATIVE_RE.finditer(t):
        # what a court annuls: the Конституционен съд, and the ВАС for a правилник
        whole_ruling = t[max(before, o.start() - 300_000) : o.start()]
        before = o.end()
        ruling = next(reversed(list(_RULING_RE.finditer(whole_ruling))), None)
        end = t.find("Председател", o.end())
        words = t[o.end() : end if 0 < end < o.end() + 6000 else o.end() + 3000]
        for part in re.split(r"(?=Отхвърля|Обявява|Установява|Прекратява|Отменя)", words):
            voids = bool(_VOIDS_RE.match(part)) if ruling else part.startswith("Отменя")
            if not voids:
                continue
            for act, rx in [(k, a.rx) for k, a in acts.items()]:
                if not ruling and "правилник" not in rx.pattern:
                    continue
                named = any(_WHOLE_RE.match(part[x.end() :]) for x in rx.finditer(part))
                # „§ 6 ПЗР на ЗДС“, the ruling having said „Закона за държавната собственост (ЗДС)“
                named = named or any(
                    (s := _ABBREVIATED_RE.match(whole_ruling, x.end()))
                    and re.search(rf"(?:чл\.|§|ПЗР)[^.;]{{0,40}}(?<!\w){s[1]}(?!\w)", part)
                    for x in rx.finditer(whole_ruling)
                )
                if named and ruling:
                    add(act, f"Решение № {ruling[1]}", "Конституционен съд")
                elif named:
                    add(act, "решение", "Върховен административен съд")
    for m in _CORRECTION_RE.finditer(t):
        part = t[m.end() : m.end() + 700]
        for act, rx in present(part):
            x = rx.search(part)
            if (
                x
                and _CORRECTED_RE.match(part[: x.start()])
                and _WHOLE_RE.match(part[x.end() :])
                and re.search(r"\bчет|поправк", part[x.end() :])
            ):
                add(act, "Поправка", "Поправка")
    return list(out.values())


def names_of(
    registry: Iterable[dict[str, Any]], census: Iterable[dict[str, Any]]
) -> dict[str, ActName]:
    """The acts of ``data/registry/acts.yaml`` promulgated by the end of 2002, with the case
    forms and the former titles the registry and the census have of them."""
    more: dict[tuple[int, int, str], set[str]] = {}
    for r in census:
        key = (r["base"].get("year"), r["base"].get("number"), _letters(r["title"]))
        more[key] = {*r["names"], *(f["title"] for f in r["former"])}
    out: dict[str, ActName] = {}
    for a in registry:
        p = a.get("promulgated") or {}
        if not p.get("year") or p["year"] > LAST_YEAR:
            continue
        former = [f if isinstance(f, str) else f["title"] for f in a.get("former") or []]
        key = (p["year"], p["number"], _letters(a["title"]))
        out[a["slug"]] = act_name(
            {a["title"], *(a.get("forms") or []), *former, *more.get(key, ())}
        )
    return out


def _raw(p: Path) -> str:
    if p.suffix == ".gz":
        return gzip.decompress(p.read_bytes()).decode("utf-8")
    return p.read_text("utf-8")


def length(p: Path) -> int:
    """The letters of an issue's text."""
    return len(_raw(p))


def read_text(job: tuple[Path, dict[str, ActName]]) -> list[Named]:
    """One issue's text as the sweep keeps it (``1999-096-5429.txt.gz``)."""
    p, acts = job
    year, number = (int(x) for x in p.name.split("-")[:2])
    return read_issue(_raw(p), number, year, acts)


ABOUT = (
    "Каквото броевете на ДВ от 1989 – 2002 г. изменят в публикуваните актове, обнародвани до края "
    "на 2002 г.: брой, място и материал. Прави се от текстовете на броевете (murtvi.bulk early); "
    "акт без нито един ред е проверен и нищо не го изменя."
)


def write(rows: Iterable[Named], acts: Iterable[str], path: Path) -> None:
    """The list, with every act that was looked for: one with no row is read, not forgotten."""
    by: dict[str, list[dict[str, Any]]] = {a: [] for a in sorted(acts)}
    for r in sorted(set(rows), key=lambda r: (r.act, r.year, r.number, r.where, r.material)):
        by[r.act].append({k: v for k, v in asdict(r).items() if k != "act"})
    lines = []
    for a, got in by.items():
        inner = ",\n".join("  " + json.dumps(r, ensure_ascii=False) for r in got)
        lines.append(f" {json.dumps(a)}: [" + (f"\n{inner}\n ]" if got else "]"))
    about = json.dumps(ABOUT, ensure_ascii=False)
    path.write_text(
        f'{{\n"about": {about},\n"acts": {{\n' + ",\n".join(lines) + "\n}\n}\n", encoding="utf-8"
    )


def load(path: Path) -> dict[str, list[dict[str, Any]]]:
    """The committed list by act ({} when there is none)."""
    return dict(json.loads(path.read_text("utf-8"))["acts"]) if path.exists() else {}


def silent(
    rows: Iterable[dict[str, Any]], have: set[tuple[int, int]], after: tuple[int, int]
) -> list[dict[str, Any]]:
    """The rows of one act whose issue, after ``after`` (year, number: its promulgation or its
    seed's last issue), none of its materials comes from."""
    return [
        r for r in rows if (r["year"], r["number"]) > after and (r["number"], r["year"]) not in have
    ]


__all__ = [
    "ActName",
    "Named",
    "act_name",
    "changed_at",
    "joined",
    "length",
    "load",
    "name_pattern",
    "names_of",
    "read_issue",
    "read_text",
    "silent",
    "write",
]
