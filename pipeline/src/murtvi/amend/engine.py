# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Consolidation engine: apply typed amendment ops to an act's unit tree.

Discipline (docs/METHODOLOGY.md §3): every op checks that what it changes is
actually there *before* it changes anything: the old words, the anchor, the unit
to replace, repeal or renumber, a free slot for an insertion. If the check fails
the op is **not** applied. The affected unit is marked ``partial`` instead, and
the failure is logged with its reason. Nothing is applied silently or by
guesswork.

Lineage: every unit carries an integer content identity. Text amendments
(words, wholesale "се изменя така") keep it. Renumbering („досегашната ал. 3
става ал. 4“) moves it with the unit to the new path. Inserted units get a fresh
one. The kernel's ``misdirected`` check compares lineages.
"""

from __future__ import annotations

import contextlib
import datetime as _dt
import itertools
import re
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field, replace
from typing import Any, Literal, Protocol

from murtvi.amend.forms import left_standing, quoted, same_words
from murtvi.legal.alphabet import index_letter, letter_index
from murtvi.legal.ordinals import ordinal_word, to_roman
from murtvi.legal.paths import (
    DOUBLED,
    RANK,
    ZONES,
    in_annex,
    parse_citation,
    parse_heading,
    parse_slug,
    parse_zone,
    path_slug,
)
from murtvi.model import DvIssue, Path, Segment, Zone
from murtvi.parse.amending import (
    ANNEX_PART,
    EVERY_NOTE,
    EXCEPTED_NOTE,
    HEADING_MOVED,
    LAST_NOTE,
    NAMED_ROW,
    PLACE_NOTE,
    ROWS_RENUMBERED,
    TEXT_PART,
    WORDS_READ,
    AmendOp,
    mask_quotes,
)
from murtvi.parse.dvpdf import denominate_leva, denominated_number
from murtvi.parse.normalize import is_table_row
from murtvi.parse.structure import (
    _SUBSECTION_RE,
    SUBLETTER_RE,
    Annex,
    ParsedAct,
    add_line,
    annex_units,
    area_rows,
    bare_title,
    cyrillic_letter,
    is_area,
    join_lines,
)

Status = Literal["live", "repealed", "voided"]
#: "ai": the unit's words come from a step a model proposed and the deterministic gate
#: accepted (docs/AI-STEPS.md); a later step that replaces the unit whole ends it
Consolidation = Literal["verbatim", "derived", "partial", "ai"]
ChangeType = Literal[
    "enacted", "amended", "inserted", "renumbered", "repealed", "ks-voided", "lapsed", "seed"
]
#: The note of a repeal that is none: the last day ДВ gives the provision is over.
LAPSED = "lapsed"


@dataclass(frozen=True)
class Change:
    """Why a unit looks the way it does: which source, which instruction."""

    type: ChangeType
    source: str  # source id (see timeline.Source)
    by: Path = ()  # instruction path inside the amending act
    by_label: str = ""
    raw: str = ""  # the instruction text, for anchors
    prev: Path | None = None  # previous path, for renumbering
    #: The ДВ issue of the change when it is not the source's own (a seed's "Отм." note).
    dv: DvIssue | None = None
    day: str = field(default="", compare=False)  # the day the instruction comes into force
    #: The ruling a text follows, for ``cause.ruling``: which change of the unit it struck
    #: (``timeline.ruling_note``), or a seed's own (``put_rulings``)
    ruling: str = field(default="", compare=False)
    #: The day of a repeal older than the starting text (``Version.struckFrom``): the day the text's
    #: own note states, else the repealing law's own clause (``export.build.put_repeal_days``)
    struck: str = field(default="", compare=False)


@dataclass
class Node:
    path: Path
    text: str
    heading: str | None = None
    lineage: int = 0
    status: Status = "live"
    consolidation: Consolidation = "verbatim"
    change: Change | None = None
    parent: str | None = None
    #: Bumped whenever the unit's words are (re-)enacted as a whole; references
    #: in it are then new acts of the legislator (for ``Reference.intended``).
    enactment: int = 0
    #: The day an amending law put the unit under its number, by creating or renumbering
    #: it ("" for the base text's units where they stand).
    since: str = ""
    #: The unit's own words are not known: an act whose earliest text is not available
    #: (:attr:`ActState.unknown_base`) has the unit, but no source we hold prints it.
    unknown: bool = False

    @property
    def slug(self) -> str:
        return path_slug(self.path)


@dataclass
class Step:
    """The outcome of one op."""

    op: AmendOp
    source: str
    ok: bool
    reason: str | None = None
    touched: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    #: The AI step applier's record, when the engine failed the op and asked it
    #: (docs/AI-STEPS.md): the proposal, the gate's verdict, the outcome
    ai: dict[str, Any] | None = None
    #: Units the instruction names beside others whose text has not the words, though the
    #: others have them: :func:`_missed_steps` gives them a failed step of their own
    missed: list[Path] = field(default_factory=list)
    #: The op as the law gives it, when ``op`` is a part of it (:func:`_missed_steps`)
    part_of: AmendOp | None = None
    #: The unit's words are known from this step on (:attr:`ActState.arrives`)
    arrived: bool = False


@dataclass
class Held:
    """Units a law created under a number another law had just given to a unit of its own
    (ДВ бр. 84 and 85/2023 both create ЗКФН чл. 13, ал. 1, т. 44, in force the same day):
    ДВ has two units of one number. The later one is kept aside, out of the act's tree, until
    a later law numbers it again ("Досегашната т. 44 „44. по предложение … Регламент (ЕС)
    2020/852“ става т. 47", бр. 54/2025), naming it by its words."""

    root: Path
    nodes: list[Node]
    step: Step
    clash: str
    #: moved aside by a renumbering cascade (:func:`_cascade_aside`): it takes its number
    #: as soon as the unit that holds it leaves
    aside: bool = False


#: "създава се нова т. 11", "създават се нови ал. 3 и 4": the law calls the unit new
_NEW_UNIT_RE = re.compile(r"\bсъздав\w*\s+(?:се\s+)?нов[аои]?\b", re.IGNORECASE)

#: A reading's „second: true“: the number is taken by an earlier law's unit that nothing moves,
#: and later laws cite both („Създава се ал. 9“, ДВ бр. 11/2020, § 8, ЗСВ чл. 37)
SECOND_NOTE = "second unit"

#: How long after a law created a unit another law may still number a unit of its own the
#: same: the two bills went through the Assembly side by side
CLASH_DAYS = 400


class StepError(Exception):
    """An op's precondition failed; the op is not applied."""


class StepRescuer(Protocol):
    """Asked about an op the engine could not apply (``ActState.ai``): True when it applied
    the step itself (``murtvi.amend.ai.applier.AiApplier``)."""

    def rescue(
        self,
        state: ActState,
        op: AmendOp,
        *,
        resolved: AmendOp | None,
        change: Change,
        step: Step,
        reason: str,
    ) -> bool: ...


# --------------------------------------------------------------------------- helpers


def is_prefix(prefix: Path, path: Path) -> bool:
    return len(prefix) <= len(path) and tuple(path[: len(prefix)]) == tuple(prefix)


_ZONE_ORDER: dict[Zone | None, int] = {None: 0, **{z: i + 1 for i, z in enumerate(ZONES)}}
#: Annexes follow the act's last zone.
_ANNEX_ORDER = len(ZONES) + 1


def order_key(path: Path) -> tuple[tuple[int, int, int, int, int], ...]:
    """Document order: body, then ДР/ПР/ЗР/ПЗР/ПДР, then the annexes; within a level by
    number."""
    out = []
    for i, s in enumerate(path):
        z = _ZONE_ORDER.get(s.zone, 0) if s.t == "sec" else _ANNEX_ORDER if s.t == "annex" else 0
        out.append((z if i == 0 else 0, RANK[s.t], s.n, s.s, s.sup))
    return tuple(out)


#: "1000 до 10 000 лв.", "500 лева": an amount in leva, a range or one sum
_LEVA_AMOUNT_RE = re.compile(r"(?:\d[\d ]*(?:,\d+)?\s+до\s+)?\d[\d ]*(?:,\d+)?\s*(?:лв\.|лева\b)")
#: Words that open a sentence and go on in lower case after words put before them
_OPENING_PREPOSITIONS = frozenset(
    [
        "При",
        "В",
        "Във",
        "За",
        "По",
        "С",
        "Със",
        "От",
        "На",
        "До",
        "След",
        "Без",
        "Чрез",
        "Срещу",
        "Съгласно",
        "Когато",
        "Ако",
    ]
)
_PARA_RE = re.compile(r"^\((\d+)([а-я])?\)\s*(.*)$")
_ITEM_RE = re.compile(rf"^(\d+)({DOUBLED}|[а-я])?\.(?!\d)\s*(\S.*)$")
_LETTER_RE = re.compile(r"^([а-я])\)\s*(\S.*)$")
#: "Чл. 143я1." (stacked suffix, plain digits) or "Чл. 166¹." (a superscript on bare digits)
_ART_RE = re.compile(
    r"^(?:Чл\.|Член)\s*(\d+)(?:\s?([а-я]))?((?<=[а-я])\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?"
    r"(?:\.\s*|\s+(?=\(1\)))(.*)$"
)
_SEC_RE = re.compile(r"^§\s*(?:\.\s*)?(\d+)([а-я])?((?<=[а-я])\d+|[⁰¹²³⁴⁵⁶⁷⁸⁹]+)?\.\s*(.*)$")
#: "общински/те", "ръководителя/ят": a word with an alternative ending after a slash
#: (an ending, not a word: "и/или" is no such form)
_SLASH_FORM_RE = re.compile(
    r"(?P<a>[А-Яа-я]{4,})/\s?(?P<s>те|та|то|ят|ът|т|я|а)(?![а-я])"
    r"|(?P<f>[А-Яа-я]{4,})\u2044(?P<g>[А-Яа-я]{4,})"
)
_WORD_PAIR_RE = re.compile(r"(?<![а-яА-Я/])([А-Яа-я]{4,})/\s?([А-Яа-я]{4,})(?![а-я/])")
_ARTICLE_RE = re.compile(r"(?:ият|ия|ът|ят|те|та|то|т|а|я)$")


def _word_pairs(text: str) -> str:
    """ "вещества/веществата", "прекурсорите/прекурсори", "министърът/министъра" (ДВ бр. 76/2005,
    § 49, ЗКНВП; бр. 79/2003, § 29): both forms of one word written out are marked with „⁄“, as
    "вещества/та" is by itself; "предприятие/съоръжение" is two words and stays."""

    def one(m: re.Match[str]) -> str:
        a, b = m.group(1), m.group(2)
        stems = [{w, _ARTICLE_RE.sub("", w)} for w in (a.lower(), b.lower())]
        same = a.lower() != b.lower() and any(len(x) >= 4 for x in stems[0] & stems[1])
        return f"{a}\u2044{b}" if same else m.group(0)

    return _WORD_PAIR_RE.sub(one, text)


def _balanced(x: str) -> bool:
    """Whether every „ in a quoted text is closed before the next opens past it: a quote
    the parser cut wrongly („A“, „B…) is not taken for words the act does not hold."""
    depth = 0
    for ch in x:
        if ch == "„":
            depth += 1
        elif ch == "“":
            depth -= 1
            if depth < 0:
                return False
    return depth == 0


#: The word a slash form stands for, and a verb after it that makes it the subject
_SUBJECT_AFTER_RE = re.compile(
    r"\x01(?P<v>\s+(?:се|е|бъде|бива|може|не|трябва|съдържа|включва|подлежи|важи|има|дава|"
    r"отнема|издава|прекратява|влиза|уведомява|одобрява|отказва|разрешава|определя|приема|"
    r"извършва|упражнява|утвърждава|изпраща|вписва|разглежда|налага|взема|потвърждава|"
    r"поддържа|води|публикува|оповестява|задължава|поставя|изисква|прилага|назначава)\b)?"
)


def _slash_form(text: str, k: int) -> str:
    """The short (k=0) or the alternative (k=1) form of every "word/suffix" in ``text``:
    "общински/те" → "общински" / "общинските", "ръководителя/ят" → "ръководителя" /
    "ръководителят" (a suffix that starts with the word's last letter replaces it)."""

    def one(m: re.Match[str]) -> str:
        if m.group("f"):
            return m.group("f") if k == 0 else m.group("g")
        a, s = m.group("a"), m.group("s")
        if k == 0:
            return a
        if a[-1:] == s[:1] or (a[-1:] == "а" and s == "ът"):
            # "лиценза/ът" → "лицензът" (ДВ бр. 39/2005, § 137): the full article for the short
            return a[:-1] + s
        if s in ("а", "я") and a.endswith(("ът", "ят")):
            # "министърът/а на земеделието" (ДВ бр. 14/2000, § 22, ЗОЗЗ): the short article
            return a[:-2] + s
        return a + s

    return _SLASH_FORM_RE.sub(one, text)


#: An article heading (no full stop, no designator) run into the article: "Правомощия на
#: председателя … Чл. 17а. Председателят …"
_HEAD_RUN_IN_RE = re.compile(
    r"^(?P<head>[А-Я][^.„“()§:;]{2,200}?)\s+(?P<art>Чл\.\s*\d+[а-я]?\.\s+\S.*)$"
)


def _sfx(ch: str | None) -> int:
    return letter_index(ch) if ch else 0


_FROM_SUP = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹", "0123456789")


def _sup(digits: str | None) -> int:
    """Stacked-suffix digits (чл. 143я1) or a superscript on bare digits (чл. 166¹)."""
    return int(digits.translate(_FROM_SUP)) if digits else 0


@dataclass
class PNode:
    path: Path
    text: str
    heading: str | None = None


def strip_outer_quotes(lines: list[str]) -> list[str]:
    """Remove the „ that opens and the “ that closes a quoted block."""
    if not lines:
        return []
    out = list(lines)
    for k in range(1, len(out)):
        # "…, за които е създаден.“ | „45. „Процедура за алтернативно решаване …“ (ДВ бр.
        # 57/2015, § 27, т. 2, ЗЗП ДР § 13): the quotes closed after one new unit and opened
        # again before the next; т. 45 was read as words of т. 44
        a, b = out[k - 1].rstrip(), out[k]
        if (
            re.match(r"„(?:\(\d+[а-я]?\)|\d+[а-я]{0,2}\.|[а-я]{1,2}\))\s", b)
            and a.endswith("“")
            and a.count("“") - a.count("„") == (0 if k == 1 and a.startswith("„") else 1)
        ):
            out[k - 1], out[k] = a[:-1], b[1:]
    if out[0].startswith("„"):
        out[0] = out[0][1:]
    last = out[-1]
    m = re.search(r"“\s*[.;,]?\s*$", last)
    if m:
        out[-1] = last[: m.start()]
        if out[-1].count("„") > out[-1].count("“"):
            # "„(1) … се вписва „режим на облагане на маржа – туристически услуги.“" (ДВ бр.
            # 94/2012, § 34, ЗДДС чл. 142, ал. 1): one “ closed the inner and the outer quote
            mp = re.search(r"[.;,]?$", out[-1])
            k = mp.start() if mp else len(out[-1])
            out[-1] = out[-1][:k] + "“" + out[-1][k:]
    return [x.strip() for x in out if x.strip()]


def _drop_bare_parent(pnodes: list[PNode], anchor: Path, targets: list[Path]) -> list[PNode]:
    """ "2. Алинеи 1 – 13 се изменят така: „Чл. 79а. (1) В случаите по чл. 113, ал. 11 …“"
    (ДВ бр. 20/2013, § 9, ППЗДДС); "1. Създава се нова ал. 1: „Чл. 28. (1) За доказване …“"
    (ДВ бр. 16/2007, § 3): the article's designator printed before the paragraphs the op
    names, with no text of its own. The paragraphs are the new text; the article stays."""
    if (
        len(pnodes) > 1
        and anchor
        and pnodes[0].path == anchor
        and not pnodes[0].text.strip()
        and pnodes[0].heading is None
        and targets
        and all(t[:-1] == anchor for t in targets)
    ):
        return pnodes[1:]
    return pnodes


def _drop_subsections(body: list[str]) -> list[str]:
    """ "В глава трета, раздел III се създава подраздел II с чл. 28е – 28л: „Подраздел II /
    Придобиване или прехвърляне на съществено дялово участие / Чл. 28е. …“" (ДВ бр. 67/2026,
    § 21, ЗКИ): a subsection is not a unit of the schema (``parse.structure``); its designator
    and its title are no text of the articles that follow."""
    out: list[str] = []
    i = 0
    while i < len(body):
        line = body[i].strip()
        if _SUBSECTION_RE.match(line):
            i += 1
            bare = re.fullmatch(r"Подраздел\s+[IVXLCІ]+[а-я]?\.?", line) is not None
            if bare and i < len(body) and not _ART_RE.match(body[i]):
                i += 1  # its title
            continue
        out.append(body[i])
        i += 1
    return out


def _dotless_points(body: list[str]) -> list[str]:
    """„… както следва:“ / „1 незамърсени почви, …;“ / „2 неопасни неинертни отпадъци;“ /
    „3. опасни отпадъци.“ (ДВ бр. 70/2008, ЗПБ чл. 22б, ал. 1; AI review round 4): points
    printed without their dot, each the next of a list a colon opens."""
    out: list[str] = []
    want = 0  # the point a dotless number may be: 1 after a colon, the next after a point
    for raw in body:
        m = re.match(r"^(\d{1,2})\s+(?=[а-я])", raw)
        line = f"{m.group(1)}. {raw[m.end() :]}" if m and want and int(m.group(1)) == want else raw
        p = re.match(r"^(\d{1,2})\.\s", line)
        if line.rstrip().endswith(":"):
            want = 1
        elif p and line.rstrip().endswith(";"):
            want = int(p.group(1)) + 1
        else:
            want = 0
        out.append(line)
    return out


_PARA_OPENS_RE = re.compile(r"^(?:(?:Чл\.|§)\s*\d+[а-я]?\.\s*)?\((\d+)\)\s")
_PARA_NEXT_RE = re.compile(r"(?<=[.;])\s+\((\d+)\)\s+(?=[А-Я„])")


def _paras_run_on(body: list[str]) -> list[str]:
    """„§ 4в. (1) Ремонтите … определено от Министерския съвет. (2) Министерският съвет …
    (3) … (4) …“ (ДВ бр. 55/2018, § 26 on ЗВ): the new text's алинеи run on in one line;
    each goes on a line of its own, at a place outside any quote (precision round 11)."""
    out: list[str] = []
    for line in body:
        m = _PARA_OPENS_RE.match(line)
        if m is None:
            out.append(line)
            continue
        want, pos = int(m.group(1)) + 1, 0
        for x in _PARA_NEXT_RE.finditer(line):
            if int(x.group(1)) != want:
                continue
            head = line[pos : x.start()]
            if line[: x.start()].count("„") != line[: x.start()].count("“"):
                continue
            out.append(head.strip())
            pos = x.start()
            want += 1
        out.append(line[pos:].strip())
    return out


def parse_payload(lines: list[str], anchor: Path, zone: Zone | None = None) -> list[PNode]:
    """Parse quoted new text into units placed under ``anchor``.

    ``anchor`` is the parent of the first unit (``чл. 20, ал. 1`` for a new т. 2).
    Text without a leading designator becomes a node with an empty path: the new
    wording of the target itself.
    """
    body = _paras_run_on(_dotless_points(_drop_subsections(strip_outer_quotes(lines))))
    # "„Правомощия на председателя на Държавната агенция за закрила на детето Чл. 17а. …"
    # (ДВ бр. 36/2003, § 12, ЗЗДет): the new article's heading and its first line run into
    # one paragraph in the material; the heading goes on a line of its own
    if body and (mh := _HEAD_RUN_IN_RE.match(body[0])) is not None:
        body = [mh.group("head"), mh.group("art"), *body[1:]]
    if body and not anchor and re.match(r"чл\.\s*\d+[а-я]*\.\s*(?=[А-Я(„])", body[0]):
        # „чл. 52в. (1) …“ in a bill (49-302-01-24, § 19): ДВ бр. 80/2023 prints „Чл. 52в.“
        body = ["Ч" + body[0][1:], *body[1:]]
    nodes: list[PNode] = []
    art: Path | None = None
    para: Path | None = None
    item: Path | None = None
    letter: Path | None = None
    pending: str | None = None
    chap: Path = ()
    #: the last number of a list nested in a т. ("64. „Юрисдикции …“ са: / 1. … / 2. …",
    #: ЗКПО ДР § 1, ДВ бр. 94/2010, § 22): its lines are the point's own text
    nested = 0
    #: the unit a second list of букви began in: „а) данъчно прозрачно образувание …; б) … . За
    #: целите на тази точка … доколкото: а) …“ (ЗКПО ДР § 1, т. 130, 153 and 155а, ДВ бр. 106/2023,
    #: § 14 and бр. 26/2025, § 27). A буква has one place in a point: the lines from the second „а)“
    #: on are the text that follows the first list
    relisted: Path | None = None
    for i, line in enumerate(body):
        nxt = body[i + 1] if i + 1 < len(body) else ""
        if m := _ART_RE.match(line):
            art = (Segment(t="art", n=int(m.group(1)), s=_sfx(m.group(2)), sup=_sup(m.group(3))),)
            para = item = letter = None
            rest = m.group(4)
            nodes.append(PNode(art, "", pending))
            pending = None
            if mp := _PARA_RE.match(rest):
                para = (*art, Segment(t="para", n=int(mp.group(1)), s=_sfx(mp.group(2))))
                nodes.append(PNode(para, mp.group(3)))
            else:
                nodes[-1].text = rest
        elif m := _SEC_RE.match(line):
            art = (
                Segment(t="sec", n=int(m.group(1)), s=_sfx(m.group(2)), sup=_sup(m.group(3)),
                        zone=zone),
            )  # fmt: skip
            para = item = letter = None
            rest = m.group(4)
            nodes.append(PNode(art, rest))
            if mp := _PARA_RE.match(rest):
                # "§ 12б. (1) Прехвърлителят …" (ДВ бр. 18/2021, § 1): its first алинея
                nodes[-1].text = ""
                para = (*art, Segment(t="para", n=int(mp.group(1)), s=_sfx(mp.group(2))))
                nodes.append(PNode(para, mp.group(3)))
        elif m := _PARA_RE.match(line):
            parent = art if art is not None else anchor
            para = (*parent, Segment(t="para", n=int(m.group(1)), s=_sfx(m.group(2))))
            item = letter = None
            nodes.append(PNode(para, m.group(3)))
        elif (m := _ITEM_RE.match(line)) and item is not None and nodes and (
            int(m.group(1)) == nested + 1
            and (nested or (item[-1].n > 1 and nodes[-1].path == item
                            and nodes[-1].text.rstrip().endswith(":")))
        ):  # fmt: skip
            nested = int(m.group(1))
            nodes[-1].text = f"{nodes[-1].text} {line}".strip()
        elif m := _ITEM_RE.match(line):
            nested = 0
            parent = para or art or anchor
            letter = None
            item = (*parent, Segment(t="item", n=int(m.group(1)), s=_sfx(m.group(2))))
            nodes.append(PNode(item, m.group(3)))
        elif m := _LETTER_RE.match(cyrillic_letter(line)):
            parent = item or para or art or anchor
            new = (*parent, Segment(t="letter", n=letter_index(m.group(1))))
            if parent == relisted or any(q.path == new for q in nodes):
                relisted = parent
                nodes[-1].text = add_line(nodes[-1].text, line).strip()
                continue
            letter = new
            nodes.append(PNode(letter, m.group(2)))
        elif (m := SUBLETTER_RE.match(line)) and (
            letter is not None or (anchor and anchor[-1].t == "letter" and not anchor[-1].s)
        ):
            # "„жж) за Обединеното кралство …: Англо-нормандски острови;“" (ДВ бр. 108/2007,
            # § 30, т. 1, б. „б“ on ЗДДС, § 1, т. 2, б. „а“ ДР): a подбуква of the буква
            # before it, or of the буква the new text goes into
            k = letter_index(m.group(1))
            nodes.append(PNode((*(letter or anchor), Segment(t="letter", n=k, s=k)), m.group(2)))
        elif (h := parse_heading(line)) is not None and RANK[h[0].t] < 0:
            # a раздел sits inside its глава (base slugs "glava-56/razdel-1"): nest it
            # under the глава this payload opened, or under the anchor's глава
            hp: Path = (h[0],)
            if in_annex(anchor):
                # "„Част трета / 1. Зърно …“" for an annex (ДВ бр. 18/2020, § 63, т. 2): a
                # part of the annex, and the points after it are its own
                up = art if art is not None and in_annex(art) else anchor
                hp = (*[s for s in up if RANK[s.t] < RANK[h[0].t]], h[0])
                art, para, item, letter = hp, None, None, None
            elif h[0].t == "section":
                ch = chap or tuple(s for s in anchor[:1] if s.t == "chapter")
                hp = (*ch, h[0])
            elif h[0].t == "chapter":
                chap = (h[0],)
            else:
                chap = ()
            nodes.append(PNode(hp, "", bare_title(h[1]) or None))
        elif (
            nodes
            and nodes[-1].heading is None
            and nodes[-1].path
            and RANK[nodes[-1].path[-1].t] < 0
            and not nodes[-1].text
        ):
            # "„Раздел Xa / Определяне и участие на наблюдатели … / Чл. 67а. …" (ДВ бр.
            # 62/2024, § 25): the line after a bare heading designator is its title
            nodes[-1].heading = line
        elif (
            nodes
            and nodes[-1].path
            and RANK[nodes[-1].path[-1].t] < 0
            and not nodes[-1].text
            and len(nodes[-1].heading or "") > 3
            and (nodes[-1].heading or "").isupper()
            and line.isupper()
            and 3 < len(line) < 160
            and not re.match(r"^(?:[А-Я]\)|\()", line)  # „(ВТОРА ЧАСТ)“ of a form (ППЗФИ)
        ):
            # "„ЧАСТ ТРЕТА / ПРИНУДИТЕЛНИ АДМИНИСТРАТИВНИ / МЕРКИ И АДМИНИСТРАТИВНОНАКАЗАТЕЛНА
            # ОТГОВОРНОСТ / Глава тридесет и девета" (ДВ бр. 67/2003, § 104, КСО): a title in
            # capitals over two lines, as in a base text (parse.structure)
            nodes[-1].heading = f"{nodes[-1].heading} {line}"
        elif _ART_RE.match(nxt) and not line.endswith((".", ";", ":", ",")):
            pending = line  # article heading ("Временни мерки")
        elif nodes:
            nodes[-1].text = add_line(nodes[-1].text, line).strip()
        else:
            nodes.append(PNode((), line))
    return _first_para(nodes)


def _first_para(nodes: list[PNode]) -> list[PNode]:
    """„Чл. 17. При определяне … / (2) За нарушения …“ (ДВ бр. 49/2025, ЗМСФТРОМУ): the new
    article's text before its „(2)“ is ал. 1, printed without the number; as
    :func:`murtvi.parse.structure.number_first_paras` in a base text."""
    arts = {p.path for p in nodes if p.path and p.path[-1].t == "art"}
    paras = {(p.path[-1].n, p.path[-1].s, p.path[:-1]) for p in nodes
             if p.path and p.path[-1].t == "para"}  # fmt: skip
    out: list[PNode] = []
    for node in nodes:
        p = node
        for a in arts:
            if (2, 0, a) not in paras or (1, 0, a) in paras or p.path[: len(a)] != a:
                continue
            first = (*a, Segment(t="para", n=1))
            if p.path == a and p.text:
                out.append(PNode(a, "", p.heading))
                p = PNode(first, p.text)
            elif len(p.path) > len(a) and p.path[len(a)].t != "para":
                p = PNode((*first, *p.path[len(a) :]), p.text, p.heading)
            break
        out.append(p)
    return out


_TABLE_ANEW_RE = re.compile(r"\bтаблицата\s+се\s+изменя", re.I)


def _before_table(text: str) -> str:
    """The words of a unit before its table: the lines before its first row, or, where the
    table runs on in the text, up to the colon that announces it."""
    lines = text.split("\n")
    k = next((i for i, x in enumerate(lines) if is_table_row(x)), None)
    if k is not None:
        return "\n".join(lines[:k])
    return text[: text.index(":") + 1] if ":" in text else ""


#: The words an instruction replaces or deletes: "думите „X“ се заменят …", "думата „X“ се
#: заличава" („с заменят“ in ДВ бр. 36/2009, § 8).
_EDITED_WORDS_RE = re.compile(
    r"(?:думите|думата|текстът)\s+„((?:[^„“]|„[^„“]*“)*)“\s+"
    r"(?:и\s+запетаята\s+(?:пред|след)\s+(?:тях|нея)\s+)?(?:се?\s+)?(?:заменя|заличава)"
)

#: "ал. 1 т. 1": a designator followed by a deeper one without the comma between.
_COMMALESS_RE = re.compile(r"(\b(?:чл|ал|т)\.\s*\d+[а-я]?)\s+(?=(?:ал|т|б)\.\s*[\dа-я„])")

#: The note of an op on a unit whose parent a later law wrote anew before the op's day
#: (``export.build.written_anew_meanwhile``)
PARENT_ANEW = "parent-anew: "

_SENTENCE_ORD = {
    "първо": 1, "второ": 2, "трето": 3, "четвърто": 4, "пето": 5, "шесто": 6,
    # "В ал. 2 изречение седмо се изменя така:" (ДВ бр. 33/2024, § 3, ЗСПЗЗ чл. 37в): read as no
    # sentence, it replaced the whole ал. 2 (curation, wave 1)
    "седмо": 7, "осмо": 8, "девето": 9, "десето": 10,
}  # fmt: skip
#: Where a sentence ends: a full stop before a capital, not the stop of a place's
#: abbreviation („… и гр. Банкя, за които …“, ЗУЗСО, приложение, т. 6, колона 6; „ж.к.
#: Младост“, „бул. Цар Борис III“)
_SPLIT_RE = re.compile(
    r"(?<![\s(]гр\.)(?<![\s(]ж\.к\.)(?<![\s(]бул\.)(?<![\s(]ул\.)(?<=[.!?])\s+(?=[А-Я„(])"
)


def _last_clause(text: str, which: str) -> tuple[int, int, str] | None:
    """The last sentence of ``text`` as ДВ may count it, the part after a semicolon („…
    животните; в случаите, когато … .“), when ``which`` is one past the sentences the text
    has: (where the semicolon is, where the text ends, its final mark)."""
    starts = [0, *(m.end() for m in _SPLIT_RE.finditer(text))]
    k = _SENTENCE_ORD.get(which, 0)
    if k != len(starts) + 1:
        return None
    semis = [m.start() for m in re.finditer(r";\s+(?=\S)", text) if m.start() > starts[-1]]
    if len(semis) != 1:
        return None
    mark = re.search(r"[.;:]\s*$", text)
    return semis[0], len(text), mark.group(0).strip() if mark else ""


def _sentence_span(text: str, which: str) -> tuple[int, int] | None:
    starts = [0, *(m.end() for m in _SPLIT_RE.finditer(text))]
    spans = [
        (a, (starts[i + 1] if i + 1 < len(starts) else len(text))) for i, a in enumerate(starts)
    ]
    k = len(spans) if which == "последно" else _SENTENCE_ORD[which]
    return spans[k - 1] if 0 < k <= len(spans) else None


#: two sentences, or a run of them, written anew together
_TWO_SENTENCES_RE = re.compile(
    rf"изречения\s+(?P<a>{'|'.join(_SENTENCE_ORD)})\s*(?:и|–|-)\s*(?P<b>{'|'.join(_SENTENCE_ORD)})\s+"
    r"се\s+изменят\s+така",
    re.I,
)

_NUMBER_RE = re.compile(r"\d+[а-я]?(?:\s*(?:[–-]|и)\s*\d+[а-я]?)?")
_DESIGNATOR = r"(?<![\w.])(?:чл\.|ал\.|т\.|§|алинея|алинеи|точка|точки|член|параграф)"
_CITES_RE = re.compile(r"(?<![\w.])(?:чл\.|ал\.|т\.|§|б\.|букв|точк|алине|член|параграф)", re.I)


#: Per-character folds for matching quoted old words against the text, so indices hold:
#: Latin/Cyrillic look-alikes; the dashes (ДВ until about 2010 prints "т. 4 и 5 - в"
#: where later amending acts quote "т. 4 и 5 – в"); the pronoun ѝ, printed й before the
#: 2012 orthography and ù in some later ДВ texts ("разрешаването ù").
#: (Latin "I" for the Cyrillic "І" of a Roman numeral: "раздел Iа" in ЗКИ чл. 56, ал. 3, т. 8,
#: "раздел Іа" in ДВ бр. 11/2020, § 74)
_HOMOGLYPHS = str.maketrans("ABCEHIKMOPTXaceopxy-—ùѝ", "АВСЕНІКМОРТХасеорху––йй")


def _capitals(text: str) -> bool:
    """A heading set in capitals, though the source may print a word or two of it in small
    letters ("УДЪРЖАН В друга държава - членка на ЕВРОПЕЙСКАТА ОБЩНОСТ")."""
    letters = [c for c in text if c.isalpha()]
    return bool(letters) and sum(c.isupper() for c in letters) >= 0.6 * len(letters)


def _fold(text: str) -> str:
    return text.translate(_HOMOGLYPHS)


_RANGE_ON_RE = re.compile(r"\d|\s*[–-]\s*\d")


def _cuts_number(text: str, end: int, needle: str) -> bool:
    """A needle ending in a number does not match inside a longer number or a range:
    „чл. 182а, ал. 1“ is not found in "ал. 12" nor in "ал. 1 – 4". A bare number ("числото
    „278“" in "278 - 278в", ДВ бр. 27/2009, § 64) may open a range."""
    if re.fullmatch(r"\d+", needle):
        return end < len(text) and text[end].isdigit()
    return needle[-1:].isdigit() and _RANGE_ON_RE.match(text, end) is not None


def _cuts_word(text: str, i: int, needle: str) -> bool:
    """Quoted words are whole words: „тълковник“ is not found in "тълковникът"; a quoted
    number is a whole number: „7“ is not found in "чл. 37" (ДВ бр. 11/2020, § 25), nor
    „278“ in "278в" (ДВ бр. 27/2009, § 64 on НПК чл. 35, ал. 2: "278 - 278в")."""
    j = i + len(needle)
    after = needle[-1:].isalpha() and j < len(text) and text[j].isalpha()
    if needle[-1:].isdigit() and j < len(text):
        lettered = re.match(r"[а-я](?![а-яА-Я])", text[j : j + 2]) is not None
        after = text[j].isdigit() or lettered
    before = i > 0 and (
        (needle[:1].isalpha() and text[i - 1].isalpha())
        or (needle[:1].isdigit() and text[i - 1].isdigit())
    )
    return after or before


def _tidy(text: str) -> str:
    # a table's rows are lines: the last cell of a row struck („по автомагистрала 120 км/час“ for
    # категория В, ДВ бр. 9/2023, ППЗДвП чл. 73, ал. 1) leaves the row and the next one apart
    t = re.sub(r"[^\S\n]*\n\s*", "\n", text)
    t = re.sub(r"[^\S\n]{2,}", " ", t)
    # … but a run of dots is a field to fill in, not a full stop: „за изграждането на …, ......“
    # of a form (ДВ бр. 84/1996, ППЗОЗЗ, приложения № 1 – 3) keeps its comma and its spaces
    t = re.sub(r"[^\S\n]+([,;:]|\.(?!\.))", r"\1", t)
    t = re.sub(r",\s*,", ",", t)
    # deleting the last words of a sentence leaves the comma before them ("… направили,
    # а разноските … се заплащат …" with those words struck, ДВ бр. 55/2025)
    t = re.sub(r",(?=;|\.(?!\.))", "", t)
    t = re.sub(r"([;,:])\1+", r"\1", t)
    # new words that open a list replace the last words of a sentence: "… всяка заинтересовано
    # лице, като обхваща:" keeps no full stop after its colon (ДВ бр. 30/2018, § 31, ЗРАСРБ)
    t = re.sub(r":\s*[.;]$", ":", t)
    # the first item of a list struck: "по чл. 95 – 110, 115" with „95 – 110“ deleted (ДВ
    # бр. 74/2015, § 10) reads "по чл. 115"
    t = re.sub(r"\b(чл|ал)\.,\s*", r"\1. ", t)
    # the first words of a unit struck: "думите „член 68а, ал. 1 и 2, …“ се заличават" (ДВ
    # бр. 52/2007, § 7, т. 98, ЗППЦК чл. 221, ал. 1, т. 4) leaves the comma after them
    t = re.sub(r"^\s*,\s*", "", t)
    # new words that end on an abbreviation put before the full stop: „50 до 100 лв. за всяка
    # невнесена вноска“ replaced with „500 до 1000 лв.“ (ДВ бр. 110/1999, § 18, т. 19, ЗЗО
    # чл. 104) reads "… от 500 до 1000 лв.", one dot
    t = re.sub(r"\b(лв|г|хил|млн|млрд|бр|т|ал|чл)\.\.(?!\.)", r"\1.", t)
    # new words with a full stop of their own at the end of a sentence (ЗСПЗЗ чл. 15, ал. 3)
    t = re.sub(r"(?<=[а-яa-z)“])\.\.(?!\.)", ".", t)
    return t.strip()


#: A word that stands twice only where two texts meet: „издадена от“ put before „от
#: Националната агенция“. Not a letter of a number before it („чл. 130в в деня“, „чл. 57 е е“).
_TWICE_RE = re.compile(
    r"(?<=[^\W\d]\s|[,;)“]\s)(на|в|във|от|с|със|за|по|до|при|към|е|се|да)\s\1(?=\s)"
)
#: What a full stop may belong to: „… до 1000 лв.“, „… и др.“
_ABBREVIATED_RE = re.compile(
    r"(?<!\w)(?:[^\W\d]|лв|хил|млн|млрд|бр|ал|чл|др|пр|гр|кв|куб|стр|изм|доп|обн|вкл|напр|св|ул|"
    r"бул|изр|рег|сл|см|мм|км|кг|мин|сек|евр|ст|ред)\.$"
)


def _mend(was: str, now: str, op: AmendOp) -> str:
    """The marks and the words that meet where the instruction put words in or took them out.
    ``was``: the text before; what it had already is ДВ's."""
    t = now
    for m in reversed(list(_TWICE_RE.finditer(t))):
        # „след думата „определени“ се добавя „с инструкция, издадена от““ in „определени от
        # Националната агенция“ (ДВ бр. 27/2026, § 45, КСО чл. 140, ал. 4); „500 до 5000“ →
        # „от 1000 до 8000“ in „глоба от 500 до 5000 лв.“ (бр. 49/2007, § 5, ЗЕ чл. 219)
        if not re.search(rf"(?<!\w){m.group(0)}(?!\w)", was):
            t = t[: m.start()] + t[m.start() + len(m.group(1)) + 1 :]
    new = op.new or ""
    if (tail := re.search(r"(?<!\w)[а-я]{3,}\s[а-я]{3,}$", new)) is not None:
        # „обитаване от риби и черупкови организми“ for „рибовъдство и за развъждане на“ in „за
        # развъждане на черупкови организми“ (ДВ бр. 65/2006, ЗВ чл. 135, т. 8)
        twice = f"{tail.group(0)} {tail.group(0)}"
        if twice not in was:
            t = re.sub(re.escape(twice) + r"(?!\w)", tail.group(0), t)
    if re.match(r",[а-я]{2}", new):
        # „,като земеделски производители …“ (ДВ бр. 112/2003, § 3, КСО чл. 262, ал. 1, т. 6)
        t = t.replace(new, ", " + new[1:])
    if not re.search(r"лв\.?\sлв\.", was):
        # „200 до 800“ → „400 до 1000 лв“ in „от 200 до 800 лв.“ (ДВ бр. 94/2005, ЗРА чл. 62)
        t = re.sub(r"(?<=\d\s)лв\.?\s(?=лв\.)", "", t)
    if re.search(r"[\w“)]\.$", new) and not _ABBREVIATED_RE.search(new):
        # new words quoted with the full stop of ДВ's own sentence, put before the end of ours:
        # „думите „ал. 1 – 7“ се заменят с „ал. 1 – 6.““ in „по реда на ал. 1 – 7, той …“ (ДВ
        # бр. 33/2019, § 13, ЗБН чл. 85, ал. 9)
        # (new words of several sentences end with their own)
        on = r"\.(?=\s*[,;])" if re.search(r"\.\s[А-Я]", new) else r"\.(?=\s*[,;]|\s+[а-я])"
        t = re.sub(re.escape(new[:-1]) + on, lambda m: new[:-1], t)
    if re.search(r";\s*\.$", t) and not re.search(r";\s*\.$", was):
        # the last words of a list struck („…; селскостопанското имущество – …“, ДВ бр. 96/2026,
        # § 32, ЗЧОД): the unit's own full stop ends it; new words that end with „;“ (бр.
        # 52/2022, § 25, ЗДДС чл. 6, ал. 4, т. 4, буква „ж“) have a next item after them
        t = re.sub(r";\s*\.$", ";" if new.endswith(";") else ".", t)
    if (
        op.kind == "replace-words"
        and re.search(r"\w“$", new)
        and new.count("“") == new.count("„")
        and was.count("“") == was.count("„") == t.count("„") == t.count("“") - 1
        and t.count(new) == 1
    ):
        # „„Регламент“ се заменя с „Делегиран регламент““ in „наричан „Регламент (ЕС) 2017/565““
        # (ДВ бр. 71/2026, § 64, ЗПФИ ДР § 4): the name goes on to its own closing quote
        t = t.replace(new, new[:-1])
    if op.kind == "delete-words":
        if ":," not in was:
            # „служебни: карти, знаци, оръжия“ without „карти, знаци“ (бр. 108/2013, § 18, ППЗДАНС)
            t = re.sub(r":,(?=\s)", ":", t)
        # „диворастящи билки, гъби и плодове)“ without „гъби и плодове“ (бр. 106/2023, § 5, ЗДДФЛ)
        t = re.sub(r",\s*\)", ")", t)
        # „семейството; пострадали при …, ветерани“ without the first member after the semicolon
        # (бр. 54/2014, § 7, ЗЗО чл. 37, ал. 4)
        t = re.sub(r";\s*,(?=\s)", ";", t)
        # „верига „от врата до врата“ се“, „раздел I „Обща безопасност …“ се“: the marks go with
        # all the words between them (бр. 92/2006, § 35, ЗЖТ чл. 56; бр. 13/2026, § 16, ЗЗП)
        if not re.search(r"„\s*“", was):
            t = re.sub(r"\s*„\s*“", "", t)
    return t


# --------------------------------------------------------------------------- state


def _without_mark(op: AmendOp) -> AmendOp:
    """The op without the mark the instruction orders beside the words, for a text that has
    another there: „тирето и думите „второстепенен разпоредител …“ се заличават“ (ДВ бр.
    15/2013, § 88) where ЗАвП чл. 2, ал. 3 has a comma, not a dash; „… и пред тях се поставя
    запетая“ (ДВ бр. 24/2019, § 12, ЗНЗ). The op itself when it orders none."""
    if op.kind == "delete-words" and op.old and op.old.startswith("– "):
        return replace(op, old=op.old[2:])
    if op.kind == "replace-words" and op.old and re.match(r"[–,] ", op.old):
        return replace(op, old=op.old[2:])
    if op.kind == "replace-words" and op.new and op.new.startswith(", "):
        return replace(op, new=op.new[2:])
    return op


@dataclass
class ActState:
    nodes: dict[str, Node] = field(default_factory=dict)
    next_lineage: int = 1
    enactments: int = 0
    #: Words just put in by an instruction (its raw text → (unit, new words)): a later
    #: edit in the same instruction reads the text as it stood before it.
    _put: dict[str, list[tuple[str, int, str]]] = field(default_factory=dict)
    #: Words a § has added to a unit (law|§ → (unit, position, words)): a replacement of the
    #: same § means the words that stood there (:meth:`_words_in_texts`)
    _added: dict[str, list[tuple[str, int, str]]] = field(default_factory=dict)
    #: The words a law's own „навсякъде“ has replaced in the act (law → (old, new)): its other §§
    #: quote the act as it stood before the law (:meth:`_before_renaming`)
    _renamed: dict[str, list[tuple[str, str]]] = field(default_factory=dict)
    #: The in-force day of the ops being applied (set by the timeline).
    today: str = ""
    #: Units kept aside because their number was taken (see :class:`Held`).
    held: list[Held] = field(default_factory=list)
    #: void or repealed units whose number a renumbering has taken over, by slug, with the law,
    #: the day and the § (:meth:`_renumber`)
    under: dict[str, tuple[tuple[str, str | None, str], list[Node]]] = field(default_factory=dict)
    #: The act's earliest text is not available (ЗАНН: ДВ бр. 92/1969 and its amendments to
    #: 1987 are not online). A unit an op names that is not in the state, under a parent
    #: whose words are not known either, stood in the act before its first amendment we
    #: hold: it is put in, its words unknown (:meth:`_assume`). A number an amendment has
    #: already given a unit of its own (``created``) is never put in this way.
    unknown_base: bool = False
    #: Whether :meth:`_assume` puts units in (off for a trial run that only finds what the
    #: amendments create).
    assume: bool = True
    unknown_source: str = ""
    #: The act starts from a consolidated text (a seed), not its promulgated one: a unit's
    #: number there is no evidence that the act was promulgated with it.
    seeded: bool = False
    #: An annex, or a раздел of one, replaced or created whole (off where the recipe does not
    #: consolidate the act's annexes)
    whole_annexes: bool = True
    #: Zones retitled to another kind (ДЗР → ПЗР): a § named in the old zone is in the new one
    zone_alias: dict[str, str] = field(default_factory=dict)
    created: set[str] = field(default_factory=set)
    #: The list of a form (its row) an op of an amending § last named a point of, by the
    #: form and the §: its next point named alone is of the same list (:meth:`_form_point`)
    _form_list: dict[tuple[str, str, str], Path] = field(default_factory=dict)
    #: Words a replacement without „навсякъде“ changed at the first of several occurrences
    #: in a unit (slug -> [(old, new)]), for a later „навсякъде“ that reads them as changed
    first_only: dict[str, list[tuple[str, str]]] = field(default_factory=dict)
    #: The paths put in by :meth:`_assume`, in order.
    assumed: list[Path] = field(default_factory=list)
    #: Units whose words are known only from a step on: (the law's source id, the
    #: instruction's label, the unit's slug) → the words it leaves (``build.put_words``, its
    #: ``later``). The step takes out words no source we hold prints.
    arrives: dict[tuple[str, str, str], str] = field(default_factory=dict)
    #: Asked about every op that fails (the AI step applier, docs/AI-STEPS.md); None: off
    ai: StepRescuer | None = None
    #: A renumbering into a number its § leaves taken is a numbering clash in ДВ: the unit
    #: moved is kept aside there (set by :func:`apply_group` for that one op)
    aside: bool = False
    #: Sentences a law put in: (unit, the law's source id, the sentence's number), so that
    #: „досегашните изречения трето, четвърто и пето“ of the same law are the ones after it
    new_sentences: list[tuple[str, str, int]] = field(default_factory=list)

    # -- construction ---------------------------------------------------------------

    @classmethod
    def from_parsed(cls, act: ParsedAct, source: str) -> ActState:
        st = cls()
        for u in act.units:
            st.nodes[u.slug] = Node(
                path=u.path,
                # a cell of an annex's table keeps its lines (paragraphs, the values of its
                # sub-rows) apart
                text="\n".join(u.text_lines)
                if u.path and u.path[-1].t == "col"
                else join_lines(u.text_lines),
                heading=u.heading,
                lineage=st._fresh(),
                change=Change("enacted", source),
                parent=u.parent,
            )
        return st

    def _clashes(self, occ: Node, source: str, new: bool = False) -> bool:
        """``occ`` holds a number another law (``source``) now gives a unit of its own, and
        ``occ`` was itself created by a law shortly before: a numbering clash in ДВ. A unit
        the law calls new ("В чл. 30, ал. 1 се създава нова т. 11", ДВ бр. 63/2025, § 98,
        ЗКФН, where т. 11 has stood since 2016 and the § renumbers nothing) clashes with any
        unit an earlier law put at that number."""
        if not (occ.since and self.today and occ.change and occ.change.source != source):
            return False
        if new:
            return True
        days = (_dt.date.fromisoformat(self.today) - _dt.date.fromisoformat(occ.since)).days
        return 0 <= days <= CLASH_DAYS

    def _hold(self, root: Path, nodes: list[Node], step: Step, occ: Node) -> None:
        src = occ.change.source if occ.change else "?"
        clash = f"{path_slug(root)} is also {src}'s {occ.slug} (from {occ.since or 'the act'})"
        self.held.append(Held(root, nodes, step, clash))
        step.warnings.append(f"numbering clash: {clash}; kept aside until a later law numbers it")

    def unplaced(self) -> None:
        """Units kept aside that no later law numbered: their steps did not take effect."""
        for h in self.held:
            h.step.ok = False
            h.step.reason = f"numbering clash never resolved: {h.clash}"
        self.held = []

    def _fresh(self) -> int:
        n = self.next_lineage
        self.next_lineage += 1
        return n

    def _enact(self) -> int:
        self.enactments += 1
        return self.enactments

    # -- queries ----------------------------------------------------------------------

    def get(self, path: Path) -> Node | None:
        return self.nodes.get(path_slug(path))

    def live(self, path: Path) -> Node | None:
        n = self.get(path)
        return n if n is not None and n.status == "live" else None

    def subtree(self, path: Path) -> list[Node]:
        return sorted(
            (n for n in self.nodes.values() if is_prefix(path, n.path)),
            key=lambda n: order_key(n.path),
        )

    def _members(self, path: Path) -> list[Node]:
        """The units under a heading by parent ("Глава двадесет и шеста с чл. 368 и 369 се
        отменя", ДВ бр. 32/2010): its articles and sections, with their own units."""
        if not path or RANK[path[-1].t] >= 0:
            return []
        head = path_slug(path)
        under = {head}
        changed = True
        while changed:
            changed = False
            for n in self.nodes.values():
                if n.parent in under and n.slug not in under:
                    under.add(n.slug)
                    changed = True
        tops = [n for n in self.nodes.values() if n.slug in under and n.slug != head]
        return [m for n in tops for m in self.subtree(n.path)]

    def ordered(self) -> list[Node]:
        """Units in document order; headings sit just before their first article, one with no
        article where its number puts it among the headings beside it."""
        arts = sorted(
            (n for n in self.nodes.values() if not _is_heading(n)), key=lambda n: order_key(n.path)
        )
        out: list[Node] = []
        heads = [n for n in self.nodes.values() if _is_heading(n)]
        placed: set[str] = set()
        for a in arts:
            if len(a.path) == 1 and a.parent:
                chain = _heading_chain(self, a.parent)
                for h in chain:
                    if h.slug not in placed:
                        out.append(h)
                        placed.add(h.slug)
            out.append(a)
        for h in sorted((h for h in heads if h.slug not in placed), key=_heading_order):
            out.insert(self._heading_at(h, out), h)
        return _table_order(out)

    def _heading_at(self, h: Node, out: list[Node]) -> int:
        """Where a heading with no article goes in ``out``: „Раздел I“, whose articles went to
        the глава when its name was struck (ДВ бр. 63/2017, § 37, НПК), before раздел II of
        that глава; the last of them after all the one before it has."""
        key = _heading_order(h)
        beside = [(k, x) for k, x in enumerate(out)
                  if _is_heading(x) and x.parent == h.parent and x.path[:-1] == h.path[:-1]
                  and x.path[-1].t == h.path[-1].t]  # fmt: skip
        after = [k for k, x in beside if _heading_order(x) > key]
        if after:
            return min(after)
        if not beside:
            return next((k + 1 for k, x in enumerate(out) if x.slug == h.parent), len(out))
        under = {max((x for _, x in beside), key=_heading_order).slug}
        last = -1
        for k, x in enumerate(out):
            if x.slug in under or x.parent in under:
                under.add(x.slug)
                last = k
        return last + 1 if last >= 0 else len(out)

    # -- annex tables -------------------------------------------------------------------

    def _former_sentence(self, op: AmendOp, change: Change, step: Step) -> AmendOp:
        """ "а) след изречение второ се създава ново изречение трето: „…“; б) досегашните
        изречения трето, четвърто и пето се заличават." (ДВ бр. 31/2018, § 21, т. 3 on
        ЗУЗСО): „досегашните“ are numbered as before the law; a sentence the same law put in
        before them moves them down one. (A sentence named by the number it takes, „…
        става изречение пето и в него …“, is not moved.)"""
        if (
            op.sentence not in _SENTENCE_ORD
            or len(op.targets) != 1
            or not re.search(r"\bдосегашн\w+\s+изречени", op.raw, re.I)
            or re.search(r"\bстава\s+изречение", op.raw)
        ):
            return op
        slug = path_slug(op.targets[0])
        k = _SENTENCE_ORD[op.sentence or ""]
        for i in sorted(
            i for s, src, i in self.new_sentences if s == slug and src == change.source
        ):
            if i <= k:
                k += 1
        word = next((w for w, n in _SENTENCE_ORD.items() if n == k), None)
        if word is None or word == op.sentence:
            return op
        step.warnings.append(f"изречение {op.sentence} before this law is изречение {word} now")
        return replace(op, sentence=word)

    def _has_table(self, annex: Path) -> bool:
        return any(
            n.path[: len(annex)] == annex and any(s.t == "col" for s in n.path)
            for n in self.nodes.values()
        )

    def table_rows(self, annex: Path) -> list[Node]:
        """The rows of an annex's table in its order (numbered rows and rows without a
        number, as :meth:`ordered` places them)."""
        k = len(annex) + 1
        return [n for n in self.ordered() if len(n.path) == k and n.path[: len(annex)] == annex
                and n.path[-1].t in ("item", "row")]  # fmt: skip

    def _tabled(self, op: AmendOp, change: Change) -> AmendOp:
        """An op on an annex's table (ДВ бр. 31/2018, § 21 on ЗУЗСО): the row named by its
        words („на ред „Група …““) or by the row before it („Точки 1 – 9 след досегашната т.
        68“) put in its place. On an annex the act does not have as a table, a cell named is
        read as before tables were modelled: an edit not read (``unparsed``), on the row."""
        cols = any(s.t == "col" for x in op.targets for s in x)
        named = any(NAMED_ROW in x for x in op.targets)
        if not cols and not named:
            return op
        annex = op.targets[0][:1]
        if named and not cols and op.row_after is None and not self._has_table(annex):
            # "в секция „Прилагам следните документи:“ … 2. Точка 4 се отменя." (ДВ бр.
            # 80/2017, § 7 on ППЗАДС): a list of a form, named by the line that leads it; a
            # section of a form that is no list („В секция „Идентификационен номер“ след
            # думите …“, бр. 2/2016, § 83) is a place in the form's words
            try:
                row: Segment | None = self._form_row(annex, op)
            except StepError:
                if op.kind in ("replace", "insert", "repeal", "renumber") and all(
                    x[-1] == NAMED_ROW for x in op.targets
                ):
                    # "Текстът след секция „Моля да бъда регистриран …:“ се изменя така:"
                    # (ДВ бр. 2/2016, § 62 on ППЗАДС): a part of the form's words, not the form
                    raise
                row = None
            return _in_list(op, row)
        if not self._has_table(annex):
            if named:
                raise StepError(f"{path_slug(annex)} has no table with a row named so")
            cut = [x[: next(i for i, s in enumerate(x) if s.t == "col")]
                   if any(s.t == "col" for s in x) else x for x in op.targets]  # fmt: skip
            if op.kind == "unparsed":
                return replace(op, targets=cut)
            cut = [x for x in cut if len(x) > 1]
            if op.kind in ("replace", "insert", "repeal") or not cut:
                return replace(op, kind="unparsed", targets=cut, note="annex column")
            # "част IV, т. 4, колона първа думите „…“ се заличават" (ДВ бр. 61/2014 on ЗПК):
            # words, in the row's text
            return replace(op, targets=cut)
        if not named:
            return op
        row = self._named_row(annex, op, change)
        return replace(
            op,
            targets=[tuple(row if s == NAMED_ROW else s for s in x) for x in op.targets],
            to=[tuple(row if s == NAMED_ROW else s for s in x) for x in op.to],
        )

    def _form_rows(self, annex: Path) -> list[Node]:
        """The lists of a form (:func:`murtvi.parse.structure._form_lists`): its rows
        without a number, in order."""
        return sorted((n for n in self.nodes.values() if n.status == "live"
                       and len(n.path) == len(annex) + 1 and n.path[: len(annex)] == annex
                       and n.path[-1].t == "row"), key=lambda n: n.path[-1].n)  # fmt: skip

    def _form_row(self, annex: Path, op: AmendOp) -> Segment:
        """The list of a form named by the line that leads it: that line as ДВ quotes it,
        or one it begins („секция „Прилагам следните документи:““ for „Прилагам следните
        документи съгласно чл. 57б, ал. 6 ЗАДС:“), or that begins it."""
        want = _row_key(op.row or "")
        rows = self._form_rows(annex)
        keys = [(_row_key(n.text), n) for n in rows]
        hits = [n for k, n in keys if k == want]
        if not hits and want:
            # the name as ДВ quotes it may hold the line before the list's own („На основание
            # чл. 57в, ал. 1 ЗАДС моля да бъда регистриран … Предоставям Ви следната
            # информация:“, ДВ бр. 25/2019, § 41), or the start of it
            hits = [n for k, n in keys if k and (k in want or want in k)]
        if not hits and want:
            # "Прилагам следните документи:" for "Прилагам съгласно чл. 58г, ал. 2 следните
            # документи:" (ДВ бр. 25/2019, § 44): every word of the name, in order
            words = want.split()
            hits = [n for k, n in keys
                    if k and regex_words(words).search(k) is not None]  # fmt: skip
        if not hits and want:
            # the name as it stood before an edit of the same § („думите „съгласно чл. 58а,
            # ал. 1“ се заменят със „съгласно чл. 58а, ал. 2“ и …“, ДВ бр. 25/2019, § 43): the
            # list whose words are most of the name's, by far
            w = set(want.split())
            score = sorted(((len(w & set(k.split())) / len(w), n) for k, n in keys),
                           key=lambda x: -x[0])  # fmt: skip
            if score and score[0][0] >= 0.8 and (len(score) < 2 or score[1][0] < 0.5):
                hits = [score[0][1]]
        if len(hits) != 1:
            raise StepError(f"list „{op.row}“ found {len(hits)}× in {path_slug(annex)}")
        return hits[0].path[-1]

    def _named_row(self, annex: Path, op: AmendOp, change: Change) -> Segment:
        rows = self.table_rows(annex)
        if op.row_after is not None:
            at = self.get(op.row_after)
            # "след досегашната т. 68": the row under the number it had when the law began
            moved = [n for n in rows if n.change is not None and n.change.prev == op.row_after
                     and n.change.source == change.source]  # fmt: skip
            anchor = moved[0] if moved else at
            if anchor is None or anchor not in rows:
                raise StepError(f"{path_slug(op.row_after)} does not exist")
            after = rows[rows.index(anchor) + 1 :]
            nxt = next((n for n in after if n.path[-1].t == "row"), None)
            if nxt is None:
                raise StepError(f"no row without a number after {path_slug(op.row_after)}")
            return nxt.path[-1]
        want = _row_key(op.row or "")
        if not want:
            raise StepError(f"a row of {path_slug(annex)} named, its name not read")
        hits = [n for n in rows if _row_key(self._row_name(n)) == want]
        if len(hits) != 1:
            raise StepError(f"row „{op.row}“ found {len(hits)}× in {path_slug(annex)}")
        return hits[0].path[-1]

    def _row_name(self, row: Node) -> str:
        first = self.get((*row.path, Segment(t="col", n=1)))
        return row.heading or (first.text if first is not None else "")

    def _table_row(self, op: AmendOp, change: Change, step: Step) -> None:
        """ "Създава се нов ред т. 11а: „…“, като в нея в колона 6 се вписва текстът „…“, …"
        (ДВ бр. 31/2018, § 21, т. 15 on ЗУЗСО): the row and its cells; in its group, after
        the row before it."""
        (path,) = op.targets
        if (n := self.get(path)) is not None and n.status == "live":
            raise StepError(f"{n.slug} already exists")
        annex = path[:-1]
        before = [r for r in self.table_rows(annex)
                  if r.path[-1].t == "item" and order_key(r.path) < order_key(path)]  # fmt: skip
        parent = before[-1].parent if before else path_slug(annex)
        enact = self._enact()

        def put(p: Path, text: str, parent: str | None) -> None:
            node = Node(path=p, text=text, lineage=self._fresh(), consolidation="derived",
                        change=replace(change, type="inserted"), parent=parent,
                        enactment=enact, since=self.today)  # fmt: skip
            self.nodes[node.slug] = node
            step.touched.append(node.slug)

        put(path, "", parent)
        for line in op.payload:
            m = re.match(r"^⟦клетка\s+(\d+)⟧\s*(.*)$", line)
            if m is None:
                raise StepError(f"a row's cell not understood: {line[:60]}")
            put((*path, Segment(t="col", n=int(m[1]))), m[2].strip(), path_slug(path))

    def _cell_text(self, op: AmendOp, change: Change, step: Step) -> None:
        """A cell's words, new or replaced whole: „В колона 6 на ред „Урбанизирани
        територии“ се създава нов текст: „1. …““, „В т. 44, колона 6 текстът се изменя така:
        „…““ (ДВ бр. 31/2018, § 21 on ЗУЗСО). A cell's words are its lines as written, points
        and all: a cell holds no units."""
        (path,) = op.targets
        lines = strip_outer_quotes(self._payload(op))
        if not lines and op.new is not None:
            lines = [op.new]
        if not lines:
            raise StepError("no new text")
        row = self.live(path[:-1])
        if row is None:
            raise StepError(f"parent {path_slug(path[:-1])} does not exist")
        text = "\n".join(lines)
        n = self.get(path)
        if n is None or n.status != "live":
            if op.kind == "replace" and n is None:
                raise StepError(f"{path_slug(path)} does not exist")
            node = Node(path=path, text=text, lineage=self._fresh(), consolidation="derived",
                        change=replace(change, type="inserted"), parent=row.slug,
                        enactment=self._enact(), since=self.today)  # fmt: skip
            self.nodes[node.slug] = node
            step.touched.append(node.slug)
            return
        if op.kind == "insert" and n.text.strip():
            raise StepError(f"{n.slug} has words already")
        n.text = text
        n.enactment = self._enact()
        self._touch(n, change, step)

    def _heading_after(self, op: AmendOp, step: Step) -> None:
        """„Наименованието на глава единадесета, раздел II „…“ се поставя след чл. 58.“ (ДВ бр.
        95/2005, § 22 on ППЗНЗ): чл. 58, the first article of раздел II till then, is the last of
        раздел I. No word of the act changes."""
        (h,), (last,) = op.targets, op.to
        head, at = self.live(h), self.get(last)
        before = self.live((*h[:-1], h[-1].model_copy(update={"n": h[-1].n - 1}))) if h else None
        under = [n for n in self.ordered() if head is not None and n.parent == head.slug
                 and len(n.path) == 1]  # fmt: skip
        if head is None or before is None or at is None or at not in under:
            step.ok, step.reason = False, f"{path_slug(last)} does not stand under {path_slug(h)}"
            return
        for n in under[: under.index(at) + 1]:
            n.parent = before.slug
            step.touched.append(n.slug)

    def _rows_renumbered(self, op: AmendOp, change: Change, step: Step) -> None:
        """„Поредни № 151 – 203 стават съответно 153 – 205.“ of an annex whose table stands in
        its text row by row („151. | 2208 | 2208 20 16 | S200“). Of two rows with one number the
        later is the old one: the new rows were put in front of it."""
        n = self.live(op.targets[0])
        (a, b), (c, _) = (map(int, (x or "").split("-")) for x in (op.old, op.new))
        lines = (n.text if n is not None else "").split("\n")
        at = {int(m[1]): i for i, x in enumerate(lines) if (m := re.match(r"(\d+)\. \|", x))}
        if n is None or any(k not in at for k in range(a, b + 1)):
            step.ok, step.reason = False, f"rows {op.old} are not all in {path_slug(op.targets[0])}"
            return
        for k in range(a, b + 1):
            lines[at[k]] = re.sub(r"^\d+", str(k + c - a), lines[at[k]])
        n.text = "\n".join(lines)
        self._touch(n, change, step)

    def _text_part(self, op: AmendOp, change: Change, step: Step) -> None:
        """A part of an annex that stands in one text written anew, put in or struck: from the
        words ``op.old``, which it has once, to the next place of ``op.anchor`` (empty: to the
        end). With no ``op.old``, the new text goes before ``op.anchor``, or after all the rest."""
        n = self.live(op.targets[0]) if len(op.targets) == 1 else None
        if n is None:
            raise StepError("no one unit to change")
        text, first, then = n.text, op.old or "", op.anchor or ""
        for w in [first] if first else [then] if then else []:
            if text.count(w) != 1:
                raise StepError(f"„{w}“ found {text.count(w)}× in {n.slug}")
        i = text.find(first) if first else text.find(then) if then else len(text)
        j = text.find(then, i + len(first)) if then else len(text)
        if j < 0:
            raise StepError(f"„{then}“ not found after „{first}“ in {n.slug}")
        new = op.new if op.new is not None else join_lines(self._new_lines(op))
        if not i and n.path[-1].t == "item" and op.new is None:
            # "т. 3 се изменя така: „3. Посочете …“": the number is the unit's own
            new = re.sub(rf"^{n.path[-1].n}\.\s+", "", new)
        n.text = _joined(text[:i], new, text[j:])
        self._touch(n, change, step)

    def _in_running_text(self, op: AmendOp, change: Change, step: Step) -> bool:
        """„В т. 18, буква „б“ числото „20“ се заменя с „200“.“, „Точка 17 се изменя така: …“ (ДВ
        бр. 98/2018, § 32, ЗООС, приложение № 1) of an annex kept as one text: the words from the
        point's number to the next one, when the annex has both once and in their order."""
        if len(op.targets) != 1 or not in_annex(op.targets[0]) or op.heading:
            return False
        if not (op.kind.endswith("-words") or (op.kind == "replace" and not op.sentence)):
            return False
        t = op.targets[0]
        k = next((k for k in range(len(t) - 1, 0, -1) if self.live(t[:k]) is not None), 0)
        n = self.live(t[:k]) if k else None
        if n is None or any(s.t not in ("section", "item", "letter") for s in t[k:]):
            return False
        text = n.text
        i, j, closed = 0, len(text), False
        for s in t[k:]:
            got = running_span(text[i:j], s)
            if got is None:
                return False
            lo, hi, closed = got
            # the last of its list ends with the point the list is in
            closed = closed or (hi == j - i and i > 0)
            i, j = i + lo, i + hi
        if op.kind == "replace":
            new = join_lines(self._new_lines(op))
            opens = running_span(new, t[-1])
            if not closed or opens is None or opens[0] != 0:
                return False
            n.text = _joined(text[:i], new, text[j:])
            self._touch(n, change, step)
            return True
        was = replace(n)
        n.text = text[i:j].strip()
        try:
            self._words(replace(op, targets=[n.path], note="lead text"), change, step)
        except StepError:
            self.nodes[n.slug] = was
            return False
        n.text = _joined(text[:i], n.text, text[j:])
        return True

    def _new_lines(self, op: AmendOp) -> list[str]:
        lines = [x for x in op.payload if x.strip() not in ("„", "“", "“.", "“;")]
        # „ alone on a line opens the new text of a page that sets it apart
        return strip_outer_quotes(lines)

    def _decimal_point(self, op: AmendOp, change: Change, step: Step) -> bool:
        """„В приложение № 5 … т. 5.2 се изменя така: …“, „Създава се т. 2.15: …“, „В т. 2.1 след
        думата „общината“ се добавя …“ (ДВ бр. 39/2016, § 141, ИК; бр. 2/2016, § 86, ППЗАДС): a
        point numbered „5.2.“ is no unit of ours but words of an annex's раздел or point, from its
        number to the next one. False when the annex has not that number once, as it was before."""
        if len(op.targets) != 1 or not in_annex(op.targets[0]):
            return False
        said = re.sub(r"„(?:[^„“]|„[^„“]*“)*“", "„“", op.raw).strip(" „“")
        nodes = [n for n in self.subtree(op.targets[0][:1]) if n.status == "live"]
        made = re.search(
            r"(?:[Сс]ъздават?\s+се|се\s+създават?)\s+(?:нов[аи]\s+)?(?:т\.|точк[аи])\s*"
            r"(\d+(?:\.\d+)+[а-я]?(?:(?:,|\s+и)\s*\d+(?:\.\d+)+[а-я]?)*)(?:,?\s*както\s+следва)?\s*:?$",
            said,
        )
        if made:
            return self._decimal_new(
                op, re.findall(r"\d+(?:\.\d+)+[а-я]?", made[1]), nodes, change, step
            )
        m = re.findall(r"(?:\bт\.|\b[Тт]очка)\s*(\d+(?:\.\d+)+[а-я]?)(?![\d.]*\d)", said)
        if len(m) != 1:
            return False
        no = m[0]
        new = op.new if op.new is not None else join_lines(self._new_lines(op))
        found = [(n, s) for n in nodes if (s := decimal_span(n.text, no))]
        if len(found) != 1:
            return False
        n, (i, j) = found[0]
        text = n.text
        if re.search(r"(?:т\.|[Тт]очка)\s*[\d.]+[а-я]?\s+се\s+изменя\s+така", said):
            if not new.startswith(no):
                return False
            n.text = _joined(text[:i], new, text[j:])
            self._touch(n, change, step)
            return True
        if re.search(r"(?:т\.|[Тт]очка)\s*[\d.]+[а-я]?\s+се\s+(?:отменя|заличава)", said):
            n.text = _joined(text[:i], "", text[j:])
            self._touch(n, change, step)
            return True
        kind = op.kind
        if kind == "unparsed" and op.new and re.search(r"накрая\s+се\s+добавя", said):
            kind = "append-words"
        if not kind.endswith("-words"):
            return False
        was = replace(n)
        n.text = text[i:j].strip()
        try:
            self._words(replace(op, kind=kind, targets=[n.path], note="lead text"), change, step)
        except StepError:
            self.nodes[n.slug] = was
            return False
        n.text = _joined(text[:i], n.text, text[j:])
        return True

    def _decimal_new(
        self, op: AmendOp, numbers: list[str], nodes: list[Node], change: Change, step: Step
    ) -> bool:
        """„Създават се т. 2.4а и 2.14: …“ (ДВ бр. 49/2015, § 50, ППЗАДС): each after the one before
        it in its own list. ``numbers`` are all of the point the op names, „т. 2“."""
        last = op.targets[0][-1]
        if last.t != "item" or any(int(no.split(".")[0]) != last.n for no in numbers):
            return False
        lines = self._new_lines(op) if op.new is None else [op.new]
        at = [next((k for k, x in enumerate(lines) if x.startswith(f"{no}.")), -1)
              for no in numbers]  # fmt: skip
        if at[0] != 0 or at != sorted(set(at)) or any(
            decimal_span(n.text, no) for n in nodes for no in numbers
        ):  # fmt: skip
            return False
        texts = {n.slug: n.text for n in nodes}
        for no, a, b in zip(numbers, at, [*at[1:], len(lines)], strict=True):
            ends = [
                (k, s, e) for s, x in texts.items() if (g := last_before(x, no)) for k, e in [g]
            ]
            top = max((k for k, _, _ in ends), default=None)
            places = [(s, e) for k, s, e in ends if k == top]
            if len(places) != 1:
                return False
            ((s, e),) = places
            texts[s] = _joined(texts[s][:e], join_lines(lines[a:b]), texts[s][e:])
        for n in nodes:
            if n.text != texts[n.slug]:
                n.text = texts[n.slug]
                self._touch(n, change, step)
        return True

    def _part_from_pdf(self, op: AmendOp, change: Change, step: Step) -> None:
        """A part of an annex with a heading of its own and a list of points under it."""
        (t,) = op.targets
        if self.get(t) is not None or self.live(t[:-1]) is None:
            raise StepError(f"{path_slug(t)} has no place or is there already")
        root, *rest = annex_units(Annex(title="Приложение", lines=op.payload[1:]))
        enact = self._enact()
        for u in (root, *rest):
            path = (*t, *u.path[len(root.path) :])
            slug = path_slug(path)
            self.nodes[slug] = Node(
                path=path, text=join_lines(u.text_lines), heading=u.heading,
                lineage=self._fresh(), consolidation="derived",
                change=replace(change, type="inserted"), parent=path_slug(path[:-1]),
                enactment=enact, since=self.today,
            )  # fmt: skip
            step.touched.append(slug)
        self.nodes[path_slug(t)].heading = op.payload[0] or None

    def _is_area(self, op: AmendOp) -> bool:
        if op.kind != "replace" or len(op.targets) != 1 or not op.payload or op.heading:
            return False
        (t,) = op.targets
        n = self.live(t)
        return len(t) > 1 and t[0].t == "annex" and t[-1].t == "row" and (
            n is not None and is_area(n.heading))  # fmt: skip

    def _area_anew(self, op: AmendOp, change: Change, step: Step) -> None:
        """„Област 4. Природни науки, математика и информатика се изменя така: „Област 4. …““
        (ДВ бр. 15/2019, § 3 on ППЗРАСРБ): the part of the annex with its tables gives way to
        the new one (:func:`murtvi.parse.structure.area_rows`)."""
        (t,) = op.targets
        lines = [x.strip() for x in strip_outer_quotes(self._payload(op)) if x.strip()]
        old = self.live(t)
        if old is None or not lines or not is_area(lines[0]):
            raise StepError(f"the new text is not that of {path_slug(t)}")
        before = {n.slug: n for n in self.subtree(t)}
        for slug in before:
            del self.nodes[slug]
        enact = self._enact()
        for u in area_rows(t, old.parent, lines):
            prev = before.pop(u.slug, None)
            self.nodes[u.slug] = Node(
                path=u.path, text=join_lines(u.text_lines), heading=u.heading,
                lineage=prev.lineage if prev else self._fresh(), consolidation="derived",
                change=replace(change, type="amended" if prev else "inserted"),
                parent=u.parent, enactment=enact, since=prev.since if prev else self.today,
            )  # fmt: skip
            step.touched.append(u.slug)
        step.touched += list(before)

    def nearest(self, path: Path) -> Node | None:
        for k in range(len(path), 0, -1):
            if (n := self.get(path[:k])) is not None:
                return n
        return None

    # -- apply ------------------------------------------------------------------------

    def apply(self, op: AmendOp, change: Change) -> Step:
        step = Step(op=op, source=change.source, ok=True)
        resolved: AmendOp | None = None
        if op.note and "redundant" in op.note.split("; "):
            # the recipe records that an earlier law already did this (#120)
            step.warnings.append("expected no-op: an earlier law already made this change")
            return step
        if op.note and op.note.startswith(PARENT_ANEW):
            step.warnings.append(
                f"not made: {op.note.removeprefix(PARENT_ANEW)} wrote the text it is part of anew "
                "before its day"
            )
            return step
        if (
            not op.targets
            and not op.everywhere
            and op.kind in ("replace", "replace-words", "append-words", "insert-words",
                            "delete-words")
            and _ACT_TITLE_RE.search(op.raw)
        ):  # fmt: skip
            # "Наименованието на закона се изменя така: „Закон за …“" (ДВ бр. 82/2009, § 1,
            # ЗБЛД), "В наименованието на закона думата „препарати“ се заменя със „смеси“"
            # (ДВ бр. 63/2010, § 1, ЗЗВВХВС): the act's title is no unit; the act is published
            # under the title it has now (bulk.census), and the step names the change
            step.warnings.append("the act's title changed: not a unit, nothing to apply")
            return step
        if op.kind == "provision" and op.note == HEADING_MOVED:
            self._heading_after(op, step)
            return step
        if op.kind == "provision" and op.note == ROWS_RENUMBERED:
            self._rows_renumbered(op, change, step)
            return step
        if op.note == TEXT_PART:
            try:
                self._text_part(op, change, step)
            except StepError as e:
                step.ok, step.reason = False, str(e)
            return step
        if "decimal point" in (op.note or "").split("; ") and self._decimal_point(op, change, step):
            return step
        if op.kind == "provision" and op.note == "graphic image":
            # ДВ бр. 33/1999, § 2 (ЗДПНЗРБ): an annex's image to be redrawn, no words changed
            step.warnings.append("an image of an annex to be redrawn: no words change")
            return step
        if op.late and op.kind == "replace" and self.live(op.targets[0]) is None:
            op = replace(op, kind="insert")
        kept = [replace(n) for p in op.keep for n in self.subtree(p) if n.status == "live"]
        tabled = op
        try:
            tabled = self._tabled(op, change)
            zoned = self._former_sentence(tabled, change, step)
            handler = _HANDLERS.get(zoned.kind)
            if handler is None:
                raise StepError(f"op kind '{zoned.kind}' cannot be applied")
            if _is_cell_text(zoned):
                handler = ActState._cell_text
            elif zoned.kind == "insert" and zoned.note == "table row":
                handler = ActState._table_row
            elif zoned.kind == "insert" and zoned.note == ANNEX_PART:
                handler = ActState._part_from_pdf
            elif self._is_area(zoned):
                handler = ActState._area_anew
            zoned = self._zoned(zoned, change)
            zoned = self._parted(zoned)
            zoned = self._sectioned(zoned)
            zoned = self._form_point(zoned, change)
            if self.unknown_base:
                if self.assume:
                    self._assume(zoned)
                if self._arrive(zoned, change, step):
                    return step
                self._needs_words(zoned)
            resolved = self._resolved(zoned, step)
            handler(self, resolved, change, step)
            for kn in kept:
                # "§ 39 относно чл. 37, ал. 3, 4, 5 и 6 … от 1 септември 2018 г." (ДВ бр.
                # 105/2016, § 54, ЗОЗ): the article is new today, those of its paragraphs
                # that wait keep the words they had
                self.nodes[kn.slug] = kn
            self._each_named(resolved, change, step)
            if self.held and resolved.everywhere and resolved.kind.endswith("-words"):
                self._everywhere_aside(resolved, change, step)
            if resolved.kind == "insert":
                self._closing_sentences(resolved, change, step)
            if self.held and resolved.kind in ("replace", "repeal") and not resolved.sentence:
                self.drop_held_under(list(resolved.targets), step)
            if any(h.aside for h in self.held):
                self._settle_aside(step)
        except StepError as e:
            reason, asked = str(e), op
            done = False
            if (
                resolved is not None
                and handler is not None
                and reason.startswith("text not found")
                and (plain := _without_mark(op)) is not op
            ):
                asked, resolved = plain, _without_mark(resolved)
                try:
                    handler(self, resolved, change, step)
                    step.warnings.append(f"read without the mark: {reason}")
                    done = True
                except StepError as e2:
                    reason = str(e2)
            if (
                not done
                and resolved is not None
                and handler is not None
                and reason.startswith("text not found")
                and (renamed := self._before_renaming(resolved, change)) is not None
            ):
                try:
                    handler(self, renamed, change, step)
                    step.warnings.append(f"read after the renaming of the same act: {reason}")
                    asked = resolved = renamed
                    done = True
                except StepError:
                    pass
            if (
                not done
                and self.held
                and resolved is not None
                and resolved.everywhere
                and resolved.kind.endswith("-words")
                and reason.startswith("text not found")
            ):
                # the words stand in the second unit alone
                done = self._everywhere_aside(resolved, change, step)
            if not done and reason.endswith("does not exist") and not self.unknown_base:
                done = self._in_running_text(tabled, change, step)
            if not done and (
                self.ai is None
                or not self.ai.rescue(
                    self, asked, resolved=resolved, change=change, step=step, reason=reason
                )
            ):
                step.ok = False
                step.reason = reason
                # the op as its table resolved it (an annex's column read as before tables
                # were modelled is marked as then)
                self.mark_partial(tabled, change, step)
        if self.unknown_base:
            self.created.update(
                s for s in step.touched
                if (n := self.nodes.get(s)) is not None and n.change is not None
                and n.change.type in ("inserted", "renumbered")
            )  # fmt: skip
        return step

    def _before_renaming(self, op: AmendOp, change: Change) -> AmendOp | None:
        """„§ 55. Навсякъде … „МЗХП“ се заменя с „МЗГАР“. § 57. … 2. Думите „„Земя и поземлена
        собственост“ към МЗХП“ се заменят с …“ (ДВ бр. 100/1997, ППЗОЗЗ, приложения № 1 – 3): all
        the §§ of a law come into force together and quote the act as it stood before them. The
        words quoted, with the law's own renaming in them; None when it changes nothing."""
        if op.everywhere or op.kind not in ("replace-words", "delete-words", "insert-words"):
            return None

        def now(x: str | None) -> str | None:
            for old, new in self._renamed.get(change.source, []):
                if x and new not in x:
                    x = new.join(re.split(rf"(?<!\w){re.escape(old)}(?!\w)", x))
            return x

        read = replace(op, old=now(op.old), anchor=now(op.anchor))
        return None if (read.old, read.anchor) == (op.old, op.anchor) else read

    def _closing_sentences(self, op: AmendOp, change: Change, step: Step) -> None:
        """A new last буква where the one before it carried the sentences that close the whole
        point: „в) … на друго лице или. Публичноправна организация е и …“ with буква „г“
        added after „или“ (ДВ бр. 82/2023, § 26 on ЗДОИ ДР § 1, т. 4). They go to the new
        last one."""
        for t in op.targets:
            if not t or t[-1].t != "letter" or t[-1].n < 2:
                continue
            at = t[-1].n
            new = self.live(t)
            prev = self.live((*t[:-1], t[-1].model_copy(update={"n": at - 1})))
            after = (
                self.live((*t[:-1], t[-1].model_copy(update={"n": at + 1}))) if at < 30 else None
            )
            if new is None or not new.text.strip() or prev is None or after is not None:
                continue
            m = re.fullmatch(r"(.*\s(?:или|и))\.\s+([А-Я„].*)", prev.text.strip(), re.S)
            if m is None:
                continue
            prev.text = m[1]
            new.text = f"{new.text.rstrip()} {m[2]}"
            self._touch(prev, change, step)

    def _form_point(self, op: AmendOp, change: Change) -> AmendOp:
        """„В т. 1 думите „свидетелство за съдимост …“ се заменят …“ in a form with two
        numbered lists, each a row named by the line that leads it
        (:func:`murtvi.parse.structure._form_lists`; ДВ бр. 60/2018, § 34 on ППЗАДС,
        приложение № 7в): the point of the list that has it, or, when both have it, of the
        one whose point holds the words; a new point goes after the last of the list that
        has the point before it and not this one. Else the op is left as it is."""
        if not op.targets or (op.kind == "renumber" and not op.to):
            return op

        def rows(annex: Segment) -> list[Path]:
            # a form's lists, or the раздели of an annex whose points they hold („В
            # приложение № 9д, т. 2 след думите …“, ДВ бр. 13/2017, § 31 on ППЗАДС, where т.
            # 2 is in раздел I „Задължение на поръчителя“)
            return [n.path for n in self.nodes.values()
                    if n.status == "live" and len(n.path) == 2 and n.path[0] == annex
                    and n.path[1].t in ("row", "section")]  # fmt: skip

        def text(path: Path) -> str:
            return " ".join(n.text for n in self.subtree(path) if n.status == "live")

        def pick(t: Path) -> Path | None:
            if (
                len(t) < 2
                or t[0].t != "annex"
                or t[1].t != "item"
                or self.live(t) is not None
                or self._has_table(t[:1])
            ):
                return None
            rs = rows(t[0])
            if not rs:
                return None
            if op.kind == "insert" and len(t) == 2:
                prev = (t[1].n, t[1].s - 1) if t[1].s else (t[1].n - 1, 0)
                cands = [
                    r
                    for r in rs
                    if self.live((*r, *t[1:])) is None
                    and any(
                        (n.path[-1].n, n.path[-1].s) == prev
                        for n in self.nodes.values()
                        if n.status == "live" and n.path[:-1] == r and n.path[-1].t == "item"
                    )
                ]
            else:
                cands = [r for r in rs if self.live((*r, *t[1:])) is not None]
            words = [w for w in (op.old, op.anchor) if w]
            if len(cands) > 1 and words:
                cands = [r for r in cands if all(w in text((*r, *t[1:])) for w in words)]
            last = self._form_list.get((change.source, change.by_label, path_slug(t[:1])))
            if len(cands) > 1 and last in cands:
                # "1. В т. 1 думите „свидетелство за съдимост …“ се заменят … 2. Точка 9 се
                # отменя." (ДВ бр. 60/2018, § 30 on ППЗАДС, приложение № 5): the list the §
                # has just named a point of
                cands = [last]
            if len(cands) != 1:
                return None
            self._form_list[(change.source, change.by_label, path_slug(t[:1]))] = cands[0]
            return (*cands[0], *t[1:])

        for t in op.targets:
            if len(t) >= 3 and t[0].t == "annex" and t[1].t == "row" and t[1] != NAMED_ROW:
                # a list named by its words: the next point named alone is of it too
                self._form_list[(change.source, change.by_label, path_slug(t[:1]))] = t[:2]
        got = [pick(t) for t in op.targets]
        if not any(got):
            return op
        targets = [g or t for g, t in zip(got, op.targets, strict=True)]
        to = op.to
        if op.kind == "renumber" and len(op.to) == len(op.targets):
            # "Досегашните т. 4 – 6 стават съответно т. 3 – 5" in the list of the old ones
            to = [(*g[:2], *d[1:]) if g and len(d) >= 2 and d[0] == g[0] else d
                  for g, d in zip(got, op.to, strict=True)]  # fmt: skip
        return replace(op, targets=targets, to=to)

    def _sectioned(self, op: AmendOp) -> AmendOp:
        """„Досегашният раздел IV … става раздел V.“ with no глава named (ДВ бр. 24/2004, § 44
        on ЗМПВВППРБ): the раздел of the one глава that has it (precision round 11)."""
        if (
            op.kind not in ("renumber", "replace", "repeal")
            or not op.targets
            or len(op.targets[0]) != 1
            or op.targets[0][0].t != "section"
            or self.get(op.targets[0]) is not None
        ):
            return op
        seg = op.targets[0][0]
        cands = {n.path[:-1] for n in self.nodes.values()
                 if n.status == "live" and len(n.path) >= 2 and n.path[-1] == seg
                 and n.path[-2].t == "chapter"}  # fmt: skip
        if len(cands) > 1:
            # „Наименованието на раздел V се изменя така: „Държавен надзор върху дейността по
            # доброволно здравно осигуряване““ (ДВ бр. 8/2003, § 12 on ЗЗО): of the глави with a
            # раздел V, the one an amending law created (бр. 107/2002, § 77, in глава трета);
            # main renamed глава втора's раздел V „Здравноосигурителни вноски“ instead
            made = {n.path[:-1] for n in self.nodes.values()
                    if n.status == "live" and len(n.path) >= 2 and n.path[-1] == seg
                    and n.path[:-1] in cands and n.change is not None
                    and n.change.type == "inserted"}  # fmt: skip
            cands = made if len(made) == 1 else cands
        if len(cands) != 1:
            return op
        pre = cands.pop()

        def put(ts: list[Path]) -> list[Path]:
            return [(*pre, *t) if len(t) == 1 and t[0].t == "section" else t for t in ts]

        return replace(op, targets=put(list(op.targets)), to=put(list(op.to)))

    def _parted(self, op: AmendOp) -> AmendOp:
        """An act whose parts each number their chapters from „Глава първа“ (ЗПБ): a chapter
        or a раздел named without its part („Наименованието на раздел II от глава втора на
        Част втора“, ДВ бр. 70/2008, § 37; „В част втора, глава първа наименованието на раздел
        II“, бр. 100/2010, § 33) is read in the part and chapter the instruction names
        (precision round 11)."""
        if not op.targets:
            return op
        # only an act whose parts number their chapters anew: one chapter number under two
        # parts (not КЗ, whose chapters run on through its parts, some of them nested)
        seen: dict[tuple[int, int], set[int]] = {}
        for n in self.nodes.values():
            if len(n.path) == 2 and n.path[0].t == "part" and n.path[1].t == "chapter":
                seen.setdefault((n.path[1].n, n.path[1].s), set()).add(n.path[0].n)
        if not any(len(v) > 1 for v in seen.values()):
            return op
        part = chap = None
        if (mp := _PART_NAMED_RE.search(op.raw)) is not None:
            part = parse_heading(f"част {mp.group(1)}")
        for mc in _CHAPTER_NAMED_RE.finditer(op.raw):
            chap = parse_heading(f"глава {mc.group(1)}")
            break
        out: list[Path] = []
        for t in op.targets:
            if not t or t[0].t not in ("part", "chapter", "section") or self.get(t) is not None:
                out.append(t)
                continue
            segs = [x for x in t if x.t not in ("part", "chapter", "section")]
            heads = [x for x in t if x.t in ("part", "chapter", "section")]
            p_ = next((x for x in heads if x.t == "part"), part[0] if part else None)
            c_ = next((x for x in heads if x.t == "chapter"), None)
            r_ = next((x for x in heads if x.t == "section"), None)
            if c_ is None and r_ is not None and chap is not None:
                c_ = chap[0]
            if p_ is None or c_ is None:
                out.append(t)
                continue
            cand = (p_, c_, *((r_,) if r_ is not None else ()), *segs)
            parent_ok = self.get(cand[:-1]) is not None if op.kind == "insert" else True
            out.append(cand if (self.get(cand) is not None or (op.kind == "insert" and
                                                                parent_ok)) else t)  # fmt: skip
        return replace(op, targets=out) if out != list(op.targets) else op

    def _zoned(self, op: AmendOp, change: Change | None = None) -> AmendOp:
        """ "В § 1 се правят …" in an amending правилник (ДВ бр. 3/2007, § 11, ППЗДДС): a §
        named without its zone is that of the one zone that has it."""

        def zones_of(n: int, s: int) -> set[str]:
            return {
                x.path[0].zone
                for x in self.nodes.values()
                if len(x.path) == 1 and x.path[0].t == "sec" and x.path[0].zone
                and (x.path[0].n, x.path[0].s) == (n, s)
            }  # fmt: skip

        def fill(p: Path, zone: str | None = None) -> Path:
            if not p or p[0].t != "sec" or p[0].zone is not None:
                return p
            if zone is None and self.get(p[:1]) is not None:
                # a § of the act's body, outside any zone ("§ 1" of ЗАНН's глава
                # „Изменение на други закони“, beside the ДР's § 1 of 2011)
                return p
            if zone is None:
                zones = zones_of(p[0].n, p[0].s)
                if not zones and op.kind == "insert" and len(p) == 1:
                    # "Създават се параграфи 13 – 21" (ДВ бр. 101/2006, § 50, ППЗДДС): new §§
                    # follow the § before them, in its zone
                    zones = zones_of(p[0].n - 1, 0) if p[0].s == 0 else zones_of(p[0].n, 0)
                if len(zones) > 1 and op.kind == "renumber" and change is not None:
                    # "Досегашните §1 и 2 стават съответно §2а и 2б." (ДВ бр. 71/2003, § 6,
                    # ЗСКИ) the § before it created a ДР with a § 1 and 2: "досегашните" are
                    # the §§ the law found, not the ones it just made
                    zones = {
                        x.path[0].zone
                        for x in self.nodes.values()
                        if len(x.path) == 1 and x.path[0].t == "sec" and x.path[0].zone in zones
                        and (x.path[0].n, x.path[0].s) == (p[0].n, p[0].s)
                        and not (x.change and x.change.source == change.source
                                 and x.change.type == "inserted")
                    }  # fmt: skip
                if not zones and self.unknown_base:
                    # an act whose earliest text is not available: a § we hold nothing of
                    # is read in the ДР, the one zone such an act has in the corpus (ЗАНН's
                    # §§ of 1969 under „Изменение на други закони“; the kernel knows a §
                    # only in a zone)
                    zones = {"dr"}
                if len(zones) != 1:
                    return p
                zone = zones.pop()
            return (p[0].model_copy(update={"zone": zone}), *p[1:])

        if self.zone_alias:
            # "В раздела „Заключителна разпоредба“ … 1. Заглавието … „Преходни и заключителни
            # разпоредби“ … 3. Досегашният § 1 става § 4" (ДВ бр. 87/1995): the zone retitled
            def alias(p: Path) -> Path:
                if (p and p[0].t == "sec" and p[0].zone in self.zone_alias
                        and not any(n.path[0].zone == p[0].zone for n in self.nodes.values()
                                    if n.path and n.path[0].t == "sec")):  # fmt: skip
                    return (p[0].model_copy(update={"zone": self.zone_alias[p[0].zone]}), *p[1:])
                return p

            op = replace(op, targets=[alias(t) for t in op.targets], to=[alias(t) for t in op.to])
        held = {n.path[0].zone for n in self.nodes.values() if n.path and n.path[0].t == "sec"}
        if "pzr" not in held and op.kind != "insert":
            # "В преходните и заключителните разпоредби в § 4, ал. 2 думите …" (ДВ бр. 117/2026,
            # § 53, ЗМР): the act has „Заключителни разпоредби“ alone, and its § 4 is there
            def one(p: Path) -> Path:
                if not p or p[0].t != "sec" or p[0].zone != "pzr":
                    return p
                qs = [(p[0].model_copy(update={"zone": z}), *p[1:]) for z in ("pr", "zr")]
                there = [q for q in qs if self.get(q) is not None]
                return there[0] if len(there) == 1 else p

            op = replace(op, targets=[one(t) for t in op.targets])
        made: str | None = None
        if op.kind == "insert" and (
            zr := re.search(
                r"(?:се\s+създава(?:т)?|[Сс]ъздава(?:т)?\s+се)\b[^„:]*?„([^“]*разпоредб[аи])“",
                op.raw,
            )
        ):
            # "След чл. 14 се създават „Допълнителни разпоредби“ с нови § 1 и 2:" (ДВ бр.
            # 71/2003, § 5, ЗСКИ), in an act whose ПЗР has a § 1 too: the zone created; "Създава
            # се нов § 1 като „Допълнителна разпоредба“:" (ДВ бр. 33/2000, § 40, ЗТТИ)
            made = parse_zone(zr.group(1))
        targets: list[Path] = []
        for t in op.targets:
            got = fill(t, made)
            if (
                got is t
                and op.kind == "insert"
                and targets
                and t
                and t[0].t == "sec"
                and targets[-1]
                and targets[-1][0].t == "sec"
                and targets[-1][0].zone
            ):
                got = fill(t, targets[-1][0].zone)  # the next of the new §§, the same zone
            targets.append(got)
        z = next((t[0].zone for t in targets if t and t[0].t == "sec"), None)
        to = [fill(t, z) for t in op.to]
        if targets == list(op.targets) and to == list(op.to):
            return op
        return replace(op, targets=targets, to=to)

    def _no_para(self, t: Path) -> Path:
        """ "В чл. 1, ал. 1 … се създава нова т. 7" (ДВ бр. 8/2023, § 1, ЗПФИ), where чл. 1
        has no алинеи: its points are the article's own."""
        if (
            len(t) >= 3
            and t[0].t == "art"
            and t[1].t == "para"
            and t[1].n == 1
            and t[1].s == 0
            and self.get(t[:2]) is None
            and self.live(t[:1]) is not None
            and not any(
                len(n.path) > 1 and n.path[0] == t[0] and n.path[1].t == "para"
                for n in self.nodes.values()
            )
        ):
            return (t[0], *t[2:])
        return t

    def _resolved(self, op: AmendOp, step: Step) -> AmendOp:
        """Targets as they exist: an elided ал. ("В чл. 6, т. 1" where only ал. 1 has
        points) is filled in when exactly one reading names a unit; "в текста преди
        т. 1" becomes the lead-in of т. 1's parent."""
        if any(len(t) >= 3 and t[1].t == "para" for t in [*op.targets, *op.to]):
            op = replace(op, targets=[self._no_para(t) for t in op.targets],
                         to=[self._no_para(t) for t in op.to])  # fmt: skip
        if op.kind in ("insert", "renumber"):
            return op
        if op.ranges:
            op = replace(op, targets=self._range_members(op), ranges=[])
        lead = bool(op.note and "lead text" in op.note)
        out: list[Path] = []
        for t in op.targets:
            r = self._resolve(t, step)
            out.append(r[:-1] if lead and len(r) > 1 else r)
        return replace(op, targets=out)

    def _paraless(self, targets: list[Path]) -> Node | None:
        """The article that new алинеи from ал. 2 on go into, if it has none yet but has
        text or points of its own: "Създава се ал. 2" there makes its text ал. 1."""
        t0 = targets[0]
        if len(t0) < 2 or t0[-1].t != "para" or t0[-1].n < 2 or t0[-1].s:
            return None
        if not all(len(t) == len(t0) and t[:-1] == t0[:-1] and t[-1].t == "para" for t in targets):
            return None
        art = self.live(t0[:-1])
        if art is None or art.path[-1].t not in ("art", "sec"):
            return None
        kids = [n for n in self.nodes.values() if n.status == "live" and n.parent == art.slug]
        if any(k.path[-1].t == "para" for k in kids):
            return None
        if any(
            (old := self.get((*art.path, Segment(t="para", n=k)))) is not None
            and not (
                # „Параграф 3 … се отменя и се създава нов параграф 3“ (ДВ бр. 28/1992, § 32,
                # ЗСПЗЗ), one text without алинеи; бр. 45/1995, § 21 then adds ал. 2, 3 и 4: the
                # алинеи went with the § before, by the same law that wrote the text
                art.text
                and art.change is not None
                and old.change is not None
                and art.change.source == old.change.source
            )
            for k in (1, 2)
        ):
            return None  # it had алинеи once: they were repealed, not never there
        return art if (art.text or any(k.path[-1].t == "item" for k in kids)) else None

    def _elided_para(self, targets: list[Path]) -> list[Path] | None:
        """ "В § 1 … се създават т. 95 – 98" (ДВ бр. 51/2022, § 21, ЗПФИ ДР) after бр. 25/2022
        made § 1's text its ал. 1: the points go on the list they continue, the one алинея
        whose last point is the one before them."""
        t0 = targets[0]
        if len(t0) < 2 or t0[-1].t != "item" or self.live(t0[:-1]) is None:
            return None
        parent = t0[:-1]
        if any(n.status == "live" and n.path[:-1] == parent and n.path[-1].t == "item"
               for n in self.nodes.values()):  # fmt: skip
            return None
        prev = t0[-1].n - 1
        paras = {
            n.path[: len(parent) + 1]
            for n in self.nodes.values()
            if n.status == "live" and len(n.path) == len(parent) + 2
            and n.path[: len(parent)] == parent and n.path[len(parent)].t == "para"
            and n.path[-1].t == "item" and n.path[-1].n == prev and n.path[-1].s == 0
        }  # fmt: skip
        if len(paras) != 1 or not all(len(t) == len(t0) and t[:-1] == parent for t in targets):
            return None
        (para,) = paras
        return [(*para, t[-1]) for t in targets]

    def _moved_today(self, targets: list[Path]) -> list[Path] | None:
        """ "В чл. 1, ал. 2 се създават т. 8 и 9" (ДВ бр. 54/2025, § 7, ЗКИ), in force on
        1.01.2026, the day бр. 70/2024 makes ал. 2 ал. 3 and creates a new ал. 2 with no
        points: the points continue the list of the unit renumbered that day, whose last
        point is the one before them."""
        t0 = targets[0]
        if len(t0) < 2 or t0[-1].t != "item" or t0[-1].n < 2 or t0[-1].s != 0:
            return None
        parent = t0[:-1]
        if self.live(parent) is None or not all(t[:-1] == parent for t in targets):
            return None
        prev = (*parent, t0[-1].model_copy(update={"n": t0[-1].n - 1}))
        if self.live(prev) is not None or self.get(t0) is not None:
            return None
        moved = [
            n for n in self.nodes.values()
            if n.status == "live" and n.since == self.today and n.change is not None
            and n.change.type == "renumbered" and n.change.prev == parent
        ]  # fmt: skip
        if len(moved) != 1:
            return None
        dst = moved[0].path
        if self.live((*dst, prev[-1])) is None or self.get((*dst, t0[-1])) is not None:
            return None
        return [(*dst, t[-1]) for t in targets]

    def _nested_heading(self, t: Path) -> Path | None:
        """ "Досегашният дял четвърти … се отменя" (ДВ бр. 25/2022, § 38, ЗПФИ), with no част
        named: the one дял четвърти of the act, wherever it nests ("chast-2/dyal-4")."""
        if len(t) != 1 or RANK[t[0].t] >= 0 or t[0].t == "part":
            return None
        hits = [n.path for n in self.nodes.values()
                if len(n.path) > 1 and n.path[-1] == t[0]
                and all(RANK[x.t] < 0 for x in n.path)]  # fmt: skip
        return hits[0] if len(hits) == 1 else None

    def _range_members(self, op: AmendOp) -> list[Path]:
        """The targets, each lettered range („чл. 388с – 388ч“) filled with the units the
        act has between its ends, in order (#33)."""
        out = list(op.targets)
        for a, b in op.ranges:
            lo, hi = (a[-1].n, a[-1].s), (b[-1].n, b[-1].s)
            inner = sorted(
                (n.path for n in self.nodes.values()
                 if len(n.path) == len(a) and n.path[:-1] == a[:-1] and n.path[-1].t == a[-1].t
                 and lo < (n.path[-1].n, n.path[-1].s) < hi
                 # a unit already repealed is not among the members ("глава 31а с чл. 411а –
                 # 411е се отменя" after чл. 411г went in 2015, НПК)
                 and n.status == "live"),
                key=lambda p: (p[-1].n, p[-1].s),
            )  # fmt: skip
            if a in out:
                k = out.index(a) + 1
                out[k:k] = [p for p in inner if p not in out]
            if op.kind == "repeal":
                # "Членове 45а – 45в се отменят." (ДВ бр. 22/2010, § 39, ЗКВНВП), where чл. 45в
                # went in 2007: an end already repealed is no member, as one inside is not
                ends = [e for e in (a, b) if (n := self.get(e)) is not None and n.status == "live"]
                if ends or inner:
                    out = [
                        p for p in out
                        if p not in (a, b) or p in ends
                    ]  # fmt: skip
        return out

    def _resolve(self, t: Path, step: Step) -> Path:
        if self.get(t) is not None:
            return t
        if (h := self._nested_heading(t)) is not None:
            return h
        if (
            len(t) == 2
            and t[0].t == "art"
            and (t[1].t, t[1].n, t[1].s) == ("para", 1, 0)
            and self.live(t[:1]) is not None
            and not any(
                len(n.path) > 1 and n.path[0] == t[0] and n.path[1].t == "para"
                for n in self.nodes.values()
            )
        ):
            # "В чл. 89, ал. 1 изречение първо се изменя така: …" (ДВ бр. 33/2016, § 26, ЗБН),
            # where чл. 89 has no алинеи: its text is the one алинея the law means
            step.warnings.append(f"{path_slug(t)} read as {path_slug(t[:1])} (no алинеи)")
            return t[:1]
        for i in range(1, len(t)):
            if t[i].t == "item" and t[i - 1].t in ("art", "sec"):
                head = t[:i]
                cands = [
                    (*head, n.path[i], *t[i:])
                    for n in self.nodes.values()
                    if len(n.path) == i + 1 and is_prefix(head, n.path) and n.path[i].t == "para"
                ]
                cands = [c for c in cands if self.get(c) is not None]
                if len(cands) == 1:
                    step.warnings.append(
                        f"{path_slug(t)} read as {path_slug(cands[0])} (elided ал.)"
                    )
                    return cands[0]
            # "В чл. 51, ал. 2 буква „б“ се изменя така:" (ДВ бр. 12/2021, § 19, ЗКИ), where
            # only т. 2 of ал. 2 has letters: the point is elided
            if t[i].t == "letter" and t[i - 1].t in ("art", "para", "sec"):
                head = t[:i]
                cands = [
                    (*head, n.path[i], *t[i:])
                    for n in self.nodes.values()
                    if n.status == "live" and len(n.path) == i + 1 and is_prefix(head, n.path)
                    and n.path[i].t == "item"
                ]  # fmt: skip
                cands = [c for c in cands if (x := self.get(c)) is not None and x.status == "live"]
                if len(cands) == 1:
                    step.warnings.append(
                        f"{path_slug(t)} read as {path_slug(cands[0])} (elided т.)"
                    )
                    return cands[0]
        return t

    def _assume(self, op: AmendOp) -> None:
        """Put in the units ``op`` names that the act had before its first text we hold
        (see :attr:`unknown_base`): an insertion's parent, any other op's targets. A unit is
        put in only where its nearest unit in the state has unknown words (or it is an
        article, a § or a heading of the act itself), so a unit a known text left out stays
        missing and the op fails as it should."""
        if op.kind == "insert" and not op.sentence:
            paths = [t[:-1] for t in op.targets if len(t) > 1]
        else:
            paths = list(op.targets)
        for p in paths:
            if not p or self.get(p) is not None or path_slug(p) in self.created:
                continue
            k = len(p) - 1
            while k > 0 and self.get(p[:k]) is None:
                k -= 1
            top = self.get(p[:k]) if k else None
            if top is not None and not (top.unknown and top.status == "live"):
                continue
            for j in range(max(k, 0) + 1, len(p) + 1):
                q = p[:j]
                if path_slug(q) in self.created:
                    break
                self.put_unknown(q)
                self.assumed.append(q)

    def put_unknown(self, q: Path) -> None:
        """Put in a unit of the act whose words are unknown (see :attr:`unknown_base`)."""
        self.nodes[path_slug(q)] = Node(
            path=q,
            text="",
            lineage=self._fresh(),
            consolidation="partial",
            change=Change("seed", self.unknown_source),
            parent=path_slug(q[:-1]) if len(q) > 1 else None,
            unknown=True,
        )

    def _arrive(self, op: AmendOp, change: Change, step: Step) -> bool:
        """An op on words of a unit that takes out words no source we hold prints: the unit's
        words are known from here on (:attr:`arrives`)."""
        if len(op.targets) != 1:
            return False
        n = self.live(op.targets[0])
        text = self.arrives.get((change.source, op.unit, n.slug)) if n is not None else None
        if n is None or text is None:
            return False
        n.text, n.unknown, n.consolidation = text, False, "derived"
        self._touch(n, change, step)
        step.arrived = True
        step.warnings.append(f"the words of {n.slug} are known from this step on")
        return True

    def _needs_words(self, op: AmendOp) -> None:
        """An op on words cannot be checked or applied in a unit whose words are unknown."""
        if not (op.kind.endswith("-words") or op.sentence):
            return
        for t in op.targets:
            n = self.get(t)
            if n is not None and n.unknown:
                raise StepError(f"the words of {n.slug} before the earliest text held are unknown")

    def mark_partial(self, op: AmendOp, change: Change, step: Step) -> None:
        """The op could not be applied: what we hold for its target is now stale."""
        seen: set[str] = set()
        for t in [*op.targets, *op.to]:
            n = self.nearest(t)
            if n is None or n.slug in seen:
                continue
            seen.add(n.slug)
            n.consolidation = "partial"
            n.change = replace(change, type="amended")
            step.touched.append(n.slug)

    # -- op implementations -----------------------------------------------------------

    def _scope(self, op: AmendOp, change: Change | None = None) -> list[Node]:
        if op.everywhere and not op.targets:
            left = {n.slug for e in op.exclude for n in [*self.subtree(e), *self._members(e)]}
            return [n for n in self.ordered() if n.status == "live" and n.slug not in left
                    and not _written_by(n, change, self.today)
                    and (not op.texts_of or (n.change is not None
                                             and n.change.source in op.texts_of))
                    and not _quoted_in_an_order(n.text, op.old)]  # fmt: skip
        if not op.targets:
            raise StepError("no target unit")
        out: list[Node] = []
        targets = op.targets
        if op.everywhere and op.note and EXCEPTED_NOTE in op.note:
            targets = [t for t in op.targets if self.live(t) is not None] or op.targets
        for t in targets:
            if self.live(t) is None:
                raise StepError(f"target {path_slug(t)} does not exist")
            out += [n for n in self.subtree(t) if n.status == "live"]
            if op.everywhere:
                # "в глава втора навсякъде думата …": the units under the heading too
                out += [n for n in self._members(t) if n.status == "live"]
        if op.everywhere:
            out = [n for n in out if not _written_by(n, change, self.today)]
        return out

    def _occurrences(self, nodes: list[Node], needle: str, op: AmendOp) -> list[tuple[Node, int]]:
        """(node, index) of every occurrence of ``needle`` in scope, honouring
        "изречение второ"."""
        which = op.sentence
        hits: list[tuple[Node, int]] = []
        if op.note and "lead text" in op.note:
            nodes = [n for n in nodes if any(n.path == t for t in op.targets)]
            which = None
        if op.heading:
            nodes = [n for n in nodes if any(n.path == t for t in op.targets)]
            for n in nodes:
                h = n.heading or ""
                want = needle
                if _capitals(h) and not needle.isupper():
                    # "след думата „лица“" in the heading "ВЕЩИ ЛИЦА" (ДВ бр. 21/2014, § 6):
                    # a heading set in capitals matches the words in any case; so does
                    # "думата „Размер“" in "РАЗМЕР НА ОКОНЧАТЕЛНИЯ ДАНЪК ПО ГЛАВА шеста" (ДВ
                    # бр. 113/2007, § 33, ЗДДФЛ), set in capitals but for a word or two
                    h, want = h.lower(), needle.lower()
                if op.kind == "insert-words" and h.startswith(needle.capitalize()):
                    # "след думата „прекратяване“" in "Прекратяване на изпълнението" (бр. 86/2017)
                    h = needle[:1] + h[1:]
                if (
                    h.find(want) == -1
                    and sum(x.isupper() for x in h) > sum(x.islower() for x in h)
                    and h.lower().find(want.lower()) != -1
                ):
                    # "ВНОС НА ВЕЩЕСТВА и ПРЕПАРАТИ" after "запетаята … се заменя със съюза
                    # „и“" (ДВ бр. 114/2003, § 22, ЗЗВВХВС): a heading in capitals, a word of
                    # it put in lower case by the step before
                    h, want = h.lower(), want.lower()
                at, i = [], h.find(want)
                while i != -1:
                    at.append(i)
                    i = h.find(want, i + len(want))
                # "В заглавието съюзът „и“ се заменя със запетая" in "Прием в професионалните
                # училища …" (ДВ бр. 50/2010, § 56, ЗПОО чл. 25): the word, not the letter
                whole = [i for i in at if not _cuts_word(h, i, want)]
                hits += [(n, i) for i in whole or at]
            return hits
        for n in nodes:
            lo, hi = 0, len(n.text)
            if which and nodes and n is nodes[0]:
                span = _sentence_span(n.text, which)
                if span is None:
                    continue
                lo, hi = span
            elif which:
                continue
            # Latin and Cyrillic look-alikes compare equal ("OB, L 139/1" in ДВ against
            # "ОВ, L 139/1" in the text); the fold is per character, so indices hold
            text, ndl = _fold(n.text), _fold(needle)
            i = text.find(ndl, lo)
            unit = bool(op.note and "unit symbol" in op.note)
            while i != -1 and i + len(ndl) <= hi:
                if (
                    not _cuts_number(text, i + len(ndl), ndl)
                    and not _cuts_word(text, i, ndl)
                    and (not unit or re.search(r"\d\s?$", text[max(0, i - 2) : i]))
                ):
                    hits.append((n, i))
                i = text.find(ndl, i + len(ndl))
        if needle[:1].isalpha():
            # „думите „дентален център“ се заличават“ (ДВ бр. 59/2010, § 5, ЗЛЗ чл. 8) of
            # „дентален център и медико-дентален център“: the words themselves, not the end
            # of a compound; a compound alone is what the instruction means
            alone = [(n, i) for n, i in hits if not re.search(r"[^\W\d]-$", n.text[:i])]
            hits = alone or hits
        for t, named in op.exclude_sentences:
            # "В останалите текстове на закона …": not the sentence another point names
            hits = [(n, i) for n, i in hits if n.path != t or (sp := _sentence_span(n.text, named))
                    is None or not sp[0] <= i < sp[1]]  # fmt: skip
        return hits

    @staticmethod
    def _other_quotes(scope: list[Node], needle: str) -> str | None:
        """The words with their „ and “ wherever the text puts them, if exactly one place
        matches; a quote left open at its end takes the “ that follows. Failing that, an
        inner quote may also close after any word: „Фонд „Републиканска пътна
        инфраструктура към министъра на финансите“ for "Фонд „Републиканска пътна
        инфраструктура“ към министъра на финансите" (ДВ бр. 69/2008, § 5, ЗП чл. 19)."""
        split = re.split(r"[„“]", needle)
        for loose in (False, True):
            parts = [re.escape(x) for x in split]
            if loose:
                parts = [re.sub(r"(?:\\ )+", "“?\\\\s+", p) for p in parts]
            rx = re.compile(r"[„“]?".join(parts))
            found: set[str] = set()
            for n in scope:
                for m in rx.finditer(n.text):
                    got = m.group(0)
                    if got.count("„") > got.count("“") and n.text[m.end() : m.end() + 1] == "“":
                        got += "“"
                    found.add(got)
            if found:
                return found.pop() if len(found) == 1 else None
        return None

    def _other_ending(self, scope: list[Node], needle: str, op: AmendOp) -> str | None:
        """The words with one of them (of 6+ letters) ending otherwise, if the unit has
        exactly one such place; else None."""
        words = needle.split()
        found: set[str] = set()
        for k, w in enumerate(words):
            if len(w) < 6 or not w.isalpha():
                continue
            parts = [re.escape(x) for x in words]
            parts[k] = re.escape(w[:-3]) + r"[а-яА-Я]{0,6}"
            rx = re.compile(r"(?<![а-яА-Я])" + r"\s+".join(parts) + r"(?![а-яА-Я])")
            for n in scope:
                found |= {m.group(0) for m in rx.finditer(n.text) if m.group(0) != needle}
        if len(found) != 1:
            return None
        (got,) = found
        return got if len(self._occurrences(scope, got, op)) == 1 else None

    def _first_only_meant_all(self, op: AmendOp, step: Step) -> None:
        """A later law changes "навсякъде" in a unit words that hold what an earlier change
        put in, and the earlier change, written without „навсякъде“, was applied to the
        first of several occurrences: the later law reads it as made everywhere. ЗГ чл. 56,
        ал. 1: ДВ бр. 13/2017 „думите „т. 4, 5 и 6“ се заменят с „т. 4 – 7““ (twice in the
        text before т. 1), then ДВ бр. 83/2018 „навсякъде думите „чл. 54, ал. 1, т. 1 и 2,
        т. 3, буква „ж“, т. 4 – 7“ се заменят …“. The earlier change is made at the other
        occurrences too, with a warning."""
        assert op.old is not None
        for n in self._scope(op):
            for was, put in self.first_only.get(n.slug, []):
                if put not in op.old:
                    continue
                alt = op.old.replace(put, was)
                if alt != op.old and alt in n.text:
                    n.text = n.text.replace(alt, op.old)
                    step.warnings.append(
                        f"„{was}“ → „{put}“ made at its other occurrences in {n.slug}: the "
                        "later law changes them everywhere as changed"
                    )

    def _each_named(self, op: AmendOp, change: Change, step: Step) -> None:
        """ "в чл. 15, ал. 3, чл. 16, ал. 3 и чл. 17, ал. 3 думите „глава трета, раздел I от …“
        се заменят с „…“" (ДВ бр. 30/2006, § 68, ЗКФН), where чл. 15 has "Глава трета, раздел
        I": every unit named is to change. A unit the words were not found in, while the
        others had them, is read again by itself (another case, ending or spacing); if it has
        no such words it is kept in ``step.missed``, never passed over in silence."""
        if op.everywhere or op.heading or len(op.targets) < 2 or not op.kind.endswith("-words"):
            return
        for t in op.targets:
            if not t or any(is_prefix(t, parse_slug(x)) for x in step.touched):
                continue
            if (n := self.live(t)) is None:
                continue
            if "съответно" not in op.raw:
                with contextlib.suppress(StepError):
                    self._words(replace(op, targets=[t]), change, step)
                    continue
            step.missed.append(n.path)

    def _words(self, op: AmendOp, change: Change, step: Step) -> None:
        """The words of the units named. "В т. 1 след думите „да е единствено“ се поставя точка и
        текстът докрая се заличава" (ДВ бр. 44/2023, § 2, ППЗСП чл. 10), where the text went on
        „… и е в размер:“ with letters: the letters are the rest of that sentence."""
        opened = [
            n
            for t in op.targets
            if op.kind == "delete-words" and op.note == "to end" and op.new == "."
            and not op.sentence and (n := self.get(t)) is not None
            and n.text.rstrip().endswith(":")
        ]  # fmt: skip
        self._words_or_near(op, change, step)
        for n in opened:
            if n.text.rstrip().endswith("."):
                for x in self.subtree(n.path):
                    if x is not n and x.status == "live":
                        x.status = "repealed"
                        self._touch(x, change, step, "repealed")

        if op.kind == "delete-words":
            self._struck_whole(change, step)

    def _struck_whole(self, change: Change, step: Step) -> None:
        """ "Навсякъде в правилника думите „удостоверение за наличие или липса на …“ се
        заличават" (ДВ бр. 13/2017, § 39, ППЗАДС): чл. 114, ал. 1, т. 7 was those words and
        nothing else, and only its „;“ was left. A unit with no word of its own and none under
        it is in force no longer; its number stays."""
        for slug in step.touched:
            n = self.live(parse_slug(slug))
            if n is None or n.heading or n.path[-1].t == "annex" or re.search(r"\w", n.text):
                continue
            if all(x is n or x.status != "live" for x in self.subtree(n.path)):
                n.status, n.text = "repealed", ""
                self._touch(n, change, step, "repealed")

    def _words_or_near(self, op: AmendOp, change: Change, step: Step) -> None:
        try:
            self._words_scoped(op, change, step)
        except StepError:
            if (
                op.kind == "replace-words"
                and op.old
                and op.new
                and (pre := re.match(r"(?:по|на|в|от)\s+", op.old)) is not None
                and op.new.startswith(pre.group(0))
            ):
                # "думите „по чл. 25, ал. 8“ се заменят с „по чл. 25, ал. 9“" in "по реда на чл.
                # 25, ал. 8" (ДВ бр. 6/2010, § 6, т. 3, ППЗДДС чл. 12, ал. 8): the words after
                # the shared preposition
                k = pre.end()
                self._words_scoped(replace(op, old=op.old[k:], new=op.new[k:]), change, step)
                step.warnings.append(f"„{op.old}“ read as „{op.old[k:]}“")
                return
            if op.kind == "delete-words" and op.old and self._struck_from_list(op, change, step):
                return
            if (
                op.note == "ks-voided-words"
                and op.kind == "delete-words"
                and op.old
                and self._voided_span(op, change, step)
            ):
                return
            if (
                op.kind == "replace-words"
                and (ao := re.fullmatch(r"ал\.\s*(\d+[а-я]?)", (op.old or "").strip()))
                and (an := re.fullmatch(r"ал\.\s*(\d+[а-я]?)", (op.new or "").strip()))
                and len(op.targets) == 1
                and (one := self.live(op.targets[0])) is not None
                and re.match(rf"Алинея\s+{ao[1]}\b", one.text)
            ):
                # "Досегашната ал. 4 става ал. 5 и в нея думите „ал. 3“ се заменят с „ал. 4“"
                # (ДВ бр. 38/2018, § 36, т. 4, ЗЕ чл. 100) in "Алинея 3 не се прилага …": the
                # word written out at the head of the sentence
                one.text = re.sub(r"^Алинея\s+\d+[а-я]?", f"Алинея {an[1]}", one.text)
                self._touch(one, change, step)
                step.warnings.append(f"„{op.old}“ read as „Алинея {ao[1]}“ (opens the text)")
                return
            if (
                op.kind == "replace-words"
                and op.old
                and op.new
                and (mo := re.fullmatch(r"(ал|т|чл)\.\s*(\d+[а-я]?)", op.old.strip()))
                and (mn := re.fullmatch(r"(ал|т|чл)\.\s*(\d+[а-я]?)", op.new.strip()))
                and mo.group(1) == mn.group(1)
            ):
                # "думите „ал. 19“ се заменят с „ал. 21“" in "по ал. 10, 13 и 19" (ДВ бр.
                # 102/2018, ЗЛПХМ чл. 259): the number in a list after one "ал."
                rx = re.compile(
                    rf"(?<![\w.]){mo.group(1)}\.\s*(?:\d+[а-я]?\s*(?:,|\bи\b|\bили\b)\s*)+"
                    rf"{re.escape(mo.group(2))}(?![\dа-я])"
                )
                hits = {m.group(0) for n in self._scope(op) for m in rx.finditer(n.text)}
                if len(hits) == 1:
                    (was,) = hits
                    now = was[: -len(mo.group(2))] + mn.group(2)
                    self._words_scoped(replace(op, old=was, new=now), change, step)
                    step.warnings.append(f"„{op.old}“ read in „{was}“")
                    return
            if not (
                op.sentence
                and op.kind == "replace-words"
                and op.old
                and op.targets
                and any(len(n.path) > len(t) for t in op.targets for n in self.subtree(t))
            ):
                raise
            # "В т. 68а, изречение второ навсякъде думите „чл. 80, т. 1“ се заменят с …" (ДВ
            # бр. 17/2020, § 124, ЗТ (2013)), where т. 68а's second sentence is in its букви:
            # the words in the unit and the units under it
            self._words_scoped(replace(op, sentence=None), change, step)
            step.warnings.append(f"изречение {op.sentence}: the words are under the unit")

    def _voided_span(self, op: AmendOp, change: Change, step: Step) -> bool:
        """Words a КС ruling voids, quoted loosely: „по Закона за конфискуване … по чл. 56 от
        Наредба-закон за снабдяване … бр. 62 от 1988 г.)“ for the text's „… от
        Наредбата-закон …“ (КС Решение № 4/1998 on the words ЗОСОИ added to ЗВСВОНИ чл. 2, ал.
        1). The words from the quote's first five to its last four, once in the unit, about
        as long as the quote; an „и“ left before a comma goes with them."""
        assert op.old is not None
        words = op.old.split()
        if len(words) < 12:
            return False
        head, tail = " ".join(words[:5]), " ".join(words[-4:])
        hits = []
        for n in self._scope(op):
            i = n.text.find(head)
            while i >= 0:
                j = n.text.find(tail, i)
                if j >= 0:
                    hits.append((n, i, j + len(tail)))
                i = n.text.find(head, i + 1)
        if len(hits) != 1:
            return False
        n, i, j = hits[0]
        if not 0.8 <= (j - i) / len(op.old) <= 1.25:
            return False
        if n.text[:i].endswith(" и ") and n.text[j:].lstrip().startswith(","):
            i -= 2
        if tail_ := re.match(r"(?:то|та|те|ът|ят)\b", n.text[j:]):
            # "… и благоустройство“" of "… и благоустройството" (КС Решение № 3/2025, ДВ бр.
            # 37/2025, ЗОЗЗ чл. 2, ал. 4): the last word goes with its article
            j += tail_.end()
        n.text = _tidy(n.text[:i] + n.text[j:])
        self._touch(n, change, step)
        step.warnings.append("the voided words quoted loosely: the span from their first words "
                             "to their last")  # fmt: skip
        return True

    def _struck_from_list(self, op: AmendOp, change: Change, step: Step) -> bool:
        """„думите „чл. 115, ал. 1, т. 2, чл. 116, ал. 2 и чл. 249, ал. 5, т. 3“ се заличават“
        from „чл. 14, ал. 1, т. 2, чл. 115, …, чл. 116, ал. 2, чл. 183, ал. 2, т. 3 и чл. 249,
        ал. 5, т. 3, които …“ (ДВ бр. 60/2015, § 45, ЗГ ПЗР § 42, т. 2; AI review round 5):
        a later law put a citation among them; each is struck from the list, which keeps its
        „и“ before its last member."""
        assert op.old is not None
        members = re.split(r",\s+(?=чл\.)|\s+и\s+(?=чл\.)", op.old.strip())
        if len(members) < 2 or not all(m.startswith("чл.") for m in members):
            return False
        nodes = [n for n in self._scope(op) if all(n.text.count(m) == 1 for m in members)]
        if len(nodes) != 1:
            return False
        (n,) = nodes
        t = n.text
        spots = sorted(((t.index(m), m) for m in members), reverse=True)
        and_at: int | None = None
        for at, m in spots:
            end = at + len(m)
            if t[max(0, at - 2) : at] == ", ":
                t = t[: at - 2] + t[end:]
            elif t[max(0, at - 3) : at] == " и ":
                t = t[: at - 3] + t[end:]
                and_at = at - 3 if and_at is None else and_at - (end - at + 3)
            elif t[end : end + 2] == ", ":
                t = t[:at] + t[end + 2 :]
            else:
                return False
        if and_at is not None:
            head = t[:and_at]
            k = head.rfind(", чл.")
            if k >= 0 and " и чл." not in head[k:]:
                t = head[:k] + " и" + head[k + 1 :] + t[and_at:]
        n.text = t
        self._touch(n, change, step)
        step.warnings.append(f"„{op.old}“ struck from a list another law added to")
        return True

    def _words_scoped(self, op: AmendOp, change: Change, step: Step) -> None:
        if (
            op.everywhere
            and not op.targets
            and op.kind in ("replace-words", "delete-words")
            and op.old
            and _balanced(op.old)
        ):
            # "Навсякъде в закона думите „Министерството на земеделието, храните и горите“ се
            # заменят с „Министерството на земеделието“" (ДВ бр. 102/2022, § 104, ЗЦОРХВ) in an
            # act whose text never got the name the words quote (a renaming made by a general
            # rule, or one form of several the instruction lists): there is nothing to change.
            # The step is applied as nothing and says so; it touches no unit.
            missed: StepError | None = None
            try:
                self._words_any(op, change, step)
            except StepError as e:
                if not str(e).startswith("text not found"):
                    raise
                missed = e
            if self._same_words_otherwise(op, change, step) or missed is None:
                if op.kind == "replace-words" and op.new:
                    self._renamed.setdefault(change.source, []).append((op.old, op.new))
                return
            step.warnings.append(f"no occurrence in the act, nothing changed: {missed}")
            alike = {
                n.slug: got for n in self._scope(op, change)
                if (got := left_standing(n.text, op.old, op.new or "", op.raw))
            }  # fmt: skip
            if alike:
                step.warnings.append(
                    f"„{op.old}“ stands in another form, left unchanged: "
                    + "; ".join(f"{k} „{v}“" for k, v in list(alike.items())[:5])
                )
            return
        self._words_or_heading(op, change, step)

    def _same_words_otherwise(self, op: AmendOp, change: Change, step: Step) -> bool:
        """„Навсякъде … думите „Министърът на земеделието, храните и горите“ и „министъра на
        …“ се заменят“ (ДВ бр. 9/2024, § 63, ППЗСПЗЗ) in "При настъпване на … министърът на
        земеделието, храните и горите издава заповед": the same name in a form the list leaves
        out. Only another case or another article on a first word the new words keep
        (``amend.forms``); a form the instruction names is its own op's; a longer name and
        words the instruction quotes with more around them are not touched."""
        if op.kind != "replace-words" or not op.old or not op.new or op.note or op.sentence:
            return False
        named = quoted(op.raw)
        longer = [x for x in named if len(x) > len(op.old)]
        found: dict[str, str] = {}
        kept: dict[str, list[Path]] = {}
        for n in self._scope(op, change):
            for text in (n.text, n.heading or ""):
                for got, put in same_words(text, op.old, op.new).items():
                    if _fold(got) in {_fold(x) for x in (*named, op.old)}:
                        continue
                    if _quoted_in_an_order(text, got) or _quoted_of_another_act(text, got):
                        kept.setdefault(got, []).append(n.path)
                        found.setdefault(got, put)
                        continue
                    found[got] = put
                    after = [text[m.end() :] for m in re.finditer(re.escape(got), text)]
                    if any(x.lower() in text.lower() and got.lower() in x.lower()
                           for x in longer) or any(
                        _LONGER_NAME_RE.match(x) and not _OTHER_NAME_RE.match(x)
                        and not (got + x).startswith(put) for x in after
                    ):  # fmt: skip
                        kept.setdefault(got, []).append(n.path)
        done = False
        for got, put in found.items():
            left = kept.get(got, [])
            for p in left:
                step.warnings.append(
                    f"{path_slug(p)}: „{got}“ in a longer name or a quote left unchanged"
                )
            try:
                self._words_once(
                    replace(op, old=got, new=put, exclude=[*op.exclude, *left]), change, step
                )
            except StepError:
                continue
            done = True
            step.warnings.append(f"„{op.old}“ also as „{got}“, now „{put}“ (the same words)")
        return done

    def _words_or_heading(self, op: AmendOp, change: Change, step: Step) -> None:
        """ "В глава единадесета, раздел І думата „рецидива“ се заменя с „риска от рецидив“" (ДВ
        бр. 103/2012, § 45, ЗИНЗС): the words stand in no article of the раздел, only in its
        heading."""
        try:
            self._words_any(op, change, step)
        except StepError as e:
            if (
                op.kind == "insert-words"
                and op.anchor
                and "“ и „" in op.anchor
                and str(e).startswith("text not found")
            ):
                # "Навсякъде в закона след думите „министърът на икономиката“ и „министъра на
                # икономиката“ се добавя „и енергетиката“" (ДВ бр. 42/2007, § 34, ЗНИ)
                anchors = re.split(r"“(?:,| и) „", op.anchor)
                missing = 0
                for x in anchors:
                    try:
                        self._words_any(replace(op, anchor=x), change, step)
                    except StepError:
                        missing += 1
                if missing == len(anchors) or (missing and not op.everywhere):
                    raise
                return
            heads = [self.nodes.get(path_slug(t)) for t in op.targets]
            needle = _fold(op.old or "")
            if (
                op.kind not in ("replace-words", "delete-words")
                or op.heading
                or op.sentence
                or not needle
                or not str(e).startswith("text not found")
                or len(heads) != 1
                or op.targets[0][-1].t not in ("part", "division", "chapter", "section")
                or (n := heads[0]) is None
                or n.status != "live"
                or _fold(n.heading or "").count(needle) != 1
            ):
                raise
            self._words_any(replace(op, heading=True), change, step)

    def _words_any(self, op: AmendOp, change: Change, step: Step) -> None:
        if op.kind == "replace-words" and op.old and op.new and "/" in op.old + op.new:
            op = replace(op, old=_word_pairs(op.old), new=_word_pairs(op.new))
            assert op.old is not None and op.new is not None
            if "\u2044" in op.new and not _SLASH_FORM_RE.search(op.old):
                # "думите „веществата …, вещества …“ се заменят с „прекурсорите/прекурсори“"
                # (ДВ бр. 76/2005, § 49, ал. 3, ЗКНВП): the form the old words have
                articled = r"(?:ът|ят|те|та|то)$"
                want = re.search(articled, op.old.split()[0]) is not None
                k = (
                    0
                    if want == (re.search(articled, _slash_form(op.new, 0).split()[0]) is not None)
                    else 1
                )
                op = replace(op, new=_slash_form(op.new, k))
        if (
            op.kind == "replace-words"
            and op.old
            and op.new is not None
            and len(_SLASH_FORM_RE.findall(op.old)) == 1
            and not _SLASH_FORM_RE.search(op.new)
        ):
            # "навсякъде думите „и консумативи/те“ се заменят с „медицински изделия и …“" (ДВ
            # бр. 111/2004, § 7, ЗЗО чл. 55, ал. 2, т. 7): both forms of the words, one new text
            done = False
            for k in (1, 0):
                try:
                    self._words_any(replace(op, old=_slash_form(op.old, k)), change, step)
                    done = True
                except StepError:
                    pass
            if not done:
                raise StepError(f"text not found: „{op.old}“ (neither form)")
            return
        if (
            op.kind == "replace-words"
            and op.old
            and op.new is not None
            and _SLASH_FORM_RE.search(op.old)
            and len(_SLASH_FORM_RE.findall(op.old)) == len(_SLASH_FORM_RE.findall(op.new))
        ):
            # "навсякъде думите „общински/те служби за социално подпомагане“ се заменят с
            # „дирекции/те „Социално подпомагане“" (ДВ бр. 120/2002, § 39, ЗЗДет): two forms
            # in one quote, the short and the articled; each replaces its own
            done = False
            for k in (0, 1):
                variant = replace(op, old=_slash_form(op.old, k), new=_slash_form(op.new, k))
                try:
                    self._words_any(variant, change, step)
                    done = True
                except StepError:
                    pass
            if not done:
                raise StepError(f"text not found: „{op.old}“ (neither form)")
            return
        if (
            op.kind == "replace-words"
            and op.old
            and op.new
            and not _SLASH_FORM_RE.search(op.old)
            and len(_SLASH_FORM_RE.findall(op.new)) == 1
        ):
            # "думите „разрешение“ и „разрешението“ се заменят съответно с „лиценз“ и
            # „лиценза/ът“" (ДВ бр. 39/2005, § 137, ЗИД на ЗППЦК): one word for two forms;
            # the full article where the word is the subject (a verb follows it), else the short
            new = op.new
            marked = new.replace("/", "\x00")
            self._words(replace(op, new=marked), change, step)
            for mk in {marked, marked[:1].upper() + marked[1:]}:
                plain = mk.replace("\x00", "/")
                forms = (_slash_form(plain, 0), _slash_form(plain, 1))

                def pick(m: re.Match[str], forms: tuple[str, str] = forms) -> str:
                    return forms[1 if m.group("v") else 0] + (m.group("v") or "")

                for n in self.nodes.values():
                    if mk in n.text:
                        n.text = _SUBJECT_AFTER_RE.sub(pick, n.text.replace(mk, "\x01"))
            return
        if op.everywhere and op.kind == "replace-words" and op.old and op.old[:1].islower():
            # "Навсякъде в закона думите „министърът на …“ се заменят с „министърът на …“"
            # also reaches a sentence that starts with them: "Министърът на …"
            found = False
            full = _full_article(op.old, op.new or "")
            # "Навсякъде … думите „районния център по здравеопазване“ се заменят с
            # „регионалния център по здравеопазване“" (ДВ бр. 70/2004, § 22, т. 5, ЗЛЗ) also
            # reaches "районният център …", the full article of the same words where they are
            # the subject (чл. 42): ДВ бр. 98/2010 (§ 107, т. 8, б. „г“) quotes the result
            variants = [op] + ([replace(op, old=full[0], new=full[1])] if full else [])
            for k, v in enumerate(variants):
                cap = replace(v, old=(v.old or "")[:1].upper() + (v.old or "")[1:],
                              new=(v.new or "")[:1].upper() + (v.new or "")[1:])  # fmt: skip
                for w in (cap, v) if k else (cap,):
                    try:
                        self._words_once(w, change, step)
                        found = True
                    except StepError:
                        pass
            try:
                self._words_once(op, change, step)
            except StepError:
                if not found:
                    raise
            return
        if op.everywhere and op.kind == "insert-words" and op.anchor and op.anchor[:1].islower():
            # "В чл. 19а навсякъде след думите „чуждестранният адвокат“ … се добавя" (ДВ бр.
            # 53/2010, § 9, ЗА) also reaches ал. 2, which starts with them (curation, wave 1)
            upper = op.anchor[:1].upper() + op.anchor[1:]
            found = False
            for vop in (op, replace(op, anchor=upper)):
                try:
                    self._words_once(vop, change, step)
                    found = True
                except StepError:
                    if vop is not op and not found:
                        raise
            return
        self._words_once(op, change, step)

    def _headings_everywhere(self, op: AmendOp, change: Change, step: Step) -> bool:
        """„Навсякъде думите „помощник-изпълнител“ … се заменят“ (ДВ бр. 64/2007, § 29, т. 2,
        ЗЧСИ) in the headings too: чл. 38, 39 and глава втора, раздел IV kept the old words
        (curation, wave 1). Annexes' titles have their own rule."""
        old, new = op.old, op.new or ""
        if not old or op.sentence or op.note or op.kind not in ("replace-words", "delete-words"):
            return False
        done = False
        for n in self._scope(op, change):
            h = n.heading
            if not h or n.path[0].t == "annex":
                continue
            caps = _capitals(h)
            was, now = (old.upper(), new.upper()) if caps else (old, new)
            i, out = h.find(was), h
            while i != -1:
                more = _OFFICE_RE.search(old) and _MORE_OF_OFFICE_RE.match(out[i + len(was) :])
                if (
                    _cuts_word(out, i, was)
                    or _cuts_number(out, i + len(was), was)
                    or (now.startswith(was) and out.startswith(now, i))
                    or more
                ):
                    i = out.find(was, i + len(was))
                    continue
                out = out[:i] + now + out[i + len(was) :]
                i = out.find(was, i + len(now))
            if out != h:
                n.heading = _tidy(out)
                self._touch(n, change, step)
                done = True
        return done

    def _words_once(self, op: AmendOp, change: Change, step: Step) -> None:
        if not op.everywhere or op.heading:
            self._words_in_texts(op, change, step)
            return
        in_headings = self._headings_everywhere(op, change, step)
        try:
            self._words_in_texts(op, change, step)
        except StepError as e:
            if not in_headings or not str(e).startswith("text not found"):
                raise

    def _words_in_texts(self, op: AmendOp, change: Change, step: Step) -> None:
        if op.everywhere and op.kind == "replace-words" and op.old and op.targets:
            self._first_only_meant_all(op, step)
        if any(x and re.search(r"\s,", x) for x in (op.old, op.new, op.anchor)):
            # "букви „в“, „к“, „л“ , „м“ и „н“" (ДВ бр. 9/2017, § 17; бр. 60/2020, § 58): the
            # text never keeps a space before a comma (_tidy)
            def unspace(x: str | None) -> str | None:
                return re.sub(r"\s+,", ",", x) if x else x

            op = replace(op, old=unspace(op.old), new=unspace(op.new), anchor=unspace(op.anchor))
        scope = self._scope(op, change)
        if op.note == "amount" and op.old is None:
            # the change of a fine's amount alone, ahead of the rest of the new text
            # (export.build.split_partial): the one amount in leva the unit names
            found = {m.group(0) for n in scope for m in _LEVA_AMOUNT_RE.finditer(n.text)}
            if len(found) != 1:
                raise StepError(f"not one amount in leva to change: {sorted(found)}")
            op = replace(op, old=found.pop())
        to_end = op.kind == "delete-words" and op.note == "to end"
        needle = op.anchor if op.kind == "insert-words" or to_end else op.old
        if op.kind in ("append-words", "prepend-words"):
            self._edge_words(op, change, step, scope)
            return
        if op.note == "final mark":
            # "В т. 4 накрая точката и запетаята се заменя с точка" (ДВ бр. 106/2023, § 14)
            targets = [n for n in scope if any(n.path == t for t in op.targets)] or scope[:1]
            for n in targets:
                body = n.text.rstrip()
                if not body.endswith(op.old or "\0"):
                    raise StepError(f"{n.slug} does not end with „{op.old}“")
                n.text = body[: len(body) - len(op.old or "")] + (op.new or "")
                self._touch(n, change, step)
            return
        if op.kind == "delete-words" and needle is None and op.sentence:
            self._delete_sentence(op, change, step)
            return
        assert needle is not None
        if op.everywhere and op.kind == "replace-words" and re.search(r"\w\s*/\s*\w", needle):
            # "Навсякъде в образеца думите „Preis DM/ Цени в ГМ“ се заменят с …" (ДВ бр.
            # 41/2003, § 81 on ППЗЛОД, приложение № 3): one of its two tables has
            # „Preis DM/Цени в ГМ“; the space beside a slash tells no two wordings apart
            loose = re.compile(r"\s*/\s*".join(re.escape(x) for x in re.split(r"\s*/\s*", needle)))
            for n in scope:
                n.text = loose.sub(lambda _m, w=needle: w, n.text)  # type: ignore[misc]
        # one occurrence once, though two targets reach it (ЗВЕРБ § 37, т. 16 named ЗДДС чл.
        # 152, ал. 5, т. 1 twice: its lead-in and the point)
        hits = list({(n.slug, i): (n, i) for n, i in self._occurrences(scope, needle, op)}.values())
        if op.everywhere and op.kind == "insert-words" and op.new and not op.heading:
            # "В останалите текстове на закона след думите „чл. 204“ се добавя „ал. 1“" (ДВ бр.
            # 75/2016, § 12, ЗКПО): a text the same law gave with „чл. 204, ал. 1“ has them
            there = re.compile(r",?\s*" + re.escape(op.new) + r"(?!\w)")
            has = [h for h in hits if there.match(h[0].text, h[1] + len(needle))]
            if has and len(has) < len(hits):
                hits = [h for h in hits if h not in has]
                step.warnings.append(f"{len(has)} places already have „{op.new}“ after the words")
        if op.note and "decimal point" in op.note.split("; ") and len(hits) > 1:
            # words of a point „2.5.“ read in its т. 2: only where т. 2 has them once
            raise StepError(f"„{needle}“ found {len(hits)}× in the point")
        whole_annex = (
            not op.heading
            and bool(op.targets)
            and all(len(t) == 1 and t[0].t == "annex" for t in op.targets)
        )
        if hits and whole_annex and op.everywhere:
            # "В приложение № 5 навсякъде думите „ал. 4“ се заменят с „ал. 6“" (ДВ бр. 100/2013
            # on ЗКПО): in the annex and in its title "Приложение № 5 към чл. 200а, ал. 4, …"
            titled = replace(op, heading=True)
            if self._occurrences(scope, needle, titled):
                self._words_once(titled, change, step)
        if not hits and whole_annex:
            # "В приложение № 10 думите „чл. 115“ се заменят с „чл. 72, ал. 4“" (ДВ бр.
            # 86/2018, § 128 on ЗОП): the words are in what the annex is attached to, its
            # title "Приложение № 10 към чл. 115"
            titled = replace(op, heading=True)
            if hits := self._occurrences(scope, needle, titled):
                step.warnings.append(f"„{needle}“ is in the title of the annex")
                op = titled
        if not hits and needle[:1].islower() and (op.kind in ("insert-words", "replace-words")
                                                  or to_end):  # fmt: skip
            # "В ал. 5 след думата „разрешението“ се добавя „по ал. 3“" in "Разрешението се
            # издава …" (ДВ бр. 106/2023, § 10): the words open a sentence
            cap = needle[:1].upper() + needle[1:]
            hits = [(n, i) for n, i in self._occurrences(scope, cap, op)
                    if _opens_sentence(n.heading or "" if op.heading else n.text, i)]  # fmt: skip
            if hits:
                step.warnings.append(f"„{needle}“ read as „{cap}“ (opens a sentence)")
                needle = cap
                if op.kind == "replace-words" and op.new:
                    op = replace(op, old=cap, new=op.new[:1].upper() + op.new[1:])
        if op.kind == "replace-words" and op.new and op.old and op.new.startswith(op.old):
            # "министъра на транспорта" → "министъра на транспорта, информационните …":
            # an occurrence that already reads the new words was changed by name earlier
            # in the same act ("В останалите текстове на закона …", ДВ бр. 93/2009)
            new = _fold(op.new)
            hits = [(n, i) for n, i in hits if not _fold(n.text).startswith(new, i)]
            if op.everywhere and (more := re.match(r"\s+и\s+(?=\w)", op.new[len(op.old) :])):
                # "В останалите текстове от кодекса думите „търговския регистър“ се заменят с
                # „търговския регистър и регистъра на юридическите лица …“" (ДВ бр. 101/2018, §
                # 94, КЗ): § 10 of the same law had just written „в търговския регистър и в
                # регистъра на …“
                rest = _fold(op.new[len(op.old) + more.end() :])
                same = re.compile(
                    r"\s+и\s+(?:в(?:ъв)?|на|от|с(?:ъс)?|към|по|за)\s+" + re.escape(rest)
                )
                hits = [(n, i) for n, i in hits if not same.match(_fold(n.text), i + len(op.old))]
        if op.everywhere and op.kind == "replace-words" and op.new and op.old and (
            op.new.endswith(" " + op.old)
        ):  # fmt: skip
            # "Навсякъде в закона думите „статистически бюра“ … се заменят … с „териториални
            # статистически бюра“" (ДВ бр. 98/2008, § 42, т. 2, ЗСтат): §§ 7 and 10 of the same law
            # had just written „териториалните статистически бюра“
            head = op.new[: -len(op.old)].rstrip()
            has_it = re.compile(re.escape(_fold(head)) + r"(?:те|та|то|ят|ът|я|а|т)?\s+$", re.I)
            hits = [(n, i) for n, i in hits if not has_it.search(_fold(n.text)[:i])]
        if op.everywhere and _OFFICE_RE.search(needle):
            # "навсякъде думите „министъра на икономиката“ се заменят с „…“" (ДВ бр. 41/2024, §
            # 44, ЗНС) beside "министъра на икономиката и енергетиката": another office
            hits = [(n, i) for n, i in hits
                    if not _MORE_OF_OFFICE_RE.match(n.text[i + len(needle) :])]  # fmt: skip
        if op.everywhere and needle == "Комисията":
            # "Навсякъде в закона думата „комисията“ се заменя" (ДВ бр. 8/2003, § 8, ЗППЦК) beside
            # "Комисията по ценните книжа и фондовите борси" of its § 4: another body's name
            hits = [(n, i) for n, i in hits if not _BODY_OF_ITS_OWN_RE.match(n.text[i:])]
        # "думите „възложителите …“ се заменят с „органите по приложение № 3“ и думите
        # „приложение № 3“ се заменят с „приложението“" (ДВ бр. 35/2021, § 33): the second
        # edit does not touch the words the first one put in
        key = f"{change.source}|{change.by_label}|{op.raw}"
        put = self._put.setdefault(key, [])
        if put:
            hits = [(n, i) for n, i in hits if not _inside_put(n, i, needle, put)]
            clear = [
                (n, i) for n, i in hits
                if not any(sl == n.slug and i < st + len(w) and st < i + len(needle)
                           for sl, st, w in put)
            ]  # fmt: skip
            if op.kind == "delete-words" and len(clear) == 1:
                # "думите „придобили право на“ се заменят с „получаващи“, а думите „лица,
                # получаващи“ се заличават" (ДВ бр. 41/2022, § 6, ЗНЗ чл. 18): the words that
                # stood there, not „лица, “ and the new „получаващи“
                hits = clear
        added = self._added.setdefault(f"{change.source}|{op.unit.split(',')[0]}", [])
        if added and len(hits) > 1 and op.kind in ("replace-words", "delete-words", "insert-words"):
            # "след думите „15 дни“ се добавя „веднъж годишно“ и думата „веднъж“ се заменя с
            # „общо два пъти“" (ДВ бр. 54/2014, § 3, ЗВВ чл. 16); "след думите „чл. 112, ал. 4“ се
            # добавя „или ал. 6“, а думите „ал. 6“ се заменят с „ал. 7“" (бр. 42/2022, § 28,
            # ЗООС чл. 115): the words that stood there, not the ones the § has just added
            stood = [(n, i) for n, i in hits if not _inside_put(n, i, needle, added)]
            if stood and len(stood) < len(hits):
                step.warnings.append(f"„{needle}“ in words the same § added left unchanged")
                hits = stood
        if not hits and op.sentence and not op.heading:
            # "В ал. 1, т. 1, буква „в“, изречение второ думите „…“" where ДВ counts the
            # part after ";" as a sentence (бр. 90/2017, § 10), or a sentence named for the
            # previous clause only (бр. 62/2016, § 43): the words, if the unit has them once
            whole = self._occurrences(scope, needle, replace(op, sentence=None))
            if len(whole) == 1:
                step.warnings.append(f"„{needle}“ not in sentence {op.sentence}; found once")
                hits = whole
        if not hits and (spaced := _COMMALESS_RE.sub(r"\1, ", needle)) != needle:
            # "лицата по ал. 1 т. 1" for "лицата по ал. 1, т. 1" (ДВ бр. 1/2011, § 68)
            hits = self._occurrences(scope, spaced, op)
            if hits:
                step.warnings.append(f"„{needle}“ read as „{spaced}“")
                needle = spaced
                if op.kind in ("insert-words",):
                    op = replace(op, anchor=spaced)
                elif op.kind in ("replace-words", "delete-words"):
                    op = replace(op, old=spaced)
        if not hits:
            for alt, new_text, why in _respelled(needle, op):
                if hits := self._occurrences(scope, alt, op):
                    step.warnings.append(f"„{needle}“ read as „{alt}“ ({why})")
                    needle = alt
                    if op.kind == "insert-words":
                        op = replace(op, anchor=alt, new=new_text)
                    elif op.kind in ("replace-words", "delete-words"):
                        op = replace(op, old=alt, new=new_text)
                    break
        listed = None if hits else _in_article_list([n.text for n in scope], needle)
        if listed and (op.kind == "insert-words" or (op.new or "").startswith("чл. ")):
            # "след думите „чл. 34“ съюзът „и“ се заменя със запетая, а след думите „чл. 26“ се
            # добавя „и чл. 58“" in "чл. 32 до 34 и чл. 37", "чл. 25, 26" (ДВ бр. 28/2000, §§
            # 32 and 34 on ЗАПСМП): an article a list names by its number alone
            step.warnings.append(f"„{needle}“ read as „{listed}“ (in a list of articles)")
            hits = self._occurrences(scope, listed, op)
            if op.kind == "insert-words":
                op = replace(op, anchor=listed)
            else:
                head = listed[: len(listed) - len(needle) + len("чл. ")]
                op = replace(op, old=listed, new=head + (op.new or "").removeprefix("чл. "))
            needle = listed
        if not hits and op.kind == "replace-words" and op.new and "“" not in needle:
            # "след думата „полицай“ запетаята се заменя с „и“" in "„разследващ полицай“,
            # …" (ДВ бр. 16/2026, § 40): a quotation closes after the word; the quote stays
            for k in (m.start() for m in re.finditer(r"(?<=\w)(?=[ ,;])", needle)):
                if op.new[:k] != needle[:k]:
                    continue
                quoted = needle[:k] + "“" + needle[k:]
                if hits := self._occurrences(scope, quoted, op):
                    step.warnings.append(f"„{needle}“ read as „{quoted}“")
                    op = replace(op, old=quoted, new=op.new[:k] + "“" + op.new[k:])
                    needle = quoted
                    break
        # not for "навсякъде": "министъра на икономиката" there is a form of its own, which
        # the same act changes in another op ("министърът на …", ДВ бр. 41/2024, § 58)
        if (
            not hits
            and op.kind in ("replace-words", "delete-words")
            and op.old
            and not op.everywhere
        ):
            # "правомощията си по чл. 369, ал. 4" in "правомощието си по чл. 369, ал. 4" (ДВ
            # бр. 32/2010, § 51), "затворническо заведение" in "затворническото заведение"
            # (бр. 63/2017, § 4): one word of the quote with another ending, once in the unit
            got = self._other_ending(scope, needle, op)
            if got is not None:
                step.warnings.append(f"„{needle}“ read as „{got}“ (another word ending)")
                hits = self._occurrences(scope, got, op)
                needle = got
                op = replace(op, old=got)
        if not hits and op.kind == "insert-words" and op.anchor and not op.everywhere:
            # "след думите „наказателно постановление“ се поставя запетая …" in "… на
            # наказателното постановление …" (ДВ бр. 101/2016, § 38, ЗДвП чл. 190, ал. 3)
            got = self._other_ending(scope, needle, op)
            if got is not None:
                step.warnings.append(f"„{needle}“ read as „{got}“ (another word ending)")
                hits = self._occurrences(scope, got, op)
                needle = got
                op = replace(op, anchor=got)
        if (
            not hits
            and ("„" in needle or "“" in needle)
            and op.kind in ("delete-words", "replace-words")
        ):
            # "думите „документ за сключена задължителна застраховка „Гражданска отговорност“
            # на автомобилистите“ се заличават" in "… „Гражданска отговорност на
            # автомобилистите“" (ДВ бр. 51/2007, § 56, ЗДвП чл. 183, ал. 1, т. 1): the inner
            # quote closes elsewhere in the text
            got = self._other_quotes(scope, needle)
            if got is not None:
                step.warnings.append(f"„{needle}“ read as „{got}“ (quotes placed otherwise)")
                hits = self._occurrences(scope, got, op)
                needle = got
                op = replace(op, old=got)
        if not hits and re.search(r"\S–|–\S", needle):
            # "„неплащане на членския внос за повече от три месеца –когато …“" (ДВ бр.
            # 49/2010, § 1, ЗНО чл. 11, ал. 1, т. 7): a dash the quote sets without its space;
            # the text has " – "
            spaced = re.sub(r"\s*–\s*", " – ", needle).strip()
            if spaced != needle and (got_hits := self._occurrences(scope, spaced, op)):
                step.warnings.append(f"„{needle}“ read as „{spaced}“ (a dash spaced)")
                hits, needle = got_hits, spaced
                if op.kind in ("delete-words", "replace-words"):
                    op = replace(op, old=spaced)
                else:
                    op = replace(op, anchor=spaced)
        if not hits and not op.heading and (got := _spaced_otherwise(scope, needle, op)):
            # "в занаятчийско предприятие" in "… изучават занаят взанаятчийско предприятие"
            # (ЗЗ (2001) чл. 45, ал. 1, a scan, ДВ бр. 28/2011, § 34), "Резолюция A.974(24)"
            # in "Резолюция A.974 (24)" (КТК, бр. 108/2020, § 17): the words with their
            # spaces set otherwise, once in the unit
            step.warnings.append(f"„{needle}“ read as „{got}“ (spaced otherwise)")
            hits = self._occurrences(scope, got, op)
            needle = got
            if op.kind == "insert-words" or to_end:
                op = replace(op, anchor=got)
            else:
                op = replace(op, old=got)
        if not hits and not op.everywhere and (got := _case_otherwise(scope, needle, op)):
            hits = self._occurrences(scope, got, op)
            if hits:
                step.warnings.append(f"„{needle}“ read as „{got}“ (case otherwise)")
                if op.kind == "insert-words" or to_end:
                    op = replace(op, anchor=got)
                else:
                    cased = op.new
                    if cased and got.startswith("Член ") and cased.startswith("чл. "):
                        cased = f"Член {cased[4:]}"
                    elif (
                        cased and got[:1].isupper() and needle[:1].islower() and cased[:1].islower()
                    ):
                        # the words open a sentence there: so do the new ones
                        cased = cased[:1].upper() + cased[1:]
                    op = replace(op, old=got, new=cased)
                needle = got
        if not hits and not op.heading and (got := _dots_otherwise(scope, needle, op)):
            # "след думите „месец .../... г.“ се добавя „или е отписано …“" (ДВ бр. 29/2023, § 26,
            # ППЗСПД, приложение № 8) in "месец........./.... г.": a form's field with another
            # number of dots
            step.warnings.append(f"„{needle}“ read as „{got}“ (another number of dots)")
            hits = self._occurrences(scope, got, op)
            needle = got
            if op.kind == "insert-words" or to_end:
                op = replace(op, anchor=got)
            else:
                op = replace(op, old=got)
        if not hits and (got := _preposition_repeated(scope, needle, op)):
            # "думите „игралните зали и игралните казина“" in "В игралните зали и в
            # игралните казина …" (ДВ бр. 115/2026, § 31, т. 1, ЗХ чл. 45, ал. 2): the
            # preposition the text repeats after "и", once in the unit
            hits = self._occurrences(scope, got, op)
            if hits:
                step.warnings.append(f"„{needle}“ read as „{got}“ (a preposition repeated)")
                if op.kind == "insert-words" or to_end:
                    op = replace(op, anchor=got)
                else:
                    op = replace(op, old=got)
                needle = got
        if not hits:
            raise StepError(f"text not found: „{needle}“")
        if (op.kind == "insert-words" or (op.kind == "delete-words" and not to_end)) and len(
            hits
        ) > 1:
            # "пред думите „Висшия съдебен съвет“ се добавя „…“, а думите „една пета от
            # членовете на Висшия съдебен съвет“ се заменят с …" (ДВ бр. 28/2016, § 59): the
            # words the same instruction replaces or deletes are not the anchor; nor are they
            # struck: "думите „и/или преработка“ се заличават, а думите „в което … присаждане и/или
            # преработка на тъкани и клетки“ с заменят …" (бр. 36/2009, § 8, ЗТОТК чл. 13)
            others = [w for w in _EDITED_WORDS_RE.findall(op.raw) if needle in w and w != needle]
            spans = [(n.slug, m.start(), m.end()) for n, _ in hits for w in others
                     for m in re.finditer(re.escape(w), n.text)]  # fmt: skip
            keep = [(n, i) for n, i in hits
                    if not any(sl == n.slug and a <= i < b for sl, a, b in spans)]  # fmt: skip
            if keep and len(keep) < len(hits):
                step.warnings.append(f"„{needle}“ inside words edited by the same instruction kept")
                hits = keep
        # "В чл. 18 навсякъде след думите „Закона за пазарите на финансови инструменти“ се добавя"
        # (ДВ бр. 62/2015, § 14, ЗКФН): the anchor is a title, after another with no comma
        a_title = re.match(r"(?:Закона|Кодекса|Наредба\w*|Правилника)\s", needle) is not None
        if op.kind == "insert-words" and len(hits) > 1 and not a_title:
            # "В чл. 76, ал. 1 след думите „финансов одит“ се добавя „или ангажимент …“" in
            # "… независим финансов одит … по реда на Закона за независимия финансов одит"
            # (ДВ бр. 72/2024, § 27, ЗСч): words inside the title of a cited act are not the
            # anchor; бр. 79/2024, § 124, т. 3 quotes that title in ал. 1 unchanged
            bare = [
                (n, i) for n, i in hits if not _IN_ACT_TITLE_RE.search(n.text[max(0, i - 90) : i])
            ]
            if bare and len(bare) < len(hits):
                step.warnings.append(f"„{needle}“ inside the title of a cited act left unchanged")
                hits = bare
        if (
            op.kind.endswith("-words")
            and len(hits) > 1
            and not op.sentence
            and re.search(r"\bпоследното\s+изречение\b", re.sub(r"„[^„“]*“", "", op.raw))
        ):
            # "в последното изречение след думите „Комисията за финансов надзор“ …" (ДВ бр.
            # 84/2023, § 47, ЗМИП чл. 108, ал. 6): the sentence after the points, not т. 2
            node, at = hits[-1]
            cut = [m.end() for m in _SPLIT_RE.finditer(node.text) if m.end() <= at]
            hits = [(n, i) for n, i in hits if n is node and i >= (cut[-1] if cut else 0)]
        if (
            op.kind == "insert-words"
            and op.new
            and len(hits) > 1
            and not op.everywhere
            and re.search(rf"„{re.escape(op.new)}“\s+и\s+се\s+поставя\s+запетая", op.raw)
        ):
            # "след думите „ал. 1“ се добавя „включително …“ и се поставя запетая" (ДВ бр.
            # 67/2026, § 46, ЗКИ чл. 73, ал. 7) in "по ал. 1, т. 4, и … процедурите по ал. 1, се
            # определят"; "след думите „органите на съдебната власт“ …" (бр. 63/2025, § 15, АПК
            # чл. 137) at the end of the last sentence too: the comma ordered has no place
            # inside a citation, nor before a full stop
            fits = [
                (n, i) for n, i in hits
                if not re.match(r"\s*(?:$|[.;:]|,\s*(?:ал|т|б)\.)", n.text[i + len(needle) :])
            ]  # fmt: skip
            if fits and len(fits) < len(hits):
                step.warnings.append(f"„{needle}“ where no comma can follow left unchanged")
                hits = fits
        if op.kind == "insert-words" and op.new == "," and len(hits) > 1:
            # "след думата „договаряне“ се поставя запетая, а думите „или процедура на
            # договаряне …“ се заменят с …" (ДВ бр. 86/2018, § 48): one comma, after the
            # first occurrence
            step.warnings.append(f"{len(hits)} occurrences of „{needle}“; comma after the first")
            hits = hits[:1]
        if _BARE_DESIGNATOR_RE.match(needle) and not op.everywhere and not op.near:
            # (with „навсякъде“, every one: "В чл. 34в навсякъде думите „ал. 8“ се заменят с
            # „ал. 10“" in "по чл. 34б, ал. 8, т. 3", ДВ бр. 21/2024, § 19, ЗФ; sample 9)
            # "в нея думите „ал. 2“ се заменят с „ал. 3“" in "документите по чл. 39, ал. 2 и
            # 3, като в случаите по ал. 2 …" (ДВ бр. 35/2021, § 12): the words name an алинея
            # of this article, not the "ал. 2" of a citation of another article
            bare = [(n, i) for n, i in hits if not _QUALIFIED_RE.search(n.text[max(0, i - 24) : i])]
            if bare and len(bare) < len(hits):
                step.warnings.append(f"„{needle}“ inside a citation of another unit left unchanged")
                hits = bare
        if op.note and "ambiguous" in op.note:
            how = "приложена към всички срещания" if op.everywhere else "приложена както е посочено"
            step.warnings.append(
                f"двусмислена разпоредба в ДВ; „{needle}“ {how} – виж бележката в рецептата"
            )
        if (
            op.targets
            and len(hits) > 1
            and re.search(r"\bв\s+основния\s+текст\b", re.sub(r"„[^„“]*“", "", op.raw), re.I)
        ):
            # "1. В основния текст след думите „…“ се добавя „…“ … 3. В т. 3 след думите „…“ …"
            # (ДВ бр. 21/2020, § 11, ППЗМИП чл. 14): the lead-in alone, never the points under
            # it, which the same § changes on their own
            own = [(n, i) for n, i in hits if n.path in op.targets]
            if own and len(own) < len(hits):
                step.warnings.append(f"„{needle}“ under the main text left unchanged")
                hits = own
        if op.kind == "delete-words" and _takes_comma_before(op, needle):
            # "думите „квоти за емисии“ и запетаята пред тях се заличават" in "деривати върху
            # стоки, квоти за емисии или деривати върху квоти за емисии" (ДВ бр. 99/2025, § 29
            # on ЗПФИ чл. 200): the words the comma stands before, not their namesakes
            with_comma = [
                (n, i)
                for n, i in hits
                if re.search(r",\s*$", ((n.heading or "") if op.heading else n.text)[:i])
            ]
            hits = with_comma or hits
        if not op.everywhere:
            # "В чл. 132а, ал. 1 думите „този закон“ се заменят с „чл. 100, ал. 1“" with the
            # words three times in ал. 1 (ДВ бр. 115/2025, § 39, ЗДДС): without „навсякъде“
            # a replacement changes the first occurrence in the cited unit; ДВ бр. 110/2026,
            # § 48 quotes the others unchanged, and so does НАП's text
            chosen: list[tuple[Node, int]] = []

            def said(n: Node) -> str:
                return (n.heading or "") if op.heading else n.text

            for t in op.targets:
                mine = [(n, i) for n, i in hits if is_prefix(t, n.path)]
                last = LAST_NOTE in (op.note or "").split("; ")
                if len(mine) > 1 and any(
                    x.startswith(EVERY_NOTE) and path_slug(t) in x[len(EVERY_NOTE) :].split()
                    for x in (op.note or "").split("; ")
                ):
                    # a reading recorded with its reason (data/bulk/text-readings.yaml): the
                    # other units the instruction names are changed as without it
                    step.warnings.append(
                        f"{len(mine)} occurrences of „{needle}“ in {path_slug(t)}; all changed: "
                        "read so"
                    )
                    chosen += [h for h in mine if h not in chosen]
                    continue
                if len(mine) > 1 and (at := _place_read(op, t)):
                    if at > len(mine):
                        raise StepError(f"no place {at} of „{needle}“ in {path_slug(t)}")
                    step.warnings.append(
                        f"{len(mine)} occurrences of „{needle}“ in {path_slug(t)}; "
                        f"place {at} changed: read so"
                    )
                    chosen += [h for h in mine[at - 1 : at] if h not in chosen]
                    continue
                if len(mine) > 1 and op.kind != "replace-words" and op.near is None and not last:
                    kept, why = _place_meant(op, needle, mine, t, said=said, added=added)
                    if why:
                        step.warnings.append(f"„{needle}“ {why} left unchanged")
                        mine = kept
                if (
                    len(mine) > 1
                    and op.near is None
                    and op.kind in ("replace-words", "delete-words")
                    and re.fullmatch(r"(?:и|или)", needle)
                    and (joins := [(n, i) for n, i in mine if not _in_quotes(said(n), i)])
                    and len(joins) < len(mine)
                ):
                    # "съюзът „и“ се заменя със запетая" in "фондовете „Пенсии“, „Общо
                    # заболяване и майчинство“ и „Трудова злополука …“" (ДВ бр. 1/2002, § 17,
                    # КСО чл. 20, ал. 2, т. 1): the one that joins the names, not one inside a name
                    step.warnings.append(f"„{needle}“ inside a quoted name left unchanged")
                    mine = joins
                if (
                    len(mine) > 1
                    and op.kind == "replace-words"
                    and op.near is None
                    and not last
                    and all(re.fullmatch(r"[А-Я]{3,}", x) for x in (needle, op.new or ""))
                    and re.search(rf"\bабревиатурата\s+„{re.escape(needle)}“", op.raw)
                ):
                    # "В ал. 5 и 6 абревиатурата „ИАСАС“ се заменя с „ИАСРЗ“." (ДВ бр. 117/2026,
                    # §§ 3 – 48, ЗППМ; § 14, ЗВСН): § 1 gives the body a new name, and the old
                    # abbreviation stands for nothing any more
                    step.warnings.append(
                        f"{len(mine)} occurrences of „{needle}“ in {path_slug(t)}; all changed: "
                        "one body for another"
                    )
                    chosen += [h for h in mine if h not in chosen]
                    continue
                if (
                    len(mine) > 1
                    and op.kind == "replace-words"
                    and op.near is None
                    and not last
                    and _one_body_for_another(needle, op.new or "")
                ):
                    # "В чл. 78, ал. 2 думите „Агенцията за приватизация и следприватизационен
                    # контрол“ се заменят с „Агенцията за публичните предприятия и контрол“" (ДВ
                    # бр. 79/2019, § 12, ЗДС), "В чл. 29, … думите „Комисията за финансов надзор“
                    # се заменят с „комисията“" (бр. 39/2005, § 134, ЗППЦК): a body gives way to
                    # another, or its name is shortened: no place of the unit keeps the old one.
                    # The points under the unit stay (they are named when they are meant).
                    own = [
                        (n, i) for n, i in mine
                        if (n.path == t or (len(t) == 1 and len(n.path) == 2
                                            and n.path[-1].t == "para"))
                        and not _MORE_OF_OFFICE_RE.match(n.text[i + len(needle) :])
                        and not _IN_ACT_TITLE_RE.search(n.text[max(0, i - 90) : i])
                    ]  # fmt: skip
                    if len(own) > 1:
                        step.warnings.append(
                            f"{len(own)} occurrences of „{needle}“ in {path_slug(t)}; all changed: "
                            "one body for another"
                        )
                        chosen += [h for h in own if h not in chosen]
                        continue
                if (
                    len(mine) > 1
                    and op.kind == "delete-words"
                    and op.near is None
                    and not last
                    and re.fullmatch(r"(?:и|или|на|в|във|за|с|със|от|по|а|но)", needle)
                ):
                    # "В т. 4 преди думите „чл. 51б“ съюзът „и“ се заличава …" (ДВ бр.
                    # 101/2016, § 5 on ЗТТСТИ чл. 52, ал. 1, т. 4) read without its place: a
                    # bare conjunction or preposition, there several times, is never struck
                    # out everywhere (precision round 12)
                    raise StepError(
                        f"{len(mine)} occurrences of „{needle}“ in {path_slug(t)}; which is meant"
                        " is not said"
                    )
                if len(mine) > 1:
                    # "след думите „X“ съюзът „или“ се заличава": the one after X
                    # a text cut to its end is cut at the first place, whatever stands after it
                    first = op.kind == "replace-words" or op.near is not None or last or to_end
                    many = len(mine)
                    if first and op.kind == "replace-words" and op.old and op.new:
                        for n, _ in mine[:1]:
                            self.first_only.setdefault(n.slug, []).append((op.old, op.new))
                    if first:
                        past = [
                            (n, i) for n, i in mine
                            if op.near and 0 <= _fold(said(n)).find(_fold(op.near)) <= i
                        ]  # fmt: skip
                        # "след думите „на хартиен и“ предлогът „на“ се заличава" (ДВ бр.
                        # 21/2021, § 30, ЗЕЕ чл. 46): not the „на“ of the words themselves
                        beyond = [
                            (n, i) for n, i in past
                            if op.near and _fold(said(n)).find(_fold(op.near)) + len(op.near) <= i
                        ]  # fmt: skip
                        mine = mine[-1:] if last else (beyond or past or mine)[:1]
                    # settled by ДВ's own words when it stands right after those it names
                    step.warnings.append(
                        f"{many} occurrences of „{needle}“ in {path_slug(t)}; "
                        + ("the last changed" if last
                           else "all changed" if not first
                           else f"the one after „{op.near}“ changed"
                           if _right_after(said(mine[0][0]), op.near, mine[0][1])
                           else "the first changed")
                    )  # fmt: skip
                chosen += [h for h in mine if h not in chosen]
            if op.targets:
                hits = chosen
        by_node: dict[str, list[int]] = {}
        for n, i in hits:
            by_node.setdefault(n.slug, []).append(i)
        for slug, idxs in by_node.items():
            n = self.nodes[slug]
            text = (n.heading or "") if op.heading else n.text
            # words put into a heading set in capitals are set in capitals too
            eop = (replace(op, new=op.new.upper())
                   if op.heading and op.new and _capitals(text) else op)  # fmt: skip
            for i in sorted(idxs, reverse=True):
                before = len(text)
                if _comma_to_conj(text, i, needle, eop):
                    step.warnings.append(f"{slug}: the comma before „{needle}“ gives way to "
                                         "the conjunction")  # fmt: skip
                text = self._edit(text, i, needle, eop)
                # words put in earlier by this instruction move with the edit
                d = len(text) - before
                put[:] = [(sl, st + d if sl == slug and st > i else st, w) for sl, st, w in put]
                added[:] = [(sl, st + d if sl == slug and st > i else st, w) for sl, st, w in added]
                if op.kind == "insert-words" and op.new and not op.heading:
                    k = text.find(op.new, max(0, i - len(op.new) - 3))
                    if k != -1:
                        added.append((slug, k, op.new))
                if op.kind == "replace-words" and op.new and not op.heading:
                    # "„и 24п“ → „, 24п““ (a conjunction for a comma): 24п itself was there
                    comma = op.new.startswith(", ") and needle.split(" ", 1)[1:] == [op.new[2:]]
                    put.append((slug, i, ", " if comma else op.new))
            after = _tidy(text)
            if op.kind == "replace-words" and eop.new and eop.new not in after:
                raise StepError("after-check failed: new words absent")
            if op.heading:
                name = _mend(n.heading or "", after, op)
                if op.kind == "delete-words" and not (n.heading or "").endswith(","):
                    # „Действие на решението, вписване и обнародване“ without „вписване и
                    # обнародване“ (ДВ бр. 38/2006, § 135, ТЗ чл. 712)
                    name = re.sub(r",\s*$", "", name)
                n.heading = name
            else:
                n.text = _mend(n.text, after, op)
                self._reenact_if_cites(n, op)
            self._touch(n, change, step)

    @staticmethod
    def _edit(text: str, i: int, needle: str, op: AmendOp) -> str:
        j = i + len(needle)
        quoted = text[i - 1 : i] == "„" and text[j : j + 1] == "“"
        if quoted and (
            (op.kind == "delete-words" and op.note != "to end")
            or (
                op.kind == "replace-words"
                and op.new
                and re.search("„" + re.escape(op.new) + r"“(?:,\s*|\s+и\s+)$", text[: i - 1])
            )
        ):
            # "думите „свободен склад“ и „режим с отложено плащане“ се заличават" in
            # "„Свободна зона“, „свободен склад“, …" (ДВ бр. 58/2016, § 97, ЗДДС § 1, т. 36
            # ДР): a term of a quoted list goes with its quotes and its comma; "думите
            # „Турист“, „хотелиер“, „туроператор“ се заменят с „Туроператор“" (ДВ бр.
            # 99/2011, § 21, т. 37): the list becomes one term, not three
            before = re.search(r"(?:,\s*|\s+и\s+)$", text[: i - 1])
            after = re.match(r"\s*,\s*", text[j + 1 :])
            if before is not None:
                return text[: before.start()] + text[j + 1 :]
            if after is not None:
                return text[: i - 1] + text[j + 1 + after.end() :]
        if quoted and op.kind == "replace-words" and f"„{needle}“" in (op.new or ""):
            # "думите „полковник/капитан I ранг“ се заменят с „до „полковник/капитан I ранг“
            # включително“" (ДВ бр. 100/2025, § 33, ЗОВСРБ чл. 160): the new words have the quotes
            return text[: i - 1] + (op.new or "") + text[j + 1 :]
        if quoted and op.kind == "replace-words" and re.match(r"(?:на|към|при)\s", op.new or ""):
            # "думата „Полиция“ се заменя с „на Министерството на вътрешните работи“" in
            # "областната дирекция „Полиция“" (ДВ бр. 69/2008, § 139, ЗЛОД чл. 16): the quotes
            # were of the old name
            return text[: i - 1] + (op.new or "") + text[j + 1 :]
        if op.kind == "replace-words":
            new = _balance_quotes(op)
            if _comma_to_conj(text, i, needle, op):
                return text[: i - 2] + " " + new + text[j:]
            if re.search(r"и\s+запетаята\s+пред\s+(?:тях|нея|него)\s+се\s+заменя", op.raw) and (
                mc := re.search(r",\s*$", text[:i])
            ):
                # "думите „когато …“ и запетаята пред тях се заменят със „само когато …“"
                # (ДВ бр. 96/2019, § 30): the comma goes with the words
                return text[: mc.start()] + " " + new + text[j:]
            if (
                re.match(r"[\s,;]", needle)
                and re.match(r"\w", new)
                and re.search(r"[\w“)]$", text[:i])
            ):
                # "думите „А“ се заменят с „Б“ и запетаята пред тях се заличава" (ДВ бр.
                # 26/2025, § 26, ЗДДФЛ чл. 66): „, А“ gives way to „Б“, a space stays
                return text[:i] + " " + new + text[j:]
            if new.endswith(",") and re.search(r"\bлв,?$", needle) and text[j:].startswith(".,"):
                # "думите „5000 до 20 000 лв,“ се заменят с „2500 до 10 000 евро,“" (ДВ бр.
                # 71/2026, § 68, ЗППЦК чл. 221, ал. 6) where the text has „лв.,“
                j += 2
            if _list_goes_on(needle, new) and re.search(r"[\w)“%]\s$", text[:i]):
                return text[:i].rstrip() + ", " + new + text[j:]
            if (
                needle.count("“") == needle.count("„") + 1
                and text[i - 1 : i] == "„"
                and new.count("“") == new.count("„") > 0
            ):
                # "думите „категория Б“ – всички“ се заменят с „категория „Б“ са всички“" in
                # "съоръжения „категория Б“ – всички" (ДВ бр. 56/2015, § 3, ЗПБ чл. 22б; бр.
                # 14/2017, § 94, ППЗИНЗС чл. 188): the name's opening quote goes with it
                i -= 1
            if needle.endswith("“") and re.search(r"\w$", new) and re.match(r"\w", text[j:]):
                # "думите „дирекция „Бюро по труда“ се заменят с „… Агенцията по заетостта“" (ДВ
                # бр. 26/2024, § 4, ППЗНЗ чл. 8) in "дирекция „Бюро по труда“и:" (бр. 98/2010):
                # no space stands after the quotes that go, one stands between the words
                return text[:i] + new + " " + text[j:]
            return text[:i] + new + text[j:]
        if (
            op.kind == "delete-words"
            and " " in needle
            and re.search(r"\w$", needle)
            and (tail := re.match(r"(?:то|та|те|ът|ят)\b", text[j:])) is not None
        ):
            # "… и министъра на регионалното развитие и благоустройство" (Решение № 3 на КС, ДВ
            # бр. 37/2025, ЗОЗЗ чл. 2): the last word quoted without its article
            j += tail.end()
        if op.kind == "delete-words" and op.note == "to end":
            # "след думите „X“ се поставя точка и текстът докрая се заличава": the text ends
            # after X, with the mark put, or else with the unit's own final mark
            if text[i - 1 : i] == "„" and text[j : j + 1] == "“":
                j += 1  # "след думите „Гражданска отговорност“" in "застраховка „Гражданска
                # отговорност“ или …" (ДВ бр. 43/2002, § 71): the quoted name stays whole
            if (
                op.sentence
                and (sp := _sentence_span(text, op.sentence)) is not None
                and sp[0] <= i < sp[1] < len(text)
            ):
                # "в изречение първо след думата „рецепта“ се поставя точка и текстът до
                # края се заличава, а изречение второ се изменя така" (ДВ бр. 40/2007, § 1,
                # ЗВВ (1998) чл. 4, т. 1): the end of that sentence, the next ones stay
                own = re.search(r"[.;:,!?]\s*$", text[j : sp[1]])
                mark = op.new or (own.group(0).strip() if own else ".")
                return text[:j] + mark + " " + text[sp[1] :].lstrip()
            if re.search(r"(?:докрая|до\s+края)\s+на\s+изречението", op.raw) and (
                nxt := re.search(r"[.;!?](?=\s+[А-ЯA-Z„(])", text[j:])
            ):
                # "след думите „ал. 1“ се поставя точка, а думите до края на изречението се
                # заличават" (ДВ бр. 9/2011 on ЗЛОД): the sentence the words are in ends;
                # the next ones stay
                end = j + nxt.end()
                return text[:j] + (op.new or nxt.group(0)) + text[end:]
            own = re.search(r"[.;:,]\s*$", text[j:])
            return text[:j] + (op.new or (own.group(0).strip() if own else ""))
        if op.kind == "delete-words" and text[i - 1 : i] == "/" and text[j : j + 1] == "/":
            # "съкращението „ДЕЛК“ се заличава" in "ТЕЛК/ДЕЛК/НЕЛК" (ДВ бр. 40/2012, § 20,
            # ЗДДФЛ): one of the slashes goes with it
            return text[: i - 1] + text[j:]
        if (
            op.kind == "delete-words"
            and re.fullmatch(r"\w+", needle)
            and re.search(r"(?:^|[\s(])$", text[:i])
            and re.match(r"/\w", text[j:])
        ):
            # the same in "решение на ДЕЛК/ТЕЛК/НЕЛК" (ДВ бр. 95/2012, § 15, ППЗСПД чл. 16)
            return text[:i] + text[j + 1 :]
        if (
            op.kind == "delete-words"
            and re.search(r"запета(?:ята|ите)\s+пред\s+и\s+след\s+(?:тях|нея|него)", op.raw)
            and (mb := re.search(r",\s*$", text[:i])) is not None
            and (ma := re.match(r"\s*,", text[j:])) is not None
        ):
            # "думите „които не са български граждани“ и запетаята пред и след тях се
            # заличават" (ДВ бр. 34/2019 on ЗДПУ чл. 20, т. 8): both commas go (precision
            # round 11)
            return text[: mb.start()] + text[j + ma.end() :]
        if op.kind == "delete-words":
            start = i
            if re.search(r"\sг\.$", needle) and not text[j:].strip():
                # "думите „прилагана към 1 януари 2016 г.“ се заличават" at the end of the point
                # (ДВ бр. 3/2019, § 20, ППЗДДС § 1): its full stop is the sentence's too
                j -= 1
            if _takes_comma_before(op, needle):
                # the comma right before the words, never one further back: „за търговците
                # предприятието“ has none, and the cut must not run to an earlier clause's
                # (ДВ бр. 54/2023, § 6 on ЗДРВЗ чл. 19, ал. 7)
                mb = re.search(r",\s*$", text[:i])
                start = mb.start() if mb is not None else i
            elif re.search(
                rf"запетаята\s+след|„{re.escape(op.old or needle)}“\s+и\s+запетаята\s+се\s+заличав",
                op.raw,
            ) and (mc := re.match(r"\s*,", text[j:])):
                # "думите „по образци“ и запетаята след тях се заличават" (ДВ бр. 29/2020);
                # "думата „кризи“ и запетаята се заличават" (бр. 35/2009, § 13, ЗЕС чл. 20)
                j += mc.end()
            elif _comma_to_conj(text, i, needle, op):
                start = i - 2
            elif re.search(r"(?<!\w)(?:по|от|на|за|с|със|в|във)\s$", text[:i]) and (
                mc := re.match(r",(?=\s(?:чл|ал|т)\.)", text[j:])
            ):
                # "Навсякъде думите „чл. 76в“ се заличават" in "лице по чл. 76в, чл. 76у, 76ц …"
                # (ДВ бр. 59/2024, § 42, ППЗАДС прил. 10): the first of the numbers cited goes
                # with the comma after it
                j += mc.end()
            elif (
                re.search(r"\s[–—-]\s*$", text[:i])
                and (mc := re.match(r",\s+(\w+)", text[j:]))
                and (
                    needle.split(maxsplit=1)[0] == mc.group(1)
                    or re.match(r",\s+\w+(?:,\s+\w+)*,\s", text[j:])
                )
            ):
                # "за пакетни услуги – условията за продължаване …, условията за прекратяване …"
                # (ДВ бр. 99/2025, § 13, ЗЕС чл. 226), "данни за … заведение – номер …, име,
                # седалище, …" (бр. 34/2006, § 22, ЗЛЗ чл. 41): the first item of a list
                j += mc.start(1)
            elif (
                (md := re.search(r"\s[–—-]\s*$", text[:i]))
                and (
                    re.match(r"\s*(?:[,.;:)]|[–—-]\s|$)", text[j:])
                    # "абревиатурата „МВР“ се заличава" in "органите на дирекция „Миграция“ – МВР го
                    # снабдяват" (ДВ бр. 60/2014, § 8, ППЗЧРБ чл. 74, ал. 1): the body a named unit
                    # belongs to, and nothing of its own after it
                    or (text[: md.start()].endswith("“") and re.fullmatch(r"[А-Я]{2,}", needle))
                )
            ):
                # "думите „от 1,4 до 3,5 лв.“ се заличават" in "за издаване на скица – от 1,4 до
                # 3,5 лв.;" (ДВ бр. 119/2002, § 34, ЗМДТ чл. 107), "абревиатурата „МВР“ и тирето
                # пред нея" in "дирекция „Миграция“ – МВР, …" (бр. 57/2015, § 3, ППЗЧРБ чл. 39):
                # the dash that joined the words goes with them
                start = md.start()
            if (
                start == i
                and needle[:1].isupper()
                and re.search(r"[.!?]\s*$", text[:i])
                and (mc := re.match(r"\s*,\s*(?=[а-я])", text[j:]))
            ):
                # „Когато концесията е за строителство или за услуги, изменението …“ without its
                # first words (ДВ бр. 17/2021, § 80, ЗКН чл. 90): the sentence begins after them
                j += mc.end()
                return f"{text[:start].rstrip()} {text[j].upper()}{text[j + 1 :]}"
            return text[:start] + " " + text[j:]
        # insert-words
        new = _balance_quotes(op)
        if re.match(r"/\w", new):
            # "след думите „младши сержант“ се поставя наклонена черта и се добавя „старшина II
            # степен“" (ДВ бр. 53/2011, § 42, ППЗОВСРБ)
            return text[:j] + new + text[j:]
        if re.search(r"\w/$", new):
            # "след думите „решение на“ се добавя „ДЕЛК“ и се поставя наклонена черта" before
            # „ТЕЛК“ (ДВ бр. 41/2010, § 43, ППЗСПД)
            if (mc := re.match(r",\s+(?=\w)", text[j:])) is not None:
                # "след думата „управление“ се добавя „ЕИК“ и се поставя наклонена черта" in
                # „адрес на управление, БУЛСТАТ“ (ДВ бр. 94/2024, § 10, ППЗДФИ чл. 24а): the
                # stroke joins two words, not a word and a comma
                j += mc.end()
            return f"{text[:j].rstrip()} {new}{text[j:].lstrip()}"
        if needle.count("„") > needle.count("“") and text[j : j + 1] == "“":
            # "след думите „букви „б“ се поставя запетая и се добавя „д“" (ДВ бр. 105/2018,
            # § 13): the anchor's own closing quote was dropped; insert after the letter's
            j += 1
            if re.fullmatch(r"[а-я]", new):
                new = f"„{new}“"  # a letter designator, quoted like its neighbours
        listed = _DESIG_RE.match(new) is not None and (
            text[j : j + 1] == "," or text[max(0, i - 2) : i] == ", "
        )
        if op.note and op.note.startswith("пред"):
            if listed and _DESIG_RE.match(text, i):
                # "преди думите „глава пета“ се добавя „глава трета, раздел III“" in "…, глава
                # пета, …" (ДВ бр. 39/2016, § 146): an item of the list
                return text[:i] + new + ", " + text[i:]
            if _comma_put(op.raw, op.anchor or needle, op.new or "") == "after":
                # "преди думите „безплатната храна“ се добавя „храна и ободряващи напитки …“ и се
                # поставя запетая" (ДВ бр. 60/2020, § 94, ЗДДФЛ чл. 24)
                return text[:i] + new + ", " + text[i:]
            return text[:i] + new + " " + text[i:]
        if re.search(r"\s(?:и|или)$", new) and re.match(r",\s", text[j:]):
            # "след думите „свидетелство за управление“ се добавя „контролен талон и“" in
            # "свидетелство за управление, свидетелство за регистрация …" (ДВ бр. 51/2007,
            # § 56, ЗДвП чл. 183, ал. 1, т. 1): words ending with a conjunction join the next
            # item of the list, after the comma
            return text[:j] + ", " + new + " " + text[j:].lstrip(", ")
        comma = _comma_put(op.raw, op.anchor or needle, op.new or "")
        if comma == "after" and not re.match(r"\s*(?:[,.;:]|$)", text[j:]):
            # "след думата „категории“ се добавя „М2, М3“ и се поставя запетая" in
            # "категории N2, N3" (ДВ бр. 64/2025, § 45): the comma follows the added words;
            # where the text already has one there ("за заеми, независимо …", ДВ бр. 86/2018,
            # § 3), or the text ends there ("изявления от органите на съдебната власт.", ДВ
            # бр. 63/2025, § 15), the comma put goes before them
            new, comma = new + ",", None
        sep = ", " if comma else " "
        if listed and _DESIG_RE.match(needle) and not comma:
            # "след думите „глава осма“ се добавя „глава осма „а“" in "…, глава осма, глава
            # девета „а“, …" (ДВ бр. 60/2011, § 4)
            sep = ", "
        if (
            re.fullmatch(r"\d+[а-я]?", new)
            and re.search(r"\d[а-я]?$", needle)
            and text[j : j + 1] == ","
        ):
            # "след думите „чл. 219“ се добавя „220“" in "чл. 219, 224" (ДВ бр. 42/2015, § 2):
            # a number put in a list of numbers
            sep = ", "
        if (
            text[j : j + 1] == "“"
            and (text[i - 1 : i] == "„" or text.rfind("„", 0, i) > text.rfind("“", 0, i))
            # a name of its own in quotes is never a continuation of the name: "след думите
            # „Вътрешна сигурност“ се добавя „дирекция „Международно оперативно
            # сътрудничество“" (ДВ бр. 56/2015, § 30, ЗМВР чл. 57, ал. 1)
            # nor is another body: "след думите „Национална сигурност“ се добавя „Националната
            # агенция за приходите“" (ДВ бр. 69/2020, § 96, т. 2, ЗМСФТРОМУ чл. 16)
            and (
                comma
                or re.match(r"(?:или|и|както|а|но)\s", new)
                or "„" in new
                or _A_BODY_RE.match(new)
            )
        ):
            # "след думите „Електронен подател“ се поставя запетая" in "услугата „Електронен
            # подател“ при …" (ДВ бр. 29/2020, § 16): the comma follows the quoted name; so
            # do words that join another member ("след думите „Социално подпомагане“ се
            # добавя „или …“" in "дирекция „Социално подпомагане“.", ДВ бр. 100/2010, § 4).
            # Other words continue the name: „Гражданска отговорност на автомобилистите“
            # (ДВ бр. 103/2005). The anchor may be the name's last words: "след думата
            # „сигурност“ се добавя „или на Министерството …“" in "Агенция „Национална
            # сигурност“" (ДВ бр. 14/2015, § 107)
            j += 1
        if sep == " " and (own := re.match(r"[^\W\d]{3,}", new)) is not None and re.search(
            r"(?<!\w)" + re.escape(own.group(0)) + r"$", text[:j], re.I
        ):  # fmt: skip
            # "след думата „жени“ се добавя „жени в напреднал етап на лечение ин-витро“" (ДВ бр.
            # 103/2009, § 13, ЗДСл чл. 87), "след думата „изделия“ се добавя „изделия, различни от
            # …“" (ДВ бр. 79/2024, § 3, ЗТТСТИ чл. 35): another member of the list; without a
            # comma the word stands twice in a row
            sep = ", "
        if (
            sep == " "
            and re.match(r"(?:чл\.\s)?\d+(?:[а-я]\d*)?(?![\w.])", new)
            and re.search(r"(?:чл|ал|т)\.\s(?:[\s,–-]|и\s|\d+[а-я]?\d*)*\d[а-я]?\d*$", text[:j])
        ):
            # "след думите „по чл. 344, ал. 2“ се добавя „чл. 344а, ал. 1 и чл. 346а, ал. 1 и 2“"
            # (ДВ бр. 15/2018, § 13, КСО чл. 345), "след „чл. 104“ се добавя „105а – 105ж““ (ДВ
            # бр. 101/2009, § 62, ЗЗО чл. 106): two numbers cited in a row are a list
            sep = ", "
        if (
            sep == " "
            and re.search(r"(?<!\w)(?:по|от|на|за|с|със|в|във)$", text[:j])
            and re.match(r"(?:чл|ал|т)\.\s", new)
            and re.search(r"(?:\d[а-я]?\d*|“)$", new)
            and re.match(r"\s(?:(?:чл|ал|т)\.|глава|част)\s", text[j:])
        ):
            # "след думите „и за престъпления по“ се добавя „чл. 193, ал. 4“" in "престъпления по
            # чл. 219, ал. 4 …" (ДВ бр. 61/2025, § 45, НПК чл. 172, ал. 2), "за целите на глава
            # девета „а““ (ДВ бр. 14/2022, § 4, ЗКПО ДР § 1): the new first number of the list
            return text[:j] + " " + new + "," + text[j:]
        if new in ("и", "или") and text[j : j + 2] == ", " and "запета" not in op.raw:
            # "след думите „глава девета „а““ се добавя „и“" in "глава девета „а“, глава девета
            # „б“ …" (ДВ бр. 26/2025, § 27, ЗКПО ДР § 1, т. 85), "след думите „Агенция Митници“ се
            # добавя съюзът „и“" (ДВ бр. 52/2013, § 20, ЗКНВП чл. 95): the conjunction joins the
            # last two members in place of the comma
            return text[:j] + " " + new + text[j + 1 :]
        if new.endswith(".") and text[j : j + 1] == "." and text[j + 1 : j + 2] != ".":
            # "се добавя „освен ако със закон не е установено друго.“" before the unit's own
            # full stop (ДВ бр. 93/1998, § 4, ЗДС ПЗР § 6а): one dot
            return text[:j] + sep + new + text[j + 1 :]
        return text[:j] + sep + new + text[j:]

    def _edge_words(self, op: AmendOp, change: Change, step: Step, scope: list[Node]) -> None:
        targets = [n for n in scope if any(n.path == t for t in op.targets)] or scope[:1]
        new = op.new or ""
        for n in targets:
            if op.heading:
                if not n.heading:
                    raise StepError(f"{n.slug} has no heading")
                h = n.heading.rstrip()
                # "В наименованието на раздел I … накрая се поставя точка и се добавя
                # „Профил на купувача“" (ДВ бр. 29/2020, § 10)
                sep = (". " if re.search(r"поставя\s+точка\s+и\s+се", op.raw)
                       else ", " if re.search(r"поставя\s+запетая", op.raw) else " ")  # fmt: skip
                h = h.rstrip(".") if sep == ". " else h
                # words added to a heading set in capitals are set in capitals too ("НЕЗАВИСИМ
                # ФИНАНСОВ ОДИТ" + „и ангажименти …“, ДВ бр. 72/2024, § 7, ЗСч глава пета)
                add = new.upper() if _capitals(h) else new
                n.heading = _tidy(add + " " + h if op.kind == "prepend-words" else h + sep + add)
                self._touch(n, change, step)
                continue
            text = n.text
            lo, hi = 0, len(text)
            if op.sentence:
                span = _sentence_span(text, op.sentence)
                if span is None:
                    raise StepError(f"sentence '{op.sentence}' not found")
                lo, hi = span
            seg = text[lo:hi].rstrip()
            if not seg:
                raise StepError("target has no text to extend")
            if op.kind == "prepend-words":
                if (
                    re.match(r"[А-Я][а-я]", seg)
                    and new[:1].isupper()
                    and "," in new
                    and not re.search(r"[.;:,]$", new)
                ):
                    # "в началото се добавят думите „Съставът, финансирането“" before
                    # "Функциите, задачите и редът …" (ДВ бр. 43/2002, § 75, ЗДвП ДР § 1, ал. 3):
                    # the words open a list that the old first word joins, in lower case (a
                    # phrase put before a comma, "Във връзка с …, Българската народна банка …",
                    # ЗКИ чл. 134, ал. 1, keeps the word as it is)
                    sep = ", "
                    seg = seg[:1].lower() + seg[1:]
                    out = new + sep + seg
                elif (
                    not re.search(r"[.;:,]$", new)
                    and (w := re.match(r"(\w+)\s", seg)) is not None
                    and w.group(1) in _OPENING_PREPOSITIONS
                ):
                    # „В съответствие с чл. 5 от Регламент (ЕС) № 1024/2013“ before „При
                    # упражняване на макропруденциалния надзор …“ (ДВ бр. 70/2024 on ЗКИ чл. 79,
                    # ал. 3): the old opening preposition goes on in lower case
                    out = new + " " + seg[:1].lower() + seg[1:]
                elif (
                    new.endswith(",")
                    and (word := seg.split(" ", 1)[0]) == new.split(" ", 1)[0]
                    and not re.search(rf"„{re.escape(word)}[^“]*“\s+се\s+замен", op.raw)
                ):
                    # „Фондовете за … осигуряване“ and a comma before „Фондовете за … осигуряване
                    # по професионални схеми“ (ДВ бр. 25/2026, § 42, КСО чл. 216а): a list of them
                    # (unless the instruction itself goes on to change that word, бр. 49/2025, § 15)
                    out = f"{new} {seg[:1].lower()}{seg[1:]}"
                else:
                    out = new + " " + seg
            else:
                m = re.search(r"[.;:,]$", seg)
                trail = m.group(0) if m else ""
                core = seg[: -len(trail)] if trail else seg
                sep = ", " if re.search(
                    # "… точката се заменя със запетая и се добавя …" (ДВ бр. 111/1999, § 17)
                    r"поставя\s+запетая|точката\s+се\s+заменя\s+със?\s+запетая", op.raw
                ) else " "  # fmt: skip
                if re.match(r"[,;:]", new):
                    sep = ""  # the mark is with the words already
                elif re.search(r"поставя\s+точка\s+и\s+запетая\s+и\s+се\s+добавя", op.raw):
                    # "накрая се поставя точка и запетая и се добавя „да получи писмен превод …“"
                    # (ДВ бр. 63/2017, § 12, НПК чл. 75, ал. 1): another item of the list
                    sep = "; "
                if sep == ", " and re.fullmatch(r"и|или|както\s+и", new):
                    # "В т. 3 накрая се поставя запетая и се добавя съюзът „или“" (ДВ бр.
                    # 105/2014 on ЗКПО чл. 182, ал. 1): the list goes on after the
                    # conjunction; the point's final mark goes (precision round 11)
                    trail = ""
                if trail == "." and re.search(r"\d\s*(?:г|лв|ст)$|\s(?:др|пр)$", core):
                    # "до 1 януари 2021 г." + „с изключение на …“ (ДВ бр. 110/2020, § 27, ЗСУ
                    # ПЗР § 36): the full stop is also the abbreviation's
                    core += "."
                out = core + sep + new + ("" if re.search(r"[.;:,]$", new) else trail)
                if (
                    re.search(r"добавя\s+следният\s+текст", op.raw)
                    and trail == "."
                    and re.match(r"[А-Я]", new)
                    and re.search(r"[.!?]$", new)
                ):
                    # "в т. 1 се добавя следният текст: „Текстът е разположен … .“" (ДВ бр.
                    # 33/1999, § 1, ЗДПНЗРБ): sentences of their own, after the unit's last
                    out = seg + " " + new
            n.text = _tidy(text[:lo] + out + " " + text[hi:])
            self._reenact_if_cites(n, op)
            self._touch(n, change, step)

    def _reenact_if_cites(self, n: Node, op: AmendOp) -> None:
        """New words that cite ("думите „т. 1 – 3“ се заменят с „т. 1 – 4“") are a new act
        of the legislator: the citation's intent dates from this amendment, not from the
        unit's first enactment (``Reference.intended``). So is a bare number put into a
        citation ("в нея числото „11“ се заменя с „12“" in "Алинея 11 не се прилага")."""
        if not op.new:
            return
        new = op.new.strip()
        bare = re.sub(r"^(?:,\s*|и\s+|или\s+)", "", new)
        if (
            op.kind == "insert-words"
            and op.anchor
            and (_CITES_RE.search(op.anchor) or _NUMBER_RE.fullmatch(op.anchor.strip()))
            and _NUMBER_RE.fullmatch(bare)
        ):
            # "след думите „ал. 3“ се добавя „или 4“" (ДВ бр. 86/2018, чл. 179 ЗОП)
            n.enactment = self._enact()
            return
        if (
            op.kind in ("append-words", "replace-words")
            and bare != new
            and _NUMBER_RE.fullmatch(bare)
            and re.search(_DESIGNATOR + r"\s*\d+[а-я]?\s*" + re.escape(new) + r"(?!\d)", n.text)
        ):
            # "В чл. 100, ал. 2, т. 3 накрая се добавя „и 3“" in "в случая по чл. 93, ал. 2."
            # (ДВ бр. 100/2010, § 13, with a new ал. 3 of чл. 93 in § 9); "в т. 1 думите „и 2“
            # се заменят с „и 3“" in "по чл. 320, ал. 1 и 2" (ДВ бр. 63/2017, § 64)
            n.enactment = self._enact()
            return
        if _CITES_RE.search(new) or (
            _NUMBER_RE.fullmatch(new)
            and re.search(_DESIGNATOR + r"\s*" + re.escape(new) + r"(?![\d])", n.text, re.I)
        ):
            n.enactment = self._enact()

    def _touch(self, n: Node, change: Change, step: Step, typ: ChangeType = "amended") -> None:
        if n.consolidation not in ("partial", "ai"):
            n.consolidation = "derived"
        n.change = replace(change, type=typ)
        if n.slug not in step.touched:
            step.touched.append(n.slug)

    def _payload(self, op: AmendOp) -> list[str]:
        if op.payload:
            return op.payload
        m = re.search(r"(?:така|следния текст)\s*:\s*(„.*)$", op.raw)
        # "след чл. 479 се създава наименование „Раздел V Решение по …“." (ДВ бр. 63/2017)
        m = m or re.search(r"се\s+създава\s+наименование\s*:?\s*(„(?:Раздел|Глава)\s.*“)", op.raw)
        # "В § 1 „Допълнителна разпоредба“ се създава т. 15: „15. „Членове на семействата“ са
        # …“" (ДВ бр. 103/2004, § 2, ЗБДС): the new unit on the instruction's own line
        m = m or (
            re.search(r"(?:се\s+създава(?:т)?|[Сс]ъздава(?:т)?\s+се)\s[^„“:]*:\s*(„.*)$", op.raw)
            if op.kind == "insert"
            else None
        )
        return [m.group(1)] if m else []

    def _replace_lead(self, op: AmendOp, change: Change, step: Step, payload: list[str]) -> None:
        """ "В ал. 1 текстът преди т. 1 се изменя така: „(1) Възложителят … начини:“": the
        text of the unit that holds т. 1, its points kept."""
        n = self.live(op.targets[0])  # _resolved: already the unit that holds т. 1
        if n is None:
            raise StepError("lead text: no enclosing unit")
        line = " ".join(strip_outer_quotes([" ".join(payload)]))
        pn = parse_payload([line], n.path[:-1], n.path[0].zone if n.path else None)
        if pn and n.path and n.path[-1].t == "art" and [s.t for s in pn[0].path] == ["para"]:
            # "§ 12. В чл. 14 … основният текст се изменя така: „(1) Всяка обществена
            # поръчка …:“" (ДВ бр. 29/2020): the lead-in of an article with paragraphs is
            # that of the алинея the new text names
            n = self.live((*n.path, *pn[0].path)) or n
            pn = [PNode(n.path, pn[0].text, pn[0].heading), *pn[1:]]
        if pn and pn[0].path and pn[0].path != n.path:
            raise StepError(f"new text is for {path_slug(pn[0].path)}, not {n.slug}")
        text = _tidy(pn[0].text if pn else line)
        if text.count("“") == text.count("„") + 1 and re.match(r"[^„“]+“\s+е\s", text):
            # „се изменя така: „Куриерска услуга“ е пощенска услуга …“ (ДВ бр. 53/2019, § 64, ЗПУ
            # ДР § 1, т. 18): one opening mark printed for the new text and for its term
            text = "„" + text
        n.text = text
        n.enactment = self._enact()
        if n.unknown:
            n.unknown = False
            n.consolidation = "derived"
        self._touch(n, change, step)

    def _next_sibling(self, t: Path) -> bool:
        """``t`` would be the next unit of its kind in a parent that exists: ал. 5 of an
        article whose last алинея is ал. 4, which never had an ал. 5."""
        if not t or self.get(t) is not None or (len(t) > 1 and self.live(t[:-1]) is None):
            return False
        last = t[-1]
        if last.t not in ("para", "item", "letter") or last.s or last.n < 2:
            return False
        sibs = [
            n.path[-1]
            for n in self.nodes.values()
            if len(n.path) == len(t) and n.path[:-1] == t[:-1] and n.path[-1].t == last.t
        ]
        return bool(sibs) and max((p.n, p.s) for p in sibs) == (last.n - 1, 0)

    def _articles_at(self, chapter: Path) -> list[Node]:
        """The live articles that stand, by their numbers, between those of the chapter before
        ``chapter`` and those of the one after it."""
        of: dict[Path, list[Node]] = {}
        arts = [n for n in self.nodes.values()
                if n.status == "live" and len(n.path) == 1 and n.path[0].t == "art"]  # fmt: skip
        for n in arts:
            up = self.nodes.get(n.parent or "")
            while up is not None and up.path[-1].t != "chapter":
                up = self.nodes.get(up.parent or "")
            if up is not None:
                of.setdefault(up.path, []).append(n)
        here = order_key(chapter)
        before = [k for k in of if order_key(k) < here]
        after = [k for k in of if order_key(k) > here]
        if not before or not after:
            return []
        lo = max(order_key(n.path) for n in of[max(before, key=order_key)])
        hi = min(order_key(n.path) for n in of[min(after, key=order_key)])
        return [n for n in arts if lo < order_key(n.path) < hi]

    def _replace(self, op: AmendOp, change: Change, step: Step) -> None:
        if op.heading and not op.targets and op.note == "zone heading":
            # a zone renamed within its kind ("Допълнителна разпоредба" → "Допълнителни
            # разпоредби"): zones are no units, nothing to change
            step.warnings.append("a zone's heading renamed within its kind: nothing to apply")
            return
        if not op.targets:
            raise StepError("no target unit")
        if op.note == "whole heading":
            op = replace(op, targets=[self._chapter_with_section(op.targets[0]), *op.targets[1:]])
        if (
            op.note is None
            and len(op.targets) > 2
            and len(op.targets[0]) >= 1
            and op.targets[0][-1].t in ("chapter", "section")
            and self.live(op.targets[0]) is not None
            and all(len(t) == 1 and t[0].t == "art" for t in op.targets[1:])
            and any(self.live(t) is None for t in op.targets[1:])
        ):
            # "Глава трета „Финансиране …“ с чл. 11 – 26 се изменя така:" (ДВ бр. 74/2024, §
            # 14 on ППЗЗДН), where чл. 25 and 26 were never made: the heading with the
            # articles from the first to the last that exist, as "Глава втора се изменя така"
            arts = sorted(op.targets[1:], key=order_key)
            step.warnings.append(
                "articles named with the heading that do not exist: "
                + ", ".join(path_slug(t) for t in arts if self.live(t) is None)
            )
            op = replace(op, targets=[op.targets[0], arts[0], arts[-1]], note="whole heading")
            self._replace_whole_heading(op, change, step, self._payload(op))
            return
        for t in op.targets:
            if (
                (n := self.get(t)) is not None
                and (
                    n.status == "voided"
                    or (
                        n.status == "repealed"
                        and n.change is not None
                        and re.match(r"Отменя\s+(?!се\b)", n.change.raw or "") is not None
                    )
                )
                and not (op.heading or op.sentence or op.note)
            ):
                # "В чл. 351 ал. 2 се изменя така:" (ДВ бр. 96/2018), a month after КС
                # Решение № 14/2018 voided it: the legislator enacts it anew
                step.warnings.append(
                    f"{n.slug} enacted anew after the "
                    f"{'КС voided' if n.status == 'voided' else 'ВАС annulled'} it"
                )
            elif (
                n is not None
                and n.status == "repealed"
                and len(op.targets) > 1
                and t not in (op.targets[0], op.targets[-1])
                and not (op.heading or op.sentence or op.note)
            ):
                # "Алинеи 3 – 7 се изменят така: „(3) … (7) …“" (ДВ бр. 64/2020, § 21, т. 2,
                # ЗППЦК чл. 110), where ал. 5 went in 2007: a range's new text enacts anew
                # the repealed unit inside it
                step.warnings.append(f"{n.slug} enacted anew within the range")
            elif (
                n is not None
                and n.status == "repealed"
                and op.heading
                and len(op.targets) == 1
                and len(t) == 1
                and t[0].t == "chapter"
                and (mine := self._articles_at(t))
            ):
                # "Наименованието на глава пета се изменя така: …" (ДВ бр. 43/2025, § 23, ЗНИ):
                # глава пета with чл. 23 – 26 went in 2004, and чл. 23, 24 and 25 were made
                # anew in 2007 with no глава named
                n.status = "live"
                for x in mine:
                    x.parent = n.slug
                step.warnings.append(
                    f"{n.slug} enacted anew over " + ", ".join(x.slug for x in mine)
                )
            elif self.live(t) is None:
                if (
                    len(op.targets) == 1
                    and self._next_sibling(t)
                    and not (op.heading or op.sentence or op.note)
                ):
                    # "В чл. 17 ал. 5 се изменя така: „(5) …“" where чл. 17 ends with ал. 4
                    # (ДВ бр. 104/2020, § 5, ЗДДС; also § 35 on чл. 135, ал. 4): a slip for
                    # "се създава", which НАП's consolidated text applies as "Нова"
                    step.warnings.append(f"{path_slug(t)} created: „се изменя“ of a unit "
                                         "that does not exist yet")  # fmt: skip
                    self._insert(replace(op, kind="insert"), change, step)
                    return
                if not (op.note == "whole annex" and self._never_had_annex(t)):
                    raise StepError(f"target {path_slug(t)} does not exist")
        payload = self._payload(op)
        if not payload:
            raise StepError("no new text")
        if op.note == "whole annex":
            self._whole_annex(op, change, step, payload)
            return
        if op.note == "whole heading" or (
            # "В приложение № 2 … част първа се изменя така: „I. Част първа: 1. …“" (ДВ бр.
            # 101/2013, § 28, ЗДДС): the раздел with the points under it, not one text
            not (op.note or op.heading or op.sentence)
            and len(op.targets) == 1
            and self._annex_section(op.targets[0], payload)
        ):
            self._replace_whole_heading(op, change, step, payload)
            return
        if op.heading and op.sentence and len(op.targets) == 1 and self._has_sentence(op):
            with self._heading_as_text(op):
                self._replace_sentence(op, change, step, payload)
            return
        if op.heading:
            self._replace_heading(op, change, step, payload)
            return
        if op.sentence:
            self._replace_sentence(op, change, step, payload)
            return
        if op.note and ("lead text" in op.note or "main text" in op.note):
            self._replace_lead(op, change, step, payload)
            return
        anchor = op.targets[0][:-1]
        zone = op.targets[0][0].zone if op.targets[0] else None
        one = op.targets[0][0] if len(op.targets) == 1 and len(op.targets[0]) == 1 else None
        if (
            one is not None
            and one.t == "art"
            and one.s == 0
            and payload
            and re.match(rf"^„?{one.n}\.\s", payload[0].strip())
            and not re.match(r"^(?:\d+\.|\(\d+\))\s", " ".join(payload[1:]).strip())
        ):
            # "Член 1 се изменя така: „1. Държавните такси …“" (ДВ бр. 100/1996, § 1, ЗДТ):
            # the article's number without „Чл.“, and no point of it
            payload = [
                re.sub(r"^(„?)(?=\d)", r"\1Чл. ", payload[0].strip()), *payload[1:]
            ]  # fmt: skip
        pnodes = parse_payload(payload, anchor, zone)
        if len(pnodes) >= 1 and pnodes[0].path == () and len(op.targets) == 1:
            # bare wording: the whole text of the target, its children dropped
            new = join_lines(p.text for p in pnodes)
            if (
                _TABLE_ANEW_RE.search(op.raw)
                and is_table_row(new.split("\n", 1)[0])
                and (cur := self.live(op.targets[0])) is not None
            ):
                # "1. В ал. 1 таблицата се изменя така:" (ДВ бр. 64/2025, § 6 on ЗДвП чл. 21):
                # the words before the table stay
                new = add_line(_before_table(cur.text), new)
            pnodes = [PNode(op.targets[0], new, None)]
        pnodes = _drop_bare_parent(pnodes, anchor, op.targets)
        if (
            len(op.targets) == 1
            and len(pnodes) == 1
            and pnodes[0].path == op.targets[0]
            and pnodes[0].text.rstrip(' “”"').endswith(":")
            and (cur := self.live(op.targets[0])) is not None
            and any(
                m.status == "live" and m.parent == cur.slug and m.path[-1].t in ("item", "letter")
                for m in self.nodes.values()
            )
        ):
            # "Алинея 1 се изменя така: „(1) Продажба … при наличие на следните условия:“" (ДВ
            # бр. 80/2025, § 14 on ППЗНИ чл. 28): a new lead-in alone, ending on a colon; the
            # points under it stay
            step.warnings.append(f"{cur.slug}: the new text is a lead-in; its points kept")
            self._replace_lead(op, change, step, payload)
            return
        tset = {path_slug(t) for t in op.targets}
        roots = [
            p for p in pnodes if not any(is_prefix(t, p.path) and t != p.path for t in op.targets)
        ]
        extra = self._extra_siblings(op.targets, roots)
        if extra:
            # "Точки 5 и 6 се изменят така: „5. … 6. … 6а. … 6б. … 6в. … 6г. …“" (ДВ бр.
            # 24/2009, § 33, ЗКИ ДР § 1, ал. 1): the new text also holds points after the
            # last one it names; they are created with it
            step.warnings.append(
                "the new text also creates " + ", ".join(path_slug(t) for t in extra)
            )
            op = replace(op, targets=[*op.targets, *extra])
            tset |= {path_slug(t) for t in extra}
            roots = [
                p
                for p in pnodes
                if not any(is_prefix(t, p.path) and t != p.path for t in op.targets)
            ]
        if {path_slug(p.path) for p in roots} != tset:
            got = ", ".join(path_slug(p.path) for p in roots) or "nothing"
            raise StepError(f"new text is for {got}, not {', '.join(sorted(tset))}")
        enact = self._enact()
        for t in op.targets:
            old = {n.slug: n for n in self.subtree(t)}
            root_parent = old[path_slug(t)].parent if path_slug(t) in old else self._parent_for(t)
            again = {path_slug(p.path) for p in pnodes if is_prefix(t, p.path)}
            for slug in old:
                if slug == path_slug(t):
                    continue
                if slug in again:
                    del self.nodes[slug]
                else:
                    # (a repealed one too: ЗКИР чл. 52, ДВ бр. 49/2014, § 45, kept „ал. 6 (отм.)“
                    # under two new алинеи, and ЗЕ чл. 97, ал. 1, бр. 44/2025, § 16, „т. 1 – 3
                    # (отм.)“ under a new text with no points)
                    # "Алинея 1 се изменя така: „(1) Пълно осиновяване се допуска, когато
                    # …“" (СК чл. 82, ДВ бр. 106/2023, § 6): the points the new text leaves
                    # out are gone with the old text. They were not repealed ("… се
                    # отменя"): the unit is absent from that day, its last version closed by
                    # this step, and the rewrite of its parent says why (#115, review r1)
                    del self.nodes[slug]
                    if slug not in step.touched:
                        step.touched.append(slug)
            for p in pnodes:
                if not is_prefix(t, p.path):
                    continue
                prev = old.get(path_slug(p.path))
                node = Node(
                    path=p.path,
                    text=p.text,
                    heading=p.heading
                    if p.heading is not None
                    else (prev.heading if prev else None),
                    lineage=prev.lineage if prev else self._fresh(),
                    consolidation="derived",
                    change=replace(change, type="amended" if prev else "inserted"),
                    parent=root_parent if p.path == t else path_slug(p.path[:-1]),
                    enactment=enact,
                )
                self.nodes[node.slug] = node
                step.touched.append(node.slug)

    def _never_had_annex(self, t: Path) -> bool:
        """An annex of which the act's text has no unit at all, live or not, and which is not
        the sole annex under another name („Приложение № 1“ for „Приложението“)."""
        if len(t) != 1 or t[0].t != "annex" or self.unknown_base:
            return False
        if any(n.path[:1] == t for n in self.nodes.values()):
            return False
        sole = path_slug((Segment(t="annex", n=0),))
        return not (t[0].n == 1 and not t[0].s and sole in self.nodes)

    def _whole_annex(self, op: AmendOp, change: Change, step: Step, payload: list[str]) -> None:
        """ "Приложение № 2 към чл. 6, ал. 1, т. 2 и 3 се изменя така: „…“", "Създава се
        приложение № 2а към чл. 35а: „…“" (ДВ бр. 94/2007, §§ 61 – 65, ЗБР): the annex with
        all its units gives way to the new text, read as the base act's annexes are read
        (:func:`murtvi.parse.structure.annex_units`: a list by its units, a table as one)."""
        from murtvi.legal.paths import ANNEX_RE  # noqa: PLC0415
        from murtvi.parse.structure import Annex, annex_units  # noqa: PLC0415

        if not self.whole_annexes:
            raise StepError("annex replaced whole: the recipe does not consolidate its annexes")
        t = op.targets[0]
        old = self.live(t)
        if op.kind == "replace" and old is None:
            if not self._never_had_annex(t):
                raise StepError(f"target {path_slug(t)} does not exist")
            # "Приложение № 1 към чл. 74ж, ал. 1 се изменя така: …" (ДВ бр. 101/2015, § 47 on
            # ЗНЗ), an annex the act's text never had (ДВ's HTML of the base left it to the
            # PDF): its new text is whole, so the annex reads it from this day (engine round 6)
            step.warnings.append(f"{path_slug(t)} not in the text before; replaced whole")
        if op.kind == "insert" and old is not None:
            raise StepError(f"{old.slug} already exists")
        lines = [x.strip() for x in strip_outer_quotes(payload) if x.strip()]
        label = f"Приложение № {t[0].n}{index_letter(t[0].s) if t[0].s else ''}"
        if lines and (m := ANNEX_RE.match(lines[0])) is not None and m.start() == 0:
            title, lines = lines[0], lines[1:]
        else:
            title = label
        units = annex_units(Annex(title=title, lines=lines))
        if not units or units[0].path != t:
            got = path_slug(units[0].path) if units else "nothing"
            raise StepError(f"new text is for {got}, not {path_slug(t)}")
        before = {n.slug: n for n in self.subtree(t)} if old is not None else {}
        for slug in before:
            del self.nodes[slug]
        new = {u.slug for u in units}
        step.touched += [s for s in before if s not in new]
        enact = self._enact()
        anew = op.kind == "replace" and old is None  # an annex the text never had
        for u in units:
            prev = before.get(u.slug)
            node = Node(
                path=u.path,
                text=join_lines(u.text_lines),
                heading=u.heading,
                lineage=prev.lineage if prev else self._fresh(),
                consolidation="derived",
                change=replace(change, type="amended" if prev or anew else "inserted"),
                parent=u.parent,
                enactment=enact,
                since=prev.since if prev else self.today,
            )
            self.nodes[node.slug] = node
            step.touched.append(node.slug)

    def _replace_whole_heading(
        self, op: AmendOp, change: Change, step: Step, payload: list[str]
    ) -> None:
        """ "Глава втора се изменя така: „Глава втора … Раздел I … Чл. 8. … Чл. 10з. …“" (ДВ бр.
        95/2005, § 2, ЗИ): the heading with every unit under it gives way to the new text.
        A unit the new text keeps keeps its lineage; one it leaves out is gone from that day,
        as the points an „Алинея 1 се изменя така“ leaves out (``_replace``)."""
        t = op.targets[0]
        head = self.live(t)
        if head is None or len(op.targets) not in (1, 3):
            raise StepError(f"target {path_slug(t)} does not exist")
        # "Досегашната глава пета … става глава седма … и се изменя така" (ДВ бр. 102/2022, §
        # 29, ЗПЗП): the new text is under the new number
        want = (*t[:-1], *op.to[0][-1:]) if len(op.to) == 1 else t
        if want != t and (occ := self.live(want)) is not None:
            raise StepError(f"{occ.slug} is occupied")
        if t[0].t == "annex" and not self.whole_annexes:
            raise StepError(
                "an annex's раздел replaced whole: the recipe does not consolidate its annexes"
            )
        if t[0].t == "annex":
            pnodes = self._annex_part(t[0], payload, want[-1] if len(want) == 2 else None)
        else:
            pnodes = parse_payload(payload, t[:-1], None)
        if not pnodes or pnodes[0].path != want:
            got = path_slug(pnodes[0].path) if pnodes and pnodes[0].path else "nothing"
            raise StepError(f"new text is for {got}, not {path_slug(want)}")
        old = {n.slug: n for n in [head, *self._members(t)]}
        if len(op.targets) == 3:
            # the articles the instruction names with the heading, from the first to the last
            lo, hi = order_key(op.targets[1]), order_key(op.targets[2])
            for nd in list(self.nodes.values()):
                if (
                    nd.status == "live"
                    and len(nd.path) == 1
                    and nd.path[0].t == "art"
                    and (lo <= order_key(nd.path) <= hi)
                ):
                    old |= {m.slug: m for m in self.subtree(nd.path)}
        if len(op.to) == 1:
            # not the units this law has just put in (its new глава пета, created by the § before)
            old = {k: n for k, n in old.items()
                   if k == head.slug or not (n.change and n.change.source == change.source
                                             and n.change.type == "inserted")}  # fmt: skip
        for p in pnodes:
            if (n := self.get(p.path)) is not None and n.status == "live" and n.slug not in old:
                raise StepError(f"{n.slug} already exists outside {path_slug(t)}")
        new = {path_slug(p.path) for p in pnodes}
        for slug, n in old.items():
            if slug in new:
                del self.nodes[slug]
            elif n.status == "live" or (
                # "Глава първа се изменя така" (ДВ бр. 119/2002, § 1, ЗМДТ) writes чл. 1 anew:
                # its т. 2, буква „к“, repealed a year before, is no part of the new article
                len(n.path) > 1 and n.path[0].t == "art" and path_slug(n.path[:1]) in new
            ):
                del self.nodes[slug]
                step.touched.append(slug)
        enact = self._enact()
        under = head.parent
        for p in pnodes:
            prev = old.get(path_slug(p.path))
            if p.path == want:
                parent = head.parent
            elif len(p.path) == 1:
                parent = under
            else:
                parent = path_slug(p.path[:-1])
            node = Node(
                path=p.path,
                text=p.text,
                heading=p.heading if p.heading is not None else (prev.heading if prev else None),
                lineage=prev.lineage if prev else self._fresh(),
                consolidation="derived",
                change=replace(change, type="amended" if prev else "inserted"),
                parent=parent,
                enactment=enact,
                since=prev.since if prev else self.today,
            )
            self.nodes[node.slug] = node
            if _is_heading(node):
                under = node.slug
            step.touched.append(node.slug)
        self._release_held(change.source, step)

    @staticmethod
    def _annex_section(t: Path, payload: list[str]) -> bool:
        """Whether ``t`` is a раздел of an annex and the new text opens with its number."""
        if len(t) != 2 or t[0].t != "annex" or t[1].t != "section" or not payload:
            return False
        first = payload[0].strip().lstrip("„").strip()
        return bool(t[1].n) and first.startswith(f"{to_roman(t[1].n)}.")

    def _annex_part(
        self, annex: Segment, payload: list[str], want: Segment | None = None
    ) -> list[PNode]:
        """A part of an annex (its раздел with the points under it) set out as new text: read
        as the annex's own lines are (:func:`murtvi.parse.structure.annex_units`), "II. …" a
        раздел by its Roman number."""
        from murtvi.parse.structure import Annex, annex_units  # noqa: PLC0415

        label = f"Приложение № {annex.n}{index_letter(annex.s) if annex.s else ''}"
        lines = [x.strip() for x in strip_outer_quotes(payload) if x.strip()]
        units = annex_units(Annex(title=label, lines=lines))[1:]
        out = [PNode(u.path, join_lines(u.text_lines), u.heading) for u in units]
        if (
            want is not None
            and want.t == "section"
            and want.n
            and out
            and len(out[0].path) == 2
            and out[0].path[1].t == "section"
            and not out[0].path[1].n
            and lines
            and re.match(r"^[IVXХІ]{1,6}\.\s", lines[0])
        ):
            # „Х. Министерство на финансите …“ alone: раздел X, as the law names it, not раздел
            # „Х“ (the letter; :func:`annex_units` reads it so with no раздел IX before it)
            first = out[0].path[1]
            out = [
                replace(q, path=(q.path[0], want, *q.path[2:])) if q.path[1:2] == (first,) else q
                for q in out
            ]
        return out

    def _release_held(self, source: str, step: Step) -> None:
        """Units this law created and kept aside in a numbering clash take their numbers once
        the law itself has moved the occupants away: ДВ бр. 102/2022, § 28 creates a new
        глава пета with чл. 48 – 83 while the old one stands; § 29 then makes the old глава
        пета с чл. 49а – 53 глава седма с чл. 85 – 87 (ЗПЗП)."""
        for h in list(self.held):
            src = h.nodes[0].change.source if h.nodes and h.nodes[0].change else None
            if src != source or any(self.live(m.path) is not None for m in h.nodes):
                continue
            self.held.remove(h)
            for m in h.nodes:
                self.nodes[m.slug] = m
                step.touched.append(m.slug)
            h.step.warnings.append(f"{path_slug(h.root)} placed once the law moved the other "
                                   "unit of that number")  # fmt: skip

    def _extra_siblings(self, targets: list[Path], roots: list[PNode]) -> list[Path]:
        """Roots of a new text past the last target, siblings of it, that do not exist yet."""
        if not targets or len({t[:-1] for t in targets}) != 1:
            return []
        last = max(targets, key=order_key)
        seen = {path_slug(t) for t in targets}
        rest = [p.path for p in roots if path_slug(p.path) not in seen]
        extra = [r for r in rest if len(r) == len(last)]
        if any(not any(is_prefix(e, r) for e in extra) for r in rest):
            return []
        if not extra or not all(
            e[:-1] == last[:-1] and e[-1].t == last[-1].t and order_key(e) > order_key(last)
            and self.get(e) is None
            for e in extra
        ):  # fmt: skip
            return []
        return extra

    def _replace_heading(self, op: AmendOp, change: Change, step: Step, payload: list[str]) -> None:
        """ "Наименованието на глава трета се изменя така: „…“" / "Заглавието на чл. 5 …"."""
        if (
            len(op.targets) == 1
            and len(payload) == 2
            and op.targets[0]
            and op.targets[0][-1].t in ("chapter", "section", "part", "division")
            and re.match(
                r"^„\s*(?:Глава|Раздел|Част|Дял)\s+\S+(?:\s+„[а-я]“)?\s*$", payload[0].strip()
            )
            and "„" not in payload[1].strip()[:1]
            and "“" in payload[1]
        ):
            # "Наименованието на раздел I от глава втора се изменя така: / „Раздел I /
            # Взаимодействие за защита, …“." (ДВ бр. 74/2024, § 6 on ППЗЗДН): the heading's
            # designator on a line of its own, then its title
            payload = ["„" + payload[1].strip()]
        if (
            len(payload) == 2
            and payload[0].startswith("„")
            and "“" not in payload[0]
            and all(re.sub(r"[„“”.]", "", x).isupper() for x in payload)
        ):
            # "Заглавието на глава осма се изменя така: / „ИЗПЪЛНЕНИЕ ВЪРХУ ЦЕННА КНИГА, /
            # ВЗЕМАНЕ И ДЯЛ …“" (ДВ бр. 42/1999, § 18, ЗОЗ): a title on two lines
            payload = [f"{payload[0].strip()} {payload[1].strip()}"]
        if len(op.targets) != 1 or len(payload) != 1:
            raise StepError("heading replacement needs one unit and one line of new text")
        n = self.live(op.targets[0])
        assert n is not None
        line = payload[0].strip()
        if not line.startswith("„") or "“" not in line:
            raise StepError("new heading is not quoted")
        # the whole quote, first „ to last “: ДВ collapses an inner and the outer closing
        # quote ("…, наричан по-нататък „Регламент (ЕС) 2020/1784“.")
        n.heading = line[1 : line.rindex("“")].strip()
        self._touch(n, change, step)

    def _delete_sentence(self, op: AmendOp, change: Change, step: Step) -> None:
        """ "В ал. 1 изречение второ се заличава"."""
        if len(op.targets) > 1:
            # "В чл. 154, ал. 2, 6 и 7 изречение второ се заличава." (ДВ бр. 101/2016, § 18,
            # ЗДвП): in every one of them, or in none
            for t in op.targets:
                if (n := self.live(t)) is None:
                    raise StepError(f"target {path_slug(t)} does not exist")
                if _sentence_span(n.text, op.sentence or "") is None:
                    raise StepError(f"sentence '{op.sentence}' not found in {n.slug}")
            for t in op.targets:
                self._delete_sentence(replace(op, targets=[t]), change, step)
            return
        if len(op.targets) != 1:
            raise StepError("sentence deletion needs exactly one unit")
        n = self.live(op.targets[0])
        if n is None:
            raise StepError(f"target {path_slug(op.targets[0])} does not exist")
        assert op.sentence is not None
        span = _sentence_span(n.text, op.sentence)
        if span is None and (cl := _last_clause(n.text, op.sentence)) is not None:
            # "В чл. 55е, т. 6 изречение второ се заличава." (ДВ бр. 17/2018 on ЗФ) in "…
            # животните; в случаите, когато …": ДВ counts the part after the semicolon as a
            # sentence; the unit keeps its own final mark (precision round 11)
            step.warnings.append(f"sentence {op.sentence} read as the part after „;“")
            n.text = _tidy(n.text[: cl[0]] + cl[2])
            self._touch(n, change, step)
            return
        if span is None:
            raise StepError(f"sentence '{op.sentence}' not found in {n.slug}")
        lo, hi = span
        n.text = _tidy(n.text[:lo] + n.text[hi:])
        self._touch(n, change, step)

    def _replace_sentence(
        self, op: AmendOp, change: Change, step: Step, payload: list[str]
    ) -> None:
        """ "В ал. 6 изречение първо се изменя така: „…“": only that sentence changes."""
        if len(op.targets) != 1:
            raise StepError("sentence replacement needs exactly one unit")
        n = self.live(op.targets[0])
        assert n is not None and op.sentence is not None
        span = _sentence_span(n.text, op.sentence)
        if span is None:
            raise StepError(f"sentence '{op.sentence}' not found in {n.slug}")
        two = _TWO_SENTENCES_RE.search(mask_quotes(op.raw))
        if two is not None and two["a"].lower() == op.sentence:
            # "изречения първо и второ се изменят така: „…“" (ДВ бр. 52/2025, § 29, т. 7, ЗЧРБ
            # чл. 33п, ал. 15): both go; the second stayed under the new text (curation, wave 1)
            last = _sentence_span(n.text, two["b"].lower())
            if last is None:
                raise StepError(f"sentence '{two['b']}' not found in {n.slug}")
            span = (span[0], last[1])
        if len(payload) > 1:
            if (
                n.text[span[1] :].strip()
                and len(payload) > 1
                and payload[0].rstrip().endswith(":")
                and payload[0].lstrip().startswith("„")
                and payload[-1].rstrip(" .;").endswith("“")
            ):
                # "първият абзац след буква „д“ се изменя така: „В случаите … се прибавят: / аа) … /
                # бб) …“" (ДВ бр. 92/2017, § 150, КСО § 1, ал. 2, т. 4), and more after it:
                # points in the middle of a unit's text are no units of it, they stay in the text
                new = " ".join(x.strip() for x in payload).lstrip("„").rstrip(" ")
                new = new[: new.rindex("“")].rstrip()
                n.text = _tidy(n.text[: span[0]] + new + " " + n.text[span[1] :])
                self._reenact_if_cites(n, replace(op, new=new))
                self._touch(n, change, step)
                return
            self._replace_last_sentence_with_points(n, span, payload, change, step)
            return
        q = re.match(r"„(?:[^„“]|„[^„“]*“)*“", payload[0].strip())
        if q is None:
            raise StepError("new sentence is not quoted")
        # inline payload: only the first quote is the sentence ("…“, а в изречение второ …")
        new = q.group(0)[1:-1].strip()
        rest = payload[0].strip()[q.end() :]
        if (
            not re.search(r"[.;!?]\s*“$", q.group(0))  # a quoted term, not a whole sentence
            and re.match(r"\s+[а-я]", rest)
            and not re.search(r"\bсе\s+(?:създава|изменя|заменя|добавя|заличава|отменя)", rest)
            and (end := rest.rfind("“")) > 0
        ):
            # "изречение първо се изменя така: „Лице, установено на територията на
            # страната“ е лице, което …“;" (ДВ бр. 115/2025, § 61, ЗДДС § 1, т. 11 ДР): the
            # sentence opens with a quoted term, and the ДВ dropped the outer quote
            new = (q.group(0) + rest[:end]).strip()
        lo, hi = span
        n.text = _tidy(n.text[:lo] + new + " " + n.text[hi:])
        # "Досегашната ал. 3 става ал. 4 и в нея изречение първо се изменя така: „… по ал. 2
        # или 3 …“" (ДВ бр. 62/2016, § 79, with a new ал. 3): a citation in the new
        # sentence is the legislator's as of this amendment
        self._reenact_if_cites(n, replace(op, new=new))
        self._touch(n, change, step)

    def _replace_last_sentence_with_points(
        self, n: Node, span: tuple[int, int], payload: list[str], change: Change, step: Step
    ) -> None:
        """ "В ал. 1 изречение второ се изменя така: „Искането се уважава, освен ако: / 1. … /
        2. …“" (ДВ бр. 59/2026, § 18 on НПК чл. 423): the last sentence now leads into
        points, which become the unit's own."""
        lo, hi = span
        zone = n.path[0].zone if n.path else None
        pnodes = parse_payload(payload, n.path, zone)
        kids = [p for p in pnodes if p.path[: len(n.path)] == n.path and len(p.path) > len(n.path)]
        if (
            n.text[hi:].strip()
            or not pnodes
            or pnodes[0].path != ()
            or not pnodes[0].text.rstrip().endswith(":")
            or len(kids) != len(pnodes) - 1
            or any(is_prefix(n.path, m.path) and m.path != n.path for m in self.nodes.values())
        ):
            raise StepError("the new sentence spans several lines (with sub-units)")
        n.text = _tidy(n.text[:lo] + pnodes[0].text.strip())
        self._touch(n, change, step)
        enact = self._enact()
        for p in kids:
            node = Node(path=p.path, text=p.text, heading=p.heading, lineage=self._fresh(),
                        consolidation="derived", change=replace(change, type="inserted"),
                        parent=path_slug(p.path[:-1]), enactment=enact)  # fmt: skip
            self.nodes[node.slug] = node
            step.touched.append(node.slug)

    def _append_sentence_with_points(
        self, n: Node, op: AmendOp, change: Change, step: Step
    ) -> None:
        """ "В т. 5 се създава изречение трето: „При определяне на допълнителното капиталово
        изискване се вземат предвид: / а) … / в) ….“" (ДВ бр. 105/2011, § 32, ЗКИ чл. 103,
        ал. 2, т. 5): the new last sentence leads into points, which become the unit's own."""
        k = _SENTENCE_ORD.get(op.sentence or "", 0)
        starts = [0, *(x.end() for x in _SPLIT_RE.finditer(n.text))]
        zone = n.path[0].zone if n.path else None
        pnodes = parse_payload(op.payload, n.path, zone)
        kids = [p for p in pnodes if p.path[: len(n.path)] == n.path and len(p.path) > len(n.path)]
        if (
            not (op.sentence == "последно" or k in (len(starts) + 1, len(starts) + 2))
            or not pnodes
            or pnodes[0].path != ()
            or not pnodes[0].text.rstrip().endswith(":")
            or not kids
            or len(kids) != len(pnodes) - 1
            or any(
                is_prefix(n.path, m.path) and m.path != n.path and m.status == "live"
                for m in self.nodes.values()
            )
        ):
            raise StepError("the new sentence spans several lines (with sub-units)")
        if k == len(starts) + 2:
            # (the т. 5 of ДВ бр. 105/2011 runs its two sentences together with "; ")
            step.warnings.append(f"{n.slug} has {len(starts)} sentences; sentence {k} added last")
        n.text = _tidy(n.text + " " + pnodes[0].text.strip())
        self._touch(n, change, step)
        enact = self._enact()
        for p in kids:
            prev = self.nodes.get(path_slug(p.path))
            node = Node(path=p.path, text=p.text, heading=p.heading,
                        lineage=prev.lineage if prev else self._fresh(),
                        consolidation="derived", change=replace(change, type="inserted"),
                        parent=path_slug(p.path[:-1]), enactment=enact)  # fmt: skip
            self.nodes[node.slug] = node
            step.touched.append(node.slug)

    def _has_sentence(self, op: AmendOp) -> bool:
        """The heading has the sentence named, and another beside it."""
        n = self.live(op.targets[0])
        h = (n.heading if n is not None else None) or ""
        return _sentence_span(h, "второ") is not None and (
            _sentence_span(h, op.sentence or "") is not None
        )

    @contextlib.contextmanager
    def _heading_as_text(self, op: AmendOp) -> Iterator[None]:
        """„В наименованието на глава шеста се създава изречение второ: „…““ (ДВ бр. 13/2017,
        § 3, ЗИНЗС): a sentence of the heading, not of the text under it."""
        n = self.live(op.targets[0]) if len(op.targets) == 1 else None
        if n is None or not n.heading:
            raise StepError("no heading to change a sentence of")
        heading, text = n.heading, n.text
        # a sentence put after it needs the stop that the heading goes without
        stop = "." if op.kind == "insert" and not heading.endswith((".", "!", "?")) else ""
        n.text = heading + stop
        try:
            yield
        except StepError:
            n.heading, n.text = heading, text
            raise
        n.heading, n.text = n.text, text

    def _insert_sentence(self, op: AmendOp, change: Change, step: Step) -> None:
        """ "В ал. 3 се създава (ново) изречение трето: „…“" (the sentences after it move
        down, which the act then states as "досегашното изречение трето става …")."""
        if len(op.targets) != 1:
            raise StepError("sentence insertion needs exactly one unit")
        n = self.live(op.targets[0])
        if n is None:
            raise StepError(f"target {path_slug(op.targets[0])} does not exist")
        # "изречение второ се изменя така: „…“ и се създава изречение трето: „…“" (ДВ бр.
        # 62/2016, § 148, ЗСВ чл. 258, ал. 1): the quote after "се създава", not the first
        m = re.search(
            # "В ал. 2 накрая се създава изречение: „…“" (ДВ бр. 106/2023, § 9, ЗКПО чл. 209):
            # no ordinal
            # "създава се ново изречение трето: „…“" (ДВ бр. 39/2016, § 18, ИК чл. 33)
            r"създава(?:т)?\s+(?:се\s+)?(?:ново\s+|нови\s+)?изречени[ея](?:\s+[\w\s,]+?)?\s*:\s*"
            r"(„(?:[^„“]|„[^„“]*“)*“)",
            op.raw,
        ) or re.search(r"изречени[ея]\s+[\w\s,]+?:\s*(„(?:[^„“]|„[^„“]*“)*“)", op.raw)
        m2 = re.search(r"изречени[ея]\s+[\w\s,]+?:\s*„(.*)“\W*$", op.raw) if m is None else None
        if m is not None:
            new = m.group(1)[1:-1].strip()
            rest = op.raw[m.end() :].rstrip(" ;.")
            if (
                re.match(r"\s+[а-я]", rest)
                and rest.endswith("“")
                and rest.count("“") == rest.count("„") + 1
            ):
                # "създава изречение трето: „Промишлено, търговско или научно оборудване“ са
                # всички движими вещи …“" (ДВ бр. 95/2009, § 38, ЗКПО ДР § 1, т. 8): one opening
                # quote for the sentence and for the words it opens with
                new = m.group(1) + rest[:-1]
        elif m2 is not None and m2.group(1).count("„") == m2.group(1).count("“") + 1:
            # "… на Национална агенция „Пътна инфраструктура.“" (ДВ бр. 69/2008, § 35, ЗДвП
            # чл. 167, ал. 3): the inner quote closes after the final mark; it closes before
            new = re.sub(r"([.;])$", r"“\1", m2.group(1).strip())
            if new.count("„") != new.count("“"):
                new += "“"
        elif len(op.payload) == 1 and re.match(r"„.*“\W*$", op.payload[0].strip()):
            line = op.payload[0].strip()
            new = line[1 : line.rindex("“")].strip()
        elif len(op.payload) > 1 and op.payload[0].strip().endswith(":"):
            self._append_sentence_with_points(n, op, change, step)
            return
        else:
            raise StepError("new sentence text not found")
        k = _SENTENCE_ORD.get(op.sentence or "", 0)
        starts = [0, *(x.end() for x in _SPLIT_RE.finditer(n.text))]
        former = (
            re.search(
                rf"\bдосегашн\w+\s+изречени[ея]\s+{op.sentence}\b[^„“]*?\bстава", op.raw, re.I
            )
            if k
            else None
        )
        if former is not None and (cl := _last_clause(n.text, op.sentence or "")) is not None:
            # "в т. 17 се създават ново изречение второ и изречения трето и четвърто: „…“, а
            # досегашното изречение второ става изречение пето" (ДВ бр. 33/2016, § 5, ЗБН чл. 31,
            # ал. 1): the old second one is the part after the semicolon, and goes after the new
            step.warnings.append(f"sentence {op.sentence} read as the part after „;“")
            tail = n.text[cl[0] + 1 :].strip()
            if re.search(r"[.!?]$", new):
                tail = tail[:1].upper() + tail[1:]
            n.text = _tidy(n.text[: cl[0] + 1] + " " + new + " " + tail)
        elif op.sentence == "последно" or k == len(starts) + 1:
            if re.search(r"накрая\s+се\s+поставя\s+точка\s+и\s+запетая\s+и\s+се\s+създава", op.raw):
                # "в т. 2 накрая се поставя точка и запетая и се създава изречение второ: „от
                # деня на публикуване …“" (ДВ бр. 86/2018, § 54, ЗОП чл. 100, ал. 7)
                n.text = re.sub(r"[.;,]?\s*$", ";", n.text)
            n.text = _tidy(n.text + " " + new)
        elif k == len(starts) + 2 and not n.text.rstrip().endswith(":"):
            # "В ал. 9 се създава изречение четвърто" (ДВ бр. 63/2025, § 2, ЗП чл. 10), in
            # force before the law that creates изречение трето (бр. 64/2025, § 110, in force
            # later): the sentence goes last; the later one is put before it in its turn.
            # Not after a lead-in ("… на две от следните условия:", ЗКПО ДР § 1, т. 64):
            # there the sentence follows the points, which the text cannot place
            step.warnings.append(f"{n.slug} has {len(starts)} sentences; sentence {k} added last")
            n.text = _tidy(n.text + " " + new)
        elif 1 <= k <= len(starts):
            i = starts[k - 1]
            n.text = _tidy(n.text[:i] + new + " " + n.text[i:])
        elif (
            re.search(r"\bнакрая\s+се\s+създава", op.raw)
            and (
                kids := [
                    x for x in self.subtree(n.path) if x is not n and x.status == "live" and x.text
                ]
            )
            and k > len(starts)
        ):
            # "В т. 38 накрая се създава изречение пето: „…“" (ДВ бр. 12/2022, § 2, т. 11, ЗАДС
            # чл. 4): the sentences after the letters are kept at the end of the last letter
            # (:meth:`_closing_sentences`), and the new one closes them
            last = kids[-1]
            last.text = _tidy(last.text + " " + new)
            step.warnings.append(f"sentence {k} of {n.slug} put after its last {last.slug}")
            self._touch(last, change, step)
        else:
            raise StepError(f"{n.slug} has {len(starts)} sentences; cannot create sentence {k}")
        if k:
            self.new_sentences.append((n.slug, change.source, k))
        self._reenact_if_cites(n, replace(op, new=new))
        self._touch(n, change, step)

    def _letters_into_the_point_that_has_them(self, op: AmendOp) -> AmendOp:
        """„1. В ал. 2: … б) в т. 2: … зз) буква „р“ се изменя така: … в) създават се букви
        „с – я“:“ (ДВ бр. 65/2006, § 70, ЗВ чл. 151): new letters named under an алинея that
        has points and no letters go on the one point whose letters end just before them."""
        ts = op.targets
        if not ts or any(not t or t[-1].t != "letter" or len(t) < 2 for t in ts):
            return op
        parent = ts[0][:-1]
        if any(t[:-1] != parent for t in ts) or self.get(parent) is None:
            return op
        live = [n for n in self.nodes.values() if n.status == "live"]
        if any(n.path[:-1] == parent and n.path[-1].t == "letter" for n in live):
            return op
        first = min(t[-1].n for t in ts)
        hosts = {
            n.path[:-1]
            for n in live
            if len(n.path) == len(parent) + 2
            and n.path[: len(parent)] == parent
            and n.path[-2].t == "item"
            and n.path[-1].t == "letter"
            and not n.path[-1].s
        }
        fits = [
            h for h in hosts
            if max(n.path[-1].n for n in live if n.path[:-1] == h and n.path[-1].t == "letter")
            == first - 1 - (1 if first - 1 in (10, 27, 28) else 0)
        ]  # fmt: skip
        if len(fits) != 1:
            return op
        return replace(op, targets=[(*fits[0], t[-1]) for t in ts])

    def _insert(self, op: AmendOp, change: Change, step: Step) -> None:
        if op.note == "whole annex":
            payload = self._payload(op)
            if not payload:
                raise StepError("no new text")
            self._whole_annex(op, change, step, payload)
            return
        if op.sentence and op.targets:
            if op.heading:
                with self._heading_as_text(op):
                    self._insert_sentence(op, change, step)
                return
            self._insert_sentence(op, change, step)
            return
        op = self._letters_into_the_point_that_has_them(op)
        payload = self._payload(op)
        if (
            not op.targets
            and len(payload) == 1
            and _SUBSECTION_RE.match(" ".join(strip_outer_quotes(payload)).strip())
        ):
            # "В глава трета, раздел III преди чл. 28 се създава наименование: „Подраздел I
            # Придобиване и увеличаване на квалифицирано дялово участие“" (ДВ бр. 67/2026, § 15,
            # ЗКИ): a subsection is not a unit of the schema; nothing of the text changes
            step.warnings.append("подраздел: not a unit of the schema, its heading is not kept")
            return
        # "Създава се нов дял четвърти с нови чл. 205 – 209" (ДВ бр. 25/2022, § 37, ЗПФИ)
        # after the old one went: in the old one's place, inside its част
        if (
            op.targets
            and self.get(op.targets[0]) is None
            and (h := self._nested_heading(op.targets[0])) is not None
            and (old := self.get(h)) is not None
            and old.status != "live"
        ):
            op = replace(op, targets=[h, *op.targets[1:]])
        if op.targets and (el := self._elided_para(op.targets)) is not None:
            op = replace(op, targets=el)
        if op.targets and (art := self._paraless(op.targets)) is not None:
            # "Създава се ал. 2" in чл. 25 of the ЗЧРБ, an article of points with no алинеи
            # (ДВ бр. 36/2009, § 2): the law reads its text as ал. 1, though it does not say
            # "досегашният текст става ал. 1"; it moves there first
            step.warnings.append(f"{art.slug}: its text becomes ал. 1 before the new алинеи")
            self._text_to_para(
                replace(op, kind="renumber", targets=[], to=[(*art.path, Segment(t="para", n=1))]),
                change,
                step,
            )
        if op.targets and (mv := self._moved_today(op.targets)) is not None:
            step.warnings.append(
                f"{path_slug(op.targets[0][:-1])} was renumbered {path_slug(mv[0][:-1])} the "
                "same day: the points continue its list"
            )
            op = replace(op, targets=mv)
        if op.targets and op.anchor and [x.t for x in op.targets[0]] == ["section"]:
            op = replace(op, targets=[self._in_chapter_of(op.anchor, t) for t in op.targets])
        if not op.targets:
            if op.note and op.note.lower().startswith("изречени") and payload:
                raise StepError("sentence insertion without a resolvable unit")
            raise StepError(f"insertion point not understood: {op.note or op.raw[:60]}")
        if not payload:
            raise StepError("no new text")
        if (
            not op.targets[0][:-1]
            and RANK[op.targets[0][0].t] > 0
            and (zm := re.search(r"\b[Вв]\s+(\w+\s+разпоредб[аи])\s+се\s+създава", op.raw))
        ):
            # "В допълнителната разпоредба се създава т. 13" (ДВ бр. 108/2023, § 10): the
            # one § of that zone
            z = parse_zone(re.sub(r"ата\b", "ите", zm.group(1)).replace("разпоредба", "разпоредби"))
            secs = [n.path for n in self.nodes.values()
                    if len(n.path) == 1 and n.path[0].t == "sec" and n.path[0].zone == z
                    and n.status == "live"]  # fmt: skip
            if z is not None and len(secs) > 1 and op.targets[0][0].t == "item":
                # "В допълнителните разпоредби се създава т. 28:" (ДВ бр. 54/2012, § 203, ЗЕВИ;
                # бр. 22/2009, § 9, ЗЗХТ): the § whose points end just before it (precision
                # round 11)
                first = op.targets[0][0]
                secs = [x for x in secs
                        if self.live((*x, first.model_copy(update={"n": first.n - 1, "s": 0})))
                        is not None
                        and self.live((*x, first)) is None]  # fmt: skip
            if z is not None and len(secs) == 1:
                op = replace(op, targets=[(*secs[0], *t) for t in op.targets])
        if (
            op.targets[0]
            and op.targets[0][0].t == "sec"
            and op.targets[0][0].zone is None
            and (
                (pz := parse_zone(payload[0].lstrip("„").strip()) if payload else None)
                or (
                    (zr := re.search(r"се\s+създава(?:т)?\s+„([^“]*разпоредб[аи])“", op.raw))
                    and (pz := parse_zone(zr.group(1)))
                )
            )
        ):
            # "След чл. 87 се създава „Допълнителна разпоредба“ с § 1:" (ДВ бр. 10/2011, § 10,
            # ЗАНН): the new § is in the zone its text opens, not beside the act's own §§
            op = replace(op, targets=[
                (t[0].model_copy(update={"zone": pz}), *t[1:]) if t and t[0].t == "sec" else t
                for t in op.targets
            ])  # fmt: skip
        anchor = op.targets[0][:-1]
        if anchor and self.live(anchor) is None:
            raise StepError(f"parent {path_slug(anchor)} does not exist")
        if not anchor and RANK[op.targets[0][0].t] > 0:
            raise StepError(
                f"no parent unit for {path_slug(op.targets[0])} (annex or unresolved context)"
            )
        zone = op.targets[0][0].zone if op.targets[0] else None
        if zone is not None and payload and parse_zone(payload[0].lstrip("„").strip()):
            payload = ["„" + payload[1].lstrip("„"), *payload[2:]] if len(payload) > 1 else []
        last = op.targets[0][-1] if op.targets and op.targets[0] else None
        if (
            last is not None
            and last.t in ("chapter", "section")
            and len(payload) == 1
            and re.search(
                r"[Сс]ъздава\s+се\s+(?:нов[аи]?\s+)?(?:глава|раздел)\s+\S+\s+с\s+"
                r"наименование\s*:?\s*$",
                op.raw,
            )
        ):
            # "Създава се глава единадесета с наименование:" / „ПРАВО НА ЕДНОКРАТНА ЦЕЛЕВА
            # ПОМОЩ …“ (ДВ бр. 53/2012, ПМС № 142/2012, § 3 on the ППЗВВ): the heading's
            # designator is the instruction's, its title the new text
            head = (f"Глава {ordinal_word(last.n, 'f')}" if last.t == "chapter"
                    else f"Раздел {to_roman(last.n)}")  # fmt: skip
            payload = ["„" + head, payload[0].lstrip("„")]
        nest = op.targets[0] if op.targets else ()
        if len(op.targets) == 1 and self._annex_section(nest, payload):
            # "В приложение № 2 … се създава част трета: „III. Част трета: 1. …“" (ДВ бр.
            # 18/2020, § 63, ЗДДС)
            pnodes = self._annex_part(nest[0], payload, nest[-1])
        else:
            pnodes = _drop_bare_parent(parse_payload(payload, anchor, zone), anchor, op.targets)
        if len(nest) > 1 and all(RANK[x.t] < 0 for x in nest):
            # "В част втора се създава дял шести …" (ДВ бр. 64/2020, § 46, ЗПФИ): the new
            # text's "Дял шести" heading goes in its част, as the act's other дялове do; the
            # разделите of a new глава go with it (НК, глава първа „а“, ДВ бр. 61/2025, § 9)
            pnodes = [
                replace(q, path=(*nest, *q.path[1:]))
                if q.path[:1] == nest[-1:] and all(RANK[x.t] < 0 for x in q.path)
                else q
                for q in pnodes
            ]
        if (
            nest
            and all(RANK[x.t] < 0 for x in nest)
            and nest[0].t != "annex"
            and self.live(nest) is None
            and pnodes
            and [x.t for x in pnodes[0].path[:1]] == ["art"]
            and (
                mn := re.search(
                    r"\b(?:глава|раздел)\s+[^\s„]+(?:\s+„[а-я]“)?\s+„([^„“]+(?:„[^“]*“[^„“]*)*)“"
                    r"\s+с\s+(?:нов[аи]?\s+)?чл\.",
                    op.raw,
                )
            )
        ):
            # „В глава десета се създава нов раздел VII „Информиране на обществеността и
            # консултации“ с чл. 168а – 168г:“ (ДВ бр. 65/2006, § 82, ЗВ), whose new text begins
            # with чл. 168а: the heading is the instruction's
            pnodes = [PNode(nest, "", mn[1]), *pnodes]
        if any(p.path == () for p in pnodes):
            raise StepError("new text has no designator")
        roots = [
            p for p in pnodes if not any(is_prefix(q.path, p.path) and q is not p for q in pnodes)
        ]
        want = {path_slug(t) for t in op.targets if RANK[t[-1].t] >= 0}
        got = {path_slug(p.path) for p in roots if RANK[p.path[-1].t] >= 0}
        if not want <= got and not got <= want:
            raise StepError(
                f"new text is for {', '.join(sorted(got))}, not {', '.join(sorted(want))}"
            )
        if (
            len(roots) == 1
            and roots[0].path[-1].t in ("para", "item")
            and roots[0].path[-1].s == 0
            and _NEW_UNIT_RE.search(op.raw)
            and not self.seeded
            and not self.unknown_base
            and (occ := self.live(roots[0].path)) is not None
            and not occ.since
            and not occ.unknown
        ):
            # "В чл. 11 … се създава нова ал. 3: „(3) Бюджетът …“" (ДВ бр. 123/1997, § 50,
            # ЗБАН), where ал. 3 has stood since the act was promulgated and the § renumbers
            # nothing: the new ал. 3 goes in before it, and the act's ал. 3 and those after
            # it move down one (бр. 103/2018: „Досегашната ал. 3 става ал. 7, а досегашната
            # ал. 4 става ал. 6“). Not when a law put the unit there (a numbering clash)
            self._shift_down(roots[0].path, change, step)
        clash: dict[Path, Node] = {}
        for p in pnodes:
            if (n := self.get(p.path)) is not None and n.status == "live":
                if (
                    n.path[-1].t == "art"
                    and not n.text.strip()
                    and len(under := self.subtree(p.path)) > 1
                    and all(x is n or x.status != "live" for x in under)
                ):
                    # "Създава се чл. 45: …" (ДВ бр. 83/2019, § 26, ЗТТСТИ), whose every
                    # алинея earlier laws repealed one by one: nothing of the article stands
                    continue
                if any(r.path == p.path for r in roots) and (
                    SECOND_NOTE in (op.note or "").split("; ")
                    or self._clashes(n, change.source, new=_NEW_UNIT_RE.search(op.raw) is not None)
                ):
                    # "В чл. 13, ал. 1 се създават т. 44 – 46" (ДВ бр. 85/2023) the day бр.
                    # 84/2023 creates т. 44: т. 45 and 46 go in; the second т. 44 waits
                    clash[p.path] = n
                    continue
                if not any(is_prefix(c, p.path) for c in clash):
                    raise StepError(f"{n.slug} already exists")
        for r in roots:
            seg = r.path[-1]
            if seg.t in ("para", "item") and seg.n > 1 and seg.s == 0:
                sib = (*r.path[:-1], seg.model_copy(update={"n": seg.n - 1}))
                if self.get(sib) is None and all(q.path != sib for q in pnodes):
                    step.warnings.append(
                        f"{r.path and path_slug(r.path)} created, but "
                        f"{path_slug(sib)} does not exist"
                    )
        enact = self._enact()
        prev_parent = self._parent_for(pnodes[0].path)
        if (
            len(pnodes[0].path) == 1
            and pnodes[0].path[0].t == "art"
            and (
                mh := re.match(
                    r"^[Вв]\s+(глава\s+\S+(?:\s+„[а-я]“)?)"
                    r"(?:,\s*(раздел\s+[IVXІХ]+[а-я]?(?:\s+„[а-я]“)?))?\s+се\s+създава",
                    op.raw,
                )
            )
            and (hh := parse_heading(mh[1])) is not None
            and not hh[1]
            # „В глава четиринадесета, раздел IV се създава чл. 230г“ (ДВ бр. 20/2021, § 251, ЗЕС)
            and ((hs := parse_heading(mh[2]) if mh[2] else None) is None or not hs[1])
            and (named_ch := self.live((hh[0], *((hs[0],) if hs else ())))) is not None
            # „В глава шестнадесета се създават чл. 95а и 95б“ (ДВ бр. 27/2021, § 22, ППЗДДС):
            # чл. 95 is in раздел III of that глава, and they follow it there
            and named_ch.slug not in {h.slug for h in _heading_chain(self, prev_parent or "")}
        ):
            # "В глава седма се създават чл. 33а – 33г:" (ДВ бр. 6/2009, § 15, ЗЧАВ), where чл. 33
            # ends глава шеста: the new articles open глава седма, as the law says
            prev_parent = named_ch.slug
        if pnodes[0].path and len(pnodes[0].path) == 1 and pnodes[0].path[0].t == "section":
            # "След чл. 69 се създават раздел IIа с чл. 69а – 69в и раздел IIб …" (ДВ бр.
            # 39/2005, § 34, ЗППЦК): a раздел among articles of a глава is that глава's, as
            # its other раздели are ("В глава пета в заглавието на раздел IIа …", бр. 86/2006)
            first_art = next((q.path for q in pnodes if len(q.path) == 1 and q.path[0].t == "art"),
                             None)  # fmt: skip
            chap = self._chapter_of(self._parent_for(first_art)) if first_art else None
            if chap is not None:
                pnodes = [replace(q, path=(*chap, *q.path))
                          if len(q.path) == 1 and q.path[0].t == "section" else q
                          for q in pnodes]  # fmt: skip
                if any((n := self.get(q.path)) is not None and n.status == "live"
                       for q in pnodes if len(q.path) == 2):  # fmt: skip
                    raise StepError(f"{path_slug(pnodes[0].path)} already exists")
        aside: dict[Path, list[Node]] = {r: [] for r in clash}
        left_over: list[str] = []  # headings that take the number of one repealed before
        for r in roots:
            if r.path[-1:] and r.path[-1].t == "art" and (o := self.get(r.path)) is not None:
                # "Създава се нов чл. 140а" (ДВ бр. 55/2025, § 7, ГПК) after КС Решение № 11/2024
                # voided the old one: its т. 8 – 12 are not points of the new article
                fresh = {q.path for q in pnodes}
                for x in self.subtree(r.path) if o.status != "live" else []:
                    if x.path not in fresh:
                        del self.nodes[x.slug]
            elif (
                r.path[-1:]
                and r.path[-1].t in ("para", "item", "letter")
                and (o := self.get(r.path)) is not None
                and o.status != "live"
            ):
                # "Създава се нова т. 14" (ДВ бр. 15/2018, § 16, ЗКФН чл. 17, ал. 1), where the т.
                # 14 repealed before (бр. 95/2017, § 12) had букви „а“ – „в“: none of the new one
                fresh = {q.path for q in pnodes}
                for x in self.subtree(r.path):
                    if x.path not in fresh:
                        del self.nodes[x.slug]
                        step.touched.append(x.slug)
        for p in pnodes:
            if len(p.path) == 1 and RANK[p.path[0].t] < 0 and p.path[0].t != "annex":
                prev_parent = self._heading_parent(p.path, prev_parent)
            node = Node(
                path=p.path,
                text=p.text,
                heading=p.heading,
                lineage=self._fresh(),
                consolidation="derived",
                change=replace(change, type="inserted"),
                parent=prev_parent if len(p.path) == 1 else path_slug(p.path[:-1]),
                enactment=enact,
                since=self.today,
            )
            if (hr := next((c for c in clash if is_prefix(c, p.path)), None)) is not None:
                aside[hr].append(node)
                if _is_heading(node):
                    # глава пета of ДВ бр. 102/2022, § 28 (ЗПЗП) waits for § 29 to move the old
                    # one away; its чл. 48 and 49 are new and go in at once, under it
                    prev_parent = node.slug
                continue
            if _is_heading(node) and (was := self.nodes.get(node.slug)) is not None:
                left_over.append(was.slug)
            self.nodes[node.slug] = node
            if _is_heading(node):
                # "В глава втора се създава раздел Iа с чл. 29а – 29р" (ДВ бр. 28/2016, § 12):
                # the articles after a new heading belong to it
                prev_parent = node.slug
            step.touched.append(node.slug)
        for hr, ns in aside.items():
            self._hold(hr, ns, step, clash[hr])
            # the unit there keeps its own words and cause; the second one is ``parallel``
        if all(RANK[p.path[-1].t] < 0 for p in pnodes) and not op.under:
            self._adopt_following(pnodes[-1].path, op.raw, step)
        self._under_their_headings(op, change)
        self._former_members(left_over)

    def _under_their_headings(self, op: AmendOp, change: Change) -> None:
        """The articles of a new text put in force in parts stand under the headings it prints
        them with, whichever part comes first (:attr:`AmendOp.under`): чл. 51г of раздел VІа
        half a year after the rest (ДВ бр. 81/2025, § 40, ЗОИК), чл. 72к before its глава шеста
        „б“ (ДВ бр. 64/2006, § 55, ЗПРПМ)."""
        for art, heading in op.under:
            n, h = self.get(art), self.get(heading)
            if h is None and len(heading) == 1 and heading[0].t == "section" and n is not None:
                up = self._chapter_of(n.parent)
                h = self.get((*up, *heading)) if up else None
            if (
                n is not None
                and h is not None
                and h.status == "live"
                and n.change is not None
                and n.change.source == change.source
                and n.change.type == "inserted"
            ):
                n.parent = h.slug

    def _former_members(self, headings: list[str]) -> None:
        """Articles repealed with a глава are none of a new one under its number: чл. 279а of
        ЗВД went with the old глава единадесета (ДВ бр. 23/2024, § 21), and the new one (§ 20)
        has no such article. They stand where their numbers put them, after the article before."""
        if not headings:
            return
        arts = self._arts()
        for k, n in enumerate(arts):
            if n.parent not in headings or n.status == "live" or k == 0:
                continue
            n.parent = arts[k - 1].parent

    def _arts(self) -> list[Node]:
        return sorted(
            (n for n in self.nodes.values() if len(n.path) == 1 and n.path[0].t == "art"),
            key=lambda n: order_key(n.path),
        )

    def _adopt_following(self, heading: Path, raw: str, step: Step) -> None:
        """A heading put between articles ("След чл. 187 се създава наименование раздел
        ІІа", ДВ бр. 1/2011, § 59; "преди чл. 307 се създава наименование: „Раздел І …“",
        ДВ бр. 62/2016, § 166) takes the articles from there to the next heading, those
        repealed with them. „Раздел I“ with no article named („В глава осма се създава
        наименование: „Раздел I Общи положения““, ДВ бр. 102/2012, § 48, ЗЛПХМ) opens its
        глава: it takes the articles from the глава's first."""
        slug = path_slug(heading)
        h = self.nodes[slug]
        rank = RANK[heading[-1].t]
        arts = self._arts()
        m = re.search(r"\b(след|преди)\s+чл\.\s*(\d+)([а-я]?)\b", raw, re.I)
        before = m is not None and m.group(1).lower() == "преди"
        if m is not None:
            # „след чл. 228а“, which a later § of the same law creates (ДВ бр. 20/2021, § 242
            # and 243, ЗЕС): the place is that of its number
            at = (Segment(t="art", n=int(m.group(2)), s=_sfx(m.group(3) or None)),)
            k = next((k for k, n in enumerate(arts) if order_key(n.path) > order_key(at)
                      or (before and n.path == at)), len(arts))  # fmt: skip
        elif (heading[-1].n, heading[-1].s) == (1, 0) and h.parent is not None:
            k = next((k for k, n in enumerate(arts) if n.parent == h.parent), len(arts))
        else:
            return
        if k == len(arts):
            return
        #: the headings that have live articles before the place: the new one cuts them in two
        cut = {x.slug for n in arts[:k] if n.status == "live"
               for x in _heading_chain(self, n.parent or "")}  # fmt: skip

        def unit(n: Node) -> Node:
            """What goes under the new heading with the article: the highest heading over it that
            is lower than the new one and begins after the place, or the article itself."""
            over = _heading_chain(self, n.parent or "")
            return next((x for x in over if RANK[x.path[-1].t] > rank and x.slug not in cut), n)

        under = unit(arts[k]).parent
        held = self.nodes.get(under or "")
        if held is not None and len(heading) == 1 and RANK[held.path[-1].t] < rank:
            # „§ 43. След чл. 123н … 1. Създава се дял втори … 2. Създава се глава девета „а““
            # (ДВ бр. 67/2003, КЗОО): the глава is in the new дял, which has чл. 124 by then
            h.parent = under
        elif not before and under != h.parent and under not in cut:
            return  # the next heading begins there
        open_ = {under, *(x.slug for x in _heading_chain(self, under or "") if x.slug in cut)}
        moved: list[Node] = []
        count = 0
        for n in arts[k:]:
            u = unit(n)
            if u in moved:
                continue
            if u.parent in open_ and u is not h:
                moved.append(u)
                count += u is n
            elif n.status == "live":
                break
        for u in moved:
            u.parent = slug
        if whole := [u.slug for u in moved if _is_heading(u)]:
            step.warnings.append(f"{', '.join(whole)} now under {slug}")
        if count:
            step.warnings.append(f"{count} articles from {arts[k].slug} now under {slug}")

    def _in_chapter_of(self, article: str, section: Path) -> Path:
        """A new раздел placed by an article ("След чл. 187 се създава наименование раздел
        ІІа", ДВ бр. 1/2011, § 59) belongs to that article's глава."""
        m = re.match(r"чл\.\s*(\d+)([а-я]?)$", article)
        if m is None:
            raise StepError(f"раздел placed by {article}: not an article")
        art = (Segment(t="art", n=int(m.group(1)), s=_sfx(m.group(2) or None)),)
        n = self.live(art)
        head = parse_slug(n.parent) if n is not None and n.parent else ()
        if not head or head[0].t != "chapter":
            if n is not None and not head:
                return section  # an act of раздели with no глави: the раздел stands alone
            raise StepError(f"раздел placed by {article}: its глава is not known")
        return (head[0], *section)

    def _chapter_with_section(self, section: Path) -> Path:
        """A раздел named with no глава ("Раздели VI, VII и VIII се отменят.", ДВ бр. 18/2006,
        § 31 on the ППЗП): the раздел as it stands, or in the one live глава that has it."""
        if len(section) != 1 or section[0].t != "section" or self.live(section) is not None:
            return section
        hosts = [n.path for n in self.nodes.values()
                 if n.status == "live" and len(n.path) == 2 and n.path[0].t == "chapter"
                 and n.path[1] == section[0]]  # fmt: skip
        if len(hosts) != 1:
            raise StepError(f"{path_slug(section)}: {len(hosts)} глави have it")
        return hosts[0]

    def _chapter_of(self, slug: str | None) -> Path | None:
        """The глава a heading (or a unit under it) sits in, if any."""
        seen: set[str] = set()
        while slug and slug not in seen:
            seen.add(slug)
            n = self.nodes.get(slug)
            if n is None or not n.path:
                return None
            for k in range(len(n.path), 0, -1):
                if n.path[k - 1].t == "chapter":
                    return n.path[:k]
            slug = n.parent
        return None

    def _parent_for(self, path: Path) -> str | None:
        """Heading parent of a new top-level unit: that of its predecessor."""
        if len(path) != 1:
            return path_slug(path[:-1]) if path[:-1] else None
        before = [
            n
            for n in self.nodes.values()
            if len(n.path) == 1 and not _is_heading(n) and order_key(n.path) < order_key(path)
        ]
        if path[0].t == "sec" and path[0].zone is not None:
            # „След чл. 87 се създава „Допълнителна разпоредба“ с § 1“ (ДВ бр. 10/2011, § 10,
            # ЗАНН): the §§ stand under a title of their own, not in the глава of чл. 87
            before = [n for n in before if n.path[0].zone == path[0].zone]
        if not before:
            return None
        parent = max(before, key=lambda n: order_key(n.path)).parent
        # "§ 34 относно … глава тридесет и четвърта „н“, раздели I и II" (ЗИД на ЗКПО, ДВ
        # бр. 110/2026, § 56): раздел III stands from the clause's day with no articles; its
        # чл. 260я40 – 260я55 come a year later and go into it, not into раздел II
        p = self.nodes.get(parent or "")
        if p is not None and _is_heading(p) and p.path:
            last = p.path[-1]
            beside = [
                h for h in self.nodes.values()
                if _is_heading(h) and h.parent == p.parent and h.path
                and h.path[-1].t == last.t and order_key(h.path) > order_key(p.path)
            ]  # fmt: skip
            # the very next one, in force or not: глава единадесета of ЗМСМА holds its
            # преходни разпоредби, and чл. 58а of глава седма is not for it
            nxt = min(beside, key=lambda h: order_key(h.path)) if beside else None
            if (
                nxt is not None
                and nxt.status == "live"
                and not any(n.parent == nxt.slug for n in self.nodes.values())
                # чл. 4а of ЗПРПМ (ДВ бр. 92/2020, § 3) stands before чл. 5 of the same глава
                and not any(n.parent == p.slug and len(n.path) == 1
                            and order_key(n.path) > order_key(path)
                            for n in self.nodes.values())
            ):  # fmt: skip
                return nxt.slug
        return parent

    def _heading_parent(self, path: Path, near: str | None) -> str | None:
        """What a new heading is under: „глава тридесет и четвърта „б““ after глава 34а of
        част пета „а“ (ДВ бр. 106/2023 on ЗКПО) is that part's, a sibling of глава 34а, not
        inside it: up from the heading before it to the first of a higher rank; with none
        before it in the new text, where the last heading of its kind before it stands."""
        rank = RANK[path[0].t]
        while near is not None:
            n = self.nodes.get(near)
            if n is None or not _is_heading(n):
                break
            if RANK[n.path[-1].t] < rank:
                return near
            near = n.parent
        before = [n for n in self.nodes.values()
                  if n.status == "live" and len(n.path) == 1 and n.path[0].t == path[0].t
                  and order_key(n.path) < order_key(path)]  # fmt: skip
        return max(before, key=lambda n: order_key(n.path)).parent if before else None

    def _shift_down(self, at: Path, change: Change, step: Step) -> None:
        """The units of ``at``'s kind beside it from ``at`` on move down one number: an
        implicit renumbering before a new unit put at ``at`` (see :meth:`_insert`)."""
        seg = at[-1]
        sibs = sorted(
            (n.path for n in self.nodes.values()
             if len(n.path) == len(at) and n.path[:-1] == at[:-1] and n.path[-1].t == seg.t
             and n.path[-1].zone == seg.zone and n.path[-1].n >= seg.n),
            key=lambda p: (p[-1].n, p[-1].s),
        )  # fmt: skip
        if any(p[-1].s for p in sibs):
            raise StepError(f"{path_slug(at)} already exists (lettered units after it)")
        to = [(*p[:-1], p[-1].model_copy(update={"n": p[-1].n + 1})) for p in sibs]
        shift = AmendOp(kind="renumber", unit="", raw="", targets=sibs, to=to)
        self._renumber(shift, change, step)
        step.warnings.append(
            f"{path_slug(at)} taken by a new unit: {path_slug(sibs[0])} – "
            f"{path_slug(sibs[-1])} move down one"
        )

    def _rezone(self, op: AmendOp, change: Change, step: Step) -> None:
        """A zone's §§ become another zone's (its heading changed: „Допълнителни и
        заключителни разпоредби“ → „Преходни и заключителни разпоредби“, ДВ бр. 33/2000)."""
        za, zb = op.targets[0][0].zone, op.to[0][0].zone
        moving = [n for n in self.nodes.values() if n.path and n.path[0].t == "sec"
                  and n.path[0].zone == za]  # fmt: skip
        if not moving:
            raise StepError(f"no § in zone {za}")
        tops = {n.path[0].model_copy(update={"zone": zb}) for n in moving}
        if any(self.get((t,)) is not None for t in tops):
            raise StepError(f"zone {zb} already has a § of zone {za}'s numbers")
        for n in moving:
            del self.nodes[n.slug]
        for n in moving:
            new_path = (n.path[0].model_copy(update={"zone": zb}), *n.path[1:])
            parent = None if len(new_path) == 1 else path_slug(new_path[:-1])
            moved = replace(n, path=new_path, parent=parent)
            self.nodes[moved.slug] = moved
            step.touched.append(moved.slug)
        if za is not None and zb is not None:
            self.zone_alias[za] = zb
        step.warnings.append(f"zone {za} became zone {zb}: {len(tops)} §§")

    def _renumber(self, op: AmendOp, change: Change, step: Step) -> None:
        if op.note == "zone" and len(op.targets) == 1 and len(op.to) == 1:
            self._rezone(op, change, step)
            return
        if not op.targets and len(op.to) == 1 and re.search(r"текст", op.raw):
            self._text_to_para(op, change, step)
            return
        if (
            len(op.targets) == 1
            and len(op.to) == 1
            and op.to[0][-1].t == "para"
            and (op.to[0][:-1] == op.targets[0] or len(op.to[0]) == 1)
            and op.targets[0][-1].t in ("art", "sec")
            and re.search(r"[Дд]осегашни(?:ят|я)\s+текст", op.raw)
        ):
            # "Досегашният текст на чл. 26 става ал. 1" (ДВ бр. 39/2008, § 6, ППЗДДС): the
            # article names itself; its text, not the article, becomes ал. 1
            dst = op.to[0] if len(op.to[0]) > 1 else (*op.targets[0], *op.to[0])
            self._text_to_para(replace(op, targets=[], to=[dst]), change, step)
            return
        if not op.targets or len(op.targets) != len(op.to):
            raise StepError(f"cannot pair {len(op.targets)} old with {len(op.to)} new numbers")
        if (
            len(op.targets) == 1
            and re.search(r"[Дд]осегашн\w+\s+(?:ал|т)\.\s*\d+[а-я]?\s+„\(отм\.", op.raw)
            and self.live(op.targets[0]) is not None
        ):
            # "в чл. 4 досегашната ал. 4 „(отм., ДВ, бр. 112 от 2003 г.)“ става ал. 6: „…“" (ДВ
            # бр. 103/2017, § 37, ЗКФН), where a law in force the same day (бр. 95/2017, § 3)
            # had put a live алинея in ал. 4: the repealed one it names is gone; the live one
            # does not move. The new text it gives goes in under the new number.
            if not op.payload:
                raise StepError(
                    f"{path_slug(op.targets[0])} is live; the repealed one named is gone"
                )
            step.warnings.append(
                f"{path_slug(op.targets[0])} is live; the repealed one named is gone: "
                f"its new text goes in as {path_slug(op.to[0])}"
            )
            self._insert(replace(op, kind="insert", targets=list(op.to), to=[]), change, step)
            return
        named = re.search(
            # (the quote may hold the words alone: "Досегашната т. 6 „съдебните изпълнители при
            # образувано изпълнително дело;“ става т. 9", ДВ бр. 98/2016, § 17; it may open with
            # the term a point defines: "досегашната т. 44 „44. „Идентификационен код на
            # правния субект“ е код, който …“ става т. 53", бр. 104/2026, § 22, ЗДКИСДПКИ)
            r"[Дд]осегашн\w+\s+(?:ал|т)\.\s*\d+[а-я]?\s+„(?:(?:\(\d+[а-я]?\)|\d+[а-я]?\.)\s*)?"
            r"(?P<q>(?:„[^„“]+“)?[^„“]{12,})",
            op.raw,
        )
        if len(op.targets) == 1 and named:
            # "Досегашната т. 13 „13. пред министъра на финансите, относно …“ става т. 14"
            # (ДВ бр. 8/2023, § 12, ЗКФН чл. 25, ал. 1), where two laws of 2022 each created a
            # т. 13: the words quoted say which; another т. 13 does not move, and one kept
            # aside in a numbering clash (:class:`Held`) gets its place
            def fits(text: str) -> bool:
                # many points open alike ("по предложение на ресорния заместник-председател
                # упражнява правомощията …"): compare as much as both have, up to 100 letters
                want, have = (
                    re.sub(r"\s+", " ", re.sub("[„“]", "", _fold(x))).strip().rstrip(".;:, ")
                    for x in (named["q"], text or "")
                )
                k = min(len(want), len(have), 100)
                return k < 12 or want[:k] == have[:k]

            n = self.live(op.targets[0])
            if n is None or not fits(n.text):
                h = next(
                    (h for h in self.held if h.root == op.targets[0] and fits(h.nodes[0].text)),
                    None,
                )
                if h is not None:
                    self._move_held(h, op.to[0], change, step)
                    return
                if n is not None:
                    raise StepError(f"{path_slug(op.targets[0])} is not the unit quoted")
        moving: list[tuple[Path, Path, list[Node]]] = []
        for src, dst in zip(op.targets, op.to, strict=True):
            if self.live(src) is None:
                gone = self.get(src) is not None
                if not (gone and len(op.targets) > 1):
                    raise StepError(
                        f"{path_slug(src)} {'is repealed' if gone else 'does not exist'}"
                    )
                # "Досегашните т. 2, 3, 4 и 5 стават съответно т. 7, 8, 9 и 10" where т. 4 was
                # repealed (ДВ бр. 14/2009, § 40, ЗЗДет ДР § 1): the repealed point moves with
                # the list, so the new т. 2 – 6 find their places free
                step.warnings.append(f"{path_slug(src)} is repealed; moved with the list")
            moving.append((src, dst, self.subtree(src)))
        overwritten = False
        said: tuple[str, str | None, str] = ("", None, "")
        if len(moving) == 1:
            # "2. Досегашната ал. 10 става ал. 11 … 3. Досегашната ал. 11 става ал. 12" (ДВ бр.
            # 62/2022, § 2, ЗСВ чл. 136), where ал. 11 was void (Решение № 7/2021 на КС): the
            # one that т. 3 names is the void one, not the one that т. 2 has just put there
            src, dst, ns = moving[0]
            said = (change.source, self.today, op.unit.split(",")[0])
            under = self.under.pop(path_slug(src), None)
            here = ns[0].change
            if (
                under is not None
                and under[0] == said
                and here is not None
                # (the § may also have changed its words: „… става ал. 11 и в нея думите …“)
                and here.type in ("renumbered", "amended")
                and here.source == change.source
            ):
                step.warnings.append(f"{path_slug(src)} that was there before is void or repealed")
                moving = [(src, dst, under[1])]
                overwritten = True
        leaving = {n.slug for _, _, ns in moving for n in ns}
        for _, dst, _ in moving:
            occ = self.get(dst)
            if (
                occ is not None
                and occ.status != "live"
                and occ.slug not in leaving
                and len(moving) == 1
            ):
                self.under[occ.slug] = (said, self.subtree(dst))
            if occ is not None and occ.status == "live" and occ.slug not in leaving:
                if self.aside and len(moving) == 1:
                    self._renumber_aside(moving[0], occ, change, step)
                    return
                raise StepError(f"{occ.slug} is occupied")
            if occ is not None and occ.status != "live" and occ.slug not in leaving:
                # "досегашните ал. 18 и 19 се отменят" and "Досегашната ал. 14 става ал. 19"
                # (ДВ бр. 99/2017, § 10, ЗПУО чл. 282): the points of the ал. repealed are none
                # of the one that takes its number
                for n in self.subtree(dst):
                    if n.path != dst and n.status != "live" and n.slug not in leaving:
                        del self.nodes[n.slug]
                        step.touched.append(n.slug)
        for _, _, ns in moving if not overwritten else ():
            for n in ns:
                del self.nodes[n.slug]
        renamed: dict[str, str] = {}
        for src, dst, ns in moving:
            for n in ns:
                new_path = (*dst, *n.path[len(src) :])
                renamed[n.slug] = path_slug(new_path)
                moved = replace(
                    n,
                    path=new_path,
                    since=self.today or n.since,
                    change=replace(change, type="renumbered", prev=n.path),
                    consolidation=n.consolidation
                    if n.consolidation in ("partial", "ai")
                    else "derived",
                    # „ал. 2 става чл. 19а, ал. 1“ (ДВ бр. 33/2000, § 17, ЗТТИ): under чл. 19а
                    parent=n.parent
                    if n.path == src and dst[:-1] == src[:-1]
                    else path_slug(new_path[:-1])
                    if len(new_path) > 1
                    else n.parent,
                )
                self.nodes[moved.slug] = moved
                step.touched.append(moved.slug)
            top = dst[:1]
            if len(dst) > 1 and top[0].t == "art" and self.get(top) is None:
                # „Досегашната ал. 2 става чл. 19а, ал. 1“ (ДВ бр. 33/2000, § 17, ЗТТИ): the
                # article that has no text but its алинеи comes with the first of them
                art = Node(
                    path=top, text="", lineage=self._fresh(), consolidation="derived",
                    change=replace(change, type="inserted"), parent=self._parent_for(top),
                    enactment=self._enact(), since=self.today,
                )  # fmt: skip
                self.nodes[art.slug] = art
                step.touched.append(art.slug)
        if any(RANK[src[-1].t] < 0 for src, _, _ in moving):
            # "Досегашната глава деветнадесета става глава двадесет и трета" (ДВ бр.
            # 109/2013, § 60, ЗДКИСДПКИ): the articles under a heading name it as their parent
            for m in self.nodes.values():
                if m.parent in renamed and m.slug not in renamed.values():
                    m.parent = renamed[m.parent]
        if named and len(op.targets) == 1 and self.live(op.targets[0]) is None:
            # "Досегашната т. 6 „съдебните изпълнители …“ става т. 9" (ДВ бр. 98/2016, § 17,
            # ЗКИ чл. 56а, ал. 3), where бр. 59 and 62/2016 each created a т. 6 the same day:
            # the law names the one it moves by its words; the one kept aside stays т. 6
            h = next((h for h in self.held if h.root == op.targets[0]), None)
            if h is not None:
                self.held.remove(h)
                for m in h.nodes:
                    self.nodes[m.slug] = m
                    step.touched.append(m.slug)
                h.step.warnings.append(
                    f"{path_slug(h.root)} once {change.source} moved the other unit of that "
                    "number, named by its words"
                )
                step.warnings.append(f"the unit kept aside ({h.clash}) keeps its number")

    def _renumber_aside(
        self, moving: tuple[Path, Path, list[Node]], occ: Node, change: Change, step: Step
    ) -> None:
        """ "б) създава се нова т. 9 … в) досегашната т. 9 става т. 10; г) досегашната т. 10
        става т. 11 и в нея: …" (ДВ бр. 23/2021, § 8, т. 13, ЗЗП чл. 186, ал. 2), where ДВ бр.
        57/2015 had created a т. 11 the § does not name: ДВ has two units of т. 11. The unit
        moved is kept aside under its new number (:class:`Held`), and the § goes on."""
        src, dst, ns = moving
        for n in ns:
            del self.nodes[n.slug]
        moved = [
            replace(
                n,
                path=(*dst, *n.path[len(src) :]),
                since=self.today or n.since,
                change=replace(change, type="renumbered", prev=n.path),
                consolidation=n.consolidation
                if n.consolidation in ("partial", "ai")
                else "derived",
                parent=n.parent if n.path == src else path_slug((*dst, *n.path[len(src) : -1])),
            )
            for n in ns
        ]
        by = occ.change.source if occ.change else "?"
        clash = f"{path_slug(dst)} is also {by}'s {occ.slug} (from {occ.since})"
        self.held.append(Held(dst, moved, step, clash, aside=True))
        step.warnings.append(
            f"numbering clash: {clash}, which the § leaves in place; "
            f"{path_slug(src)} kept aside as {path_slug(dst)}"
        )

    def apply_aside(self, h: Held, op: AmendOp, change: Change) -> Step:
        """Apply ``op`` to a unit kept aside, with the unit that holds its number set apart
        meanwhile: "… става т. 11 и в нея буква „к“ се изменя така" is the moved т. 11's."""
        root = path_slug(h.root)

        def under(slug: str) -> bool:
            return slug == root or slug.startswith(root + "/")

        there = {k: n for k, n in self.nodes.items() if under(k)}
        for k in there:
            del self.nodes[k]
        for n in h.nodes:
            self.nodes[n.slug] = n
        try:
            st = self.apply(op, change)
        finally:
            h.nodes = sorted((n for k, n in self.nodes.items() if under(k)),
                             key=lambda n: order_key(n.path))  # fmt: skip
            for n in h.nodes:
                del self.nodes[n.slug]
            self.nodes.update(there)
        st.warnings.append(f"applied to the unit kept aside as {root}")
        return st

    def _everywhere_aside(self, op: AmendOp, change: Change, step: Step) -> bool:
        """An order for every text of the act, or of the unit it names, holds for the units kept
        aside too, whatever their number: ППЗЛОД чл. 108 has had two ал. 5 since ДВ бр. 101/2003.
        False when none of them has the words."""
        done = False
        for h in self.held:
            if op.targets and not any(
                (len(t) < len(h.root) and is_prefix(t, h.root))
                or any(n.path == h.root[:1] for n in self._members(t))
                for t in op.targets
            ):
                continue
            if any(is_prefix(e, h.root) for e in op.exclude):
                continue
            tree = self.nodes
            was = {n.slug: (n.heading, n.text) for n in h.nodes}
            self.nodes = {n.slug: n for n in h.nodes}
            aside = Step(op=op, source=step.source, ok=True)
            try:
                self._words_any(replace(op, targets=[]), change, aside)
            except StepError as e:
                if not str(e).startswith("text not found"):
                    raise
            finally:
                self.nodes = tree
            changed = [n.slug for n in h.nodes if was[n.slug] != (n.heading, n.text)]
            if changed:
                done = True
                step.touched += [s for s in changed if s not in step.touched]
                step.warnings.append(f"applied to the second {path_slug(h.root)} kept aside too")
        return done

    def _settle_aside(self, step: Step) -> None:
        """A unit a cascade moved aside takes its number once the unit that held it is gone
        (repealed or moved on), and goes with its parent ("В глава девета раздел IV … с чл.
        186, 186а, 187, 188, 189, 190 се отменя", ДВ бр. 13/2026, § 14, ЗЗП): the clash is
        over."""
        for h in list(self.held):
            if not h.aside:
                continue
            if len(h.root) > 1 and self.live(h.root[:-1]) is None:
                self.held.remove(h)
                h.step.warnings.append(f"kept aside until {step.source} took its parent away")
                continue
            if self.live(h.root) is not None:
                continue
            self.held.remove(h)
            for n in h.nodes:
                self.nodes[n.slug] = n
                step.touched.append(n.slug)
            h.step.warnings.append(f"{path_slug(h.root)} free again: the unit kept aside takes it")
            step.warnings.append(f"the unit kept aside ({h.clash}) takes {path_slug(h.root)}")

    def drop_held_under(self, paths: list[Path], step: Step) -> None:
        """A unit kept aside goes with the unit that holds it, restated or repealed whole ("В
        чл. 186 ал. 2 се изменя така: …", ДВ бр. 13/2026, ЗЗП): the clash is over."""
        for h in list(self.held):
            if any(is_prefix(p, h.root) and p != h.root for p in paths):
                self.held.remove(h)
                h.step.warnings.append(f"kept aside until {step.source} restated its parent")
                step.warnings.append(f"the unit kept aside as {path_slug(h.root)} goes with it")

    def _move_held(self, h: Held, dst: Path, change: Change, step: Step) -> None:
        """A unit kept aside in a numbering clash gets a new number: its place if free, else
        it waits there, a clash again ("става т. 47" where бр. 31/2025 had just created a т.
        47 of its own, ДВ бр. 54/2025, ЗКФН чл. 13, ал. 1)."""
        moved = [
            replace(
                n,
                path=(*dst, *n.path[len(h.root) :]),
                since=self.today or n.since,
                change=replace(change, type="renumbered", prev=n.path),
                parent=n.parent
                if n.path == h.root
                else path_slug((*dst, *n.path[len(h.root) : -1])),
            )
            for n in h.nodes
        ]
        self.held.remove(h)
        occ = self.live(dst)
        if occ is not None:
            first = h.nodes[0].change.source if h.nodes[0].change else change.source
            if not self._clashes(occ, first) and not self._clashes(occ, change.source):
                self.held.append(h)
                raise StepError(f"{occ.slug} is occupied")
            src = occ.change.source if occ.change else "?"
            clash = f"{path_slug(dst)} is also {src}'s {occ.slug} (from {occ.since})"
            self.held.append(Held(dst, moved, h.step, clash))
            step.warnings.append(
                f"numbering clash: {clash}; kept aside until a later law numbers it"
            )
            return
        for m in moved:
            self.nodes[m.slug] = m
            step.touched.append(m.slug)
        h.step.warnings.append(f"numbered {path_slug(dst)} by {change.source}")
        step.warnings.append(f"the unit kept aside ({h.clash}) takes {path_slug(dst)}")

    def _text_to_para(self, op: AmendOp, change: Change, step: Step) -> None:
        """ "Досегашният текст става ал. 1": the article's text and its points move
        under a new ал. 1."""
        dst = op.to[0]
        art = self.live(dst[:-1])
        if art is None:
            raise StepError(f"{path_slug(dst[:-1])} does not exist")
        if (
            (made := self.live(dst)) is not None
            and made.change is not None
            and made.change.source == change.source
            and made.change.type == "renumbered"
        ):
            # "Създава се ал. 2" before "Досегашният текст става ал. 1" in one §: the text
            # already went to ал. 1 (:meth:`_paraless`)
            step.touched.append(made.slug)
            return
        # "Член 56 се изменя така: „Чл. 56. Декларацията …“" (ДВ бр. 94/2012) repealed its
        # алинеи; "Досегашният текст става ал. 1" (бр. 97/2017, § 45) moves the live text
        # only, and the new ал. 1 takes the slot of the repealed one
        kids = [n for n in self.subtree(art.path) if n is not art and n.status == "live"]
        # "1. Създава се ал. 1: … 2. Досегашният текст става ал. 2." (ДВ бр. 86/2017,
        # чл. 434 ГПК): a paragraph the same § just created stays where it is
        fresh = {
            k.slug
            for k in kids
            if k.change is not None
            and k.change.source == change.source
            and k.path[len(art.path)].t == "para"
            and k.path[len(art.path)] != dst[-1]
        }
        kids = [k for k in kids if k.slug not in fresh]
        if any(len(k.path) == len(art.path) + 1 and k.path[-1].t == "para" for k in kids):
            raise StepError(f"{art.slug} already has paragraphs")
        if not art.text and not kids and not art.unknown:
            raise StepError(f"{art.slug} has no text")
        # its points repealed before go with the text they were part of (ДВ бр. 110/2007, § 1,
        # ЗМДТ чл. 1, т. 6; ЗВ чл. 40, т. 3); a repealed алинея was no part of it
        kids += [
            n
            for n in self.subtree(art.path)
            if n is not art
            and n.status != "live"
            and n.slug not in fresh
            and all(g.t in ("item", "letter") for g in n.path[len(art.path) :])
        ]
        al = Node(
            path=dst,
            text=art.text,
            lineage=self._fresh(),
            consolidation="partial" if art.unknown else "derived",
            change=replace(change, type="renumbered"),
            parent=art.slug,
            enactment=art.enactment,
            unknown=art.unknown,
        )
        art.text = ""
        art.unknown = False
        self._touch(art, change, step)
        for k in kids:
            del self.nodes[k.slug]
        self.nodes[al.slug] = al
        step.touched.append(al.slug)
        for k in kids:
            np = (*dst, *k.path[len(art.path) :])
            moved = replace(
                k,
                path=np,
                parent=path_slug(np[:-1]),
                change=replace(change, type="renumbered", prev=k.path),
                consolidation=k.consolidation
                if k.consolidation in ("partial", "ai")
                else "derived",
            )
            self.nodes[moved.slug] = moved
            step.touched.append(moved.slug)

    def _heading_of_named_articles(self, op: AmendOp) -> AmendOp:
        """„Глава седма „Фонд „Тютюн“ с чл. 19 и 19а се отменя.“ (ДВ бр. 50/2012, § 10, ЗТТСТИ)
        where the rebuild numbers that chapter otherwise (its глава шеста, a step before it
        missed): the chapter that holds the articles the instruction names, when the chapter
        of that number holds none of them and one other chapter holds them all."""
        heads = [t for t in op.targets if len(t) == 1 and RANK[t[0].t] < 0]
        arts: list[Path] = [t for t in op.targets if len(t) == 1 and t[0].t == "art"]
        if len(heads) != 1 or len(heads) + len(arts) != len(op.targets):
            return op
        if not arts and (mc := re.search(r"\bс\s+(чл\.\s*\d[^:;„]*?)\s+се\s+отменя", op.raw)):
            # the articles named in words the parse left out („… „Фонд „Тютюн“ с чл. 19 и 19а
            # се отменя“: the quotes inside the heading)
            cm = parse_citation(mc.group(1), 0)
            arts = [p for t in cm.targets for p in t.expand()] if cm is not None else []
        h = self.get(heads[0])
        nodes = [n for t in arts if (n := self.get(t)) is not None]
        if h is None or not nodes:
            return op
        arts = [n.path for n in nodes]
        parents = {n.parent for n in nodes if n is not None}
        if len(parents) != 1 or (parent := parents.pop()) is None or parent == h.slug:
            return op
        held = self.nodes.get(parent)
        if held is None or len(held.path) != 1 or held.path[0].t != heads[0][0].t:
            return op
        return replace(op, targets=[held.path, *arts])

    def _repeal(self, op: AmendOp, change: Change, step: Step) -> None:
        if not op.targets and op.note == "zone heading":
            step.warnings.append("a zone's heading struck: a zone is no unit, nothing to apply")
            return
        if not op.targets:
            raise StepError("no target unit")
        op = self._heading_of_named_articles(op)
        if op.note == "section of no chapter named":
            op = replace(op, targets=[self._chapter_with_section(t) for t in op.targets])
        if re.match(r"\s*(?:Приложени(?:е|я|ето)\b|Отменя(?:т)?\s+се\s+приложени)", op.raw) and (
            never := [t for t in op.targets if self._never_had_annex(t)]
        ):
            # "Приложение № 1 към чл. 6, ал. 1, т. 3, буква „а“ се отменя." (ДВ бр. 80/2007, §
            # 33 on ЗАП), an annex the act's text never had: it is gone, as the law says, and
            # there was nothing of it to close. Only when the instruction names the annex
            # itself: "В приложението … Метод 3 се отменя" is a part of it (engine round 6)
            step.warnings.append(", ".join(path_slug(t) for t in never)
                                 + " not in the text before; nothing to repeal")  # fmt: skip
            op = replace(op, targets=[t for t in op.targets if t not in never])
            if not op.targets:
                return
        # "Точки 8, 9 и 12 се отменят" (ДВ бр. 65/2008, § 24, ЗПСК, приложение № 1), where т. 12
        # is not in the text held: т. 8 and 9 go, and т. 12 is logged as a failed step
        if len(op.targets) > 1 and op.note is None:
            gone = [t for t in op.targets if self.get(t) is None]
            if gone and len(gone) < len(op.targets):
                step.missed.extend(gone)
                op = replace(op, targets=[t for t in op.targets if t not in gone])
        if len(op.targets) > 2 and re.search(r"\d[а-я]?\s*[–-]\s*\d", mask_quotes(op.raw)):
            # "Членове 104 – 121 се отменят." (ДВ бр. 23/2021, § 8, т. 4, ЗЗП), where чл. 120
            # went in 2011: a unit already repealed inside a range is no reason to keep the
            # rest (curation, wave 1). An end already repealed still stops the step.
            inner = [t for t in op.targets[1:-1]
                     if (x := self.get(t)) is not None and x.status != "live"]  # fmt: skip
            if inner:
                step.warnings.append(
                    ", ".join(path_slug(t) for t in inner) + " already repealed within the range"
                )
                op = replace(op, targets=[t for t in op.targets if t not in inner])
            # "Точки 15 – 36 се отменят" (ДВ бр. 98/2020, § 1, т. 10, ППЗСП § 1), where the list has
            # т. 16а, 21а and 21б: the numbers between go with it
            # ("раздел VI … с чл. 67 – 73", ДВ бр. 19/2011, § 7, ЗАДС: the range is of articles, the
            # раздели VIа – VIв stay)
            for t, up in itertools.pairwise(op.targets):
                if (up[:-1], up[-1].t, up[-1].n) != (t[:-1], t[-1].t, t[-1].n + 1):
                    continue
                between = [
                    n.path
                    for n in self.nodes.values()
                    if len(n.path) == len(t)
                    and n.path[:-1] == t[:-1]
                    and n.status == "live"
                    and n.path not in op.targets
                    and (n.path[-1].t, n.path[-1].n, n.path[-1].sup, n.path[-1].zone)
                    == (t[-1].t, t[-1].n, t[-1].sup, t[-1].zone)
                    and n.path[-1].s > t[-1].s
                    and not (n.change is not None and n.change.source == change.source)
                    and order_key(n.path) < order_key(up)
                ]
                if between:
                    step.warnings.append(
                        ", ".join(path_slug(x) for x in between) + " within the range"
                    )
                    k = op.targets.index(t) + 1
                    op = replace(op, targets=[*op.targets[:k], *between, *op.targets[k:]])
        for t in op.targets:
            n = self.get(t)
            if n is None:
                raise StepError(f"{path_slug(t)} does not exist")
            with_heading = any(x and RANK[x[-1].t] < 0 for x in op.targets) and len(t) == 1
            if (
                n.status != "live"
                and not (n.change and n.change.source == change.source)
                and not with_heading
            ):
                raise StepError(f"{n.slug} is already {n.status}")
            if n.status != "live" and with_heading:
                # "В глава шеста раздел II с чл. 81 – 89 се отменя." (ДВ бр. 64/2020, § 5,
                # ЗППЦК), where чл. 88 went in 2017: the раздел's articles, as the law counts
                step.warnings.append(f"{n.slug} already {n.status}")
                continue
            if n.status != "live":
                # "Глава двадесет и шеста с чл. 368 и 369 се отменя" (§ 54), then "Член 369а
                # се отменя" (§ 55, ДВ бр. 32/2010): the chapter took the article with it
                step.warnings.append(f"{n.slug} already {n.status} by this act")
        if op.note == "heading only":
            # "наименованието „Раздел І …“ се заличава" (ДВ бр. 63/2017, § 37): the heading
            # goes; its articles belong to the chapter
            for t in op.targets:
                h = self.nodes[path_slug(t)]
                into = h.parent or (path_slug(t[:-1]) if len(t) > 1 else None)
                if into is None and len(t) == 1 and t[0].t == "chapter":
                    # a глава's heading struck (ДВ бр. 112/2001, § 5, ЗЕЗ): its articles go
                    # on in the глава before it
                    order = [n for n in self.ordered() if n.status == "live"]
                    k = order.index(h) if h in order else -1
                    prev = next((n for n in reversed(order[:k]) if len(n.path) == 1
                                 and n.path[0].t == "chapter"), None)  # fmt: skip
                    into = prev.slug if prev is not None else None
                elif t[-1].t == "section" and h.parent:
                    # „Наименованието „Раздел ІІ Реклама“ се заличава“ (ДВ бр. 12/2010, § 42,
                    # ЗРТ): чл. 75 – 81 go on in раздел I, which now runs up to them
                    order = [n for n in self.ordered() if n.status == "live"]
                    k = order.index(h) if h in order else 0
                    before = next((n for n in reversed(order[:k]) if n.path[-1].t == "section"
                                   and n.parent == h.parent), None)  # fmt: skip
                    into = before.slug if before is not None else into
                for n in self.nodes.values():
                    if n.parent == h.slug:
                        n.parent = into
                h.status = "repealed"
                self._touch(h, change, step, "repealed")
            return
        # A Constitutional Court ruling voids a provision (parse.ks); the legislator repeals, and
        # the ВАС annuls („Отменя чл. 87а … от Правилника“): „отменен“, by its ruling
        voided = op.note == "ks-voided"
        # … and a provision ДВ applied only until a day ends with it (``export.build.ended``)
        typ: ChangeType = "ks-voided" if voided else "lapsed" if op.note == LAPSED else "repealed"
        for t in op.targets:
            for n in self.subtree(t) + self._members(t):
                if n.status == "live":
                    n.status = "voided" if voided else "repealed"
                    self._touch(n, change, step, typ)


#: "Наименованието на закона …", "В наименованието на кодекса накрая се добавя …"
#: "Заглавието на закона се изменя така: …" (ДВ бр. 123/1997, § 1, ЗННД)
_ACT_TITLE_RE = re.compile(r"\b(?:[Нн]аименованието|[Зз]аглавието)\s+на\s+(?:закона|кодекса)\b")
#: A quoted needle that is one designator ("ал. 2", "т. 3") …
_BARE_DESIGNATOR_RE = re.compile(r"^(?:ал|т)\.\s*\d+[а-я]?$")
#: … and the citation it can sit in ("чл. 39, ал. 2", "ал. 1, т. 3").
_QUALIFIED_RE = re.compile(r"(?:чл|§|ал)\.\s*\d+[а-я]?\d*,\s*$")
#: The words just before an anchor open the title of a cited act: "… Закона за независимия ".
_IN_ACT_TITLE_RE = re.compile(
    r"\b(?:Закона?|Законът|Кодекса?|Кодексът|Наредбата|Правилника)\s+за\s+(?:[а-я]+\s+){0,8}$"
)


#: A designator that opens an item of a list ("глава осма", "раздел III", "чл. 220").
_DESIG_RE = re.compile(r"(?:глава|глави|раздел|раздели|чл\.|ал\.|т\.|§)\s")


_ORD_WORD = r"([а-я]+(?:\s+и\s+[а-я]+)?(?:\s+„[а-я]“)?|[IVXLІ]+[а-я]?)"
#: "от част първа", "на Част втора", "в част трета": the part an instruction names
_PART_NAMED_RE = re.compile(r"\b[Чч]аст\s+" + _ORD_WORD)
_CHAPTER_NAMED_RE = re.compile(r"\b[Гг]лава\s+" + _ORD_WORD)


def _spaced_otherwise(scope: list[Node], needle: str, op: AmendOp) -> str | None:
    """The words of ``needle`` where the text sets its spaces otherwise: a scan that ran two
    words together ("взанаятчийско предприятие") or a text that spaces what the quote does
    not ("A.974 (24)", "125/ 255"). Only a quote of some length, found once in the unit, and
    not cut out of a longer word or number; the text's own spelling is returned."""
    bare = re.sub(r"\s+", "", _fold(needle))
    if op.sentence or op.everywhere or len(bare) < 8:
        return None
    pat = re.compile(r"\s*".join(re.escape(c) for c in bare))
    found: list[str] = []
    for n in scope:
        text = _fold(n.text)
        for m in pat.finditer(text):
            if (m.start() > 0 and text[m.start() - 1].isalnum() and bare[0].isalnum()) or (
                m.end() < len(text) and text[m.end()].isalnum() and bare[-1].isalnum()
            ):
                continue
            found.append(n.text[m.start() : m.end()])
    if len(found) != 1 or found[0] == needle:
        return None
    return found[0]


#: Prepositions a text repeats after "и"/"или" that a quote may leave out
_REPEATED_PREP = r"(?:в|във|на|за|от|с|със|по|към|при|до|без|между|срещу)"


def _preposition_repeated(scope: list[Node], needle: str, op: AmendOp) -> str | None:
    """The words of ``needle`` where the text repeats a preposition after "и"/"или" that the
    quote leaves out: „игралните зали и игралните казина“ in "В игралните зали и в
    игралните казина не се допуска …" (ДВ бр. 115/2026, § 31, т. 1, ЗХ чл. 45, ал. 2). Only
    found once in scope, at word boundaries; the text's own words are returned."""
    if op.everywhere or op.heading or not re.search(r"\s(?:и|или)\s", needle):
        return None
    parts = re.split(r"(\s(?:и|или)\s)", needle)
    pat = re.compile(
        "".join(
            re.escape(p) + rf"(?:{_REPEATED_PREP}\s+)?" if i % 2 else re.escape(p)
            for i, p in enumerate(parts)
        )
    )
    nodes = scope
    if op.note and "lead text" in op.note:
        nodes = [n for n in scope if any(n.path == t for t in op.targets)]
    found: list[str] = []
    for n in nodes:
        for m in pat.finditer(n.text):
            if (m.start() > 0 and n.text[m.start() - 1].isalnum()) or (
                m.end() < len(n.text) and n.text[m.end()].isalnum()
            ):
                continue
            found.append(m.group(0))
    if len(found) != 1 or found[0] == needle:
        return None
    return found[0]


#: The name of a ministry or its minister, and the words that would make it another one's
_BODY_OF_ITS_OWN_RE = re.compile(r"Комисията\s+(?:по\s+ценните\s+книжа|за\s+защита\s+на)\s")
_OFFICE_RE = re.compile(r"[Мм]инист(?:ър|ъра|ърът|ерство|ерството)\s+на\s+[^,„“]*$")
_MORE_OF_OFFICE_RE = re.compile(
    r"(?:,\s*(?:на\s+)?|\s+и\s+(?:на\s+)?)(?:икономиката|енергетиката|енергийните\s+ресурси|"
    r"индустрията|туризма|търговията|труда|социалната\s+(?:политика|грижа)|науката|младежта|"
    r"спорта|технологиите|информационните\s+технологии|съобщенията|горите|аграрната\s+реформа|"
    r"храните|продоволствието|благоустройството|водите|строителството)\b"
)

#: "министърът на икономиката и енергетиката": words that may carry on a name after it, and
#: those that open another one
_LONGER_NAME_RE = re.compile(
    r",?\s+и\s+(?:на\s+)?[а-я]+(?:та|то|те|ия|ят|ът)\b|,\s+(?:на\s+)?[а-я]+(?:та|то|те)(?=\s+и\s|,)"
)
_OTHER_NAME_RE = re.compile(
    r",?\s+и?\s*(?:на\s+)?(?:министър|министерство|председател|директор|началник|агенция|"
    r"комисия|служба|кмет|областни|органи|лица)",
    re.I,
)


def _takes_comma_before(op: AmendOp, needle: str) -> bool:
    """Whether the instruction strikes out the comma before ``needle`` with it:

    "думите „т. 1 – 3“, запетаята пред тях и думите „и препоръката на ЕБО“ се заличават" (ДВ
    бр. 67/2026, § 65): the comma before "тях" goes with the words it follows in the
    instruction, not with the others; "след думата „мостри“ запетаята и думата „снимки“ се
    заличават" (ДВ бр. 29/2020, § 34): the comma before the words goes with them."""
    if re.search(r"запета(?:ята|ите)\s+пред\s+(?:тях|нея|него)\b", op.raw) and not re.search(
        re.escape(needle) + r"“{0,2},?\s+(?:и\s+)?запета(?:ята|ите)\s+пред", op.raw
    ):
        return False
    return (
        re.search(
            r"запета(?:ята|ите)\s+(?:пред|и\s+(?:думите|думата)|след\s+(?:думите|думата)\s+"
            r"„[^„“]+“\s+и\s+(?:думите|думата))",
            op.raw,
        )
        is not None
    )


def _list_goes_on(old: str, new: str) -> bool:
    """ "думите „и 3“ се заменят с „3 и 5“" in "по ал. 1, т. 2 и 3" (ДВ бр. 39/2016, § 106, ИК),
    "думите „или застрахователен посредник“ се заменят със „застрахователен посредник или
    посредник, предлагащ …“" (ДВ бр. 101/2018, § 65, КЗ чл. 336): the conjunction before the
    last member of a list moves to the new last member, and a comma takes its place. ДВ writes
    this instruction without naming the comma; "т. 2 3 и 5" is no text it ever quotes. Only
    where the new words begin as the old ones do after the conjunction, or hold them whole."""
    m = re.match(r"(?:и|или)\s+(?P<rest>(?P<w>\S+).*)$", old, re.S)
    if m is None or not re.match(r"[\w„]", new) or re.match(r"(?:и|или|както|а|но)\s", new):
        return False
    if re.search(r"\s(?:и|или)\s+\S", new) is None:
        return False
    first = new.split(" ", 1)[0]
    if first in ("по", "от", "за", "при", "в", "във", "с", "със") and first != m["w"]:
        # "думите „или субектите, …“ се заменят с „по чл. 9а, ал. 2 или субектите, …““ (ДВ бр.
        # 25/2022, § 2, ЗПФИ чл. 3, ал. 3): said of the member before, not another one
        return False
    if first != m["w"] and (
        first == "до" or (len(first) > 3 and first.strip(",") in m["rest"].split()[1:])
    ):
        # "между … и реципиента" made "… до реципиента и обратно" (ДВ бр. 36/2009, § 12, ЗТОТК);
        # "държавна и служебна тайна" made "държавна тайна и изискванията …" (ДВ бр. 45/2002, §
        # 15, ЗВЗ): the new words go on with the member before
        return False
    if re.search(rf"\bсе\s+{re.escape(m['rest'])}", new) and not re.search(r"\bсе\b", old):
        # "думите „и предоставят“ се заменят с „писмено и се предоставят“" (ДВ бр. 79/2024, § 54,
        # ЗНФОИСУ чл. 55, ал. 2): a second verb, not a list
        return False
    return m["rest"] in new or first == m["w"]


#: a state body named with its article, which opens no continuation of another's name
_A_BODY_RE = re.compile(
    r"(?:Националната|Държавната|Изпълнителната|Главната)\s+(?:агенция|комисия|дирекция|инспекция)\b"
    r"|(?:Комисията|Министерството|Агенцията)\s+(?:за|на|по)\b"
    # "след думите „Национална сигурност“ се добавя „Закона за отбраната …“" (ДВ бр. 16/2010,
    # § 152, ЗДДФЛ чл. 24), in "чл. … от Закона за Държавна агенция „Национална сигурност“"
    r"|Закона\s+за\b"
)
#: "4. В чл. 6, ал. 2 накрая се добавя „съгласувано с министъра на земеделието и храните“" (ЗБАБХ, §
#: 28 of its ПЗР, on the Закон за храните): words added or struck out as well as replaced
_ORDER_ON_WORDS_RE = re.compile(
    r"\bдум(?:ите|ата)\s+„.*\sсе\s+(?:заменят?|заличават?)\b|\bсе\s+добавят?\s+(?:дум\w+\s+)?„",
    re.S,
)


_ORDER_ON_ACT_RE = re.compile(
    r"В\s.*\sсе\s+(?:отменят?|изменят?|създават?|добавят?|заменят?|заличават?|правят?)\b", re.S
)
_PROMULGATED_RE = re.compile(r"\s*\((?:обн|Обн)\.")


def _quoted_in_an_order(text: str, old: str | None) -> bool:
    """„§ 8. Навсякъде в закона думите „министърът на правосъдието“ … се заменят съответно с
    „министърът на правосъдието и правната евроинтеграция“ …“ (ЗННД, ДВ бр. 123/1997): a later
    „навсякъде в закона“ (бр. 18/2003, § 46) changes the law's own words, not the ones such an
    order quotes."""
    if not old or old not in text:
        return False
    if _ORDER_ON_ACT_RE.match(text) and all(
        _PROMULGATED_RE.match(text, m.end()) for m in re.finditer(re.escape(old), text)
    ):
        # „§ 7. В чл. 34 от Закона за административното производство (обн., ДВ, бр. 90 от
        # 1979 г.; …) т. 3 се отменя.“ (ПЗР на ЗМ): the act that order amended, not the АПК of
        # „навсякъде думите … се заменят с „Административнопроцесуалния кодекс““ (бр. 30/2006)
        return True
    if _ORDER_ON_WORDS_RE.search(text) is None:
        return False
    return all(
        text.rfind("„", 0, m.start() + 1) > text.rfind("“", 0, m.start())
        # "…, ръководещ управление „Осигурителен надзор“ на комисията“" (ДВ бр. 8/2003, § 11 of
        # the ЗКФН's ПЗР): a name in quotes inside the words quoted
        or text.count("„", 0, m.start() + 1) > text.count("“", 0, m.start())
        for m in re.finditer(re.escape(old), text)
    )


def _quoted_of_another_act(text: str, words: str) -> bool:
    """„§ 24. В Закона за приватизация … в приложение № 1 … в „ІІІ. Министерство на земеделието и
    храните“ се създават т. 14 – 19:“ (ПЗР на ЗГ, ДВ бр. 19/2011): every place of ``words`` is in
    the quotes of an order on another act."""
    return _ORDER_ON_ACT_RE.match(text) is not None and all(
        text.rfind("„", 0, m.start()) > text.rfind("“", 0, m.start())
        for m in re.finditer(re.escape(words), text)
    )


def _comma_to_conj(text: str, i: int, needle: str, op: AmendOp) -> bool:
    """A list keeps no comma before its conjunction. "думите „младшият прокурор и младшият
    следовател“ се заменят с „и младшият прокурор“" in "Младшият съдия, младшият прокурор
    и …" (ДВ бр. 33/2009, § 65) reads "Младшият съдия и младшият прокурор"; "думата „факс“
    … се заличава" in "телефон, факс и електронен адрес" (ДВ бр. 80/2023, АПК) reads
    "телефон и електронен адрес"."""
    if not text[:i].endswith(", ") or re.match(r"(?:и|или)\s", needle):
        return False
    if op.kind == "replace-words":
        return re.match(r"(?:и|или)\s", op.new or "") is not None
    if op.kind == "delete-words" and op.note != "to end" and op.old and "запетая" not in op.raw:
        # a list item ("факс", "чл. 211"), not a clause: "наричано по-нататък „акредитирана
        # организация“, вписано в Централния регистър …, и получило" (СК, ДВ бр. 74/2016)
        # keeps the comma that closes "наричано …"
        # The names of acts in a list are items however long: "думите „Закона за
        # допълнително доброволно пенсионно осигуряване и Закона за … заетостта“ се
        # заличават" in "…, Закона за здравното осигуряване, Закона за допълнително … и на
        # подзаконовите …" (ДВ бр. 67/2003, § 121, ЗКФН чл. 19, ал. 2, т. 1); ДВ later
        # quotes the list's end without the comma: „… с финансови инструменти и“ (бр.
        # 43/2010, § 15)
        named = re.match(r"(?:Закона|Кодекса|Регламент)\s", needle) is not None
        item = "," not in needle and (len(needle.split()) <= 4 or named)
        return item and re.match(r"\s+(?:и|или)\s", text[i + len(needle) :]) is not None
    return False


def _balance_quotes(op: AmendOp) -> str:
    """ "„председателят … на Държавна агенция „Национална сигурност“" (ДВ бр. 52/2013, §
    25): one “ closed the inner and the outer quote in ДВ; the inner one is put back. A reader's
    words have the marks they should have."""
    new = op.new or ""
    if WORDS_READ in (op.note or ""):
        return new
    return new + "“" * max(0, new.count("„") - new.count("“"))


#: The first words of a name of a body or an office, in any form
_BODY_RE = re.compile(
    r"(?:Министър|Министерств|Комисия|Агенция|Дирекци|Заместник[ -]председател|Българска\w*\s+"
    r"народна\s+банка|БНБ\b|териториал\w+\s+поделени)",
    re.I,
)


def _one_body_for_another(old: str, new: str) -> bool:
    """Whether a replacement puts the name of a body or an office for another, in the same
    grammatical role: „заместник-председателя, ръководещ …“ → „заместник-председателят“ (ДВ бр.
    39/2005, § 127, ЗППЦК) fits only where the office is the subject, so that is not one."""
    if not (_BODY_RE.match(old) and _BODY_RE.match(new)):
        return False
    if "," in new and re.fullmatch(r"[\w-]+", old):
        # "думата „министерството“ се заменя с „Министерството на отбраната, структурите на
        # пряко подчинение … и Българската армия“" (ДВ бр. 16/2010, § 8, ЗОВСРБ чл. 27, т. 6): one
        # body gives way to several; ДВ бр. 98/2016, § 7 quotes the second place unchanged
        return False
    subject = re.compile(r"[\w-]+(?:ят|ът)\b")
    masculine = re.compile(r"(?:Министър|Заместник)", re.I)
    if masculine.match(old) and masculine.match(new):
        return (subject.match(old) is None) == (subject.match(new) is None)
    return True


def _right_after(text: str, near: str | None, at: int) -> bool:
    """``near`` stands once in the text and only marks and spaces part it from ``at``."""
    folded = _fold(text)
    if not near or len(folded) != len(text) or folded.count(_fold(near)) != 1:
        return False
    end = folded.find(_fold(near)) + len(near)
    return end <= at and not re.search(r"\w", text[end:at])


#: Words that end in a citation ("исковете по чл. 60") …
_ENDS_CITED_RE = re.compile(r"(?:чл|ал|т)\.\s*\d+[а-я]?$")
#: … and the rest of a longer one after them (", ал. 5")
_CITED_ON_RE = re.compile(r",\s*(?:ал|т)\.\s*\d|,\s*б(?:\.|уква)\s")
#: „закона“ of "по чл. 49 от закона"
_CITED_BEFORE_RE = re.compile(r"(?:чл|ал|т|§)\.?\s*\d+[а-я]?(?:\s*,?\s*буква\s+„[а-я]“)?\s+от\s+$")
#: the title of an act of the EU before the words: "Регламент (ЕО) № 1030/2002 … относно единния …"
_IN_EU_TITLE_RE = re.compile(
    r"(?:Регламент|Директива|Решение)\s+(?:\([А-Яа-я, ]+\)\s+)?(?:№\s*)?\d+/\d+"
    r"(?:[^.;]|(?<=\sг)\.)*\s"
    r"(?:относно|за)\s[^,.;]*$"
)
#: … or of an ordinance: "Наредба № 47 от 11 ноември 2003 г. за производство … на елитни и "
_IN_ORDINANCE_RE = re.compile(
    r"Наредба\s+№\s*\S+\s+от\s+(?:\d+\s+\w+\s+)?\d{4}\s+г\.\s+за\s[^(;,„“]*$"
)
#: a preposition the struck words would leave with nothing to govern: "структури на | ."
_GOVERNS_RE = re.compile(r"(?<!\w)(?:на|от|за|в|във|с|със|по|към|при|до|чрез)\s+$")


def _place_meant(
    op: AmendOp,
    needle: str,
    mine: list[tuple[Node, int]],
    target: Path,
    *,
    said: Callable[[Node], str],
    added: list[tuple[str, int, str]],
) -> tuple[list[tuple[Node, int]], str]:
    """Of several places of the words ДВ names in one unit without „навсякъде“, those that can be
    meant, and what the others are ("" when nothing tells them apart)."""

    def after(n: Node, i: int) -> str:
        return said(n)[i + len(needle) :]

    to_end = op.kind == "delete-words" and op.note == "to end"
    beside = _beside(op, needle)
    q = re.escape(needle)
    in_one = re.search(
        rf"\bв\s+изречение\s+(\w+)\s+(?:след\s+|преди?\s+)?дум(?:ата|ите)\s+„{q}“", op.raw
    )
    named = op.sentence or (in_one[1] if in_one else None)
    if named not in _SENTENCE_ORD and named != "последно":
        named = None
    tests: list[tuple[bool, str, Callable[[Node, int], bool]]] = [
        # "след думата „министър“ се поставя запетая и се добавя „заместник-министър“" in
        # "министър-председател, заместник министър-председател, министър" (ДВ бр. 99/2001,
        # § 19, ЗДСл чл. 118, т. 5)
        (True, "inside a longer word", lambda n, i: not (
            re.match(r"-\w", after(n, i)) or re.search(r"\w-$", said(n)[:i]))),
        # "пред думата „разгласен“ думата „законно“ се заличава" (ДВ бр. 25/2011, § 27, ЗАПСП
        # чл. 89); "след думите „правната форма“ се поставя запетая, а думата „при“ се
        # заличава" (бр. 24/2018, § 10, ЗАДС чл. 53)
        (bool(beside), "not beside the words named", lambda n, i: any(
            re.search(re.escape(w) + r"\W*$", said(n)[:i]) if side == "after"
            else re.match(r"\W*" + re.escape(w), after(n, i))
            for side, w in beside)),
        # "в изречение първо след думата „приема“ се добавя „…“, а в изречение трето …" (ДВ
        # бр. 96/2017, § 26, ЗОС чл. 8, ал. 9)
        (named is not None, "outside the sentence named", lambda n, i: (
            named is None or (sp := _sentence_span(said(n), named)) is None or sp[0] <= i < sp[1])),
        # "В чл. 81, ал. 2 след думата „документи“ се добавя „или копия …“" (ДВ бр. 101/2020,
        # § 31, ППЗНСО): the paragraph's own words, not those of its points, which ДВ names
        # when it means them
        (op.kind == "insert-words", "under the unit", lambda n, i: n.path == target),
        # "след думата „закона“ се добавя „и нормативните актове по прилагането му“" in
        # "изискванията на закона … по чл. 49 от закона" (ДВ бр. 24/2010, § 21, ППЗАДС чл. 30)
        (op.kind == "insert-words" and needle in ("закона", "кодекса", "правилника", "наредбата"),
         "of a citation", lambda n, i: not _CITED_BEFORE_RE.search(said(n)[:i])),
        # "след думите „исковете по чл. 60“ се добавя „по чл. 60а …“" in "исковете по чл. 60
        # могат …, а исковете по чл. 60, ал. 5 – …" (ДВ бр. 22/2015, § 15, ЗБН чл. 62)
        (op.kind == "insert-words" and _ENDS_CITED_RE.search(needle) is not None,
         "in a longer citation", lambda n, i: not _CITED_ON_RE.match(after(n, i))),
        # "след думата „пребиваване“ се добавя „и работа“" (ДВ бр. 110/2013, § 15, ППЗЧРБ чл.
        # 47): not in "Регламент (ЕО) № 1030/2002 … относно … разрешенията за пребиваване"
        # "думата „племенни“ се заличава" (бр. 13/2020, § 41, ЗВД чл. 143): not in the title of
        # Наредба № 47 from 2003
        (True, "inside the title of another act", lambda n, i: not any(
            rx.search(said(n)[max(0, i - 200) : i]) for rx in (_IN_EU_TITLE_RE, _IN_ORDINANCE_RE))),
        # "абревиатурата „МВР“ се заличава" in "дирекция „Миграция“ – МВР, … структури на МВР."
        # (ДВ бр. 60/2014, § 8, ППЗЧРБ чл. 51 and 74)
        (op.kind == "delete-words" and not to_end, "after a preposition that needs it",
         lambda n, i: not (_GOVERNS_RE.search(said(n)[:i])
                           and re.match(r"\s*(?:[.,;:)]|$|(?:и|или)\s)", after(n, i)))),
        # "след думата „препарати“ се поставя точка и текстът до края се заличава" (ДВ бр.
        # 56/2003, § 42, ЗКНВП чл. 65) with the word at the very end too
        (to_end, "with no text after it", lambda n, i: re.search(r"\w", after(n, i)) is not None),
        # "след думите „пътни разноски“ … се добавя „разходи за настаняване“, а след думите
        # „проекта за обучение“ текстът докрая се заличава" (ДВ бр. 41/2018, § 9, ППЗНИ чл.
        # 46): not before the words the § has just added
        (to_end, "before words the same § added",
         lambda n, i: not any(sl == n.slug and at > i for sl, at, _ in added)),
        # "запетаята след думата „концесиите“ се заменя с точка и текстът до края се заличава"
        (to_end and re.search(r"запетаята\s+след\s+дум", op.raw) is not None,
         "with no comma after it", lambda n, i: after(n, i).lstrip("“").startswith(",")),
    ]  # fmt: skip
    why: list[str] = []
    for applies, what, fits in tests:
        if applies and len(mine) > 1:
            kept = [(n, i) for n, i in mine if fits(n, i)]
            if kept and len(kept) < len(mine):
                mine = kept
                why.append(what)
    return mine, ", ".join(why)


def _place_read(op: AmendOp, target: Path) -> int:
    """Which of several places of the words in ``target`` a reading names (``place`` of an
    override, data/bulk/text-readings.yaml), counted from 1; 0 when none does."""
    for x in (op.note or "").split("; "):
        if x.startswith(PLACE_NOTE):
            for pair in x[len(PLACE_NOTE) :].split():
                slug, _, at = pair.rpartition("=")
                if slug == path_slug(target):
                    return int(at)
    return 0


def _beside(op: AmendOp, needle: str) -> list[tuple[str, str]]:
    """The words ДВ puts the struck ones right after or before: „пред думата „A“ думата „B“ се
    заличава“, „след думите „A“ се поставя запетая, а думата „B“ се заличава“."""
    if op.kind != "delete-words" or op.note == "to end":
        return []
    word = r"(?:дум(?:ата|ите)|съюзът|предлогът|числото|цифрата|абревиатурата)"
    it = rf"{word}\s+„{re.escape(needle)}“\s+се\s+заличават?"
    before = rf"\bпреди?\s+{word}\s+„([^„“]+)“\s+{it}"
    mark = r"\s+се\s+поставя\s+(?:запетая|тире)(?:,\s*а|\s+и)\s+"
    after = rf"\bслед\s+{word}\s+„([^„“]+)“{mark}{it}"
    return [("before", m[1]) for m in re.finditer(before, op.raw)] + [
        ("after", m[1]) for m in re.finditer(after, op.raw)
    ]


def _in_quotes(text: str, i: int) -> bool:
    return text.count("„", 0, i) > text.count("“", 0, i)


def _inside_put(n: Node, i: int, needle: str, put: list[tuple[str, int, str]]) -> bool:
    """Is the occurrence of ``needle`` at ``i`` part of words put in earlier (``put``:
    unit, position, words)? Positions are kept within 2 characters (tidying)."""
    nd = _fold(needle)
    for slug, start, words in put:
        if slug != n.slug:
            continue
        w = _fold(words)
        k = w.find(nd)
        while k != -1:
            if abs(i - (start + k)) <= 2:
                return True
            k = w.find(nd, k + 1)
    return False


def _is_cell_text(op: AmendOp) -> bool:
    """A cell's words new or replaced whole (not a sentence of them)."""
    return (
        len(op.targets) == 1
        and bool(op.targets[0])
        and op.targets[0][-1].t == "col"
        and not op.sentence
        and ((op.kind == "insert" and op.note == "cell text") or op.kind == "replace")
    )


def regex_words(words: list[str]) -> re.Pattern[str]:
    """Every word, in order, with any words between."""
    return re.compile(r"\b" + r"\b.*\b".join(re.escape(w) for w in words) + r"(?!\w)")


def _row_key(name: str) -> str:
    """A row's name as compared: case, spaces and dashes aside („ГРУПА ЦЕНТРАЛНИ
    УСТРОЙСТВЕНИ ЗОНИ“ is the row „Група централни устройствени зони“)."""
    return " ".join(_fold(name).lower().replace("ё", "е").split()).strip(" .:")


def _table_order(nodes: list[Node]) -> list[Node]:
    """Units in document order with every annex that is a table in the table's order: the
    annex, its columns, then its rows, each followed by its cells and points. Numbered rows
    go by number; a row without a number goes right before the first row under it (its
    group, ``parent``: „ГРУПА …“ before т. 1, the category before its group); one with no
    row under it (the notes after the last row) goes last."""
    tables = {
        n.path[:1]
        for n in nodes
        if n.path and n.path[0].t == "annex" and any(s.t == "col" for s in n.path)
    }
    if not tables:
        return nodes
    out: list[Node] = []
    i = 0
    while i < len(nodes):
        n = nodes[i]
        key = n.path[:1]
        if key not in tables:
            out.append(n)
            i += 1
            continue
        j = i
        while j < len(nodes) and nodes[j].path[:1] == key:
            j += 1
        block = nodes[i:j]
        i = j
        by_slug = {b.slug: b for b in block}
        heads = [b for b in block if len(b.path) == 1]
        cols = [b for b in block if len(b.path) == 2 and b.path[1].t == "col"]
        rows = [b for b in block if len(b.path) == 2 and b.path[1].t in ("item", "row")]
        bare = sorted((r for r in rows if r.path[1].t == "row"), key=lambda r: r.path[1].n)
        seq: list[Node] = []
        placed: set[str] = set()
        for r in sorted(
            (r for r in rows if r.path[1].t == "item"), key=lambda r: order_key(r.path)
        ):
            chain: list[Node] = []
            p = r.parent
            while p in by_slug and by_slug[p].path[-1].t == "row" and p not in placed:
                chain.append(by_slug[p])
                placed.add(p)
                p = by_slug[p].parent
            seq += reversed(chain)
            seq.append(r)
        seq += [r for r in bare if r.slug not in placed]
        done = {b.slug for b in heads} | {b.slug for b in cols}
        out += heads + cols
        for r in seq:
            under = sorted((b for b in block if len(b.path) > 2 and b.path[:2] == r.path),
                           key=lambda b: order_key(b.path))  # fmt: skip
            out += [r, *under]
            done |= {r.slug} | {b.slug for b in under}
        out += [b for b in block if b.slug not in done]
    return out


def _is_heading(n: Node) -> bool:
    """A heading of the act's body (част … раздел), placed before its first article. An
    annex and the части and раздели inside it nest by path and sort as units."""
    return bool(n.path) and RANK[n.path[-1].t] < 0 and n.path[0].t != "annex"


def _heading_order(h: Node) -> tuple[tuple[int, int, int, int, int], ...]:
    """The order of headings by their numbers, a part before what is in it."""
    return order_key(h.path)


def _heading_chain(st: ActState, slug: str) -> list[Node]:
    chain: list[Node] = []
    cur: str | None = slug
    while cur and (h := st.nodes.get(cur)) is not None and _is_heading(h):
        chain.append(h)
        cur = h.parent
    return list(reversed(chain))


_HANDLERS = {
    "replace-words": ActState._words,
    "delete-words": ActState._words,
    "insert-words": ActState._words,
    "append-words": ActState._words,
    "prepend-words": ActState._words,
    "replace": ActState._replace,
    "insert": ActState._insert,
    "renumber": ActState._renumber,
    "repeal": ActState._repeal,
}


_FIRST_ART_RE = re.compile(r"чл\. (\d+[а-я]?)(?![а-я\d])")


def _in_article_list(texts: list[str], needle: str) -> str | None:
    """„чл. 34 и“ as a list of articles has it, „чл. 32 до 34 и“: from the list's „чл.“ to
    the quoted words' end, when just one list of the texts, with nothing but articles in it,
    names the article by its number alone."""
    m = _FIRST_ART_RE.match(needle)
    if m is None or not re.fullmatch(r"(?: и|,)?", needle[m.end() :]):
        return None
    rx = re.compile(
        rf"чл\. \d+[а-я]?(?:(?:, | и | до | – )\d+[а-я]?)*?(?:, | и | до | – ){m[1]}"
        rf"(?![а-я\d]){re.escape(needle[m.end() :])}"
    )
    found = [x[0] for t in texts for x in rx.finditer(t)]
    return found[0] if len(found) == 1 else None


def _respelled(needle: str, op: AmendOp) -> list[tuple[str, str | None, str]]:
    """Other spellings of quoted words the text does not have as written, each with the
    new words that go with it and why: ДВ types a space wrong, the text does not."""
    out: list[tuple[str, str | None, str]] = []
    # "думите „по чл.12, ал. 2“" for "по чл. 12, ал. 2" (ДВ бр. 108/2006, § 101, т. 16)
    spaced = re.sub(r"\b(чл|ал|т|б)\.(?=\d)", r"\1. ", needle)
    if spaced != needle:
        out.append((spaced, op.new, "a space after the abbreviation"))
    # "думите „200лв.“ се заменят с „1000 лв.“" for "от 100 до 200 лв." (ДВ бр. 36/2003,
    # § 29, ЗЗДет чл. 45, ал. 2): the amount and the currency typed together
    unit = re.sub(r"(?<=\d)(?=(?:лв|евро|ст)\b)", " ", needle)
    if unit != needle:
        out.append((unit, op.new, "a space before the currency"))
    # "думите „2000 лв.“ се заменят с „1000 евро“" for "не надвишава 2 000 лв." (ДВ бр.
    # 70/2024, § 28, ЗМИП чл. 30, ал. 1, т. 1): the thousands set apart in the text, or not
    grouped = re.sub(r"(?<![\d ])[1-9]\d{3,}(?!\d)",
                     lambda m: re.sub(r"(?<=\d)(?=(?:\d{3})+$)", " ", m.group(0)),
                     needle)  # fmt: skip
    if grouped != needle:
        out.append((grouped, op.new, "the thousands set apart"))
    joined = re.sub(r"(?<!\d)\d{1,3}(?: \d{3})+(?!\d)", lambda m: m.group(0).replace(" ", ""),
                    needle)  # fmt: skip
    if joined != needle:
        out.append((joined, op.new, "the thousands not set apart"))
    # "думите „но не по-късно от една година …“" in "но не по късно от …" (ГПК чл. 305, т. 5,
    # ДВ бр. 50/2008, § 10): the comparative without its hyphen in the text
    if re.search(r"\bпо-[а-я]", needle):
        out.append((re.sub(r"\bпо-(?=[а-я])", "по ", needle), op.new, "„по-“ without its hyphen"))
    # "след думите „за периода 2007 – 2013“ съюзът „и“ се заменя със запетая" in "за периода
    # 2007 – 2013 г. и по Оперативната …" (ДВ бр. 30/2026, § 10, ЗББР чл. 16, ал. 3): the „г.“
    # between the quoted words and the conjunction
    if (my := re.fullmatch(r"(.*\b(?:19|20)\d\d) (и|или)", needle)) and (
        op.kind == "replace-words" and op.new and op.new.startswith(my[1])
    ):
        out.append((f"{my[1]} г. {my[2]}", f"{my[1]} г.{op.new[len(my[1]) :]}",
                    "„г.“ after the year"))  # fmt: skip
    # "думите „наказват с глоба от 500 до 5000 лева“" for "… лв." (ДВ бр. 93/2002, § 49, ЗТИП
    # чл. 55, ал. 1): the currency written out in one of the two
    for x, y in (("лева", "лв."), ("лв.", "лева")):
        if re.search(rf"\d {re.escape(x)}(?!\w)", needle):
            lev = re.sub(rf"(?<=\d ){re.escape(x)}(?!\w)", y, needle)
            out.append((lev, op.new, f"„{x}“ for „{y}“"))
    # "думите „списъка-приложе-ние“" (ДВ бр. 20/2003, § 1, ЗПСК чл. 3): a line-break hyphen
    # left in the quoted words
    for hy in re.finditer(r"(?<=[а-я]{3})-(?=[а-я]{2,})", needle):
        out.append((needle[: hy.start()] + needle[hy.end() :], op.new, "a line-break hyphen"))
    # "след думите „чл. 24м“ се добавя „чл. 24н, 24о“" in "по чл. 24, 24а, …, 24м, чл. 25" (ДВ бр.
    # 24/2018, § 47, ЗЧРБ чл. 40, ал. 1, т. 1): the article inside a list
    if (art := re.fullmatch(r"чл\. (\d+[а-я])", needle)) and op.kind == "insert-words" and op.new:
        out.append((f", {art[1]}", ", " + op.new.removeprefix("чл. "), "the article in a list"))
    # "„по чл. 4, т. 2, 4 – 6“" in "по чл. 4, т.2, 4 - 6" (ДВ бр. 24/2019, § 4, ЗЗДет чл. 30а):
    # the text, typed in 2003, lacks the space and has a hyphen for the dash
    spots = [m.end() - 1 for m in re.finditer(r"\b(?:чл|ал|т|б)\. (?=\d)", needle)][:4]
    alts: set[str] = set()
    for mask in range(1 << len(spots)):
        s = needle
        for j in sorted((p for k, p in enumerate(spots) if mask >> k & 1), reverse=True):
            s = s[:j] + s[j + 1 :]
        alts |= {s, s.replace(" – ", " - ")}
    for alt in sorted(alts - {needle}):
        out.append((alt, op.new, "the text's own spacing"))
    # "„… площ на УПИ е 500 кв. м и …“" for "500 кв.м" (ДВ бр. 31/2018, § 21 on the annex of
    # ЗУЗСО, typeset 2006): a unit of area written without its space
    # "„от 5 до 12,50 лв.“" for the denominated "от 5 до 12,5 лв." (ДВ бр. 119/2002 on ЗМДТ
    # чл. 85, ал. 1, whose amounts of 1997 are read in new leva): стотинки with or without a
    # trailing zero
    # "числото „50 000“ се заменя със „100 000“" (ДВ бр. 153/1998, § 32 on ЗМДТ чл. 56, ал.
    # 3: "данък 50 000 лв.", read in new leva as "данък 50 лв."): a bare number of old leva
    # in a text read as denominated is the amount in new leva, and so is the new number
    # „думите „пет хиляди“ и „петдесет хиляди“ се заменят съответно със „100 000“ и „1 000
    # 000““ (ДВ бр. 11/1998, § 11 on ЗПРПМ чл. 84), „числата „1500“ и „8000“ … съответно със
    # „150 000“ и „800 000““ (the ЗИД of the ЗАНН, which raised the fines of some forty laws)
    if (
        op.kind == "replace-words"
        and op.new
        and re.fullmatch(r"[1-9]\d{0,2}(?: \d{3})+|[1-9]\d{3,}", op.new)
        and int(op.new.replace(" ", "")) % 1000 == 0
        and (old_d := denominated_number(needle)) is not None
    ):
        new_d = denominated_number(op.new)
        why = "an amount of old leva, denominated (ДВ бр. 20/1999)"
        out += [(f" {old_d}{lv}", f" {new_d}{lv}", why) for lv in (" лв.", " лева")]
        out.append((f"от {old_d} до ", f"от {new_d} до ", why))
    # "думите „двадесет хиляди до двеста хиляди“ се заменят с „двеста хиляди до два милиона“"
    # (ДВ бр. 10/1998, § 2 on ЗАПСМП чл. 97, ал. 4): a range of them
    if op.kind == "replace-words" and op.new:
        ends = [[denominated_number(x) for x in w.split(" до ")] for w in (needle, op.new)]
        if all(len(e) == 2 and all(e) for e in ends):
            why = "amounts of old leva, denominated (ДВ бр. 20/1999)"
            a, b = (" до ".join(x or "" for x in e) for e in ends)
            out += [(f"{a}{lv}", f"{b}{lv}", why) for lv in (" лв.", " лева")]
    # "думите „16 членове - представители на: …“ се заменят с …" (ДВ бр. 81/2005, § 11, ЗС чл.
    # 14, ал. 2) in "16 членове – представители на: …" (ДВ бр. 57/1999): a dash the quote
    # types as a hyphen
    if " - " in needle:
        out.append((needle.replace(" - ", " – "), op.new, "a dash typed as a hyphen"))
    # "думите „глоба от 250 000 до 500 000 лв.“ се заменят с „глоба от 250 до 500 лв.“" (ДВ бр.
    # 68/1999, § 15 on ЗСПЗЗ чл. 38, a law of July 1999 that quotes the old leva of 1991) in a
    # text read as denominated ("глоба от 250 до 500 лв."): the quoted amounts in new leva;
    # the new words are the law's own (precision round 11)
    if (
        re.search(r"\d(?:\s?\d{3})+\s+(?:лв\.|лева)", needle)
        and (den := denominate_leva(needle)) != needle
    ):
        out.append((den, op.new, "an amount of old leva, denominated (ДВ бр. 20/1999)"))
        # "„50 000 лв. до 500 000 лв.“" (ДВ бр. 33/2000, § 36, ЗТТСТИ) for "50 до 500 лв."
        once = re.sub(r"(?<=\d) (?:лв\.|лева)(?= до \d)", "", den)
        if once != den:
            out.append((once, op.new, "an amount of old leva, denominated (ДВ бр. 20/1999)"))
    # "думите „от 50 до 300 лв.“ се заменят с „от 100 до 500 лв.“" (ДВ бр. 39/2011, § 73 on
    # ЗГР чл. 116, ал. 1) in "глоба от 50 000 до 300 000 лв." (ДВ бр. 67/1999, typeset in old
    # leva, promulgated after 5 July 1999): the quoted amounts of new leva, in the old leva
    # the text still prints (ДВ бр. 20/1999, чл. 2); the new words are the law's own
    # (precision round 12)
    if (
        m_old := re.fullmatch(
            r"(от\s+)?([1-9]\d{0,2})(\s+до\s+)([1-9]\d{0,2})(\s+лв\.)|([1-9]\d{0,2})(\s+лв\.)",
            needle.strip(),
        )
    ) is not None:
        if m_old[2]:
            old_lv = f"{m_old[1] or ''}{m_old[2]} 000{m_old[3]}{m_old[4]} 000{m_old[5]}"
        else:
            old_lv = f"{m_old[6]} 000{m_old[7]}"
        out.append((old_lv, op.new, "an amount of new leva in a text of old leva (ДВ бр. 20/1999)"))
    # "думите „100 000 лв.“ се заменят с „400 000 лв.“" (ДВ бр. 108/2023, § 18 on ЗХ чл. 30,
    # ал. 4) in "… 100 хил. лв.": thousands written as „хил.“ in the text, or the other way
    # (precision round 11)
    for rx, repl in (
        (r"(?<![\d ])(\d{1,3}) 000 000(?= (?:лв|евро)\b)", r"\1 млн."),
        (r"(?<![\d ])(\d{1,3}) 000(?= (?:лв|евро)\b)", r"\1 хил."),
        (r"(?<![\d ])(\d{1,3}) млн\.(?= (?:лв|евро)\b)", r"\1 000 000"),
        (r"(?<![\d ])(\d{1,3}) хил\.(?= (?:лв|евро)\b)", r"\1 000"),
    ):
        if (alt := re.sub(rx, repl, needle)) != needle:
            out.append((alt, op.new, "thousands written in words or in figures"))
    # "думите „от 100 до 1000 лв.“ се заменят …" in "от 100 до 1000 лева" (ДВ бр. 45/2002, § 34
    # on ЗПРПМ чл. 84, a text of 1993), and the other way round
    for a, b in (("лв.", "лева"), ("лева", "лв.")):
        if (cur := re.sub(rf"(?<=\d ){re.escape(a)}$", b, needle)) != needle:
            out.append((cur, op.new, "„лв.“ and „лева“"))
    cents = re.sub(r"(?<=\d,\d)0(?=\s+(?:лв\.|до\s+\d))", "", needle)
    if cents != needle:
        out.append((cents, op.new, "стотинки written without the trailing zero"))
    area = re.sub(r"\b(кв|куб)\. (?=м\b)", r"\1.", needle)
    if area != needle:
        out.append((area, op.new, "the unit of area written together"))
    # "думите „от 0,1 до 0,2 лв. на 1 куб.м“ се заличават" (ДВ бр. 119/2002, § 33 on ЗМДТ чл.
    # 101, т. 1) in "… на 1 куб. м;" (ДВ бр. 117/1997): the unit written apart in the text
    apart = re.sub(r"\b(кв|куб)\.(?=м\b)", r"\1. ", needle)
    if apart != needle:
        out.append((apart, op.new, "the unit of area written apart"))
    if needle.startswith(",") and needle[1:2].isalpha():
        if re.search(r"запетаята\s+след\s+(?:тях|него|нея)", op.raw):
            # "думите „,идентификационен номер … кодекс“ и запетаята след тях се заличават"
            # (бр. 102/2022, § 30): the comma after them goes; the one before is a stray
            out.append((needle[1:], op.new, "a stray comma"))
        else:
            # "думите „,ал. 1 за облагаемия оборот …“ се заличават" in "по реда на чл. 96,
            # ал. 1 за …" (бр. 115/2025, § 25); "„,декларацията по чл. 125, ал. 2, …“ се
            # заменят с „или декларацията …“" (бр. 106/2023, § 16): the comma before them
            new = " " + op.new if op.new and op.new[:1].isalnum() else op.new
            out.append((", " + needle[1:], new, "the comma before them"))
    # "„… чл. 100, ал. 1 и 2, чл. 151а и …“" (ДВ бр. 115/2025, § 54) in "… ал. 1 и 2 чл.
    # 151а …", which бр. 14/2022, § 41 left without the comma: one comma the text lacks
    for m in re.finditer(r",(?= )", needle):
        out.append((needle[: m.start()] + needle[m.end() :], op.new, "a comma the text lacks"))
    # "думите „чл. 190, ал. 1, чл. 191 и“ се заменят с „чл. 190, ал. 1 и“" (ДВ бр. 83/2019,
    # § 55, ЗПФИ чл. 290, ал. 1, т. 2) in "… чл. 190, ал. 1, чл. 191, и чл. 230 …": a
    # serial comma before "и" the quote lacks
    for m in re.finditer(r"(?:(?<=\d)|(?<=\d[а-я])) и(?= |$)", needle):
        out.append((needle[: m.start()] + "," + needle[m.start() :], op.new,
                    "a comma the quote lacks"))  # fmt: skip
    # "думите „Регламент (ЕС) 2017/1129 и Регламент (ЕС) 2017/2402“ се заменят …" (ДВ бр.
    # 16/2022, § 39, ЗКФН чл. 15, ал. 1, т. 6) in "Регламент (ЕС) 2017/1129 Регламент (ЕС)
    # 2017/2402", which бр. 21/2021, § 14 put in with neither comma nor "и": the conjunction
    # between two named acts the text lacks
    for m in re.finditer(r"(?<=\d) и (?=(?:Регламент|Директива|Закона|Кодекса)\b)", needle):
        out.append((needle[: m.start()] + " " + needle[m.end() :], op.new,
                    "a conjunction the text lacks"))  # fmt: skip
    # "думите „както и на Регламент 1060/2009, съгласно чл. 23 от него,“ се заменят с …" (ДВ
    # бр. 103/2012, § 82, ЗКФН чл. 19, ал. 2, т. 1), where the words end the point: "… чл. 23
    # от него;" — the comma the quote ends with is not in the text
    if needle.endswith(",") and len(needle) > 1 and "запетая" not in op.raw:
        out.append((needle[:-1], op.new, "a trailing comma the text lacks"))
    # "думите „чл. 53, ал. 6“ се заменят с „чл. 53, ал. 5“" (ДВ бр. 24/2018, § 16, ЗПФИ чл.
    # 290, ал. 1, т. 14), whose point opens "член 53, ал. 6, се наказва …": the article named
    # in full, as the points of the penalty list write it
    if (sw := re.sub(r"^чл\.\s*(?=\d)", "член ", needle)) != needle:
        full = (
            re.sub(r"^чл\.\s*(?=\d)", "член ", op.new)
            if op.kind == "replace-words" and op.new
            else op.new
        )
        out.append((sw, full, "the article named in full"))
    elif (sw := re.sub(r"^член\s+(?=\d)", "чл. ", needle)) != needle:
        out.append((sw, op.new, "the article abbreviated"))
    # "след думата „(поправка)“ съюзът „и“ се заменя със запетая" (ДВ бр. 105/2011, § 41, ЗКИ ДР
    # § 4) in "(поправка), и на Директива …": the comma is there already; the "и" goes
    if op.kind == "replace-words" and needle.endswith(" и") and op.new == needle[:-2] + ",":
        out.append((needle[:-2] + ", и", op.new, "a comma before the conjunction"))
    # "думите „директорите на главна дирекция „Борба с организираната престъпност“ и“" (ДВ бр.
    # 52/2013, § 21, ЗКИ чл. 62) in "… на Главна дирекция „Борба …“": the name's capital
    named = re.sub(
        r"\b(главна|национална|държавна)(?= (?:дирекция|агенция|служба) „)",
        lambda m: m.group(1).capitalize(),
        needle,
    )
    if named != needle:
        out.append((named, op.new, "the capital of a name"))
    # "„държавата членка-домакин“" in "държавата членка – домакин" (бр. 102/2022, § 4)
    dashed = re.sub(r"(?<=[а-я])-(?=[а-я])", " – ", needle)
    if dashed != needle and needle.count("-") == 1:
        out.append((dashed, op.new, "a dash"))
    # "„… оперативно интересни лица …“" in "оперативно-интересни лица" (ДВ бр. 60/2020, §
    # 32, ЗМВР чл. 142, ал. 3, т. 3): a compound the text writes with a hyphen
    for m in re.finditer(r"(?<=[а-я]{4}) (?=[а-я]{4})", needle):
        out.append((needle[: m.start()] + "-" + needle[m.end() :], op.new, "a hyphen"))
    # "думите „чл. 26, т. 1, 2 и 5 от ЗНЗ“ се заменят с …" (ДВ бр. 26/2024, § 14 on ППЗНЗ чл.
    # 20, ал. 1) in "по чл. 26, т. 1, 2 и 5 ЗНЗ": the law's initials after the number, with
    # or without „от“ (engine round 6)
    abbr = r"(?=[А-Я]{2,}[а-я]?[А-Я]*\b)"
    if (bare := re.sub(r"(?:(?<=\d)|(?<=\d[а-я])) от " + abbr, " ", needle)) != needle:
        out.append((bare, op.new, "the law's initials without „от“"))
    elif (with_ot := re.sub(r"(?:(?<=\d)|(?<=\d[а-я])) " + abbr, " от ", needle)) != needle:
        out.append((with_ot, op.new, "the law's initials with „от“"))
    # "„Регламент (ЕС) № 702/2014 на Комисията от 25 юни 2014 година относно …“" (ДВ бр.
    # 106/2023, § 18 on ЗДДФЛ ДР § 1, т. 60) in "… от 25 юни 2014 г. относно …": the year
    # written short in the text, or the other way
    if (short_y := re.sub(r"(?<=\d{4}) година\b", " г.", needle)) != needle:
        out.append((short_y, op.new, "„г.“ for „година“"))
    elif (long_y := re.sub(r"(?<=\d{4}) г\.(?=\s|,|;|$)", " година", needle)) != needle:
        out.append((long_y, op.new, "„година“ for „г.“"))
    return out


def _case_otherwise(scope: list[Node], needle: str, op: AmendOp) -> str | None:
    """The quoted words in the unit with their letters' case otherwise, once: "думите „Закона
    за управление на средствата на Европейските структурни и инвестиционни фондове“" in "…
    на европейските структурни …" (ДВ бр. 26/2024, § 6 on ППЗНЗ чл. 12а, ал. 2), „Социално
    подпомагане“ in "Агенцията за социално подпомагане" (ДВ бр. 34/2009, § 4 on ППЗСПД). Only
    letters differ, in two words or more (engine round 6)."""
    if len(needle.split()) < 2 or not re.search(r"\w{3}", needle):
        # one word may be a name of its own in capitals: „Комисията“ is not „комисията“
        return None
    if needle.startswith("чл. ") and not op.heading:
        # "думите „чл. 151, ал. 1 и 2“ се заменят" in "Член 151, ал. 1 и 2, чл. 152 …" (ДВ бр.
        # 52/2007, § 7, т. 57, ЗППЦК чл. 155): „чл.“ is written in full where it opens a text
        opens = f"Член {needle[4:]}"
        if sum(n.text.startswith(opens) for n in scope) == 1:
            return opens
    low = needle.lower()
    found: list[str] = []
    for n in scope:
        text = (n.heading or "") if op.heading else n.text
        k = text.lower().find(low)
        while k >= 0:
            found.append(text[k : k + len(needle)])
            k = text.lower().find(low, k + 1)
    if len(found) != 1 or found[0] == needle or len(found[0]) != len(needle):
        return None
    return found[0]


def _joined(before: str, new: str, after: str) -> str:
    """``new`` between two pieces of a text, a row of a table on a line of its own."""
    out = before.rstrip(" ")
    for x in (new.strip(), after.lstrip(" ")):
        out = f"{out}{x}" if out.endswith("\n") or x.startswith("\n") else add_line(out, x)
    return out


_DECIMAL_RE = re.compile(r"(?:^|(?<=[.;:“)]\s))(\d+(?:\.\d+)*)([а-я]?)\.?\s+(?=[А-Яа-яA-Z„])")


#: … a number named, not one that opens a point („над 1350 т. 9. Инсталации …“: a tonne before it)
_CITED_RE = re.compile(r"(?:(?<!\d )\bт\.?|\b(?:чл|ал|стр|№)\.?|\bточк[аи]|[,–-]|\bи)\s$")


def _decimals(text: str) -> list[tuple[int, tuple[tuple[int, ...], str]]]:
    """Where the points numbered „5.2.“ and „6.“ of an annex's text begin: (place, number)."""
    return [
        (m.start(), (tuple(map(int, m[1].split("."))), m[2]))
        for m in _DECIMAL_RE.finditer(text)
        # not the number of a citation: „по т. 2.5. Всеки …“
        if not _CITED_RE.search(text[: m.start()]) and ("." in m[1] or m[0].rstrip().endswith("."))
    ]


def _decimal_no(no: str) -> tuple[tuple[int, ...], str]:
    return tuple(map(int, re.findall(r"\d+", no))), no[-1] if no[-1].isalpha() else ""


def _point_end(points: list[tuple[int, tuple[tuple[int, ...], str]]], k: int, size: int) -> int:
    """The end of the ``k``-th point: where the next one begins that is not under it."""
    nums, letter = points[k][1]
    for at, (other, _) in points[k + 1 :]:
        under = not letter and len(other) > len(nums) and other[: len(nums)] == nums
        # a list „1. … 2. …“ inside the point is its own
        if not under and (len(other) > 1 or other[0] == nums[0] + 1):
            return at
    return size


def decimal_span(text: str, no: str) -> tuple[int, int] | None:
    """The point numbered ``no`` („5.2“) in an annex's running text, when it is there once."""
    points = _decimals(text)
    at = [k for k, (_, x) in enumerate(points) if x == _decimal_no(no)]
    return (points[at[0]][0], _point_end(points, at[0], len(text))) if len(at) == 1 else None


def running_span(text: str, s: Segment) -> tuple[int, int, bool] | None:
    """A раздел, point or letter in an annex's running text: where it begins, where the next one
    does, and whether there is a next one. ``None`` unless its number opens a sentence once."""

    def at(n: int, letter: int, first: str = "") -> list[int]:
        if s.t == "section":
            pat = rf"(?:^|(?<=\s)){_roman_like(to_roman(n))}\.\s+(?=[А-Я„])"
        elif s.t == "item":
            no = f"{n}{index_letter(letter) if letter else ''}"
            pat = rf"(?:^|(?<=[.;:“)]\s)|(?<=\n)){no}\.{first}\s+(?=[А-Яа-яA-Z„])"
        else:
            pat = rf"(?:^|(?<=\s)){index_letter(n)}\)\s"
        return [m.start() for m in re.finditer(pat, text)
                if not _CITED_RE.search(text[: m.start()])]  # fmt: skip

    if not s.n or (s.t == "letter" and s.s):
        return None
    here = at(s.n, s.s)
    if len(here) != 1:
        return None
    after = [p for nx in ((s.n, s.s + 1), (s.n + 1, 0)) if s.t == "item" or not nx[1]
             for p in at(*nx) + at(*nx, r"1\.") if p > here[0]]  # fmt: skip
    return (here[0], min(after), True) if after else (here[0], len(text), False)


def _roman_like(number: str) -> str:
    """A Roman number in either alphabet: „IХ“ with a Cyrillic Х, „ІІ“ with the Ukrainian І."""
    return "".join({"I": "[IІ]", "X": "[XХ]", "V": "V"}.get(c, c) for c in number)


def last_before(text: str, no: str) -> tuple[tuple[tuple[int, ...], str], int] | None:
    """The point a new one numbered ``no`` goes after, of the same list: (its number, its end)."""
    want, points = _decimal_no(no), _decimals(text)
    cands = [
        (x, k) for k, (_, x) in enumerate(points)
        if len(x[0]) == len(want[0]) and x[0][:-1] == want[0][:-1] and x < want
    ]  # fmt: skip
    if not cands:
        return None
    x, k = max(cands)
    return x, _point_end(points, k, len(text))


#: A field to fill in: a run of dots, dashes under the line or „…“
_FIELD = r"(?:\.{2,}|…|_{2,})(?:[ ]?[.…_])*"


def _dots_otherwise(scope: list[Node], needle: str, op: AmendOp) -> str | None:
    """The quoted words of a form in the unit, their fields of another length („в... форма на
    обучение“ for "в.................................. форма на обучение"), once. Only words with
    a field between letters: the dots alone say nothing."""
    if op.everywhere or not re.search(_FIELD, needle) or len(re.findall(r"\w", needle)) < 6:
        return None
    parts = re.split(_FIELD, needle)
    words = [r"\s*".join(re.escape(w) for w in p.split()) for p in parts]
    pat = re.compile(rf"\s*{_FIELD}\s*".join(words))
    found = [
        m.group(0) for n in scope for m in pat.finditer(n.text)
        if not (m.start() and n.text[m.start() - 1].isalnum() and needle[0].isalnum())
        and not (n.text[m.end() : m.end() + 1].isalnum() and needle[-1].isalnum())
    ]  # fmt: skip
    return found[0] if len(found) == 1 and found[0] != needle else None


def _opens_sentence(text: str, i: int) -> bool:
    """Index ``i`` starts the text or a sentence of it."""
    return not text[:i].strip() or re.search(r"[.!?]“?\s+$", text[:i]) is not None


def _comma_put(raw: str, anchor: str, new: str) -> Literal["before", "after"] | None:
    """Where a comma is put with the words added after these: "след думите „X“ се поставя
    запетая и се добавя „Y“" (before Y), "след думите „X“ се добавя „Y“ и се поставя
    запетая" (after Y). Only this op's clause counts: in "след
    думите „приемно семейство“ се поставя запетая, …, а след думите „Социално подпомагане“
    се добавя „…“" (ДВ бр. 100/2010, § 4, т. 2) the second words follow without one. When
    the clause is not found as written, the anchor alone decides, then the instruction."""
    clause = (
        re.escape(anchor) + r"[“\s]*(?P<a>се\s+поставя\s+запетая,?\s+(?:и\s+)?)?(?:се\s+)?"
        r"добавя(?:т)?\s+(?:се\s+)?(?:думите\s+|думата\s+)?„"
        + re.escape(new[:40])
        + r"[^„“]*(?:„[^„“]*“[^„“]*)*“(?P<b>\s+и\s+се\s+поставя\s+запетая)?"
    )
    hits = list(re.finditer(clause, raw))
    if hits:
        if any(m.group("a") for m in hits):
            return "before"
        return "after" if any(m.group("b") for m in hits) else None
    put = r"[“\s]*се\s+поставя\s+запетая"
    # not where the new words themselves have the anchor: "след думите „мониторингова дейност“ се
    # поставя запетая и се добавя „с изключение на мониторинговата дейност …“" (ДВ бр. 74/2005, §
    # 8, ЗООС чл. 147), where the text has „мониторинговата дейност“ too
    told = raw.replace(new, "\x00" * len(new)) if new else raw
    ends = [m.end() for m in re.finditer(re.escape(anchor), told)]
    if not ends:
        # the anchor as the text has it, not as ДВ quotes it: „Закона за публично предлагане …“
        # for „Закона за публичното предлагане …“ (ДВ бр. 77/2011, § 8, ЗКФН чл. 18)
        if new and re.search(
            r"“\s+се\s+добавят?\s+(?:дум(?:ите|ата)\s+)?„"
            + re.escape(new)
            + r"“\s+и\s+се\s+поставя\s+запетая",
            raw,
        ):
            return "after"
        return "before" if re.search(r"поставя\s+запетая", raw) else None
    return "before" if any(re.match(put, raw[e:]) for e in ends) else None


_NEW_TEXT_RAW_RE = re.compile(r"\b(?:изменя(?:т)?(?:\s+и\s+допълва(?:т)?)?\s+така|създава(?:т)?)\b")


_FULL_ARTICLE_RE = re.compile(r"^(?P<w>[а-я]+ия)(?=\s)")


def _full_article(old: str, new: str) -> tuple[str, str] | None:
    """The words with the full article for the short one of their first word, a masculine
    adjective: "районния център" → "районният център"; the new words take it too
    ("регионалния" → "регионалният"), or keep theirs when it is not masculine
    ("регионалната здравна инспекция"). ``None`` when the first word is not such a form."""
    mo = _FULL_ARTICLE_RE.match(old)
    if mo is None:
        return None
    mn = re.match(r"^(?P<w>[а-яА-Я]+)(?=\s|$)", new)
    if mn is None:
        return None
    if mn["w"].endswith("ия"):
        new_full = mn["w"] + "т" + new[mn.end() :]
    elif mn["w"].endswith(("та", "то", "те")):
        new_full = new
    else:
        return None
    return mo["w"] + "т" + old[mo.end() :], new_full


def _written_by(n: Node, change: Change | None, today: str = "") -> bool:
    """``n``'s text is new text of the § that makes ``change``: "Навсякъде в закона думата
    „комисията“ се заменя …" (ДВ бр. 8/2003, § 8, т. 3, ЗКФН) does not reach the „комисията“
    of чл. 8, ал. 1 as т. 1 of the same § wrote it. A § of its own does ("§ 137. Навсякъде в
    глава трета, … думите „разрешение“ … се заменят …", ДВ бр. 39/2005, ЗИД на ЗППЦК, on the
    texts its §§ 100 – 110 wrote). So does one that comes into force later than the text: чл. 57,
    ал. 4 – 6 ЗАДС („началникът на митницата“, from 1.01.2019) and „навсякъде“ of т. 36 of the
    same § from 7.01.2019 (ДВ бр. 98/2018, § 43 and § 70, т. 3)."""
    c = n.change
    if c is not None and c.day and c.day < today:
        return False
    return (
        change is not None
        and c is not None
        and c.source == change.source
        and c.raw != change.raw
        and bool(change.by)
        and c.by[:1] == change.by[:1]
        and (c.type == "inserted" or _NEW_TEXT_RAW_RE.search(c.raw) is not None)
    )


def _in_list(op: AmendOp, row: Segment | None) -> AmendOp:
    """The op with the list of a form it names by its line put in its places (none: the
    form's own words), the numbers a renumbering gives too: "Досегашната т. 12 става т. 13."
    (ДВ бр. 53/2020, § 32 on ППЗАДС) is of one list."""

    def put(p: Path) -> Path:
        return tuple(s for s in (row if s == NAMED_ROW else s for s in p) if s)

    return replace(op, targets=[put(x) for x in op.targets], to=[put(x) for x in op.to])


def _blocked(state: ActState, op: AmendOp) -> bool:
    """The op's destination is still taken by a unit that the same § moves away later."""
    if state.unknown_base or state.zone_alias:
        with contextlib.suppress(StepError):
            # "§ 1" is the ДР's: the § it names is there; a § of a zone just retitled
            op = state._zoned(op)
    if op.row and op.row_after is None and any(NAMED_ROW in x for x in op.targets):
        annex = op.targets[0][:1]
        if not state._has_table(annex):
            with contextlib.suppress(StepError):
                # "1. Създава се нова т. 12 … 2. Досегашната т. 12 става т. 13." (ДВ бр.
                # 53/2020, § 32 on ППЗАДС): the points of the list the § names by its line
                op = _in_list(op, state._form_row(annex, op))
    if op.kind == "insert" and not op.sentence:
        if any(t and RANK[t[-1].t] < 0 for t in op.targets) and op.payload:
            # "Създава се глава единадесета:" with new чл. 36 – 43 (ДВ бр. 33/2000, § 27, ЗТТИ)
            # while the old чл. 36 – 44 wait for §§ 28 – 39 to move them: the articles of the
            # new text are its destinations too
            for x in op.payload:
                if (ma := re.match(r"^„?Чл\.\s*(\d+)([а-я]?)\.", x)) is not None:
                    art = (Segment(t="art", n=int(ma[1]), s=_sfx(ma[2] or None)),)
                    if state.live(art) is not None:
                        return True
        return any(state.live(state._no_para(t)) is not None for t in op.targets)
    if op.kind == "renumber" and op.targets and len(op.targets) == len(op.to):
        leaving = {n.slug for t in op.targets for n in state.subtree(state._no_para(t))}
        return any(
            (occ := state.live(state._no_para(d))) is not None and occ.slug not in leaving
            for d in op.to
        )
    return False


def _swap(state: ActState, waiting: list[tuple[AmendOp, Change]]) -> list[Step] | None:
    """ "1. Досегашната ал. 2 става ал. 1 … 2. Досегашната ал. 1 става ал. 2 и се изменя
    така: …" (ДВ бр. 39/2005, § 70, ЗППЦК чл. 129): two units trade numbers. Each waits for
    the other; both move at once, each with its own instruction."""
    for i, (w1, ch1) in enumerate(waiting):
        for j, (w2, ch2) in enumerate(waiting):
            if (
                j <= i
                or w1.kind != "renumber"
                or w2.kind != "renumber"
                or len(w1.targets) != 1
                or len(w2.targets) != 1
                or len(w1.to) != 1
                or len(w2.to) != 1
                or w1.targets != w2.to
                or w2.targets != w1.to
            ):
                continue
            both = replace(w1, targets=[*w1.targets, *w2.targets], to=[*w1.to, *w2.to])
            st = state.apply(both, ch1)
            if not st.ok:
                return None
            for n in state.subtree(w2.to[0]):
                if n.change is not None:
                    n.change = replace(n.change, by=ch2.by, by_label=ch2.by_label, raw=ch2.raw)
            del waiting[j]
            del waiting[i]
            mine = [x for x in st.touched if is_prefix(w1.to[0], parse_slug(x))]
            note = f"{path_slug(w1.targets[0])} and {path_slug(w2.targets[0])} trade numbers"
            return [
                Step(w1, st.source, True, touched=mine, warnings=[*st.warnings, note]),
                Step(w2, st.source, True, touched=[x for x in st.touched if x not in mine],
                     warnings=[note]),
            ]  # fmt: skip
    return None


def apply_group(state: ActState, ops: Iterable[tuple[AmendOp, Change]]) -> list[Step]:
    """Apply the ops of one amending § in order. Drafters do not always order a § so that
    every slot is free when it is used ("досегашните ал. 3 – 6 стават ал. 5 – 8" before
    "досегашната ал. 8 става ал. 10"; "създава се нова ал. 3" before "досегашната ал. 3
    става ал. 4"). An insertion or renumbering whose destination is still taken waits,
    together with every later op that names the same units, and is retried after the
    rest; the waiting ops run in their original order once nothing else can move. Each op
    still checks its own precondition."""

    def needs(op: AmendOp, w: AmendOp) -> bool:
        """``op`` must run after the waiting renumbering ``w``: it follows it in one
        instruction ("… става ал. 6 и се изменя така"), or it names a unit by the number
        ``w`` gives it. A renumbering's own sources are old numbers ("досегашната ал. 7")."""
        if w.kind != "renumber":
            return False
        if op.kind == "renumber":
            # "в) Досегашната т. 2 става т. 3 и в нея: … вв) Досегашните букви „в“ и „г“
            # стават съответно букви „г“ и „д“" (ДВ бр. 103/2012, § 28, ЗППЦК чл. 100ж): the
            # letters of the new т. 3, moved after it
            return (
                bool(op.targets)
                and all(any(len(t) > len(d) and is_prefix(d, t) for d in w.to) for t in op.targets)
                and op.raw != w.raw
            )
        if op.raw and op.raw == w.raw:
            return True
        if "досегашн" in op.raw.lower():
            return False  # "досегашната ал. 2 … се отменя" names the old number
        # a unit under the new number counts too ("ал. 7, т. 1" after "ал. 6 става ал. 7")
        return any(is_prefix(d, t) for t in op.targets for d in w.to)

    ops = list(ops)
    if any(op.kind == "insert" and op.targets and all(RANK[t[-1].t] < 0 for t in op.targets)
           for op, _ in ops):  # fmt: skip
        # "§ 43. … се създават раздели VIа – VIв" with new чл. 74 – 76, "§ 44. В раздел VI
        # досегашните чл. 74, 75 и 76 се отменят" (ДВ бр. 95/2009, ЗАДС): the units named
        # by their old numbers go first, before the new ones take the numbers
        old = [(o, c) for o, c in ops if o.kind == "repeal" and "досегашн" in o.raw.lower()]
        ops = old + [(o, c) for o, c in ops if not any(o is x for x, _ in old)]
    if state.unknown_base and state.assume:
        # the units the § names that the act had before its first text we hold are there
        # before any op of the § runs, so its insertions wait for its renumberings
        made = [
            d
            for op, _ in ops
            for d in (op.to if op.kind == "renumber" else op.targets if op.kind == "insert" else [])
        ]
        for op, _ in ops:
            try:
                zoned = state._zoned(op)
            except StepError:
                continue
            # never a number the § itself gives (a later op may name a unit by it)
            if op.kind == "renumber" or not any(
                is_prefix(d, t) for t in zoned.targets for d in made
            ):
                state._assume(zoned)
    steps: list[Step] = []
    waiting: list[tuple[AmendOp, Change]] = []

    def run(op: AmendOp, ch: Change) -> Step:
        if _absent_form(state, op, ch, ops, steps):
            step = Step(op=op, source=ch.source, ok=True)
            step.warnings.append(f"the form „{op.old}“ does not occur: nothing to change")
            return step
        return state.apply(op, ch)

    for op, ch in ops:
        if _blocked(state, op) or any(needs(op, w) for w, _ in waiting):
            waiting.append((op, ch))
            continue
        steps.append(run(op, ch))
    progress = True
    while waiting and progress:
        progress = False
        for i, (op, ch) in enumerate(waiting):
            earlier = any(needs(op, w) for w, _ in waiting[:i])
            if not earlier and not _blocked(state, op):
                steps.append(run(op, ch))
                del waiting[i]
                progress = True
                break
        else:
            if (sw := _swap(state, waiting)) is not None:
                steps += sw
                progress = True
                continue
            # "4. Досегашната ал. 4 става ал. 5 … 5. Алинея 5 се отменя." (ДВ бр. 61/2002,
            # § 88, ЗППЦК чл. 221): the renumbering cannot run while the old ал. 5 is
            # there, so the ал. 5 repealed is the old one, in the way
            for i, (op, ch) in enumerate(waiting):
                if (
                    op.kind == "repeal"
                    and not _blocked(state, op)
                    and any(
                        w.kind == "renumber"
                        and _blocked(state, w)
                        and set(map(path_slug, w.to)) & set(map(path_slug, op.targets))
                        for w, _ in waiting[:i]
                    )
                ):
                    steps.append(run(op, ch))
                    del waiting[i]
                    progress = True
                    break
            else:
                progress = _cascade_aside(state, waiting, steps, needs)
    steps += [run(op, ch) for op, ch in waiting]
    return steps + _missed_steps(state, ops, steps)


def _word_run(text: str) -> str:
    """The words of a text, lowercased, each between spaces."""
    return " ".join(["", *re.findall(r"\w+", text.lower()), ""])


def _absent_form(
    state: ActState,
    op: AmendOp,
    change: Change,
    ops: list[tuple[AmendOp, Change]],
    steps: list[Step],
) -> bool:
    """ "думите „препарат“, „препарата“, „препарати“ и „препаратите“ се заменят съответно със …"
    (ДВ бр. 63/2010, § 45, ЗЗВВХВС), "думите „заместник-председателя, ръководещ …“ и
    „заместник-председателят, ръководещ …“" (ДВ бр. 39/2005, § 135, ЗППЦК): the forms one word
    may have. A form the units do not have, while they have (or had) another of the same list,
    is nothing to change, not an instruction that failed."""
    if op.kind != "replace-words" or not op.old or not op.targets:
        return False
    old = _word_run(op.old)

    def sibling(o: AmendOp) -> bool:
        if o is op or o.kind != op.kind or not o.old or o.raw != op.raw:
            return False
        if o.targets != op.targets or (o.heading, o.everywhere) != (op.heading, op.everywhere):
            return False
        a, b = old.split(), _word_run(o.old).split()
        # one phrase in two forms: the same words, one of them with another ending
        if len(a) != len(b):
            return False
        off = [(x, y) for x, y in zip(a, b, strict=True) if x != y]
        return bool(off) and all(
            x[: (k := max(4, min(len(x), len(y)) - 2))] == y[:k] for x, y in off
        )

    others = [o for o, _ in ops if sibling(o)]
    if not others:
        return False
    try:
        zoned = state._zoned(op, change)
        if op.note and "lead text" in op.note:
            # "В текста преди т. 1 думите …" (ДВ бр. 12/2021, § 31, ЗВПКИИП чл. 68): the words
            # stand in the unit that holds т. 1
            zoned = replace(zoned, targets=[t[:-1] if len(t) > 1 else t for t in zoned.targets])
        nodes = state._scope(zoned, change)
    except StepError:
        return False
    text = _word_run(" ".join(x for n in nodes for x in (n.heading, n.text) if x))
    if old in text:
        return False
    return any(st.ok and st.touched and any(st.op is o for o in others) for st in steps) or any(
        _word_run(o.old or "") in text for o in others
    )


def _missed_steps(
    state: ActState, ops: list[tuple[AmendOp, Change]], steps: list[Step]
) -> list[Step]:
    """A failed step for the units an applied words instruction names and could not change
    (:meth:`ActState._each_named`). Not when the same instruction lists several forms of the
    words („окръжният“ и „окръжния“) and another of them changed the unit."""
    out: list[Step] = []
    for st in steps:
        if not st.ok or not st.missed:
            continue
        forms = [
            x
            for x in steps
            if x.ok and x.op.raw == st.op.raw and x.op.kind == st.op.kind and x is not st
            and ("съответно" in st.op.raw or x.op.new == st.op.new)
        ]  # fmt: skip
        left = [
            t
            for t in st.missed
            if not any(is_prefix(t, parse_slug(s)) for x in forms for s in x.touched)
        ]
        change = next((c for o, c in ops if o is st.op), None)
        if not left or change is None:
            continue
        words = st.op.anchor if st.op.kind == "insert-words" else st.op.old
        op = replace(st.op, targets=left)
        named = ", ".join(path_slug(t) for t in left)
        why = (
            f"{named} does not exist"
            if st.op.kind == "repeal"
            else f"text not found: „{words}“ (in {named})"
        )
        bad = Step(op, st.source, False, reason=why, part_of=st.part_of or st.op)
        state.mark_partial(op, change, bad)
        out.append(bad)
    return out


def _cascade_aside(
    state: ActState,
    waiting: list[tuple[AmendOp, Change]],
    steps: list[Step],
    needs: Callable[[AmendOp, AmendOp], bool],
) -> bool:
    """A renumbering cascade that ends on a number the § leaves taken ("създава се нова т.
    9; досегашната т. 9 става т. 10; досегашната т. 10 става т. 11", where ДВ бр. 57/2015 had
    put a т. 11 of its own: ДВ бр. 23/2021, § 8, т. 13, ЗЗП чл. 186, ал. 2): ДВ then has two
    units of that number. The last renumbering moves its unit aside (:class:`Held`), the ops
    of its own instruction apply to it there, and the cascade goes on. Only when another
    waiting op wants the number it frees, and no waiting renumbering moves the unit that
    holds the number it takes."""
    moved_away = {
        path_slug(state._no_para(t)) for w, _ in waiting if w.kind == "renumber" for t in w.targets
    }

    def wanted(slug: str, me: AmendOp) -> bool:
        for o, _ in waiting:
            if o is me:
                continue
            dests = o.to if o.kind == "renumber" else o.targets if o.kind == "insert" else []
            if any(path_slug(state._no_para(d)) == slug for d in dests):
                return True
        return False

    for i, (op, ch) in enumerate(waiting):
        if (
            op.kind != "renumber"
            or len(op.targets) != 1
            or len(op.to) != 1
            or any(needs(op, w) for w, _ in waiting[:i])
        ):
            continue
        dst = state._no_para(op.to[0])
        occ = state.live(dst)
        if (
            occ is None
            or occ.slug in moved_away
            or not wanted(path_slug(state._no_para(op.targets[0])), op)
        ):
            continue
        state.aside = True
        try:
            st = state.apply(op, ch)
        finally:
            state.aside = False
        steps.append(st)
        del waiting[i]
        h = next((h for h in state.held if h.step is st), None) if st.ok else None
        if h is not None:
            mine = [
                w
                for w in waiting
                if needs(w[0], op)
                and all(is_prefix(h.root, state._no_para(t)) for t in w[0].targets)
            ]
            waiting[:] = [w for w in waiting if not any(w is m for m in mine)]
            for o, c in mine:
                steps.append(state.apply_aside(h, o, c))
        return True
    return False


__all__ = [
    "ActState",
    "Change",
    "Node",
    "PNode",
    "Step",
    "apply_group",
    "is_prefix",
    "order_key",
    "parse_payload",
    "strip_outer_quotes",
]
