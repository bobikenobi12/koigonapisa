# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Amending-act (ЗИД) operation classifier — typed *stubs*, not yet a full grammar.

Each § (and its точки/букви) of an amending act is read for the main drafting
idioms (Указ № 883 on legislative technique; ЗНА):

=============================  =================================================
idiom                          op kind
=============================  =================================================
"… се изменя така:"            ``replace`` (new text = following quoted block)
"думите „X“ се заменят с „Y“"  ``replace-words`` (old=X, new=Y)
"накрая се добавя „Y“"         ``append-words``
"след думите „X“ се добавя"    ``insert-words`` (anchor=X)
"думите „X“ се заличават"      ``delete-words``
"създава се нова ал. N:"       ``insert``
"досегашната ал. N става ал. M" ``renumber`` (targets → to)
"… се отменя"                  ``repeal``
"… влиза в сила от …"          ``set-in-force`` (date or rule)
=============================  =================================================

Context is inherited down the § tree: "В чл. 121:" followed by "а) създава се
нова ал. 2:" targets чл. 121, ал. 2. "В Закона за адвокатурата (обн., …)" switches
the target act for that § (amendments of *other* acts in the ПЗР). A § in the
ПЗР that contains no op is a substantive provision of the ЗИД itself
(``provision``); a § in the main body with no recognizable op is ``unparsed``
and must quarantine the consolidation step (BLUEPRINT §3).
"""

from __future__ import annotations

import calendar
import datetime as dt
import itertools
import re
from dataclasses import dataclass, field, replace
from typing import Any, Literal

import regex

from murtvi.legal.alphabet import letter_index, suffix_text
from murtvi.legal.ordinals import from_roman, parse_ordinal_prefix
from murtvi.legal.paths import (
    ANNEX_RE,
    ZONE_PHRASE,
    Target,
    annex_segment,
    format_path,
    in_annex,
    parse_citation,
    parse_heading,
    parse_zone,
    path_slug,
    seg_rank,
    zone_from_match,
)
from murtvi.model import Path, Segment, Zone
from murtvi.parse.structure import ParsedAct, ParsedUnit

# regex keeps at most 500 compiled patterns and throws half of them away beyond that. The tables
# below hold theirs themselves; the room is for the patterns written where they are used.
regex.cache_all(False)

OpKind = Literal[
    "replace",
    "replace-words",
    "append-words",
    "insert-words",
    "prepend-words",
    "delete-words",
    "insert",
    "renumber",
    "repeal",
    "set-in-force",
    "provision",
    #: a КС ruling voids a whole amending law: the units it changed take back their words
    #: (``anchor``: the law's ДВ issue, "103/2009"); applied by the timeline
    "revive",
    "unparsed",
]


@dataclass
class AmendOp:
    kind: OpKind
    unit: str  # slug of the § unit of the amending act
    raw: str
    act: str | None = None  # target act as written (genitive); None = the act in the title
    targets: list[Path] = field(default_factory=list)
    to: list[Path] = field(default_factory=list)
    old: str | None = None
    new: str | None = None
    anchor: str | None = None
    payload: list[str] = field(default_factory=list)
    everywhere: bool = False
    in_force: str | None = None  # ISO date
    in_force_rule: str | None = None  # "promulgation", "promulgation+3d", "+12m", "date"
    note: str | None = None
    #: "изречение второ" in force for this op (the last mention before it), lowercased.
    sentence: str | None = None
    #: The op edits the unit's heading ("в заглавието думата …").
    heading: bool = False
    #: Words an earlier op of the same instruction placed itself after ("след думата
    #: „данни“ се поставя запетая, а думата „проект“ се заменя …"): of several occurrences,
    #: the one after them is meant.
    near: str | None = None
    #: Lettered ranges among the targets ("чл. 388с – 388ч"): (first, last), whose
    #: members the engine reads off the act (#33)
    ranges: list[tuple[Path, Path]] = field(default_factory=list)
    #: Headings an op "everywhere" leaves out ("… с изключение на глава втора, …"): their
    #: units are not in its scope
    exclude: list[Path] = field(default_factory=list)
    #: Single sentences it leaves out: (unit, "второ"); the unit's other sentences are in scope
    exclude_sentences: list[tuple[Path, str]] = field(default_factory=list)
    #: A row of an annex's table named by its words („в колона 6 на ред „Група жилищни
    #: устройствени зони““, ДВ бр. 31/2018, § 21 on ЗУЗСО): the targets hold
    #: :data:`NAMED_ROW` in its place, which the engine reads off the table
    row: str | None = None
    #: The row of an annex's table right after the numbered row this path names („Точки 1 –
    #: 9 след досегашната т. 68 се отменят“, the same §): the targets hold :data:`NAMED_ROW`
    row_after: Path | None = None
    #: Paragraphs of an article written anew whose new text waits for a later day (a clause
    #: „§ 39 относно чл. 37, ал. 3, 4, 5 и 6, които влизат в сила от …“): the old ones stay
    keep: list[Path] = field(default_factory=list)
    #: That later part: it takes the place of the old paragraph, or is new where there is none
    late: bool = False
    #: Carried out once more on a later day, on the wording an earlier law puts in force then
    #: (``timeline._everywhere_again``; ``again`` in data/bulk/text-readings.yaml)
    again: bool = False
    #: An op "everywhere" carried out again on the wordings of these laws (source ids), promulgated
    #: before it and in force after it (``timeline._everywhere_again``): only on their texts
    texts_of: tuple[str, ...] = ()
    #: The articles of a new text printed with its headings, each with the heading it stands
    #: under, kept with every part of it when a clause puts its parts in force on different
    #: days („раздел VІа с чл. 51а – 51ж“ with чл. 51г later, ДВ бр. 81/2025, § 40, ЗОИК)
    under: tuple[tuple[Path, Path], ...] = ()

    def to_json(self) -> dict[str, Any]:
        def p(path: Path) -> dict[str, str]:
            return {"slug": path_slug(path), "label": format_path(path)}

        d: dict[str, Any] = {"kind": self.kind, "unit": self.unit}
        if self.act:
            d["act"] = self.act
        if self.targets:
            d["targets"] = [p(t) for t in self.targets]
        if self.to:
            d["to"] = [p(t) for t in self.to]
        for k in ("old", "new", "anchor", "in_force", "in_force_rule", "note", "sentence"):
            if (v := getattr(self, k)) is not None:
                d[k] = v
        if self.everywhere:
            d["everywhere"] = True
        if self.exclude:
            d["exclude"] = [p(t) for t in self.exclude]
        if self.exclude_sentences:
            d["excludeSentences"] = [{**p(t), "sentence": s} for t, s in self.exclude_sentences]
        if self.heading:
            d["heading"] = True
        if self.payload:
            d["payload"] = self.payload
        if self.row is not None:
            d["row"] = self.row
        if self.row_after is not None:
            d["rowAfter"] = p(self.row_after)
        d["raw"] = self.raw
        return d


# --------------------------------------------------------------------------- patterns

_DEFINE = r"(?(DEFINE)(?P<qq>„(?:[^„“]++|(?&qq))*+“))"
_Q = r"(?&qq)"


def _rx(pattern: str) -> regex.Pattern[str]:
    return regex.compile(_DEFINE + pattern, regex.IGNORECASE | regex.V1)


#: "В т. 1 индексът „(Ж)“ се заличава" (ДВ бр. 31/2018, ЗУЗСО, the zones' indices)
_WORDS = r"(?:думите|думата|числото|числата|цифрата|цифрите|съюзът|съюза|предлогът|предлога|частицата|текстът|текста|изразът|абревиатурата|съкращението|местоимението|наименованието|буквите|буквата|знакът|годината|индексът|индекса|индексите|означението|означенията(?:\s+на\s+единиците\s+за\s+измерване)?)"  # noqa: E501
_PUNCT = (
    r"(?:(?:се\s+поставя\s+(?:запетая|точка\s+и\s+запетая|точка|тире|двоеточие)"
    # "в края на изречение първо точката се заменя със запетая и се добавя „…“" (ДВ бр.
    # 111/1999, § 17, ЗУНК чл. 12а, ал. 3)
    r"|точката\s+се\s+заменя\s+със?\s+запетая)\s+и\s+)?"
)
#: What the words after „след“ are called: "след числото „92“ съюзът „и“ се заменя със запетая"
#: (ДВ бр. 13/2020, § 22, ЗПУПС), "след абревиатурата „(НУБА)“ съюзът „и“ …" (бр. 105/2016, §
#: 12, ЗУО)
_ANCH = r"(?:думите|думата|числото|числата|цифрата|абревиатурата|съкращението)"
#: "след думите „X“ съюзът „и“ се заменя със запетая" = replace "X и" with "X,".
RE_CONJ_COMMA = _rx(
    # "след думите „Министерството на вътрешните работи“ думите „или е“ се заменят със
    # запетая" (ДВ бр. 101/2018 on ЗА ДР § 1, т. 1; ЗППК ДР § 5): words, not only a conjunction
    # (precision round 12)
    r"след\s+(?:думите|думата)\s+(?P<anchor>" + _Q + r")\s+(?:съюзът|съюза|думата|думите|"
    r"предлогът)\s+(?P<old>" + _Q + r")\s+се\s+заменя(?:т)?\s+(?:със|с)\s+запетая"
)  # fmt: skip
#: "след думите „X“ съюзът „или“ се заличава" (ДВ бр. 14/2020, § 13, ЗДДФЛ): delete the
#: conjunction that follows X, not every "или" of the unit.
RE_CONJ_DELETE = _rx(
    # (precision round 11: any words, "след думите „т. 1, 2, 3“ числото „4“ се заличава", ДВ
    # бр. 69/2003 on ЗМСМА; "след думите „български граждани и“ думите „лични регистрационни
    # картони“ се заличават", ЗГР чл. 31)
    r"след\s+" + _ANCH + r"\s+(?P<anchor>" + _Q + r")\s+" + _WORDS + r"\s+(?P<old>" + _Q
    + r")\s+се\s+заличава(?:т)?(?P<comma>\s+и\s+се\s+поставя\s+запетая)?"
)  # fmt: skip
#: not, for words other than a conjunction, when more is done there: "предлогът „на“ се
#: заличава, поставя се запетая и се добавя …" (ДВ бр. 88/2005 on ЗБР чл. 100) is no deletion
#: alone
_MORE_THERE_RE = regex.compile(
    r"\s*,?\s*(?:и\s+)?(?:поставя\s+се|се\s+поставя|се\s+добавя|добавя\s+се)"
)
#: "абревиатурата „БНБ“ след думата „финансиране“ се заменя с „…“" (ДВ бр. 70/2024, § 6, ЗКИ
#: чл. 14, ал. 2): the words after the anchor are replaced, not the anchor.
RE_REPLACE_WORDS_AFTER = _rx(
    _WORDS + r"\s+(?P<old>" + _Q + r")\s+след\s+" + _ANCH + r"\s+(?P<anchor>" + _Q
    + r")\s+се\s+заменя(?:т)?\s+(?:с|със)\s+(?P<new>" + _Q + ")"
)  # fmt: skip
#: "след думите „Министерския съвет“ съюзът „и“ се заменя с „или“" (ДВ бр. 74/2025, § 15, ЗООС
#: чл. 88, ал. 4): the words after the anchor
RE_AFTER_REPLACE_WORDS = _rx(
    r"след\s+" + _ANCH + r"\s+(?P<anchor>" + _Q + r")\s+" + _WORDS + r"\s+(?P<old>" + _Q
    + r")\s+се\s+заменя(?:т)?\s+(?:с|със)\s+(?P<new>" + _Q + ")"
)  # fmt: skip
#: "съюзът „и“ след думите „X“ се заменя със запетая" (ДВ бр. 1/2011, § 51): the same.
RE_CONJ_COMMA_AFTER = _rx(
    r"(?:съюзът|съюза)\s+(?P<old>" + _Q + r")\s+след\s+(?:думите|думата)\s+(?P<anchor>" + _Q
    + r")\s+се\s+заменя\s+(?:със|с)\s+запетая"
)  # fmt: skip
#: "запетаята след думата „съд“ се заменя със съюза „и“" (ДВ бр. 42/2009, § 29) = replace
#: "съд," with "съд и".
#: "след думата „полицай“ запетаята се заменя с „и“" (ДВ бр. 16/2026, § 40): the same.
RE_COMMA_CONJ = _rx(
    r"(?:запетаята\s+след\s+(?:думите|думата)\s+(?P<anchor>" + _Q + r")|след\s+(?:думите|"
    r"думата)\s+(?P<anchor2>" + _Q + r")\s+запетаята)\s+се\s+заменя\s+"
    r"(?:със|с)\s+(?:(?:съюза|съюзът|думата|думите)\s+)?(?P<new>" + _Q + r")"
)  # fmt: skip
#: "след думите „X“ се поставя запетая" (with nothing added after it).
RE_COMMA_ONLY = _rx(
    r"след\s+(?:думите|думата)\s+(?P<anchor>"
    + _Q
    + r")\s+се\s+поставя\s+запетая(?!\s+и\s+се\s+добав)"
)
RE_REPLACE_WORDS = _rx(
    _WORDS
    + r"\s+(?P<old>"
    + _Q
    # "думите „чл. 15, ал. 6“ се заменят „чл. 15, ал. 7“" (ДВ бр. 17/2026, § 39, ЗК): the
    # "с" left out before the new words
    # "думите „…“ са заменят с „…“" (ДВ бр. 42/2011, § 14; бр. 32/2012, § 41, ЗООС): a misprint
    + r")\s+(?:(?:се|са)\s+)?(?:заменя(?:т)?|замениха)\s+(?:съответно\s+)?"
    + r"(?:(?P<with>с|със)\s*|(?=„))"
    # "се заменят със съюза „или“" (ДВ бр. 17/2021, § 79)
    + r"(?:числото\s+|думите\s+|думата\s+|съюза\s+)?(?P<new>"
    + _Q
    + ")"
)
#: "В ал. 1 думите „и/или“ се заменят със запетая …" (ДВ бр. 48/2015, § 19, т. 1, ЗЗО чл. 59):
#: the words give way to a comma
RE_WORDS_TO_COMMA = _rx(
    _WORDS + r"\s+(?P<old>" + _Q + r")\s+се\s+заменя(?:т)?\s+(?:със|с)\s+запетая\b"
)
#: "…, а думите „Министерството на транспорта“ – с „Министерството на транспорта и
#: съобщенията“" (ДВ бр. 36/2000, § 3, т. 1, ЗЛЗ): the second pair of a replacement, its
#: verb left out after a dash
RE_REPLACE_WORDS_ELLIPTIC = _rx(
    # "… се заменят с „Министерството на земеделието и горите“, „Министерството на транспорта“
    # – с „Министерството на транспорта и съобщенията“, а думите …" (ДВ бр. 42/2001, § 6, т. 1,
    # ЗС чл. 14, ал. 2): neither "а" nor "думите" before the pair
    r",\s+(?:а\s+" + _WORDS + r"\s+)?(?P<old>" + _Q + r")\s+[–-]\s+(?:с|със)\s+(?P<new>" + _Q + ")"
)
#: "…, а думите „инвеститор“, „инвеститорът“ и „инвеститора“ - съответно с „възложител“,
#: „възложителят“ и „възложителя“" (ДВ бр. 77/2005, § 103, ЗООС): lists paired in order
RE_REPLACE_WORDS_ELLIPTIC_LIST = _rx(
    r",\s+а\s+" + _WORDS + r"\s+(?P<olds>„[^„“]+“(?:\s*(?:,|и)\s*„[^„“]+“)+)\s+[–-]\s+"
    r"съответно\s+(?:с|със)\s+(?P<news>„[^„“]+“(?:\s*(?:,|и)\s*„[^„“]+“)+)"
)
#: Fallback for unbalanced nested quotes: ДВ often closes an inner and the outer
#: quote with a single “ ("думите „… буква „б“ се заменят с „…“").
#: An erratum ("Поправка"): "В т. 2 текстът „параграф 13, т. 12“ да се чете „параграф 13, т.
#: 13“." (ДВ бр. 16/2018, ЗПФИ § 42): the words as they should have read
RE_READ_AS = _rx(
    r"(?:текстът|думите|думата|числото|цифрата|цифрите)\s+(?P<old>" + _Q + r")\s+да\s+се\s+"
    r"чет(?:е|ат)\s+(?P<new>" + _Q + ")"
)
RE_REPLACE_WORDS_LOOSE = _rx(
    _WORDS + r"\s+„(?P<old>.+?)“\s+(?:се\s+)?заменя(?:т)?\s+(?:съответно\s+)?(?:с|със)\s*"
    r"„(?P<new>.+)“"
)
_QLIST = _Q + r"(?:\s*(?:,|и)\s*" + _Q + r")+"
#: "думите „A“ и „B“ се заменят съответно с „C“ и „D“" / "… „A“ и „B“ се заменят с „C“".
RE_REPLACE_WORDS_LIST = _rx(
    _WORDS + r"\s+(?P<olds>" + _QLIST + r")\s+се\s+заменят\s+(?P<resp>съответно\s+)?"
    r"(?:с|със)\s*(?P<news>" + _QLIST + r"|" + _Q + r")"
)
#: The same with "съответно" where one “ closed an inner and the outer quote: "думите
#: „Комисия „Професионална етика и превенция на корупцията“ и „Комисията по …“ се заменят
#: съответно с „…“ и „…“" (ДВ бр. 28/2016, § 47).
RE_REPLACE_WORDS_LIST_LOOSE = _rx(
    # each later item may hold an inner quote too: "думите „заместник-председателя, ръководещ
    # управление „Надзор …“ и „заместник-председателят, ръководещ управление „Надзор …“ се
    # заменят съответно със „…“ и „…“" (ДВ бр. 39/2005, § 135, ЗИД на ЗППЦК)
    _WORDS + r"\s+„(?P<olds>[^“]*„[^“]*“(?:\s*(?:,|и)\s*„[^„“]*(?:„[^„“]*)?)+)““?\s+се\s+заменят\s+"
    r"съответно\s+(?:с|със)\s*(?P<news>" + _QLIST + r")"
)
#: ДВ closes an inner and the outer quote with one “ in every item of a list: "думите
#: „председателя на Държавна агенция „Електронно управление“ и „Държавна агенция „Електронно
#: управление“ се заменят съответно с „министъра на …“ и „Министерството на …“, а думите
#: „председателят на Държавна агенция „Електронно управление“ се заменят с „министърът на …“"
#: (ДВ бр. 15/2022, § 14, ЗК). The items are split where one closes and the next opens; each
#: gets back the “ its inner quote lost (:func:`_unquote`). The new words end before „.“, „;“
#: or „, а“.
_SHARED_END = r"(?=\s*(?:[.;]|,\s*а\s|,\s*и\s+(?:думите|думата)\s|$))"
RE_REPLACE_WORDS_SHARED = _rx(
    _WORDS + r"\s+„(?P<olds>[^„“]*(?:„[^“]*“)?(?:“?\s*(?:,|и)\s*„[^„“]*(?:„[^“]*“)?)*)“?\s+"
    r"се\s+заменя(?:т)?\s+"
    r"(?P<resp>съответно\s+)?(?:с|със)\s*„(?P<news>.+?)“" + _SHARED_END
)
#: "думите „A“, „B“ и „C“ се заличават" / "думите „A“ и „B“ се заличават" / "думите „A“ и
#: думите „B“ се заличават" (ДВ бр. 62/2016, § 33).
RE_DELETE_WORDS_LIST = _rx(
    _WORDS + r"\s+(?P<olds>" + _QLIST + r")\s+се\s+заличават"
    # not "запетаята след думата „документ“ и думите „…“ се заличават" (ДВ бр. 100/2010,
    # ГПК чл. 133) nor "запетаята пред думата „освен“ и думите …" (ДВ бр. 64/2025, ЗДвП
    # чл. 104а): there "думата" is only the place of the comma
    # "думата „самостоятелни“ и индексът „(З)“ се заличават" (ДВ бр. 31/2018, ЗУЗСО)
    r"|(?<!(?:след|пред)\s+)(?:думите|думата)\s+(?P<olds>" + _Q
    + r"\s+и\s+" + _WORDS + r"\s+" + _Q + r")\s+се\s+заличават"
)  # fmt: skip
#: "В ал. 3 думите „съответно Национална компания „Стратегически инфраструктурни
#: проекти“ и изречение второ се заличават." (ДВ бр. 10/2015, § 1, ЗП чл. 30)
RE_DELETE_WORDS_AND_SENTENCE = _rx(
    _WORDS + r"\s+(?P<old>" + _Q + r")\s+и\s+изречение\s+"
    r"(?P<w>първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно)\s+се\s+заличават"
)
RE_DELETE_WORDS = _rx(
    _WORDS + r"\s+(?P<old>" + _Q + r")(?:\s+и\s+[^„“]{0,40}?)?\s+се\s+заличава(?:т)?"
)
RE_INSERT_WORDS = _rx(
    r"(?P<pos>след|преди|пред)\s+"
    + _WORDS
    + r"\s+(?P<anchor>"
    + _Q
    + r")\s+"
    + _PUNCT
    # "се добавят думите „с продължителност …“" (ДВ бр. 100/2025, § 48)
    # "се добавя текстът „за срок от 3 години“" (ДВ бр. 123/1997, § 9, ЗННД)
    # "след думите „Чужди държави“ се добавя съюзът „и“" (ДВ бр. 98/1997, § 2, ЗСПЗЗ чл. 3)
    + r"се\s+добавя(?:т)?\s+(?:(?:думите|думата|текстът|текста|съюзът|съюза|предлогът|"
    r"предлога|цифрата|числото|изразът)\s+)?(?P<new>" + _Q + ")"
)
#: Fallback for collapsed nested quotes ("след думите „управление „Банково“ се …").
RE_INSERT_WORDS_LOOSE = _rx(
    r"(?P<pos>след|преди|пред)\s+"
    + _WORDS
    + r"\s+„(?P<anchor>.+?)“\s+"
    + _PUNCT
    + r"се\s+добавя(?:т)?\s+„(?P<new>.+)“"
)
#: "накрая на изречение първо се поставя запетая и се добавя „…“" (ДВ бр. 62/2016, § 142);
#: "на края на изречение първо …" (ДВ бр. 33/2016, § 10, ЗБН чл. 48, ал. 1); "В чл. 60 на края
#: се поставя запетая и се добавя „…“" (ДВ бр. 54/2002, § 6, ЗБДС)
_END = (
    r"(?:(?:накрая|(?:на|в)\s+края)\s+на\s+изречение\s+"
    r"(?P<endsent>първо|второ|трето|четвърто|пето)"
    # "накрая на изречението се поставя запетая и се добавя „…“" (ДВ бр. 123/1997, § 14)
    r"|(?:накрая|(?:в|на)\s+края)(?:\s+на\s+(?:изречението|текста))?)"
)
#: "… като в него накрая се добавят думите „на осиновяващия с детето“" (ДВ бр. 106/2023,
#: § 15): "думите" may stand before the words added; "В наименованието на глава пета накрая се
#: добавя: „и ангажименти …“" (ДВ бр. 72/2024, § 7, ЗСч): a colon may stand before them
#: "В чл. 30, ал. 2 накрая се добавя числото „112“." (ДВ бр. 80/2011, ЗЗБ): a number too
_APPEND = (
    r"се\s+добавя(?:т)?\s*:?\s+(?:(?:думите|думата|числото|числата|текстът|текста|съюзът|"
    r"съюза|предлогът|изразът)\s+)?"
    r"(?P<new>"
)
RE_APPEND_WORDS = _rx(_END + r"\s+" + _PUNCT + _APPEND + _Q + ")")
#: "В чл. 127, ал. 5 се добавя „както и нейните временни или извънредни управители“." (ДВ бр.
#: 62/2015, § 6, ЗКИ): words added with no place named go at the end of the unit
RE_APPEND_BARE = _rx(
    r"(?<=^|\s)се\s+добавя(?:т)?\s+(?:(?:думите|думата|текстът|текста)\s+)?"
    r"(?P<new>" + _Q + r")\s*[.;]?\s*$"
)
#: "В т. 2 в началото се добавят думите „справедливата цена …“ и се поставя запетая;" (ДВ
#: бр. 61/2002, § 60, т. 2, ЗППЦК чл. 122, ал. 5): "думите", and a comma after them
RE_PREPEND_WORDS = _rx(
    r"в\s+началото(?:\s+на\s+(?:изречението|текста))?\s+се\s+добавя(?:т)?\s+"
    r"(?:(?:думите|думата|текстът|текста|предлогът|предлога|съюзът|съюза)\s+)?(?P<new>"
    + _Q
    + r")(?P<comma>\s+и\s+се\s+поставя\s+запетая)?"
)
#: "след думите „изцяло с лично имущество“ се поставя точка и текстът докрая се заличава"
#: (ДВ бр. 100/2010, § 2): the unit's text ends after the words, with that mark if one is
#: put ("В т. 1 след думите „Гражданска отговорност“ текстът до края се заличава;", ДВ бр.
#: 43/2002, § 71: the unit's own final mark stays; "В т. 10 след думите „Регламент (ЕС) №
#: 345/2013“ текстът се заличава.", ДВ бр. 95/2017, § 7, ЗКФН чл. 12, ал. 1, without "до края").
#: Also (precision round 11): "се поставя точка, а текстът до края се заличава", "думите
#: (изразът) до края на изречението се заличават", "запетаята се заменя с точка и текстът
#: докрая се заличава", "запетаята се заличава и текстът до края …", "запетаята и текстът
#: докрая се заличават", and "запетаята след думата „X“ се заменя с точка и текстът до края
#: се заличава" (ДВ бр. 59/2007 on ЗКВНВП, бр. 75/2006 on ЗЧРБ, бр. 36/2008 on ЗПСК, …).
_MARK = r"точка\s+и\s+запетая|точка|запетая|двоеточие"
_TRUNC_TAIL = (
    # "… се слага точка и текстът до края се заличава" (ДВ бр. 52/2021, § 20 on ППЗТМТМ)
    r"(?:(?:се\s+(?:поставя|слага)\s+(?P<p>" + _MARK + r")"
    r"|(?:точката|запетаята)\s+се\s+заменя\s+(?:с|със)\s+(?P<p2>" + _MARK + r")"
    r"|(?:точката|запетаята)\s+се\s+заличава)\s*,?\s+(?:и|а)\s+|запетаята\s+и\s+)?"
    r"(?:текстът|текста|думите|изразът)\s+(?:(?:докрая|до\s+края)(?P<sent>\s+на\s+изречението)?\s+)?"
    r"(?:с[еа]\s+заличава(?:т)?|се\s+заличават)"
)
RE_TRUNCATE = _rx(
    r"(?:(?<!запетаята\s)след\s+(?:думите|думата|цифрата|числото)\s+(?P<anchor>"
    + _Q
    + r")\s+"
    + _TRUNC_TAIL
    + r"|запетаята\s+след\s+(?:думите|думата)\s+(?P<anchor2>"
    + _Q
    + r")\s+се\s+заменя\s+"
    r"(?:с|със)\s+(?P<p3>" + _MARK + r")\s*,?\s+(?:и|а)\s+(?:текстът|думите|изразът)\s+"
    r"(?:(?:докрая|до\s+края)(?P<sent2>\s+на\s+изречението)?\s+)?се\s+заличава(?:т)?)"
)
_TRUNCATE_MARK = {"точка": ".", "точка и запетая": ";", "запетая": ",", "двоеточие": ":"}
_MARK_OF = {"точката": ".", "точката и запетаята": ";", "запетаята": ",", "двоеточието": ":"}
#: "В т. 4 накрая точката и запетаята се заменя с точка" (ДВ бр. 106/2023, § 14): the
#: unit's final mark
RE_FINAL_MARK = _rx(
    r"накрая\s+(?P<old>точката\s+и\s+запетаята|точката|запетаята|двоеточието)\s+се\s+"
    r"заменя(?:т)?\s+(?:с|със)\s+(?P<new>точка\s+и\s+запетая|точка|запетая|двоеточие)\b"
    r"(?:\s+и\s+се\s+добавя\s+съюзът\s+„(?P<conj>и|или|както\s+и)“)?"
)
#: "В ал. 1 изречение второ се заличава" (a whole sentence, no quoted words).
RE_DELETE_SENTENCE = _rx(
    r"(?:изречение\s+(?P<w>първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно)"
    # "В ал. 2 последното изречение се заличава." (ДВ бр. 98/1997, § 12, ЗСПЗЗ чл. 12)
    r"|(?P<w>последно)то\s+изречение)\s+се\s+заличава\b"
)
#: "В чл. 167, ал. 3 изречения второ и трето се заличават." (ДВ бр. 49/2018, § 4)
RE_DELETE_SENTENCES = _rx(
    # "изречения второ, трето и четвърто се заличават" (ДВ бр. 85/2023, § 87, КЗ)
    r"изречения\s+(?P<a>(?:(?:първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето),\s+)*"
    r"(?:първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето))\s+и\s+"
    r"(?P<b>второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно)\s+се\s+заличават\b"
)
#: "Наименованието на глава трета се изменя така:", "Заглавието на чл. 5 се изменя така:".
_HEADING_OF_RE = regex.compile(
    r"(?:наименованието|заглавието)(?:\s+(?:на|към)\s+(?P<of>.*?))?[\s,]*$", regex.IGNORECASE
)
#: "В заглавието на чл. 77а и в ал. 1 …": an article's heading and one of its own units
_HEADING_AND_UNIT_RE = regex.compile(
    r"(?:в|във)\s+(?:заглавието|наименованието)\s+(?:на|към)\s+(?:чл\.|член)\s*\d+\S*"
    r"\s+и\s+(?:в|във)\s+(?:ал\.|алинея|т\.|точка)\s*\d",
    regex.IGNORECASE,
)
RE_REPLACE = _rx(r"се\s+изменя(?:т)?(?:\s+и\s+допълва(?:т)?)?\s+така\s*:")
RE_INSERT = _rx(
    # "В § 16 … се добавя изречение второ:" (ДВ бр. 45/1995, § 27, ЗСПЗЗ): a sentence added
    # is a sentence created
    r"(?:се\s+)?(?:създава(?:т)?|добавя(?:т)?(?=\s+(?:ново\s+|нови\s+)?изречени[ея]\b))"
    r"(?:\s+се)?\s+(?:(?:нов|нова|ново|нови)\s+)?(?P<what>.*?)(?::|$|\.\s*$)"
)
RE_RENUMBER = _rx(
    # "Досегашна ал. 3а става ал. 3б." (ДВ бр. 115/2025, § 34)
    # "Досегашните ал. 4, 5 и 6 се отменят, а досегашната ал. 7 става чл. 19а, ал. 3." (ДВ
    # бр. 33/2000, § 17, т. 5, ЗТТИ чл. 19): the units repealed are no part of the renumbering
    r"досегашн(?:ата|ият|ото|ите|ия|а)\s+(?P<from>(?:(?!\s+се\s+отменя).)+?)\s+(?:става|стават)\s+"
    r"(?:съответно\s+)?"
    r"(?:нова\s+|нов\s+|нови\s+)?"  # "Досегашната ал. 2 става нова ал. 3." (бр. 107/2020)
)
RE_REPEAL = _rx(r"(?P<subject>.*?)\s*се\s+отменя(?:т)?\b")
#: "В останалите текстове на закона думите …" (ДВ бр. 93/2009) acts everywhere too: the
#: units the same act amends by name no longer hold the old words.
RE_EVERYWHERE = _rx(
    r"^(?:навсякъде\b|в\s+останалите\s+(?:текстове|разпоредби)\s+(?:на|от)\s+"
    r"(?:закона|кодекса|правилника)\b)"
)
_MONTHS = {
    "януари": 1, "февруари": 2, "март": 3, "април": 4, "май": 5, "юни": 6, "юли": 7,
    "август": 8, "септември": 9, "октомври": 10, "ноември": 11, "декември": 12,
}  # fmt: skip
_MONTH_PREFIX = {"едно": 1, "дву": 2, "три": 3, "четири": 4, "пет": 5, "шест": 6, "девет": 9,
                 "дванадесет": 12}  # fmt: skip
RE_IN_FORCE = _rx(
    r"влиза(?:т)?\s+в\s+сила\s+"
    r"(?:"
    # "от 1март 2019г." (ДВ бр. 17/2019, ПМС № 30, § 4): the space may be missing
    # "влиза в сила на 1 март 2023 г." (ДВ бр. 11/2023, § 23)
    r"(?:от|на)\s+(?P<d>\d{1,2})\s*(?P<mon>"
    + "|".join(_MONTHS)
    + r")\s+(?:от\s+)?(?P<y>\d{4})\s*г\s?\."
    # "от 1 януари от 2005 г." (ДВ бр. 88/2004, § 7)
    # "от 1.ХII.2008 г." (ДВ бр. 105/2008, § 2, ППЗДДС): the month a Roman numeral, its letters
    # Latin, Cyrillic („Х“, „І“) or both
    r"|от\s+(?P<dd>\d{1,2})\.\s?"
    r"(?P<mm>\d{1,2}|[IІ]{1,3}|[IІ]?V|V[IІ]{1,3}|[IІ]?[XХ]|[XХ][IІ]{1,2})"
    r"\.\s?(?P<yy>\d{4})"
    r"|от\s+(?:деня|датата)\s+на\s+обнародването"
    # "Законът влиза в сила от обнародването му в „Държавен вестник““ (ДВ бр. 105/1991, § 2; бр.
    # 102/2018, § 7), "в деня на обнародването му" (бр. 51/2016, § 62)
    r"|(?:от|в\s+деня\s+на)\s+обнародването"
    # "от 1-во число на месеца, следващ месеца на обнародването му" (ДВ бр. 9/2024, § 68), "…,
    # следващ датата на обнародването му" (бр. 74/2016, § 19)
    r"|(?P<next>от\s+(?:1(?:-?во)?|първо)\s+число\s+на\s+месеца,?\s+следващ\s+(?:месеца|датата)\s+на"
    r"\s+обнародването)"
    # "…, които влизат в сила от деня на обнародване на закона в „Държавен вестник“" (ДВ бр.
    # 28/2004, § 12; бр. 37/2004, § 34), "… на правилника" (ДВ бр. 84/2011, § 15), "от датата
    # на обнародване на този правилник" (бр. 6/2010, § 57, ППЗДДС); not another act's („… на
    # правилника за …“, „… на наредбата по чл. 5“)
    r"|от\s+(?:деня|датата)\s+на\s+обнародване\s+на\s+"
    r"(?:този\s+|това\s+|тази\s+|настоящ\w+\s+)?"
    r"(?:закона?|кодекса?|постановление(?:то)?|правилника?|наредба(?:та)?)(?!\w)"
    r"(?!\s+(?:за|по)\b)"
    # "от датата, определена в Решение на Съвета на Европейския съюз за приемането на еврото
    # от Република България" (ЗВЕРБ, ДВ бр. 70/2024, § 60); "от датата на въвеждане на
    # еврото в Република България": the euro day, see EURO_DAY
    r"|(?P<euro>от\s+датата,?\s+(?:определена\s+в\s+Решение\b[^.;]{0,120}?приемането\s+на"
    r"\s+еврото|на\s+въвеждане\s+на\s+еврото))"
    # "от деня на влизане в сила на Договора за присъединяване на Република България към
    # Европейския съюз" (ППЗДДС, ДВ бр. 76/2006, § 12): 1.01.2007, see ACCESSION_DAY
    r"|(?P<eu>от\s+(?:деня|датата)\s+на\s+влизане(?:то)?\s+в\s+сила\s+на\s+Договора\s+за"
    r"\s+присъединяване\s+на\s+Република\s+България\s+към\s+Европейския\s+съюз"
    # "от датата на присъединяването на Република България към Европейския съюз" (ДВ бр. 105/2005,
    # § 34; бр. 37/2006, § 101), "от датата на приемането на Република България в …" (бр. 35/2009)
    r"|от\s+(?:деня|датата)\s+на\s+(?:присъединяване(?:то)?|приемане(?:то)?)\s+на\s+Република\s+"
    r"България\s+(?:към|в)\s+Европейския\s+съюз)"
    # "6 месеца от обнародването" (ДВ бр. 31/2005, § 11), "в срок три месеца от
    # обнародването" (ДВ бр. 36/2004, § 63): as "… след обнародването"
    # "три месеца след деня на обнародването му" (ДВ бр. 55/2007, § 53), "два месеца след датата
    # на обнародването му" (бр. 101/2020, § 35)
    r"|(?:в\s+срок\s+(?:от\s+)?)?"
    # "една година след обнародването" (ДВ бр. 46/2007, ЗЕУ § 7)
    r"(?P<n>\d+|една|един|два|две|три|четири|пет|шест|седем|осем|девет|десет|дванадесет)\s+"
    r"(?P<unit>дни|ден|месеца|месец|години|година)\s+(?:след|от)\s+"
    r"(?:(?:деня|датата)\s+на\s+)?обнародването"
    # "Законът влиза в сила в 14-дневен срок след обнародването му" (ДВ бр. 51/2020, § 13;
    # бр. 32/2026, § 10): read before as no clause at all, so in force three days after ДВ
    r"|в\s+(?P<dn>\d+-|три|седем|десет)\s*дневен\s+срок\s+(?:от|след)\s+(?:деня\s+на\s+)?обнародването"
    # "в едномесечен срок от обнародването", "в 12-месечен срок …" (ЗК, ДВ бр. 96/2017)
    r"|в\s+(?P<mn>\d+-|едно|дву|три|четири|пет|шест|девет|дванадесет)месечен\s+срок\s+"
    # "в 14-месечен срок след обнародването му" (ДВ бр. 94/2020, § 11)
    r"(?:от|след)\s+(?:деня\s+на\s+)?обнародването"
    # "в едногодишен срок от обнародването на закона" (ДВ бр. 102/2018, § 7)
    r"|в\s+(?P<yn>\d+-|едно|дву|три|пет)годишен\s+срок\s+(?:от|след)\s+(?:деня\s+на\s+)?обнародването"
    # "§ 22, който влиза в сила една година след влизането в сила на този закон" (ДВ бр.
    # 31/2007, § 37; бр. 66/2002, § 46; бр. 32/2026, § 10): a term from the law's own day
    # also "в срок две години след …" (бр. 107/2005, § 8), "в едногодишен срок от …" (бр. 18/2004,
    # § 81),
    # "в 4-месечен срок …" (бр. 41/2024, § 26), "6 месеца след влизането му в сила" (бр. 98/2008,
    # § 20)
    r"|(?:(?:в\s+срок\s+(?:от\s+)?)?"
    r"(?P<rn>\d+|една|един|два|две|три|четири|пет|шест|девет|десет|дванадесет)\s+"
    r"(?P<ru>месеца|месец|години|година)"
    r"|в\s+(?P<rm>\d+-|едно|дву|три|четири|пет|шест|девет|дванадесет)месечен\s+срок"
    r"|в\s+(?P<ry>\d+-|едно|дву|три|пет)годишен\s+срок)\s+(?:след|от)\s+(?:датата\s+на\s+)?"
    r"(?:влизане(?:то)?\s+в\s+сила\s+на\s+(?:този\s+)?закона?(?!\s+(?:за|по)\b)"
    r"|влизането\s+му\s+в\s+сила\b)"
    r")"
)
_ROMAN_MONTH = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6, "VII": 7, "VIII": 8,
                "IX": 9, "X": 10, "XI": 11, "XII": 12}  # fmt: skip
#: "Правилникът се издава на основание § 12 от преходните и заключителните разпоредби на Закона
#: за изпълнение на наказанията … и влиза в сила от 1 февруари 2010 г." (ППЗИНЗС, ДВ бр. 9/2010,
#: § 6; so ДВ бр. 42/2016, § 4): the act itself, not the § it is issued under
_ISSUED_UNDER_RE = regex.compile(
    r"^\W*(?:§\s*\d+\.\s*)?(?:Настоящ\w+\s+|Този\s+|Това\s+|Тази\s+)?"
    r"(?:Закон|Кодекс|Правилник|Постановление|Наредба)(?:ът|а|то|та)?\s+се\s+(?:издава|приема)\s+"
    r"(?:на\s+основание|съгласно|в\s+изпълнение)\b[^.;]*\bи\s*$",
    regex.IGNORECASE,
)
#: The day the euro was introduced in Bulgaria: "1 януари 2026 г. – датата, определена в
#: Решение (ЕС) 2025/1407 на Съвета от 8 юли 2025 година относно приемането на еврото от
#: България" (ПМС № 371 от 30.12.2025, § 12, ДВ бр. 1/2026, idMat 240409).
EURO_DAY = "2026-01-01"
#: The day the Treaty of Accession of Bulgaria to the European Union entered into force.
ACCESSION_DAY = "2007-01-01"
_NUM_WORDS = {"един": 1, "една": 1, "два": 2, "две": 2, "три": 3, "четири": 4, "пет": 5, "шест": 6,
              "седем": 7, "осем": 8, "девет": 9, "десет": 10, "дванадесет": 12}  # fmt: skip

#: brackets of a title, not the start of its history note: „Закона за изпълнение на Регламент
#: (ЕС) 2019/125 на Европейския парламент …“ (ДВ бр. 41/2024, § 29; the same in bulk.scan)
_IN_NAME = r"(?:[^()]|\((?:(?:ЕО|ЕС|ЕИО|ЕОВС|ОВППС|Евратом|EC|EU)(?:\s*,\s*|(?=\))))+\))"
_CTX_ACT_RE = regex.compile(
    # "В Указ № 904 от 1963 г. за борба с дребното хулиганство (обн., …)" (ЗМВР, ПЗР § 71)
    r"^(?:Във|В)\s+(?P<act>(?:Закона|Кодекса|Конституцията|Правилника|Наредбата|Наредба|"
    r"Указа|Указ\s+№|"
    # "Наказателно-процесуалня кодекс" (sic, ДВ бр. 20/2021, § 345)
    r"[А-Я][а-я-]+(?:ия|ния|ския|ня)\s+[^()]*?)"
    + _IN_NAME
    + r"*?)\s*(?P<note>\()(?:обн|обнародван|ДВ)"
)
_ZONE_RX = re.compile(ZONE_PHRASE, re.IGNORECASE)
_ZONE_OF_ACT_RE = regex.compile(
    # "В § 25 от преходните и заключителните разпоредби на Закона за изменение … (ДВ, …)"
    # "В § 1, т. 10, буква „в“ от допълнителната разпоредба на Правилника …" (ДВ бр. 41/2010, § 41)
    r"^(?:Във|В)\s+(?:§\s*\d+[а-я]?(?:,\s*(?:(?:ал|т)\.\s*\d+[а-я]?|буква\s+„[а-я]“))*\s+от\s+)?"
    + ZONE_PHRASE
    + r"\s+(?:на|към)\s+(?P<act>(?:Закона|Кодекса|Правилника|"
    # "В § 47, ал. 1 от преходните и заключителните разпоредби към Постановление № 188 на
    # Министерския съвет от 2011 г. за изменение и допълнение на Правилника … (ДВ, …)" (ДВ
    # бр. 74/2017, § 98 on ППЗОВСРБ): the decree's own provisions (engine round 6)
    r"Наредбата|Постановление)" + _IN_NAME + r"*?)\s*(?P<note>\()(?:обн|ДВ)",
    regex.IGNORECASE,
)
#: "Параграф 46 от преходните и заключителните разпоредби на Закона за изменение и допълнение
#: на Закона за акцизите и данъчните складове (обн., ДВ, бр. 94 от 2010 г.; …) се отменя." (ДВ
#: бр. 105/2014, § 34): a § of that act's own provisions, named first (engine round 6)
_SEC_OF_ACT_ZONE_RE = regex.compile(
    r"^(?:Параграф|§)\s*\d+[а-я]?(?:,\s*(?:ал\.|алинея|т\.|точка)\s*\d+[а-я]?)*\s+от\s+"
    + ZONE_PHRASE
    + r"\s+(?:на|към)\s+(?P<act>(?:Закона|Кодекса|Правилника|Наредбата|Постановление)"
    + _IN_NAME
    + r"*?)\s*(?P<note>\()(?:обн|ДВ)",
    regex.IGNORECASE,
)
#: "В преходните и заключителните разпоредби на Постановление № 288 на Министерския съвет от
#: 2016 г. се правят следните изменения …" (ДВ бр. 17/2017, ПМС № 34/2017 on ППЗСП): the
#: zone of an amending decree, named with no note; its §§ are the decree's, not the act's
_ZONE_OF_DECREE_RE = regex.compile(
    r"^(?:Във|В)\s+(?:§\s*\d+[а-я]?(?:,\s*(?:ал|т)\.\s*\d+[а-я]?)*\s+от\s+)?"
    + ZONE_PHRASE
    + r"\s+(?:на|към)\s+(?P<act>Постановление\s+№\s*\d+(?:\s+на\s+Министерския\s+съвет)?"
    r"\s+от\s+\d{4}\s*г\.)",
    regex.IGNORECASE,
)
#: a правилник за прилагане by its abbreviation („от ППЗОЗЗ“), never followed by its note
_PPZ_ABBR_RE = regex.compile(r"^от\s+(?P<ab>ПП[А-Я]{2,}[а-я]?[А-Я]*)(?![\w-])(?!\s*\()")
_SENT_MENTION_RE = regex.compile(
    r"изречени[ея]\s+(?P<w>първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно)"
    # "в изречение първо и второ думите „6 месеца“ се заменят с „18 месеца“" (ДВ бр.
    # 115/2026, § 17, т. 5, б. „з“, ЗЗО чл. 45, ал. 29д): the words in both sentences
    r"(?:\s+и\s+(?P<w2>второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно))?",
    regex.IGNORECASE,
)
_KW_START = regex.compile(
    r"(?<![\w.])(?:чл\.|член|ал\.|алинея|алинеи|т\.|точка|точки|б\.|буква|букви|подб\.|подбуква"
    r"|подбукви|§|параграф)",
    regex.IGNORECASE,
)


# --------------------------------------------------------------------------- helpers


def _unquote(q: str) -> str:
    if not (q.startswith("„") and q.endswith("“")):
        return q
    inner = q[1:-1].strip()
    # „букви „б“ и „е“ with the outer quote dropped (ДВ бр. 101/2016, § 24): the last “
    # closes the outer quote, so the inner one lost its own; give it back
    if inner.count("„") > inner.count("“") and inner[-1:] != "“":
        inner += "“"
    return inner


#: "… се заменят с „Централен депозитар“ – АД, по поддържане и водене на …“" (ДВ бр. 83/2019,
#: § 60, ЗППЦК): new words that open with a company's name have one opening mark for two
#: closing ones, and ended after the name
_COMPANY_OPENS_RE = regex.compile(
    r"(?P<h>\bсе\s+(?:заменя(?:т)?\s+(?:с|със)|добавя(?:т)?|създава(?:т)?\s+(?:ново\s+)?изречени"
    r"\w+(?:\s+\w+)?\s*:)\s+)(?=„[^„“]+“\s*[–-]\s*Е?(?:АД|ООД)\b[^„“]*“)"
)
#: "досегашната ал. 23 става ал. 28 и навсякъде в нея думите …" (ДВ бр. 102/2018, § 29, ЗЗО
#: чл. 45): as "в нея навсякъде"
_EVERYWHERE_IN_IT_RE = regex.compile(
    r"\bнавсякъде\s+(в\s+(?:нея|него))(?=\s+(?:думите|думата|числото|числата)\s)"
)
#: "а в двете изречения думата „март“ се заменя с „април“" (ДВ бр. 103/2020, § 18, ЗЗО чл. 45,
#: ал. 33): the change stayed in the sentence named before
_IN_BOTH_SENTENCES_RE = regex.compile(
    r"\bв\s+(?:двете|трите)\s+изречения(?=\s+(?:думите|думата|числото|числата)\s)"
)


_NEXT_CLAUSE_RE = regex.compile(
    r"\s*(?:,\s*)?(?:и|а)\s+"
    # "…“, а в т. 3 думата „получила“ се заменя …" (ДВ бр. 64/2006, § 24): a unit first
    # "…“, а в изречение второ накрая се поставя …" (бр. 63/2025, § 2)
    r"(?:в\s+(?:(?:чл\.|ал\.|т\.|б\.|буква)\s*[\dа-я]+(?:,\s*(?:ал\.|т\.)\s*\d+[а-я]?)*"
    r"|изречение\s+[а-я]+)\s+)?"
    r"(?:думите|думата|след|числото|накрая)\b"
    # "се добавя „глава първа „а“, след думите „…“ се добавя …" (ДВ бр. 61/2025, § 45)
    r"|\s*,\s*след\s+(?:думите|думата)\b"
    # "… с „дирекции/те „Социално подпомагане“, думите „общинската служба …“ се заменят …"
    # (ДВ бр. 120/2002, § 39, ЗЗДет)
    r"|\s*,\s*(?:думите|думата)\s+„"
    # "думите „…, букви „б“ и „г“ се заменят с …" (ДВ бр. 9/2017, § 12)
    r"|\s+се\s+(?:заменя(?:т)?|заличава(?:т)?)\b"
    # "думите „… „Стратегически инфраструктурни проекти“ и изречение второ се заличават"
    # (ДВ бр. 10/2015, § 1)
    r"|\s+и\s+изречение\s+[а-я]+\s+се\s+заличават\b"
    # "се добавя „наричана „Директива 1999/62/ЕО“ и се създава изречение второ: …" (ДВ бр.
    # 80/2018, § 2, т. 5)
    r"|\s+и\s+се\s+създава(?:т)?\s+(?:ново\s+|нови\s+)?изречени[ея]\b"
    # "думите „дирекция „Специална куриерска служба“ и запетаята след тях се заличават" (ДВ
    # бр. 81/2016, § 10, ЗМВР чл. 37)
    r"|\s+и\s+запетаята\s+(?:след|пред)\s+(?:тях|него|нея)\b"
    # "след думите „дирекция „Международно оперативно сътрудничество“ запетаята и думите
    # „…“ се заличават" (ДВ бр. 60/2020, § 14)
    r"|\s+запетаята\s+и\s+(?:думите|думата)\b"
    # "след думите „Главна дирекция „Борба с организираната престъпност“ запетаята се заменя
    # със съюза „и“" (ДВ бр. 105/2011, § 9, ЗКИ чл. 62)
    r"|\s+запетаята\s+се\s+заменя\b"
    # "след думите „председателя на Държавна агенция „Национална сигурност“ съюзът „или“ се
    # заменя със запетая" (ДВ бр. 16/2021, §§ 2-61; бр. 87/2025, ЗУТ)
    r"|\s+(?:съюзът|съюза)\s+„"
    # "се добавя „… „Технически операции“ и запетаята и думите „…“ се заличават"
    # (ДВ бр. 16/2021, § 39)
    r"|\s+и\s+запетаята\s+и\s+думите\s+„"
)
#: "… се добавя „или на Агенция „Митници“." (ДВ бр. 93/2011, § 4): the end of the text
_END_CLOSE_RE = regex.compile(r"[.;]?\s*$")
#: "след думите „Агенция „Митници“ се добавя …" (ДВ бр. 51/2026, § 17), "след думите
#: „Национално звено „Европол“ се поставя запетая и се добавя …" (бр. 85/2020, § 2): the
#: anchor's quote
_ANCHOR_CLOSE_RE = regex.compile(
    r"\s+(?:се\s+поставя\s+(?:запетая|точка\s+и\s+запетая|точка|тире|двоеточие)\s+и\s+)?"
    # "след думите „фонд „Резервен“ се поставя точка и текстът докрая се заличава" (ДВ бр.
    # 27/2014, § 26, ЗКИ чл. 41, ал. 1)
    r"(?:се\s+добавя(?:т)?|текстът\s+(?:(?:докрая|до\s+края)\s+)?се\s+заличава)\b"
)


def _close_nested(text: str) -> str:
    """ДВ drops the outer closing quote after a nested one: „чл. 229, т. 2, буква „д“ и
    думите … (бр. 86/2018, § 109). Where a nested quote closes right before the next
    clause of the instruction, close the outer one too."""
    out: list[str] = []
    depth = 0
    opened = 0  # where the outer quote opened
    for i, ch in enumerate(text):
        out.append(ch)
        if ch == "„":
            if depth == 0:
                opened = i
            depth += 1
        elif ch == "“" and depth > 0:
            depth -= 1
            # not a letter designator ("след думите „букви „б“ се …"): the engine reads those
            letter = regex.search(r"„[а-я]{1,2}$", text[:i]) is not None
            words = regex.search(r"(?:думите|думата)\s*$", text[:opened]) is not None
            if (
                depth == 1
                and (
                    _NEXT_CLAUSE_RE.match(text, i + 1)
                    or (words and not letter and _ANCHOR_CLOSE_RE.match(text, i + 1))
                    or (
                        not words
                        and _END_CLOSE_RE.match(text, i + 1)
                        # the quote holds words, not another instruction ("„и „Процедури …“ и
                        # навсякъде след думите „институция“ се поставя …")
                        and not regex.search(
                            r"\b(?:думите|думата|се\s+(?:добавя|заменя|заличава|поставя))\b",
                            text[opened:i],
                        )
                    )
                )
            ):
                out.append("“")
                depth = 0
    return "".join(out)


def _close_last(text: str) -> str:
    """ "накрая се добавя „и на Директива 2013/55/ЕС … („Регламент за ИСВП“) (ОВ, L 354/132 …)."
    (ДВ бр. 27/2016, § 43, ЗППК ДР § 5): the words added are never closed, though a name in them
    is; they end before the instruction's final mark."""
    if text.count("„") != text.count("“") + 1:
        return text
    stack: list[int] = []
    for i, ch in enumerate(text):
        if ch == "„":
            stack.append(i)
        elif ch == "“" and stack:
            stack.pop()
    if (
        len(stack) != 1
        or regex.search(r"\bдобавят?\s+(?:(?:думите|думата|текстът)\s+)?$", text[: stack[0]])
        is None
        or regex.search(r"“[^“]*[\w)][^“]*$", text) is None
        or regex.search(
            r"\bсе\s+(?:добавя|заменя|заличава|поставя|създава|отменя)", text[stack[0] :]
        )
    ):
        return text
    return regex.sub(r"\s*([.;])\s*$", r"“\1", text)


def _top_quotes(text: str) -> list[str]:
    """The top-level „…“ groups of a list ("„A“, „B“ и „C“")."""
    out: list[str] = []
    depth, start = 0, 0
    for i, ch in enumerate(text):
        if ch == "„":
            if depth == 0:
                start = i
            depth += 1
        elif ch == "“" and depth > 0:
            depth -= 1
            if depth == 0:
                out.append(text[start : i + 1])
    return out


def _skip_parens(text: str, start: int) -> int:
    """Index just past the parenthesized group that opens at ``text[start] == '('``."""
    depth = 0
    for i in range(start, len(text)):
        if text[i] == "(":
            depth += 1
        elif text[i] == ")":
            depth -= 1
            if depth == 0:
                return i + 1
    return len(text)


#: Quoted letter designators ("буква „а“", "букви „а“ и „б“") are citations, not wording.
_LETTER_DESIG_RE = regex.compile(
    r"(?:буква|букви|б\.|подбуква|подбукви|подб\.)\s*„(?:[а-я]|([а-я])\1)“"
    r"(?:\s*(?:,|и|или|–|-)\s*„(?:[а-я]|([а-я])\2)“)*",
    regex.IGNORECASE,
)


def mask_quotes(text: str) -> str:
    """Blank out „quoted“ spans (keeping offsets), so citations inside new or old
    wording ("думите „т. 1 – 3“ се заменят …") are not mistaken for targets.
    Quoted letter designators ("буква „а“") stay visible."""
    keep = [m.span() for m in _LETTER_DESIG_RE.finditer(text)]
    out: list[str] = []
    depth = 0
    for i, ch in enumerate(text):
        if any(a <= i < b for a, b in keep):
            out.append(ch)
            continue
        if ch == "„":
            depth += 1
        masked = depth > 0
        if ch == "“" and depth > 0:
            depth -= 1
        out.append(" " if masked else ch)
    return "".join(out)


#: Stacked suffixes ("чл. 143я1", printed as 143я¹) have no slot in Segment yet.
_STACKED_RE = regex.compile(r"(?:чл\.|ал\.|т\.|§)\s*\d+[а-я]\d")


def _citations(text: str) -> list[Target]:
    """All citation targets in ``text`` outside quotes, in order."""
    text = mask_quotes(text)
    out: list[Target] = []
    pos = 0
    while (m := _KW_START.search(text, pos)) is not None:
        cm = parse_citation(text, m.start())
        if cm is None:
            pos = m.end()
            continue
        tgts, pos = list(cm.targets), cm.end
        # "ал. 2 на чл. 106 се изменя така" (ДВ бр. 114/2003, § 57, ЗЛЗ): the алинея of that
        # article, named after it
        if (
            tgts
            and all(t.start and seg_rank(t.start[0]) > 0 for t in tgts)
            and (mo := regex.match(r"\s+на\s+(?=чл\.|§)", text[pos:])) is not None
            and (up := parse_citation(text, pos + mo.end())) is not None
            and len(up.targets) == 1
            and not up.targets[0].is_range
            and all(seg_rank(up.targets[0].start[-1]) < seg_rank(t.start[0]) for t in tgts)
        ):
            art = up.targets[0].start
            tgts = [
                Target(_merge(art, t.start), _merge(art, t.end) if t.end else None) for t in tgts
            ]
            pos = up.end
        out.extend(tgts)
    return out


def _heading_path(text: str) -> Path:
    """ "раздел V от глава пета" (ДВ бр. 17/2019) / "раздел IV на глава трета „а“" →
    глава 5, раздел 5: a heading named with the heading that holds it."""
    h = parse_heading(text)
    if h is None:
        return ()
    seg, tail = h
    if (
        (mo := regex.match(r"^(?:от|на)\s+", tail)) is not None
        and (up := parse_heading(tail[mo.end() :])) is not None
        and (up[0].t, seg.t) == ("chapter", "section")
    ):
        return (up[0], seg)
    return (seg,)


def _merge(ctx: Path, local: Path) -> Path:
    """Attach a relative path under a context path ("В чл. 121" + "ал. 2"). Inside an
    annex the path nests fully: "В приложението … в част I" + "раздел „Б“" + "буква „ц“"
    is the буква of that раздел of that част (ДВ бр. 88/2023, § 30)."""
    if not local:
        return ctx
    r = seg_rank(local[0])
    if in_annex(ctx) and not in_annex(local):
        if local[0].t == "item" and ctx[-1].t == "letter" and not any(s.t == "item" for s in ctx):
            # "10. В приложението към чл. 3: … в) в буква „е“: … бб) в т. 1 буква „б“ се
            # отменя" (ДВ бр. 16/2018, § 4, ЗПИПИАОИ): an annex's буква that holds points
            return (*ctx, *local)
        if local[0].t == "item" and ctx[-1] == NAMED_ROW:
            # "1. В подразделението „… прилагам следните документи:“ се правят следните
            # допълнения: а) в т. 7 накрая се добавя …" (ДВ бр. 25/2019, § 28 on ППЗАДС): a
            # point of that list of the form
            return (*ctx, *local)
        return (*[s for s in ctx if seg_rank(s) < r], *local)
    if r >= 0:
        keep = [s for s in ctx if 0 <= seg_rank(s) < r]
    else:
        keep = [s for s in ctx if seg_rank(s) < r]
    return (*keep, *local)


def _apply_zone(path: Path, zone: Zone | None) -> Path:
    if zone is None:
        return path
    return tuple(s.model_copy(update={"zone": zone}) if s.t == "sec" and not s.zone else s
                 for s in path)  # fmt: skip


_ORD = {
    "първо": 1, "второ": 2, "трето": 3, "четвърто": 4, "пето": 5, "шесто": 6,
    "седмо": 7, "осмо": 8, "девето": 9, "десето": 10,
}  # fmt: skip


def _sentence_deletes_last(ops: list[AmendOp], first: int) -> None:
    """ "В ал. 8 изречение първо се заличава, а в изречение второ думите „…“ се заменят"
    (ДВ бр. 11/2020, § 8): sentences are numbered as the text stood before the
    instruction, so a deleted sentence goes after the edits of the later ones."""
    k = first
    while k < len(ops):
        d = ops[k]
        n = _ORD.get(d.sentence or "")
        if d.kind == "delete-words" and d.old is None and n is not None:
            later = [
                j for j in range(k + 1, len(ops))
                if ops[j].kind in ("replace-words", "delete-words", "insert-words")
                and (ops[j].old or ops[j].anchor) and _ORD.get(ops[j].sentence or "", 0) > n
                and ops[j].targets == d.targets
            ]  # fmt: skip
            if later:
                ops.insert(later[-1], ops.pop(k))
                continue
        k += 1


#: Lettered ranges seen while one instruction is read ("чл. 388с – 388ч"): their members
#: are the units the target act has between the ends, known only to the engine (#33).
_LETTERED: list[tuple[Path, Path]] = []


def _bare(p: Path) -> tuple[tuple[str, int, int, int], ...]:
    """A path without the zones of its §§."""
    return tuple((x.t, x.n, x.s, x.sup) for x in p)


def _expand(targets: list[Target]) -> list[Path]:
    out: list[Path] = []
    for t in targets:
        got = t.expand()
        if t.end is not None and (
            got == [t.start, t.end]
            # "В дял трети „Сделки с ценни книжа“ членове 54 - 77 се отменят" (ДВ бр.
            # 52/2007, § 7, т. 5, ЗПФИ on ЗППЦК): чл. 68а, 74а – 74в … are between them
            or (len(t.start) == 1 and t.start[0].t == "art" and len(got) > 2)
        ):
            _LETTERED.append((t.start, t.end))
        out.extend(got)
    return out


@dataclass
class _Ctx:
    act: str | None = None
    path: Path = ()
    zone: Zone | None = None
    #: The context names a unit with a stacked suffix ("чл. 143п1") we cannot encode.
    stacked: bool = False
    #: All units an enumerated context names ("В т. 4 и 9 думата …"); ``path`` is the last.
    many: tuple[Path, ...] = ()
    #: The context is an annex we cannot name ("В приложенията …"); a named one is a path.
    annex: bool = False
    #: The context is a point whose own text holds a numbered list, and the instruction
    #: below it names one of that list's points ("1. В т. 29: … б) точка 4 се изменя така",
    #: ДВ бр. 99/2022, § 5 on ЗКПО ДР § 1, т. 29): not the т. 4 beside т. 29.
    inner: bool = False
    #: "Навсякъде в закона думите:" + "1. „председателят на …“ и „…“ се заменят съответно с
    #: …" (ДВ бр. 80/2009, § 71, ЗП): the words the points below begin with
    words: str | None = None
    #: "В останалите текстове на закона:" / "Навсякъде в закона:" (ДВ бр. 8/2011, § 7, ЗВД):
    #: the points below change words throughout the act
    everywhere: bool = False
    #: The context is a zone named in the singular ("В допълнителната разпоредба се правят
    #: следните изменения: … 2. Точка 2 се изменя така:", ДВ бр. 112/2001, § 22, ЗЕЗ): a
    #: point or an алинея named below it is of the zone's one §, its § 1
    sole: bool = False
    #: A row of an annex's table named by its words (:attr:`AmendOp.row`)
    row: str | None = None


#: "ал. 1 и 2 в текста преди т. 1": a list of units before the words for their lead-ins
_LEAD_OF_LIST_RE = regex.compile(
    r"(?P<list>(?:ал\.|алинеи|т\.|точки)\s*\d+[а-я]?(?:\s*(?:,|и|-|–)\s*\d+[а-я]?)+)"
    r"\s*,?\s+в\s+текста\s+преди\s",
    regex.I,
)
_ANNEX_CTX_RE = regex.compile(r"^(?:Във|В)\s+приложени", regex.I)
#: What an annex is attached to: "към закона", "към чл. 3, ал. 1 и 3", "към глава
#: деветнадесета „а“"; it names the annex, no unit inside it.
_ANNEX_OF_ACT_RE = regex.compile(r"\s+към\s+(?:закона|кодекса|правилника|наредбата)\b", regex.I)
#: "в приложението по чл. 3, ал. 2" (ДВ бр. 82/2012, § 147 on ЗУЗСО): "по" before an
#: article is "към"
_ANNEX_OF_RE = regex.compile(r"\s+(?:към|по(?=\s+(?:чл\.|член)))\s+", regex.I)
#: "ал. 1 т. 3" without the comma: the deeper designator is no longer the citation the annex
#: is attached to ("В приложение № 20 към чл. 187, ал. 1 т. 3 се изменя така:", ДВ бр.
#: 86/2018, § 130 on ЗОП: т. 3 of the annex)
_COMMALESS_TAIL_RE = regex.compile(r"(?<=\d[а-я]?)\s+(?=(?:т|б)\.\s*[\dа-я„])")
_IN_HEADING_RE = regex.compile(r"\s*,?\s*(?:(?:във|в)\s+)?(?=(?:част|раздел)\s)", regex.I)


def _annex_of_end(text: str, pos: int) -> int | None:
    """The end of what the annex named before ``pos`` is attached to ("към чл. 3, ал. 1 и
    3"), ``pos`` itself when nothing is named, ``None`` when it cannot be read."""
    if (mo := _ANNEX_OF_ACT_RE.match(text, pos)) is not None:
        return mo.end()
    if (mo := _ANNEX_OF_RE.match(text, pos)) is None:
        return pos
    if (cm := parse_citation(text, mo.end())) is not None:
        cut = _COMMALESS_TAIL_RE.search(text, mo.end(), cm.end)
        end = cut.start() if cut is not None else cm.end
        # "в приложението към чл. 9, ал. 1, т. 2, т. 26 се отменя" (ДВ бр. 82/2012, § 143,
        # ЗОАРАКСД): a second "т." after the point the annex is attached to is the annex's
        if (
            again := regex.search(
                r"(?<=\bт\.\s*\d+[а-я]?),\s*(?:т\.|точка)\s*\d+[а-я]?"
                r"(?:\s*(?:,|и|–|-)\s*\d+[а-я]?)*$",
                text[mo.end() : end],
            )
        ) is not None:
            end = mo.end() + again.start()
        return end
    if (h := parse_heading(text[mo.end() :])) is not None:
        return len(text) - len(h[1]) if h[1] else len(text)
    return None


_ANNEX_LIST_RE = regex.compile(
    r"^[Пп]риложения\s+№\s*(?P<l>\d+[а-я]?(?:(?:\s*,\s*(?:и\s+)?|\s+и\s+)\d+[а-я]?)+)\s*$"
)


_ANNEX_RANGE_RE = regex.compile(r"^[Пп]риложения\s+№\s*(?P<a>\d+)\s*[–-]\s*(?P<b>\d+)\s*$")


def _annexes(subject: str) -> list[Path]:
    """ "Приложение № 1 към чл. 100, т. 1 и приложение № 2 към чл. 100, т. 3 и чл. 108,
    ал. 2, т. 1" (ДВ бр. 69/2008, § 6, т. 5 on ЗКПО): the annexes a subject names whole;
    ``[]`` when it names anything else."""
    out: list[Path] = []
    pos, text = 0, subject.strip()
    # "Приложения № 1 и 2 се отменят." (ДВ бр. 52/2021, § 24 on ППЗТМТМ): one "№" for a list
    # of annexes attached to nothing named; each of them
    if (pl := _ANNEX_LIST_RE.match(text)) is not None:
        nums = regex.split(r"\s*,\s*(?:и\s+)?|\s+и\s+", pl.group("l"))
        text = ", ".join(f"приложение № {n}" for n in nums)
    # "Приложения № 8 – 12 се отменят." (ДВ бр. 89/2016, § 37 on ППЗСП): a range of numbers
    elif (pr := _ANNEX_RANGE_RE.match(text)) is not None and int(pr["a"]) < int(pr["b"]):
        text = ", ".join(f"приложение № {n}" for n in range(int(pr["a"]), int(pr["b"]) + 1))
    # "Приложения № 1 към чл. 26, ал. 1, № 1а към чл. 27, ал. 3 … и № 7 към чл. 32, ал. 4 се
    # отменят." (ДВ бр. 44/2023, § 14 on ППЗСП): each "№" an annex, each attached to its own
    elif regex.match(r"^[Пп]риложения\s+№\s*\d+[а-я]?\s+към\s", text):
        text = regex.sub(r"(,\s*(?:и\s+)?|\s+и\s+)(?=№\s*\d)", r"\1приложение ", text)
        text = regex.sub(r"^[Пп]риложения(?=\s+№)", "приложение", text)
    while pos < len(text):
        if out and (sep := regex.match(r"\s*(?:,\s*(?:и\s+)?|\s+и\s+)", text[pos:])) is not None:
            pos += sep.end()
        ma = ANNEX_RE.match(text, pos)
        if ma is None:
            return []
        out.append((annex_segment(ma),))
        end = _annex_of_end(text, ma.end())
        if end is None:
            return []
        pos = end
    return out


def _read_annex(text: str, ctx: _Ctx) -> tuple[_Ctx, str] | None:
    """ "В приложението към закона в част I …" (ДВ бр. 88/2023, § 30 on ЗЗЛПСПОИН) / "В
    приложение № 4 към чл. 66, ал. 2, т. 4 и 5 …": the annex, and the част or раздел of it
    named next, as the context path; ``None`` when no single annex is named."""
    mv = _ANNEX_CTX_RE.match(text)
    if mv is None:
        return None
    ma = ANNEX_RE.match(text, mv.end() - len("приложени"))
    if ma is None:
        return None
    path: Path = (annex_segment(ma),)
    pos = _annex_of_end(text, ma.end())
    if pos is None:
        return None
    while (mi := _IN_HEADING_RE.match(text, pos)) is not None:
        h = parse_heading(text[mi.end() :])
        if h is None or h[0].t not in ("part", "section"):
            break
        path = _merge(path, (h[0],))
        pos = len(text) - len(h[1]) if h[1] else len(text)
    rest = text[pos:].strip(" ,")
    return _Ctx(ctx.act, path, None, ctx.stacked, inner=False), rest


# --------------------------------------------------------------------------- annex tables

#: The place of a row of an annex's table named by its words or by the row before it
#: (:attr:`AmendOp.row`, :attr:`AmendOp.row_after`); the engine puts the row's own segment in
NAMED_ROW = Segment(t="row", n=0)
_COL_NUM = r"(?P<{k}>\d+|[а-я]+)"
#: "колона 6", "колона първа"
_COLUMN = r"колона\s+" + _COL_NUM.format(k="c")
_ROW_NAME = r"(?:ред|графа)\s+(?P<q>„(?:[^„“]++|(?&qq))*+“)"
_ROW_NUM = r"(?:ред|т\.|точка)\s*(?P<r>\d+)(?P<rs>[а-я])?(?![\d])"
#: what names a cell, a row or a column of an annex's table, at the start of an
#: instruction's words (after "В приложението към …" or under a point that named the row)
_TABLE_RE = _rx(
    r"^\s*,?\s*(?:(?:във|в|на)\s+)?(?:текста\s+на\s+)?(?:"
    # "наименованието на колона 6"
    r"(?P<name>наименованието\s+на\s+)"
    + _COLUMN
    # "колона 6 на ред „…“" / "колона 6 на графа „…“" / "колона 6 на т. 1"
    + r"|"
    + _COLUMN
    + r"\s+на\s+(?:"
    + _ROW_NAME
    + r"|"
    + _ROW_NUM
    + r")"
    # "ред „…“ в колона 6" (a row named alone, „Ред „Дата: …“ се изменя така“, ДВ бр.
    # 58/2018 on ППЗДДС, is a line of a form, no table's)
    + r"|"
    + _ROW_NAME
    + r"\s*,?\s+(?:(?:във|в)\s+)?"
    + _COLUMN.replace("<c>", "<c2>")
    # "ред 28, колона първа" / "т. 7, колона 6"
    + r"|"
    + _ROW_NUM
    + r"\s*,\s*"
    + _COLUMN.replace("<c>", "<c3>")
    # "колона 6" under a point that named the row
    + r"|"
    + _COLUMN.replace("<c>", "<c4>")
    # "в секция „Прилагам следните документи:“", "В подразделението „…“" (ДВ бр. 80/2017,
    # §§ 3 – 12 and бр. 25/2019, §§ 32 – 46 on ППЗАДС): a list of a form, named by the line
    # that leads it (murtvi.parse.structure._form_lists)
    + r"|(?:секция(?:та)?|подразделение(?:то)?)\s+(?P<q2>„(?:[^„“]++|(?&qq))*+“)"
    + r")(?![а-я\d])\s*,?"
)


def _column_number(word: str | None) -> int | None:
    if word is None:
        return None
    if word.isdigit():
        return int(word)
    got = parse_ordinal_prefix([word])
    return got[0] if got is not None else None


def _read_table(rest: str, ctx: _Ctx) -> tuple[_Ctx, str] | None:
    """A cell, a row or a column of an annex's table named first in ``rest`` (ДВ бр.
    31/2018, § 21 on ЗУЗСО: „В колона 6 на ред „Урбанизирани територии“ …“, „В т. 7, колона
    6 …“, „В наименованието на колона 6 …“, „В текста на ред „Група …“ в колона 6:“; бр.
    41/2007: „на ред 28, колона първа“; бр. 82/2012: „в колона 6 на графа „ГРУПА …““): the
    context path down to it, and what follows. ``None`` outside an annex or when nothing
    of a table is named."""
    if not in_annex(ctx.path):
        return None
    m = _TABLE_RE.match(rest)
    if m is None:
        return None
    annex = ctx.path[:1]
    # rows are named within the part of the annex the context names („в приложение № 2,
    # част IV, т. 4, колона първа“, ДВ бр. 61/2014 on ЗПК)
    base = ctx.path if ctx.path[-1].t in ("annex", "part", "section") else annex
    col = _column_number(m["c"] or m["c2"] or m["c3"] or m["c4"])
    if (m["c"] or m["c2"] or m["c3"] or m["c4"]) and col is None:
        return None
    row: Path | None = None
    name: str | None = None
    if m["q"] or m["q2"]:
        name = _unquote(m["q"] or m["q2"])
        row = (*annex, NAMED_ROW)
    elif m["r"]:
        row = (*base, Segment(t="item", n=int(m["r"]), s=letter_index(m["rs"]) if m["rs"] else 0))
    elif m["name"]:
        row = annex  # the column's own unit holds its name
    elif m["c4"]:
        if len(ctx.path) < 2 or ctx.path[-1].t == "col":
            return None
        row, name = ctx.path, ctx.row
    if row is None:
        return None
    path: Path = row if col is None else (*row, Segment(t="col", n=col))
    return replace(ctx, path=path, many=(), row=name, inner=False), rest[m.end() :].strip(" ,")


#: "Създава се нов ред т. 11а: „Смесена многофункционална зона …“, като в нея в колона 6 се
#: вписва текстът „…“, в колона 7 се вписва „Смфв“, а в колона 8 се вписва „керемидено“." (ДВ
#: бр. 31/2018, § 21, т. 15 on ЗУЗСО)
_NEW_ROW_RE = _rx(
    r"^Създава\s+се\s+нов\s+ред\s+(?:т\.|точка)\s*(?P<n>\d+)(?P<s>[а-я])?\s*:?\s*"
    r"(?P<q>„(?:[^„“]++|(?&qq))*+“)(?P<rest>.*)$"
)
_CELL_WRITTEN_RE = _rx(
    r"колона\s+(?P<c>\d+|[а-я]+)\s+се\s+вписва\s+(?:текстът\s+)?(?P<q>„(?:[^„“]++|(?&qq))*+“)"
)
#: "Точки 1 – 9 след досегашната т. 68 се отменят." (ДВ бр. 31/2018, § 21, т. 35 on ЗУЗСО):
#: the points of the row across the table after т. 68 (its notes)
_POINTS_AFTER_RE = _rx(
    r"^Точки\s+(?P<a>\d+)\s*(?:[–-]|до)\s*(?P<b>\d+)\s+след\s+(?:досегашната\s+)?"
    r"(?:т\.|точка)\s*(?P<r>\d+)\s+се\s+отменят\.?$"
)
#: "В колона 6 на ред „Урбанизирани територии“ се създава нов текст:" + the text (ДВ бр.
#: 31/2018, § 21, т. 2 on ЗУЗСО): a cell's words where it had none
_CELL_TEXT_RE = regex.compile(r"^се\s+създава\s+(?:нов\s+)?текст\s*:?\s*$", regex.I)
#: "Досегашната т. 61 става т. 60 и в нея в колона 6 думите …" (the same §): the cell of
#: the row under its new number
_IN_IT_COLUMN_RE = regex.compile(r"\s+в\s+н(?:ея|него)\s+в\s+колона\s+(\d+|[а-я]+)\b", regex.I)


def _table_ops(text: str, ctx: _Ctx, unit: str, payload: list[str]) -> list[AmendOp] | None:
    """The ops of an instruction on an annex's table the general reading has no form for:
    a new row with its cells, the points after a row, a cell's new text."""
    if not in_annex(ctx.path):
        return None
    annex = ctx.path[:1]
    if (m := _NEW_ROW_RE.match(text)) is not None:
        seg = Segment(t="item", n=int(m["n"]), s=letter_index(m["s"]) if m["s"] else 0)
        cells = [f"⟦клетка 1⟧ {_unquote(m['q'])}"]
        for c in _CELL_WRITTEN_RE.finditer(m["rest"]):
            n = _column_number(c["c"])
            if n is None:
                return None
            cells.append(f"⟦клетка {n}⟧ {_unquote(c['q'])}")
        return [AmendOp(kind="insert", unit=unit, raw=text, act=ctx.act,
                        targets=[(*annex, seg)], payload=cells, note="table row")]  # fmt: skip
    if (m := _POINTS_AFTER_RE.match(text)) is not None:
        a, b = int(m["a"]), int(m["b"])
        if not 0 < a <= b:
            return None
        return [AmendOp(kind="repeal", unit=unit, raw=text, act=ctx.act,
                        targets=[(*annex, NAMED_ROW, Segment(t="item", n=k))
                                 for k in range(a, b + 1)],
                        row_after=(*annex, Segment(t="item", n=int(m["r"]))))]  # fmt: skip
    if ctx.path[-1].t == "col" and _CELL_TEXT_RE.match(text) and payload:
        return [AmendOp(kind="insert", unit=unit, raw=text, act=ctx.act, targets=[ctx.path],
                        payload=list(payload), row=ctx.row, note="cell text")]  # fmt: skip
    return None


_UNIT_NAMED = r"(?:чл\.|член|ал\.|алинея|т\.|точка|§|параграф)\s*\d+[а-я]*\d*"
#: "чл. 24, т. 1 и в чл. 28, ал. 1 думите …": a list of units that opens an instruction, its
#: "в" said again
_LISTED_IN_RE = regex.compile(
    rf"^{_UNIT_NAMED}(?:(?:\s*,\s*(?:в\s+(?=чл\.|§|ал\.))?|\s+и\s+(?:в\s+)?|\s*[–-]\s*)"
    rf"(?:{_UNIT_NAMED}|\d+[а-я]*\d*|букв[аи]\s+„[а-я]+“|б\.\s*„[а-я]+“))+",
    regex.I,
)


def _listed_in(body: str) -> str:
    """The units an instruction opens with, as one list: "В чл. 24, т. 1 и в чл. 28, ал. 1
    думите …" (ДВ бр. 49/1996, § 1, ЗЧАВ), "В ал. 3, т. 1 и в ал. 4 …" (бр. 15/2013, § 45,
    ЗЗРН) change both; read as a context ("в чл. 24, т. 1") and a unit named after it, only the
    last was changed. "В чл. 194, в ал. 1" stays: a unit inside a unit."""
    m = _LISTED_IN_RE.match(body)
    if m is None or not regex.search(r"\s+и\s+в\s|,\s+в\s+(?:чл\.|§)", m.group(0)):
        return body
    head = regex.sub(r"(\s+и|,)\s+в\s+(?=чл\.|член|ал\.|алинея|т\.|точка|§|параграф)", r"\1 ",
                     m.group(0))  # fmt: skip
    return head + body[m.end() :]


def _read_context(text: str, inherited: _Ctx) -> tuple[_Ctx, str]:
    """Strip a leading "В <act> (обн. …)" / "В чл. X, ал. Y" / "В <zone>" context."""
    ctx = _Ctx(inherited.act, inherited.path, inherited.zone, inherited.stacked, inherited.many,
               inner=inherited.inner, sole=inherited.sole)  # fmt: skip
    # "ВЗакона за банковата несъстоятелност (обн., …)" (sic, ДВ бр. 98/2014, § 9)
    rest = regex.sub(r"^В(?=(?:Закона|Кодекса)\s)", "В ", text)
    if m := _CTX_ACT_RE.match(rest):
        ctx = _Ctx(act=" ".join(m.group("act").split()), path=(), zone=None, stacked=False)
        paren = m.start("note")
        # "В Правилника за … (ДВ, бр. 72 от 2018 г.), навсякъде думите „А“, „Б“ и „В“ се
        # заменят съответно с …" (ДВ бр. 9/2024, § 67 on ППЗДП): the comma after the note
        # goes, so „навсякъде“ opens the instruction and holds for every pair of words
        rest = rest[_skip_parens(rest, paren) :].strip().lstrip(",").strip()
        rest = regex.sub(r"^в\s+", "В ", rest)
        if not rest.startswith("В "):
            return ctx, rest
    if (zf := _SEC_OF_ACT_ZONE_RE.match(rest)) is not None and regex.search(
        r"\w", rest[_skip_parens(rest, zf.start("note")) :]
    ):
        # the § is that act's: an amending law's own provisions are no unit of the act it
        # amended. Read on without the act's name, as "Параграф 46 от преходните и
        # заключителните разпоредби се отменя" of that act (its name may be ours: „Параграф
        # 6 от допълнителните разпоредби на Закона за уреждане на жилищните въпроси …“, ДВ бр.
        # 90/1993, § 6). An item of a list with no verb of its own („Отменят се: 1. Параграф
        # 6 от … (обн., …).“) is left as before
        head = regex.sub(r"\s+(?:на|към)\s*$", "", rest[: zf.start("act")])
        tail = rest[_skip_parens(rest, zf.start("note")) :].strip()
        return _Ctx(act=" ".join(zf.group("act").split()), path=(), zone=None,
                    stacked=False), f"{head} {tail}".strip()  # fmt: skip
    if (zd := _ZONE_OF_DECREE_RE.match(rest)) is not None:
        zmd = _ZONE_RX.search(rest, 0, zd.start("act"))
        ctx = _Ctx(act=" ".join(zd.group("act").split()), path=(),
                   zone=zone_from_match(zmd) if zmd is not None else None)  # fmt: skip
        tail = rest[zd.end() :].strip()
        if tail.startswith("("):
            tail = tail[_skip_parens(tail, 0) :].strip()
        return ctx, tail
    if (zo := _ZONE_OF_ACT_RE.match(rest)) is not None:
        # "В преходните и заключителните разпоредби на Закона за изменение … (обн., …)"
        # amends *that* act's provisions, not ours.
        # "В преходните и заключителните разпоредби на Закона за движението по пътищата
        # (обн., …) се създава § 7а" (ДВ бр. 22/2003, § 32): new §§ go into that zone
        zm_ = None if "§" in rest[: zo.start("act")] else _ZONE_RX.search(rest, 0, zo.start("act"))
        zone = zone_from_match(zm_) if zm_ is not None else None
        path: Path = ()
        if (
            "§" in rest[: zo.start("act")]
            and (cz := parse_citation(rest[: zo.start("act")], rest.find("§"))) is not None
            and cz.targets
            and cz.zone is not None
        ):
            # "В § 16 от преходните и заключителните разпоредби на Закона за публичното
            # предлагане на ценни книжа (обн., …) ал. 3 се отменя" (ДВ бр. 93/2002, ЗДД,
            # § 2): the § and its zone are the context of what follows
            path = _apply_zone(cz.targets[-1].start, cz.zone)
        ctx = _Ctx(act=" ".join(zo.group("act").split()), path=path, zone=zone)
        paren = zo.start("note")
        return ctx, rest[_skip_parens(rest, paren) :].strip()
    mv = regex.match(r"^(?:Във|В)\s+", rest)
    if mv is None:
        return ctx, rest
    body = _listed_in(rest[mv.end() :])
    if _STACKED_RE.match(body):
        ctx.stacked = True
    km = _KW_START.match(body)
    if km is not None and (cm := parse_citation(body, 0)) is not None and cm.targets:
        zone = cm.zone or ctx.zone
        within = ctx.path
        if (
            (ctx.sole or ctx.zone == "dr")
            and not ctx.path
            and ctx.zone is not None
            and cm.zone is None
            and cm.targets[-1].start
            and cm.targets[-1].start[0].t in (("para", "item") if ctx.sole else ("item",))
        ):
            # "§ 108. В допълнителната разпоредба се правят следните изменения …: 2. В т. 5
            # думите …" (ДВ бр. 87/2009 on ЗПУ): the points of the sole § of that zone, as
            # „Точка 16 се отменя.“ of the same § already reads; a point of the plural
            # допълнителни разпоредби is of § 1 too ("10. В допълнителните разпоредби: … г)
            # в т. 47 …", ДВ бр. 98/2020, § 1 on ППЗСП)
            within = (Segment(t="sec", n=1, zone=ctx.zone),)
        many = tuple(_merge(within, _apply_zone(p, zone)) for p in _expand(list(cm.targets)))
        path = _merge(within, _apply_zone(cm.targets[-1].start, zone))
        ctx = _Ctx(ctx.act, path, zone, ctx.stacked, many if len(many) > 1 else ())
        rest = body[cm.end :].strip(" ,")
        # "В чл. 536 от Гражданския процесуален кодекс (обн., …) се създава ал. 3" (ДВ бр.
        # 15/2013): a unit of another act, named after the citation; "В чл. 79, ал. 4,
        # изречение второ от Закона за банковата несъстоятелност (обн., …) думите …" (ДВ бр.
        # 36/2004, § 58): the sentence stays with the words that follow
        sent = regex.match(r"^(изречени[ея]\s+\w+)\s+(?=от\s)", rest)
        tail = rest[sent.end() :] if sent is not None else rest
        if (ma := _CTX_ACT_RE.match("В " + regex.sub(r"^от\s+", "", tail))) is not None and (
            tail.startswith("от ")
        ):
            ctx.act = " ".join(ma.group("act").split())
            paren = len(tail) - (len(ma.string) - ma.start("note"))
            rest = tail[_skip_parens(tail, paren) :].strip()
            if sent is not None:
                rest = f"{sent.group(1)} {rest}"
        elif (mab := _PPZ_ABBR_RE.match(tail)) is not None:
            # "§ 12. В чл. 53 ал. 4 от ППЗОЗЗ се изменя така:" (ДВ бр. 78/2006, ПМС № 254/2006,
            # its § 11 naming the правилник „… (ППЗОЗЗ), приет с …“): a правилник за прилагане
            # by the abbreviation the material gave it
            ctx.act = mab.group("ab")
            rest = tail[mab.end() :].strip()
            if sent is not None:
                rest = f"{sent.group(1)} {rest}"
        # "1. В чл. 194, в ал. 1:" (ДВ бр. 7/2018, § 65): the context goes on
        if (mi := regex.match(r"^(?:във|в)\s+(?=(?:ал|т)\.\s*\d)", rest)) is not None and (
            not ctx.act or ctx.act == inherited.act
        ):
            return _read_context("В " + rest[mi.end() :], ctx)
        return ctx, rest
    if (zm := _ZONE_RX.match(body)) is not None:
        ctx = _Ctx(ctx.act, (), zone_from_match(zm), ctx.stacked,
                   sole=_SOLE_ZONE_RE.match(zm.group(0)) is not None)  # fmt: skip
        rest = body[zm.end() :].strip(" ,")
        # "В допълнителната разпоредба в § 1 се създават т. 9, 10 и 11:"
        if (mi := regex.match(r"^(?:във|в)\s+(?=(?:§|чл\.|параграф))", rest, regex.I)) is not None:
            return _read_context("В " + rest[mi.end() :], ctx)
        return ctx, rest
    if (h := parse_heading(body)) is not None:
        seg, tail = h
        # "1. В раздел „Б“ се създава буква „ц“:" under "В приложението … в част I": the
        # раздел of that част of the annex (ДВ бр. 88/2023, § 30)
        path = _merge(ctx.path, (seg,)) if in_annex(ctx.path) else (seg,)
        # "В глава четвърта, раздел VI досегашните чл. 74, 75 и 76 се отменят." (ДВ бр.
        # 95/2009, § 44, ЗАДС; sample 9): the раздел is context too, not a unit repealed
        while tail and (mi := _IN_HEADING_RE.match(tail)) is not None:
            hh = parse_heading(tail[mi.end() :])
            if (
                hh is None
                or hh[0].t not in ("part", "section")
                or path[-1].t == "section"
                # "В глава втора раздел II с чл. 3 – 5 се отменя." (ДВ бр. 64/2020, ЗППЦК):
                # the раздел, with its articles, is what is repealed
                or not regex.match(r"(?:досегашн\w+\s+)?(?:чл\.|членове|думите|думата)", hh[1])
            ):
                break
            path = (*path, hh[0])
            tail = hh[1]
        ctx = _Ctx(ctx.act, path, ctx.zone, ctx.stacked)
        return ctx, tail
    return ctx, rest


def _resolve(ctx: _Ctx, targets: list[Target]) -> list[Path]:
    """Context-complete target paths. Ranges with lettered ends ("чл. 388с – 388ч")
    cannot be enumerated without the target act and yield their two endpoints."""
    if ctx.inner and ctx.path and ctx.path[-1].t == "item":
        return [
            (*ctx.path, *p)
            if p and p[0].t == "item"
            else _merge(ctx.path, _apply_zone(p, ctx.zone))
            for p in _expand(targets)
        ]
    if ctx.sole and not ctx.path and ctx.zone is not None:
        one: Path = (Segment(t="sec", n=1, zone=ctx.zone),)
        return [_merge(one, p) if p and p[0].t in ("para", "item") else _apply_zone(p, ctx.zone)
                for p in _expand(targets)]  # fmt: skip
    if not ctx.path and ctx.zone == "dr":
        # "10. В допълнителните разпоредби: а) точка 8 се отменя; б) точки 15 – 36 се
        # отменят;" (ДВ бр. 98/2020, § 1 on ППЗСП): a point named with no § is of § 1, the
        # definitions; a point is never a unit of the zone itself
        dr1: Path = (Segment(t="sec", n=1, zone="dr"),)
        return [_merge(dr1, p) if p and p[0].t == "item" else _apply_zone(p, ctx.zone)
                for p in _expand(targets)]  # fmt: skip
    return [_merge(ctx.path, _apply_zone(p, ctx.zone)) for p in _expand(targets)]


#: Quoted words, with quotes inside them
_QUOTED_WORDS = regex.compile(r"„(?:[^„“]|(?R))*“")


def says_in_force(text: str) -> bool:
    """The words „в сила“ stand outside the quotes: „§ 5. В § 23 … на Закона за акцизите …
    накрая се добавя „и на § 21 …, които влизат в сила от 1 април 2014 г.““ (ДВ бр. 1/2014)
    puts words into another law and is no clause of its own."""
    return "в сила" in _QUOTED_WORDS.sub("", text)


def extract_in_force(act: ParsedAct) -> list[AmendOp]:
    """ "… влиза в сила …" clauses of any act (base or amending), from its § units."""
    out: list[AmendOp] = []
    for u in act.units:
        if not u.path or u.path[0].t != "sec":
            continue
        text = " ".join(u.text_lines)
        if not says_in_force(text):
            continue
        ops, _ = classify_text(text, _Ctx(), unit=u.slug, in_supplementary=True)
        out.extend(o for o in ops if o.kind == "set-in-force")
    return out


#: the day put in place of words :data:`RE_IN_FORCE` does not read, to see what they are said of
_UNREAD_DAY = "2999-01-01"
_ENTERS_RE = regex.compile(r"(?<!\w)влизат?\s+в\s+сила(?!\w)", regex.IGNORECASE)
#: "… уведомява … за датата, от която влиза в сила договорът": said of something else
_ENTERS_OTHER_RE = regex.compile(r"(?:\bкой?(?:й|я|е|и)?то|\bкогато)\s*$")
_THE_ACT_ENTERS_RE = regex.compile(
    r"(?:Закон|Кодекс|Постановление|Правилник|Наредба)\w*(?:\s+(?:на|за)\s[^.;]*)?\s*$",
    regex.IGNORECASE,
)


def unread_in_force(act: ParsedAct) -> list[AmendOp]:
    """The "… влиза в сила …" clauses of an act's §§ whose day no rule reads („след
    постановяване на положително решение от Европейската комисия“, „от учебната 2024 – 2025 г.“):
    without a reading of the text or of the clause the units they name fall to the act's
    own day or to the third day after ДВ. What they name is in ``targets`` (none: the act)."""
    return [
        o
        for u in act.units
        if u.path and u.path[0].t == "sec"
        for o in unread_in_force_text(" ".join(u.text_lines), u.slug)
    ]


def unread_in_force_text(text: str, unit: str) -> list[AmendOp]:
    """:func:`unread_in_force` of the words of one § or point (``unit``)."""
    out: list[AmendOp] = []
    if says_in_force(text):
        masked = mask_quotes(text)
        read = [m.span() for m in RE_IN_FORCE.finditer(text)]
        for m in reversed(list(_ENTERS_RE.finditer(masked))):
            if any(a <= m.start() < b for a, b in read) or (
                _ENTERS_OTHER_RE.search(masked, 0, m.start())
                and regex.match(r"\s+(?:договор|този\s+закон)", masked[m.end() :])
            ):
                continue
            marked = f"{text[: m.end()]} от 1 януари 2999 г.{text[m.end() :]}"
            ops, _ = classify_text(marked, _Ctx(), unit=unit, in_supplementary=True)
            for o in ops:
                if o.kind != "set-in-force" or o.in_force != _UNREAD_DAY:
                    continue
                if not o.targets and not _THE_ACT_ENTERS_RE.search(masked, 0, m.start()):
                    continue  # "Правилникът и наредбите по ал. 1 влизат в сила …"
                said = " ".join(text[max(0, m.start() - 120) : m.end() + 160].split())
                out.append(replace(o, in_force=None, in_force_rule="unread", raw=said))
    return out


# --------------------------------------------------------------------------- classify


#: a sentence of a unit by its number
_SENT = "(?:първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно)"

#: Punctuation edits spelled out around quoted words, rewritten as plain word edits
#: (Council of Ministers' decrees, ДВ бр. 17/2019, 29/2020, 35/2021).
#: A conjunction put after a list item's new comma: the item no longer ends the list
_CONJ_ONLY = regex.compile(r"и|или|както\s+и")
_PUNCT_REWRITES: list[tuple[regex.Pattern[str], Any]] = [
    # "Съюзът „и“ след цифрата „4“ се заменя със запетая, а след цифрата „5“ се добавя „и 6“"
    # (ДВ бр. 41/2001, § 2, т. 1, ЗБГ чл. 13): the number „4“ itself was replaced
    (
        regex.compile(
            r"(?P<a>(?:съюзът|съюза)\s+„[^„“]+“\s+след\s+)(?:цифрата|цифрите|числото|числата|буквата)"
            r"(?=\s+„[^„“]+“\s+се\s+(?:заменя|заличава))",
            regex.IGNORECASE,
        ),
        r"\g<a>думата",
    ),
    (
        regex.compile(
            r"(?P<a>[Сс]лед\s+)(?:цифрата|цифрите|числото|числата|буквата)"
            r"(?=\s+„[^„“]+“\s+(?:съюзът|съюза)\s+„[^„“]+“\s+се\s+(?:заменя|заличава))"
        ),
        r"\g<a>думата",
    ),
    # "В т. 5 накрая точката се заменя със запетая и след нея се добавя съюзът „и“" (ДВ бр.
    # 41/2001, § 1, т. 2, ЗБГ чл. 12): the conjunction was left out
    (
        regex.compile(
            r"(?P<a>се\s+заменя(?:т)?\s+с(?:ъс)?\s+(?:точка\s+и\s+запетая|запетая)\s+и)\s+след\s+нея"
            r"(?=\s+се\s+(?:добавя|поставя)\s+)"
        ),
        r"\g<a>",
    ),
    # "В т. 2 след думата „гражданин“ се добавя „при условията на пълно осиновяване“, а точката
    # се заменя с точка и запетая" (ДВ бр. 41/2001, § 5, т. 2, ЗБГ чл. 15): the unit's final
    # mark, with no words named before it
    (
        regex.compile(
            r"(?P<a>“,?\s+(?:а|и)\s+)(?=(?:точката|точката\s+и\s+запетаята)\s+се\s+заменя(?:т)?\s+"
            r"с(?:ъс)?\s+(?:точка\s+и\s+запетая|запетая|точка)\s*[.;]?\s*$)"
        ),
        r"\g<a>накрая ",
    ),
    # "след думата „освобождават“ предлогът „от“ се заличава и се добавя „със заповед на …“" (ДВ
    # бр. 81/2005, § 11, т. 2, ЗСтат чл. 14, ал. 3): only the deletion was made
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+(?:съюзът|съюза|предлогът|предлога|думата|"
            r"думите)\s+„(?P<c>[^„“]+)“\s+се\s+заличава(?:т)?\s+и\s+се\s+добавя(?:т)?\s+"
            r"(?:(?:думите|думата)\s+)?„(?P<y>[^„“]+)“",
            regex.IGNORECASE,
        ),
        r"думите „\g<x> \g<c>“ се заменят с „\g<x> \g<y>“",
    ),
    # "думите „индивидуализиращи данни“ се заменят с „индивидуални данни“ и текстът докрая се
    # заличава" (ДВ бр. 61/2022, § 5, ЗСВТС чл. 5; бр. 93/2002, § 17, ЗТИП чл. 20): the text ends
    # where the replaced words stood; with no words of its own the end was dropped
    (
        regex.compile(
            r"(?P<w>думите|думата)\s+(?P<x>„(?:[^„“]|„[^„“]*“)+“)\s+се\s+заменят?\s+с(?:ъс)?\s+"
            r"(?P<y>„(?:[^„“]|„[^„“]*“)+“)\s*,?\s+(?:и|а)\s+текстът\s+(?:докрая|до\s+края)\s+"
            r"се\s+заличава\b"
        ),
        r"след \g<w> \g<x> текстът докрая се заличава, а \g<w> \g<x> се заменят с \g<y>",
    ),
    # "запетаята след думата „кметове“ и текстът до края се заличават" (ДВ бр. 69/1999, § 1, ЗМСМА
    # чл. 2; бр. 62/2016, § 42, ППЗНЗ чл. 71): the comma opens the text struck out; only the comma
    # went
    (
        regex.compile(
            r"запетаята\s+след\s+(?P<w>думите|думата)\s+(?P<y>„(?:[^„“]|„[^„“]*“)+“)\s+и\s+текстът\s+"
            r"(?:докрая|до\s+края)\s+се\s+заличават?\b"
        ),
        r"след \g<w> \g<y> текстът докрая се заличава",
    ),
    # "В ал. 3 след думите „на общината“ се поставя наклонена черта и се добавя „района“" (ДВ
    # бр. 6/2023, § 5 on ППЗНЗ чл. 14): the words joined to the anchor by a slash, „на
    # общината/района“ (engine round 6)
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+поставя\s+наклонена\s+черта\s+и\s+"
            r"се\s+добавя\s+„(?P<y>[^„“]+)“"
        ),
        r"думите „\g<x>“ се заменят с „\g<x>/\g<y>“",
    ),
    # "думата „информация“ и запетаята след нея се заменят с „информацията в нея, както и“"
    (
        regex.compile(
            r"(?P<w>думите|думата)\s+„(?P<x>[^„“]+)“\s+и\s+запетаята\s+след\s+(?:тях|нея|него)"
            r"\s+се\s+заменя(?:т)?\s+(?:с|със)\s+"
        ),
        r"\g<w> „\g<x>,“ се заменят с ",
    ),
    # "думите „когато …“ и запетаята пред тях се заменят със „…“" (ДВ бр. 96/2019, § 30)
    (
        regex.compile(
            r"(?P<w>думите|думата)\s+„(?P<x>(?:[^„“]|„[^„“]*“)+)“\s+и\s+запетаята\s+пред"
            r"\s+(?:тях|нея|него)\s+(?=се\s+заменя)"
        ),
        r"\g<w> „\g<x>“ ",
    ),
    # "след думите „процедурата“ съюзът „и“ се заменя със запетая и се добавя „…“"
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+съюзът\s+„(?P<c>[^„“]+)“\s+се\s+заменя\s+"
            r"със?\s+запетая\s+и\s+се\s+добавя\s+„(?P<y>[^„“]+)“"
        ),
        r"думите „\g<x> \g<c>“ се заменят с „\g<x>, \g<y>“",
    ),
    # "в ал. 2 след думите „т. 1 и 3“ съюзът „и“ се заличава, поставя се запетая и се добавя
    # „данни за използваните огнестрелни оръжия …“" (ДВ бр. 37/2019, § 34 on ЗОБВВПИ чл. 95а):
    # the conjunction gives way to a comma and the words; before, the deletion alone was made
    # (precision round 11)
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+(?:съюзът|съюза)\s+„(?P<c>[^„“]+)“\s+се\s+"
            r"заличава\s*,?\s+(?:и\s+)?(?:се\s+поставя|поставя\s+се)\s+запетая\s+и\s+се\s+добавя\s+"
            r"„(?P<y>[^„“]+)“"
        ),
        r"думите „\g<x> \g<c>“ се заменят с „\g<x>, \g<y>“",
    ),
    # "В т. 9 след думата „преустройство“ се поставя запетая, съюзът „и“ се заличава и се
    # добавя „основен ремонт и основно“" (ДВ бр. 26/2016, § 1 on ЗУЕС чл. 6, ал. 1, т. 9 and
    # 12): the conjunction gives way to a comma and the words; main struck out every „и“
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+(?:поставя|добавя)\s+запетая\s*"
            r"(?:,|\s+и)\s+(?:съюзът|съюза|предлогът)\s+„(?P<c>[^„“]+)“\s+се\s+заличава\s+и\s+"
            r"се\s+добавя\s+„(?P<y>[^„“]+)“"
        ),
        r"думите „\g<x> \g<c>“ се заменят с „\g<x>, \g<y>“",
    ),
    # "след думите „чл. 46, ал. 1, т. 7“ се добавя запетая и съюзът „и“ се заличава" (ДВ бр.
    # 86/2023, § 85 on ЗВ чл. 56, ал. 3; § 74 on ЗЕ чл. 36ж, ал. 3; ДВ бр. 43/2025 on ЗНИ чл. 2,
    # т. 2): the conjunction after the words gives way to a comma; read without its place,
    # every „и“ of the unit went (precision round 12)
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+(?:поставя|добавя)\s+запетая\s*(?:,|\s+и)\s+"
            # "…, съюзът „и“ се заличава, а …" (ДВ бр. 64/2025 on ЗДвП чл. 143, ал. 16)
            r"(?:съюзът|съюза|предлогът)\s+„(?P<c>[^„“]+)“\s+се\s+заличава"
        ),
        r"думите „\g<x> \g<c>“ се заменят с „\g<x>,“",
    ),
    # "В т. 3 след думите „регистровия номер“ запетаята и съюзът „и“ се заличават и се поставя
    # точка и запетая" (ДВ бр. 24/2026, § 55 on ЗМГО чл. 98, ал. 2, т. 3)
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+запетаята\s+и\s+(?:съюзът|съюза)\s+"
            r"„(?P<c>[^„“]+)“\s+се\s+заличават\s+и\s+се\s+поставя\s+точка\s+и\s+запетая"
        ),
        r"думите „\g<x>, \g<c>“ се заменят с „\g<x>;“",
    ),
    # "съюзът „и“ преди думите „24п“ се заменя със запетая и след думите „24п“ се добавя „и 24с“"
    # (ДВ бр. 52/2025, § 21, ЗЧРБ чл. 26, ал. 10), "съюзът „и“ пред думите „…“ се заменя …" (бр.
    # 1/2019, § 25, ЗЧАВ): the words after the conjunction were taken for the ones replaced
    (
        regex.compile(
            r"(?:съюзът|съюза)\s+„(?P<c>[^„“]+)“\s+преди?\s+(?:(?:думите|думата)\s+)?"
            r"„(?P<x>[^„“]+)“\s+се\s+(?:заменя\s+със\s+запетая|"
            r"заличава\s+и\s+(?:се\s+поставя|поставя\s+се)\s+запетая)"
        ),
        r"думите „\g<c> \g<x>“ се заменят с „, \g<x>“",
    ),
    (
        regex.compile(
            r"(?:съюзът|съюза)\s+„(?P<c>[^„“]+)“\s+преди?\s+(?:(?:думите|думата)\s+)?"
            r"„(?P<x>[^„“]+)“\s+се\s+заличава"
        ),
        r"думите „\g<c> \g<x>“ се заменят с „\g<x>“",
    ),
    # "В т. 4 преди думите „чл. 51б“ съюзът „и“ се заличава и се поставя запетая" (ДВ бр.
    # 101/2016, § 5 on ЗТТСТИ чл. 52, ал. 1, т. 4): the conjunction before the words gives way
    # to a comma; read as „и“ struck out, every „и“ of the point went (precision round 12)
    (
        regex.compile(
            r"преди\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+(?:съюзът|съюза|предлогът)\s+"
            r"„(?P<c>[^„“]+)“\s+се\s+заличава\s+и\s+(?:се\s+поставя|поставя\s+се)\s+запетая"
        ),
        r"думите „\g<c> \g<x>“ се заменят с „, \g<x>“",
    ),
    (
        regex.compile(
            r"преди\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+(?:съюзът|съюза|предлогът)\s+"
            r"„(?P<c>[^„“]+)“\s+се\s+заличава(?!\s+и\s+(?:се\s+поставя|поставя\s+се))"
        ),
        r"думите „\g<c> \g<x>“ се заменят с „\g<x>“",
    ),
    # "след думите „ограничена процедура“ запетаята се заменя със съюза „и“"
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+запетаята\s+се\s+заменя\s+със?\s+съюза\s+"
            r"„(?P<c>[^„“]+)“"
        ),
        r"думите „\g<x>,“ се заменят с „\g<x> \g<c>“",
    ),
    # precision round 11. "ал. 1 второто изречение са заличава" (ЗМСМА), "след думата „кмет“
    # са добавя „на общината“": "са" for "се"
    (
        regex.compile(
            r"\bса(?=\s+(?:заличава|заличават|добавя|добавят|заменя|заменят|създава|"
            r"създават|отменя|отменят|изменя)\b)"
        ),
        "се",
    ),
    # "В чл. 40 първото изречение се заличава." (ДВ бр. 69/2003 on ЗМСМА)
    (
        # (not „последното изречение“: ДВ бр. 84/2023, § 47 on ЗМИП чл. 108, ал. 6 means the
        # last sentence of the алинея with its points)
        regex.compile(r"\b(първото|второто|третото|четвъртото|петото)\s+изречение\b"),
        lambda m: "изречение " + m[1][:-2],
    ),
    # "съюзът „и“ след думата „сигурност“ се заличава, поставя се запетая" (ДВ бр. 53/2014, § 51,
    # ЗЗКИ, приложение № 1): the conjunction only, not the word it stands after
    (
        regex.compile(
            r"съюзът\s+„(?P<c>и|или)“\s+след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+заличава\b"
            r"(?P<k>\s*(?:,|и)\s+(?:се\s+поставя|поставя\s+се)\s+запетая)?"
        ),
        lambda m: f"думите „{m['x']} {m['c']}“ се заменят с „{m['x']}{',' if m['k'] else ''}“",
    ),
    # "думата „А“ се заменя с „Б“, а думите „В“ с „Г“" (ДВ бр. 109/2007, § 10, т. 14, ЗЗКИ чл.
    # 134): the second verb left out
    (
        regex.compile(
            r"(?<=се\s+заменят?\s+с(?:ъс)?\s+„[^„“]+“)(?P<s>,?\s+(?:а|и)\s+(?:думите|думата)\s+„[^„“]+“)"
            r"(?=\s+с(?:ъс)?\s+„)"
        ),
        r"\g<s> се заменят",
    ),
    # "Досегашният текст става ал. 1 и в нея изречение второ се отменя." (ДВ бр. 18/2003, § 32,
    # ЗННД чл. 69): after a renumbering the repeal of a sentence was dropped in silence, and
    # "последното изречение се отменя" repealed the whole алинея. A sentence is struck out
    # either way, and „се заличава“ is read in every place
    (
        regex.compile(
            rf"\b(?P<s>изречени[ея]\s+{_SENT}(?:(?:,|\s+и)\s+{_SENT})*|последното\s+изречение)\s+"
            r"се\s+отменя(?P<t>т?)\b"
        ),
        lambda m: (
            (regex.sub(r"^изречение", "изречения", m["s"]) if m["t"] else m["s"])
            + " се заличава"
            + m["t"]
        ),
    ),
    # "се добавя “ - за физическите лица …“" (ДВ бр. 92/2002 on ЗМ (1998)), "се заменя
    # със“Sabanejewia“": a closing quote opens the words
    (
        regex.compile(r"(се\s+(?:добавя|добавят|заменя|заменят)\s+(?:със?\s*)?)“(?=\s*[-–\w])"),
        r"\1„",
    ),
    # "в ал. 1, т. 2 след думите „допитване до населението“ се заличава думата „от“ и се добавя
    # „чрез референдум или подписка на населението в“" (ДВ бр. 154/1998, § 7 on ЗАТУРБ чл. 17):
    # the word after the anchor gives way to the words; main deleted the anchor itself
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+заличава(?:т)?\s+"
            r"(?:думите|думата|предлогът|съюзът)\s+„(?P<y>[^„“]+)“\s+и\s+се\s+добавя(?:т)?\s+"
            r"(?:думите\s+)?„(?P<z>[^„“]+)“"
        ),
        r"думите „\g<x> \g<y>“ се заменят с „\g<x> \g<z>“",
    ),
    # "думите „и временни/ те удостоверения …“, думите „или удостоверения …“ и думите
    # „удостоверения …“ се заличават" (ДВ бр. 25/2001 on ЗОСОИ): one list of quotes
    (
        regex.compile(
            r"(?<=(?:думите|думата)\s+„[^„“]+“(?:,\s*„[^„“]+“)*),\s+(?:думите|думата)\s+"
            r"(?=„[^„“]+“(?:,\s*(?:(?:думите|думата)\s+)?„[^„“]+“)*\s+и\s+(?:думите\s+|"
            r"думата\s+)?„[^„“]+“\s+се\s+(?:заличава|заменя))"
        ),
        ", ",
    ),
    (
        regex.compile(
            r"(?<=(?:думите|думата)\s+„[^„“]+“(?:,\s*„[^„“]+“)+)\s+и\s+(?:думите|думата)\s+"
            r"(?=„[^„“]+“\s+се\s+(?:заличава|заменя))"
        ),
        " и ",
    ),
    # "думите „наричано по-нататък „Решение за приемане на еврото“ и запетаята пред и след тях
    # се заличават" (ДВ бр. 48/2025 on ЗВЕРБ чл. 3): the words with both their commas
    (
        # (only where the inner quote closed the outer: the engine reads the plain wording,
        # „думите „които не са български граждани“ и запетаята пред и след тях“, ДВ бр. 34/2019
        # on ЗДПУ чл. 20, т. 8, as it did)
        regex.compile(
            r"(?:думите|думата)\s+„(?P<x>[^„“]*„[^„“]*)“\s+и\s+"
            r"запетаята\s+пред\s+и\s+след\s+(?:тях|нея|него)\s+се\s+заличава(?:т)?"
        ),
        lambda m: "думите „" + m["x"] + "““ и запетаята пред и след тях се заличават",
    ),
    # "думите„чл. 24б …“" (ДВ бр. 9/2011 on ЗЧРБ): the space before the quote left out
    (regex.compile(r"\b(думите|думата)„"), r"\1 „"),
    # "след думите „ал. 1“ се добавя и „и 2“" (ДВ бр. 99/2002 on ЗЛОД): "and also" — the words
    (regex.compile(r"\b(се\s+добавя(?:т)?)\s+и\s+(?=„)"), r"\1 "),
    # "след думата „други“ се заличава думата „финансови“" (ДВ бр. 44/2009 on ЗМСФТРОМУ): the
    # verb before its words
    (
        regex.compile(
            r"(?P<p>след|пред)\s+(?P<w>думите|думата)\s+„(?P<a>[^„“]+)“\s+се\s+"
            r"заличава(?:т)?\s+(?:думите|думата|предлогът|съюзът)\s+„(?P<b>[^„“]+)“"
        ),
        r"\g<p> \g<w> „\g<a>“ думите „\g<b>“ се заличават",
    ),
    # "думите „обратна разписка“ се поставят в скоби" (ДВ бр. 112/2001 on ЗПУ)
    (
        regex.compile(r"(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+поставя(?:т)?\s+в\s+скоби"),
        r"думите „\g<x>“ се заменят с „(\g<x>)“",
    ),
    # "думите „Българската народна банка“ и думата „банката“ се заменят с „БНБ“" (ВЗ), "думите
    # „и т. 8 – 12“, както и думите „административни или съдебни“ се заличават" (ЗЕ): one list
    (
        regex.compile(
            r"(?<!(?:пред|след|преди)\s)(?P<w>думите|думата)\s+„(?P<x>[^„“]+)“(?:,\s*както\s+и|\s+и)\s+"
            r"(?:думите|думата)\s+„(?P<y>[^„“]+)“\s+(?P<v>се\s+(?:заменя|заличава))"
        ),
        r"думите „\g<x>“ и „\g<y>“ \g<v>",
    ),
    # "в т. 4 след думите „по МКСУ“ точката се заменя със запетая и се добавя съюзът „и“"
    # (ДВ бр. 92/2008 on ЗУО): the words end the unit, which goes on
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+точката\s+се\s+заменя\s+"
            r"със?\s+запетая\s+и\s+се\s+добавя\s+(?:съюзът\s+|думите\s+|думата\s+)?"
            r"„(?P<y>[^„“]+)“"
        ),
        lambda m: (
            f"думите „{m['x']}.“ се заменят с „{m['x']}, {m['y']}"
            f"{'' if _CONJ_ONLY.fullmatch(m['y']) else '.'}“"
        ),
    ),
    # "в т. 2 точката и запетаята се заменят със запетая и се добавя съюзът „и“" (ДВ бр.
    # 61/2005 on ЗЕДЕУУ): the final mark, then the words at the end
    (
        regex.compile(
            r"(?<!след\s+(?:думите|думата)\s+„[^„“]+“\s+)(?:накрая\s+)?"
            r"(?P<o>точката\s+и\s+запетаята|точката|запетаята)\s+се\s+заменя(?:т)?\s+"
            r"със?\s+(?P<n>запетая|точка\s+и\s+запетая)\s+и\s+се\s+добавя\s+"
            r"(?:съюзът\s+|думите\s+|думата\s+)?„(?P<y>и|или|както\s+и)“"
        ),
        r"накрая \g<o> се заменя с \g<n> и се добавя съюзът „\g<y>“",
    ),
    # "запетаята след думата „преподавателски“ се заличава" (ДВ бр. 101/2010, § 51, ЗОВСРБ
    # чл. 97, ал. 4): the comma only, not the word
    (
        regex.compile(
            r"(?<!\bи\s)запетаята\s+след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+заличава\b"
        ),
        r"думите „\g<x>,“ се заменят с „\g<x>“",
    ),
]


#: "след думите „Електронен подател“ се поставя запетая, добавя се „предоставена от
#: платформата“ и се поставя запетая" (ДВ бр. 29/2020, § 16)
_COMMA_ADD_COMMA_RE = regex.compile(
    # (precision round 11: also "се поставя тире, добавя се „радиочестотен спектър“ и се поставя
    # запетая", ДВ бр. 105/2011 on ЗЕС чл. 48, ал. 1 and 2)
    r"се\s+поставя\s+(?P<m>запетая|тире),\s+добавя\s+се\s+„(?P<y>[^„“]+)“"
    r"(?P<c>\s+и\s+се\s+поставя\s+запетая)?"
)


#: "В чл. 28, ал. 6 съюзът „или“ се заменя със запетая" (ДВ бр. 29/2020, § 20): no anchor
_CONJ_TO_COMMA_RE = regex.compile(
    r"(?<!(?:думите|думата)\s+„[^„“]+“\s+)(?<=^|\s)съюзът\s+„(?P<c>[^„“]+)“\s+се\s+заменя\s+"
    r"със?\s+запетая"
)


#: "след думата „мостри“ запетаята и думата „снимки“ се заличават" (ДВ бр. 29/2020, § 34)
_COMMA_AND_WORD_DEL_RE = regex.compile(
    # (the words may hold a quoted name: „дирекция „Международно оперативно сътрудничество““,
    # ДВ бр. 60/2020, § 14)
    # ("След думите „чл. 121б“ запетаята …", ДВ бр. 14/2020, § 12: the instruction's first word)
    r"[Сс]лед\s+(?:думите|думата)\s+„(?P<x>(?:[^„“]|„[^„“]*“)+)“\s+запетаята\s+и\s+"
    r"(?:думите|думата)\s+"
    r"„(?P<y>[^„“]+)“\s+се\s+заличава(?:т)?"
    # "запетаята след думите „научната степен“ и думите „научното звание“ се заличават"
    # (ДВ бр. 101/2010, § 49): the same, the comma named first
    r"|запетаята\s+след\s+(?:думите|думата)\s+„(?P<x2>[^„“]+)“\s+и\s+(?:думите|думата)\s+"
    r"„(?P<y2>[^„“]+)“\s+се\s+заличава(?:т)?"
    # "запетаята и думите „ал. 1 и 2“ след думите „чл. 7“ се заличават" (ДВ бр. 29/2023, ПМС
    # № 46/2023, § 5, т. 6 on ППЗСПД чл. 17, ал. 11): the same, the words named before the
    # anchor
    r"|запетаята\s+и\s+(?:думите|думата)\s+„(?P<y3>[^„“]+)“\s+след\s+(?:думите|думата)\s+"
    r"„(?P<x3>[^„“]+)“\s+се\s+заличава(?:т)?"
)
#: "думите „Документите и съобщенията“ се заменят с „Документи и съобщения, изпратени чрез
#: платформата“ и след тях се поставя запетая" (ДВ бр. 35/2021, § 2)
_REPLACE_THEN_COMMA_RE = regex.compile(
    r"(?P<head>(?:думите|думата)\s+„[^„“]+“\s+се\s+заменя(?:т)?\s+(?:с|със)\s+„[^„“]+)“"
    r"\s+и\s+след\s+(?:тях|нея|него)\s+се\s+поставя\s+запетая"
)


#: "думите „т. 1 – 3“, запетаята пред тях и думите „и препоръката на ЕБО“ се заличават" (ДВ
#: бр. 67/2026, § 65, ЗКИ чл. 92б, ал. 4): two deletions, the comma with the first words
_WORDS_COMMA_WORDS_DEL_RE = regex.compile(
    r"(?:думите|думата)\s+„(?P<x>[^„“]+)“,\s+запетаята\s+(?P<w>пред|след)\s+"
    r"(?P<p>тях|нея|него)\s+и\s+(?:думите|думата)\s+„(?P<y>[^„“]+)“\s+се\s+заличават"
)


#: Commas and dashes named beside the quoted words (curation, wave 1), each as plain words:
_CURATION_REWRITES: list[tuple[regex.Pattern[str], str]] = [
    # "след думите „Министерството на вътрешните работи“ се поставя точка и запетая и се добавя
    # „пострадалите при …“" (ДВ бр. 79/2015, § 8, ЗЗО чл. 40, ал. 2): the mark was left out
    (
        regex.compile(
            r"след\s+(?:думите|думата)\s+„(?P<x>[^„“]+)“\s+се\s+поставя\s+точка\s+и\s+запетая\s+и\s+"
            r"се\s+добавят?\s+(?:думите\s+)?„(?P<y>(?:[^„“]|„[^„“]*“)+)“"
        ),
        r"думите „\g<x>“ се заменят с „\g<x>; \g<y>“",
    ),
    # "след думата „отчуждават“ съюзът „и“ се заличава, поставя се запетая и накрая се добавя"
    # (ДВ бр. 96/1999, § 5, т. 2, ЗОбС чл. 7, ал. 2): the comma was left out
    (
        regex.compile(r"(?P<h>съюзът\s+„[^„“]+“\s+се\s+заличава),\s+поставя\s+се\s+запетая\b"),
        r"\g<h> и се поставя запетая",
    ),
    # "след думата „търговец“ се добавя „или юридическо лице …“ и текстът докрая се заличава"
    # (ДВ бр. 74/2016, § 27, т. 30 and 31, ЗТРРЮЛНЦ чл. 36 and 37): the old end stayed after
    # the new words
    (
        regex.compile(
            r"(?P<a>[Сс]лед\s+(?:думите|думата)\s+„(?:[^„“]|„[^„“]*“)+“)\s+"
            r"(?P<add>се\s+добавя(?:т)?\s+(?:(?:думите|думата|текстът)\s+)?„(?:[^„“]|„[^„“]*“)+“),?\s+"
            r"(?:и|а)\s+текстът\s+(?:докрая|до\s+края)\s+се\s+заличава\b"
        ),
        r"\g<a> текстът до края се заличава и \g<a> \g<add>",
    ),
    # "в ал. 3 текстът след думите “по чл. 35а” се заличава" (ДВ бр. 29/2006, § 7, ЗКИР чл.
    # 16): the text to the end goes, not the words (it was read as "думите … се заличават")
    (
        regex.compile(
            r"(?<a>[Тт])екстът\s+след\s+(?P<w>думите|думата)\s+(?P<q>„(?:[^„“]|„[^„“]*“)+“)"
            r"(?:\s+(?:докрая|до\s+края))?\s+се\s+заличава\b"
        ),
        r"след \g<w> \g<q> текстът до края се заличава",
    ),
    # "се поставя запетая и се добавя „както и лицата, …“ и се поставя запетая" (ДВ бр.
    # 66/2023, § 17, ЗЗДН чл. 14, ал. 1): a comma on each side
    (
        regex.compile(
            r"се\s+поставя\s+запетая\s+и\s+се\s+добавя(?P<t>т)?\s+(?P<w>(?:думите|думата)\s+)?"
            r"„(?P<y>(?:[^„“]|„[^„“]*“)*[^„“,.;])“\s+и\s+(?:след\s+(?:тях|нея|него)\s+)?"
            r"се\s+поставя\s+запетая\b"
        ),
        r"се поставя запетая и се добавя „\g<y>,“",
    ),
    # the same when the added words end with a name in quotes, closed twice or once: "…, добавя се
    # „които предоставя дирекция „Социално подпомагане“ и се поставя запетая" (ДВ бр. 68/2012,
    # § 29, ППЗЗДет чл. 50 and 52)
    (
        regex.compile(
            r"се\s+поставя\s+запетая(?:\s+и\s+се\s+добавя|,\s+добавя\s+се)\s+"
            r"„(?P<y>[^„“]*„[^„“]+“)“?\s+и\s+се\s+поставя\s+запетая\b"
        ),
        r"се поставя запетая и се добавя „\g<y>,“",
    ),
    # "думите „или приемен родител“ се заменят с „лице, …“ и пред тях се поставя запетая" (ДВ
    # бр. 66/2023, § 4, т. 1, ЗЗДН чл. 3, т. 8)
    (
        regex.compile(
            r"(?P<h>се\s+заменя(?:т)?\s+(?:с|със)\s+)„(?P<y>(?:[^„“]|„[^„“]*“)+)“\s+и\s+пред\s+"
            r"(?:тях|нея|него)\s+се\s+поставя\s+запетая\b"
        ),
        r"\g<h>„, \g<y>“",
    ),
    # the same with "се добавя"
    (
        regex.compile(
            r"(?P<h>(?:думите|думата)\s+„(?:[^„“]|„[^„“]*“)+“\s+)се\s+добавя(?:т)?\s+"
            r"„(?P<y>(?:[^„“]|„[^„“]*“)+)“\s+и\s+пред\s+(?:тях|нея|него)\s+се\s+поставя\s+"
            r"запетая\b"
        ),
        r"\g<h>се поставя запетая и се добавя „\g<y>“",
    ),
    # "се заменят с „…, при който са регистрирани ценните книжа“ и се поставя запетая" (ДВ бр.
    # 83/2019, § 66, т. 2, ЗОЗ чл. 18, ал. 5)
    (
        regex.compile(
            r"(?P<h>се\s+заменя(?:т)?\s+(?:с|със)\s+)„(?P<y>(?:[^„“]|„[^„“]*“)*[^„“,.;])“\s+и\s+"
            r"се\s+поставя\s+запетая\b"
        ),
        r"\g<h>„\g<y>,“",
    ),
    # "накрая се поставя тире и се добавя „по реда на чл. 24н“" (ДВ бр. 24/2018, § 47, т. 1,
    # ЗЧРБ чл. 24, ал. 1, т. 17): the dash was left out
    (
        regex.compile(
            r"се\s+поставя\s+тире\s+и\s+(?P<h>се\s+добавя(?:т)?\s+(?:(?:думите|думата)\s+)?)"
            r"„(?=[^–—-])"
        ),
        r"\g<h>„– ",
    ),
    # "тирето и думите „второстепенен разпоредител …“ се заличават" (ДВ бр. 15/2013, § 83, ЗЗП
    # чл. 165, ал. 1): the dash before the words goes with them
    (
        regex.compile(
            r"(?<!„)тирето\s+и\s+(?P<w>думите|думата)\s+„(?P<y>(?:[^„“]|„[^„“]*“)+)“\s+се\s+"
            r"заличава(?:т)?\b"
        ),
        r"\g<w> „– \g<y>“ се заличават",
    ),
]


#: "изречение първо думата „едномесечен“ се заменя с „двумесечен“ и изречение трето се отменя"
#: (ДВ бр. 18/2003, § 8, т. 2, ЗННД чл. 14, ал. 4): the repealed sentence was dropped
_WORDS_THEN_SENTENCE_RE = regex.compile(
    r",?\s+(?:изречение\s+(?P<n>[а-я]+)\s+)?(?P<e>(?:думите|думата)\s+„(?:[^„“]|„[^„“]*“)+“\s+"
    r"се\s+заменя(?:т)?\s+(?:с|със)\s+„(?:[^„“]|„[^„“]*“)+“),?\s+(?:и|а)\s+изречение\s+"
    r"(?P<d>[а-я]+)\s+се\s+(?P<v>отменя|заличава)\b"
)
_SENTENCE_ORDER = ("първо", "второ", "трето", "четвърто", "пето", "шесто", "седмо")


def _sentence_first(m: regex.Match[str]) -> str:
    """The same two orders, the repealed sentence named first: that form is read. Only where
    it comes after the sentence whose words change, whose number then stays."""
    n, d = m["n"], m["d"]
    if d not in _SENTENCE_ORDER or (
        n and (n not in _SENTENCE_ORDER or _SENTENCE_ORDER.index(n) >= _SENTENCE_ORDER.index(d))
    ):
        return str(m[0])
    return f" изречение {d} се {m['v']} и {f'в изречение {n} ' if n else ''}{m['e']}"


#: quoted words, with quotes inside them
_QW = r"„(?:[^„“]|„[^„“]*“)+“"
_THE_WORDS = r"(?:думите|думата|числото|цифрата|абревиатурата|изразът)"


def _close(x: str, mark: str) -> str:
    """The words, ending with the mark of the text they now end."""
    return x if mark != "." or x.endswith((".", ";", ":", ".“")) else f"{x}."


def _lost_mark(m: regex.Match[str]) -> str:
    mark = "." if m["m"].lower() == "точката" else ","
    a, x = m["a"][1:-1], m["x"][1:-1]
    comma = "," if m["k"] else ""
    return f"думите „{a}{mark}“ се заменят с „{a}{comma} {_close(x, mark)}“"


#: What is ordered of a mark beside the words, and was dropped in silence although the rest of the
#: order was carried out (:mod:`murtvi.amend.accounted`): each in a form that is read whole.
_AFTER_THEM = r"след\s+(?:тях|нея|него)"
_BEFORE_THEM = r"пред\s+(?:тях|нея|него)"
_MARKS = {"тирето": " – ", "наклонената черта": "/", "запетаята": ", "}
_CALLED = r"(?:думите|думата|числото|цифрата|абревиатурата|съкращението|изразът)"


def _mark_struck(m: regex.Match[str]) -> str:
    mark = _MARKS[" ".join(m["m"].split())]
    x = m["x"][1:-1]
    x = f"{mark.lstrip()}{x}" if m["p"] == "пред" else f"{x}{mark.rstrip()}"
    return f"думите „{x}“ се заличават"


def _after_conj(m: regex.Match[str]) -> str:
    """ "след думите „А“ съюзът „и“ се заменя със запетая и се добавя „Б“": what the conjunction
    joined goes on after „Б“, with a comma, unless „Б“ ends with a conjunction of its own or with
    the first word of what follows ("… оръжия и изстреляните" before "боеприпаси", ДВ бр. 37/2019,
    § 34, ЗОБВВПИ чл. 95а)."""
    a, x = m["a"][1:-1], m["x"][1:-1]
    own = r"(?:\s(?:и|или)(?:\s\w+(?:ите|ата|ото|ия|ият))?|\s(?:със?|с|във?|в|на|по|за|от)|[,;.:])$"
    more = "" if regex.search(own, x) else ","
    return f"думите „{a} {m['c']}“ се заменят с „{a}, {x}{more}“"


_BESIDE_REWRITES: list[tuple[regex.Pattern[str], Any]] = [
    # "и се съдава изречение трето", "добавя се ново изречениевторо" (ДВ бр. 24/2010, § 64, ППЗАДС)
    (regex.compile(r"\bсъдава\b"), "създава"),
    (regex.compile(r"\bизречение(?=(?:първо|второ|трето|четвърто|пето)\b)"), "изречение "),
    (
        regex.compile(r"\bдобавя\s+се\s+ново\s+(?=изречение\s+\w+\s*:)"),
        "създава се ново ",
    ),
    # "се добавя “, както и другите …“" (ДВ бр. 8/2007, § 50, ППЗАДС): a closing quote opens
    (regex.compile(r"(?<=се\s+добавят?\s)“(?=,\s*\w)"), "„"),
    # "се добавя абревиатурата „ЕИК“" (ДВ бр. 94/2024, § 10, ППЗДФИ)
    (
        regex.compile(r"(?P<v>\bсе\s+добавят?)\s+(?:абревиатурата|съкращението)\s+(?=„)"),
        r"\g<v> ",
    ),
    # "тирето, думите „заместник-министри …“ и запетаята след тях се заличават" (ДВ бр. 66/2026, §
    # 18, ППЗТМТМ чл. 38)
    (
        regex.compile(
            rf"\bтирето,\s+{_CALLED}\s+(?P<x>{_QW})\s+и\s+запетаята\s+след\s+(?:тях|нея|него)\s+"
            r"се\s+заличават?\b"
        ),
        lambda m: f"думите „– {m['x'][1:-1]},“ се заличават",
    ),
    # "последната запетая и думите „прилагана към 1 януари 2016 г.“ се заличават" (ДВ бр. 3/2019, §
    # 20, ППЗДДС § 1)
    (
        regex.compile(
            rf"\bпоследната\s+запетая\s+и\s+{_CALLED}\s+(?P<x>{_QW})\s+се\s+заличават?\b"
        ),
        lambda m: f"думите „, {m['x'][1:-1]}“ се заличават",
    ),
    # "думата „имоти“ и тирето след нея се заличават" (ДВ бр. 87/2010, § 3, ЗДС чл. 6), "числото
    # „16“ и тирето пред него се заличават" (бр. 24/2019, § 4, ЗЗДет чл. 46), "думата „постоянен“ и
    # наклонената черта след нея" (бр. 34/2017, § 27, ППЗСПД)
    (
        regex.compile(
            rf"\b{_CALLED}\s+(?P<x>{_QW})\s+и\s+(?P<m>тирето|наклонената\s+черта)\s+(?P<p>пред|след)\s+"
            r"(?:тях|нея|него)\s+се\s+заличават?\b"
        ),
        _mark_struck,
    ),
    # "тирето и думите „второстепенен разпоредител …“ се заменят с „на бюджетна издръжка“" (ДВ бр.
    # 15/2013, § 22, ЗОВСРБ чл. 105), "запетаята и думите „която обхваща“ се заменят със „за“" (бр.
    # 29/2023, ППЗСПД чл. 11)
    (
        regex.compile(
            rf"(?<!\bслед\s+{_CALLED}\s+{_QW}\s+)(?<!„)\b(?P<m>тирето|запетаята)\s+и\s+{_CALLED}\s+(?P<x>{_QW})"
            r"\s+(?=се\s+заменят?\s+с)"
        ),
        lambda m: f"думите „{_MARKS[m['m']].lstrip()}{m['x'][1:-1]}“ ",
    ),
    # "след думата „ученик“ наклонената черта и думата „ученичка“ се заличават" (ДВ бр. 34/2017, §
    # 28, ППЗСПД)
    (
        regex.compile(
            rf"\b[Сс]лед\s+{_CALLED}\s+(?P<a>{_QW})\s+(?P<m>тирето|наклонената\s+черта)\s+и\s+{_CALLED}\s+"
            rf"(?P<x>{_QW})\s+се\s+заличават?\b"
        ),
        lambda m: (
            f"думите „{m['a'][1:-1]}{_MARKS[' '.join(m['m'].split())]}{m['x'][1:-1]}“ се заменят с "
            f"{m['a']}"
        ),
    ),
    # "в началото се добавя думата „съхраняват“ и след нея се поставя запетая" (ДВ бр. 122/1997,
    # § 55, ППЗСПЗЗ чл. 60)
    (
        regex.compile(
            r"(?P<h>\bв\s+началото\s+се\s+добавят?\s+(?:(?:думите|думата)\s+)?„[^„“]+)“\s+и\s+след\s+"
            r"(?:нея|тях)\s+се\s+поставя\s+запетая"
        ),
        r"\g<h>,“",
    ),
    # "цифрата „5“ се заменя с цифрата „2“" (ДВ бр. 28/1996, § 8, ЗВО § 11)
    (regex.compile(r"(?P<v>\bсе\s+заменя\s+с(?:ъс)?)\s+(?:цифрата|числото)\s+(?=„)"), r"\g<v> "),
    # "думата „кризи“ и запетаята се заличават" (ДВ бр. 35/2009, § 13, ЗЕС чл. 20): the one after it
    (
        regex.compile(rf"(?P<h>\b{_CALLED}\s+{_QW}\s+и\s+запетаята)\s+(?=се\s+заличават?\b)"),
        r"\g<h> след нея ",
    ),
    # "след думата „оценяват“ се добавя „само“ и запетаята се заличава" (ДВ бр. 62/2015, § 3, ЗООС
    # чл. 85)
    (
        regex.compile(
            rf"\bслед\s+{_CALLED}\s+(?P<a>{_QW})\s+се\s+добавя\s+(?P<x>{_QW})\s+и\s+запетаята\s+се\s+заличава\b"
        ),
        lambda m: f"думите „{m['a'][1:-1]},“ се заменят с „{m['a'][1:-1]} {m['x'][1:-1]}“",
    ),
    # "запетаята след думата „лечебните“, както и думите „санаториалните и профилактичните“ се
    # заличават" (ДВ бр. 98/2016, § 81, ЗОВСРБ чл. 226г)
    (
        regex.compile(
            rf"\bзапетаята\s+след\s+{_CALLED}\s+(?P<a>{_QW}),\s+както\s+и\s+{_CALLED}\s+(?P<x>{_QW})\s+се\s+"
            r"заличават\b"
        ),
        lambda m: f"думите „{m['a'][1:-1]}, {m['x'][1:-1]}“ се заменят с {m['a']}",
    ),
    # "запетаята след думата „надзор“ се заменя с тире" (ДВ бр. 103/2012, § 82, ЗКФН чл. 27)
    (
        regex.compile(rf"\bзапетаята\s+след\s+{_CALLED}\s+(?P<a>{_QW})\s+се\s+заменя\s+с\s+тире\b"),
        lambda m: f"думите „{m['a'][1:-1]},“ се заменят с „{m['a'][1:-1]} –“",
    ),
    # "запетаята и текстът след думите „държавни служители“ се заличават" (ДВ бр. 99/2001, § 8, ЗА
    # (1998) чл. 28)
    (
        regex.compile(
            rf"\bзапетаята\s+и\s+текстът\s+след\s+(?P<w>{_CALLED}\s+{_QW})\s+се\s+заличават\b"
        ),
        r"след \g<w> запетаята и текстът до края се заличават",
    ),
    # "след думата „страната“ вместо съюза „или“ се поставя запетая" (ДВ бр. 27/2000, § 18, ЗЧАВ чл.
    # 34)
    (
        regex.compile(r"\bвместо\s+съюза\s+(?P<c>„[^„“]+“)\s+се\s+поставя\s+запетая\b"),
        r"съюзът \g<c> се заменя със запетая",
    ),
    # "след думата „складодържатели“ се поставя запетая и се заличава „и“" (ДВ бр. 8/2007, § 50,
    # ППЗАДС чл. 73)
    (
        regex.compile(
            rf"\bслед\s+{_CALLED}\s+(?P<a>{_QW})\s+се\s+поставя\s+запетая\s+и\s+се\s+заличава\s+"
            r"(?:съюзът\s+)?„(?P<c>и|или)“"
        ),
        lambda m: f"думите „{m['a'][1:-1]} {m['c']}“ се заменят с „{m['a'][1:-1]},“",
    ),
    # "между числата „2, 4“ се поставя съюзът „и“" (ДВ бр. 103/1993, § 14, ТЗ чл. 137)
    (
        regex.compile(
            r"\bмежду\s+числата\s+„(?P<a>\d+),\s*(?P<b>\d+)“\s+се\s+поставя\s+съюзът\s+„и“"
        ),
        r"думите „\g<a>, \g<b>“ се заменят с „\g<a> и \g<b>“",
    ),
    # "след думата „среда“ се поставя съюзът „и“" (ДВ бр. 34/2016, § 15, ППЗОЗЗ чл. 37)
    (regex.compile(r"\bсе\s+поставя\s+(?:съюзът|съюза)\s+(?=„)"), "се добавя "),
    # "се заменят с „притежаващи …“ и пред и след тях се поставя запетая" (ДВ бр. 27/2026, § 12, КСО
    # чл. 122в)
    (
        regex.compile(
            rf"(?P<h>\bсе\s+заменят?\s+с(?:ъс)?\s+)(?P<y>{_QW})\s+и\s+пред\s+и\s+{_AFTER_THEM}\s+се\s+поставя\s+"
            r"запетая\b"
        ),
        lambda m: f"{m['h']}„, {m['y'][1:-1]},“",
    ),
    # the same after the new words only, with names in quotes in the old ones (ДВ бр. 13/2017, § 52,
    # ЗКС чл. 15; бр. 65/2019, § 1, ППЗСП)
    (
        regex.compile(
            rf"(?P<h>\b{_CALLED}\s+{_QW}\s+се\s+заменят?\s+с(?:ъс)?\s+)(?P<y>{_QW})\s+и\s+{_AFTER_THEM}\s+се\s+"
            r"поставя\s+запетая\b"
        ),
        lambda m: f"{m['h']}„{m['y'][1:-1]},“",
    ),
    # "след думите „решение на“ се добавя „ДЕЛК“ и се поставя наклонена черта" (ДВ бр. 41/2010, §
    # 43, ППЗСПД); "след думите „младши сержант“ се поставя наклонена черта и се добавя „старшина II
    # степен“, а след думата „сержант“ – „старшина I степен“" (бр. 53/2011, § 42, ППЗОВСРБ)
    (
        regex.compile(
            rf"(?P<h>\bсе\s+добавя\s+)(?P<x>{_QW})\s+и\s+се\s+поставя\s+наклонена\s+черта\b"
        ),
        lambda m: f"{m['h']}„{m['x'][1:-1]}/“",
    ),
    (
        regex.compile(
            rf"\bсе\s+поставя\s+наклонена\s+черта\s+и\s+се\s+добавя\s+(?P<x>{_QW}),\s+а\s+"
            rf"(?P<a>след\s+{_CALLED}\s+{_QW})\s+[–-]\s+(?P<y>{_QW})"
        ),
        lambda m: f"се добавя „/{m['x'][1:-1]}“, а {m['a']} се добавя „/{m['y'][1:-1]}“",
    ),
    (
        regex.compile(rf"\bсе\s+поставя\s+наклонена\s+черта\s+и\s+се\s+добавя\s+(?P<x>{_QW})"),
        lambda m: f"се добавя „/{m['x'][1:-1]}“",
    ),
    # "след думата „инфраструктура“ се поставя тире и думите „…“ се заменят" (ДВ бр. 104/2020, § 35,
    # ЗМПВВППРБ чл. 115м)
    (
        regex.compile(
            rf"\bслед\s+{_CALLED}\s+(?P<a>{_QW})\s+се\s+поставя\s+тире\b(?!,?\s+(?:и\s+се\s+добавя|добавя\s+се))"
        ),
        lambda m: f"думите {m['a']} се заменят с „{m['a'][1:-1]} –“",
    ),
    # "в началото се добавя „за чуждестранно лице“ и се поставя тире" (ДВ бр. 18/2021, § 17, ЗФИ чл.
    # 20)
    (
        regex.compile(
            rf"(?P<h>\bв\s+началото\s+се\s+добавя\s+)(?P<x>{_QW})\s+и\s+се\s+поставя\s+тире\b"
        ),
        lambda m: f"{m['h']}„{m['x'][1:-1]} –“",
    ),
    # "… се заличават и накрая се поставя двоеточие" (ДВ бр. 80/2023, § 6, ЗЕУ чл. 5)
    (
        regex.compile(r"\bнакрая\s+се\s+поставя\s+двоеточие\b(?!\s+и\s+се\s+добавя)"),
        "накрая се добавя „:“",
    ),
    # "накрая точката се заменя със запетая и се добавя „а в случаите по …“" (ДВ бр. 62/2010, § 1,
    # ЗСПЗЗ чл. 10б), "накрая точката и запетаята се заменя със запетая …" (бр. 100/1997, ППЗОЗЗ),
    # "В т. 1 точката и запетаята се заменят със запетая и се добавя изразът …" (бр. 61/1994,
    # ППЗУПГМЖСВ), "накрая точката се заменя с точка и запетая …" (бр. 60/2008, § 19, ППЗНЗ)
    (
        regex.compile(
            rf"(?<!\bслед\s+{_CALLED}\s+{_QW}\s+)(?:\bнакрая\s+(?:точката\s+и\s+запетаята|точката)|"
            r"\bточката\s+и\s+запетаята)\s+се\s+заменят?\s+с(?:ъс)?\s+(?P<n>точка\s+и\s+запетая|запетая)\s+и\s+"
            rf"се\s+добавят?\s+(?:{_CALLED}\s+)?(?!„(?:и|или|както\s+и)“)(?P<x>{_QW})"
        ),
        lambda m: f"накрая се добавя „{',' if m['n'] == 'запетая' else ';'} {m['x'][1:-1]}“",
    ),
    # "след думите „Министерството на вътрешните работи“ съюзът „и“ се заменя със запетая и се
    # добавя „заместник-председател …“" (ДВ бр. 43/2008, § 1, ЗКНВП чл. 10), "съюзът „и“ се
    # заличава, поставя се запетая и се добавя „на началника …“ или“" (ППЗИНЗС чл. 291)
    (
        regex.compile(
            rf"\bслед\s+{_CALLED}\s+(?P<a>{_QW})\s+съюзът\s+„(?P<c>и|или)“\s+се\s+(?:заменя\s+със\s+запетая|"
            r"заличава,?\s+(?:и\s+)?(?:поставя\s+се|се\s+поставя)\s+запетая)\s+и\s+се\s+добавят?\s+"
            rf"(?P<x>{_QW})(?!\s*,?\s*(?:и\s+)?„)"
        ),
        _after_conj,
    ),
    # "се поставя запетая, добавя се „… услуги „препоръка“ и „обявена стойност“ и се поставя
    # запетая" (ДВ бр. 53/2019, § 26, ЗПУ чл. 35): one closing quote for both
    (
        regex.compile(
            r"\bсе\s+поставя\s+запетая(?:\s+и\s+се\s+добавя|,\s+добавя\s+се)\s+"
            r"„(?P<y>[^„“]+(?:„[^„“]+“[^„“]+)*„[^„“]+“)“?\s+и\s+се\s+поставя\s+запетая\b"
        ),
        r"се поставя запетая и се добавя „\g<y>,“",
    ),
]


#: Orders of which a part was read and the rest dropped, with no failed step (curation, wave 2,
#: ``scripts/curation-audit.py silent``), written in the form that is read whole.
_WHOLE_REWRITES: list[tuple[regex.Pattern[str], Any]] = [
    # "думите „специализираните органи …“ и тирето след тях се заличават" (ДВ бр. 64/2007, § 29,
    # ЗЛОД чл. 42)
    (
        regex.compile(r"\bдумите\s+„(?P<a>[^„“]+)“\s+и\s+тирето\s+след\s+тях\s+се\s+заличават\b"),
        r"думите „\g<a> –“ се заличават",
    ),
    # "след думата „активи“ се заличават думите „или икономически ресурси“" (ДВ бр. 49/2025, §
    # 14, ЗМСФТРОМУ), "се добавя съюза „или“" (бр. 45/2012, ЗОбС), "абревиатурите „…“ се
    # заменят" (бр. 105/2011, ЗЕС): one word for each
    (regex.compile(r"\bабревиатурите\s+(?=„)"), "думите "),
    (
        regex.compile(rf"(?P<v>\bсе\s+добавят?)\s+(?:съюза|съюзът|изразът|изразите)\s+(?={_QW})"),
        r"\g<v> ",
    ),
    # "а след „Дирекция“ се добавя" (ДВ бр. 105/2005, § 18, ЗМ (1998) чл. 211б; the lists of
    # ЗКВНВП, бр. 22/2010)
    (regex.compile(r"\bслед\s+(?=„[^„“]{2,}“\s+се\s+(?:добавя|поставя))"), "след думите "),
    # "точката след думата „наказания“ се заличава, поставя се запетая и се добавя „…“" (ДВ бр.
    # 88/2020, § 18, ИК чл. 498; the word itself was struck out), "запетаята след думата
    # „благоустройството“ се заличава и се добавя „…“" (бр. 96/2004, ЗГР), "след думите „…“
    # запетаята се заличава и се добавя „…“" (бр. 12/2015, ЗПЗП)
    (
        regex.compile(
            rf"(?:(?P<m>точката|запетаята)\s+след\s+{_THE_WORDS}\s+(?P<a>{_QW})|след\s+{_THE_WORDS}"
            rf"\s+(?P<a>{_QW})\s+(?P<m>точката|запетаята))\s+се\s+заличава"
            r"(?P<k>,?\s+(?:и\s+)?(?:поставя\s+се|се\s+поставя)\s+запетая)?,?\s+(?:и\s+)?"
            rf"(?:се\s+добавят?|добавят?\s+се)\s+(?:(?:думите|думата)\s+)?(?P<x>{_QW})"
        ),
        _lost_mark,
    ),
    # "след думата „проектиране“ запетаята се заличава и думите …" (ДВ бр. 49/2014, ЗГК)
    (
        regex.compile(
            rf"\bслед\s+{_THE_WORDS}\s+„(?P<a>[^„“]+)“\s+запетаята\s+се\s+заличава\b"
            r"(?!,?\s+(?:и|а)\s+(?:текстът|изразът|думите\s+до))"
        ),
        r"думите „\g<a>,“ се заменят с „\g<a>“",
    ),
    # "а накрая точката се заличава и се добавя „…“" (ДВ бр. 10/2006, § 8, ЗА чл. 18)
    (
        regex.compile(r"\bнакрая\s+точката\s+се\s+заличава\s+и\s+се\s+добавя\b"),
        "накрая се добавя",
    ),
    # "думите „А“ се заменят с „Б“, поставя се запетая след тях и се добавя „В“" (ДВ бр. 64/2007, §
    # 30, ЗБР чл. 8), "… с „Б“ и след нея се добавя „В“" (бр. 99/2003, ЗАП), "… с „Б“ и се добавя
    # „В“" (бр. 27/2000, ЗЧАВ): the added words follow the new ones
    (
        regex.compile(
            rf"(?P<h>\bсе\s+заменят?\s+с(?:ъс)?\s+)(?P<b>{_QW})"
            r"(?P<k>,?\s+(?:и\s+)?(?:(?:след\s+(?:тях|нея|него)\s+)?се\s+поставя|поставя\s+се)\s+"
            r"запетая(?:\s+след\s+(?:тях|нея|него))?)?"
            rf",?\s+и\s+(?:след\s+(?:тях|нея|него)\s+)?се\s+добавя\s+(?P<x>{_QW})(?!\s*,\s*„)"
        ),
        lambda m: f"{m['h']}„{m['b'][1:-1]}{',' if m['k'] else ''} {m['x'][1:-1]}“",
    ),
    # "след думите „А“ съюзът „и“ се заличава и се добавя „Б“" (ДВ бр. 43/2002, § 60, ЗДвП чл. 171;
    # бр. 14/2017, ППЗИНЗС)
    (
        regex.compile(
            rf"\bслед\s+{_THE_WORDS}\s+(?P<a>{_QW})\s+(?:съюзът|предлогът)\s+„(?P<c>[^„“]+)“\s+се\s+"
            rf"заличава\s+и\s+се\s+добавя\s+(?P<x>{_QW})"
        ),
        lambda m: f"думите „{m['a'][1:-1]} {m['c']}“ се заменят с „{m['a'][1:-1]} {m['x'][1:-1]}“",
    ),
    # "след думите „третото лице“ се поставя запетая, добавя се „…“" (ДВ бр. 71/2026, § 37,
    # ЗДКИСДПКИ чл. 233)
    (
        regex.compile(rf"\bсе\s+поставя\s+запетая,\s+добавя(?P<t>т?)\s+се\s+(?={_QW})"),
        r"се поставя запетая и се добавя\g<t> ",
    ),
    # "думите „ал. 11“ се заменят с „чл. 24б, ал. 7“, след което се поставя запетая" (ДВ бр.
    # 16/2024, § 7, ЗОЗЗ чл. 38)
    (
        regex.compile(
            rf"(?P<h>\bсе\s+заменят?\s+с(?:ъс)?\s+)(?P<b>{_QW}),?\s+след\s+ко(?:е|и)то\s+се\s+"
            r"поставя\s+запетая\b"
        ),
        lambda m: f"{m['h']}„{m['b'][1:-1]},“",
    ),
    # "думите „А“, съответно „Б“ се заменят с „В“" (ДВ бр. 27/2016, § 12, ЗМСФТРОМУ)
    (
        regex.compile(rf"(?P<w>\bдумите\s+{_QW}),\s+съответно\s+(?={_QW}\s+се\s+заменят\s+с)"),
        r"\g<w> и ",
    ),
    # "запетаята пред думата „освен“ се заличава": the word was struck out with it
    (
        regex.compile(rf"\bзапетаята\s+пред\s+{_THE_WORDS}\s+„(?P<a>[^„“]+)“\s+се\s+заличава\b"),
        r"думите „, \g<a>“ се заменят с „\g<a>“",
    ),
    # "след числото „13“ се поставя запетая и думите „…“ се заменят" (ДВ бр. 94/2018, § 3, ЗАвПСП
    # чл. 25а)
    (
        regex.compile(r"\bслед\s+(?:числото|цифрата|абревиатурата)\s+(?=„[^„“]+“\s+се\s+поставя)"),
        "след думите ",
    ),
    # "накрая точката се заменя със запетая и се добавя „…. Авторът …“" (ДВ бр. 28/2000, § 4,
    # ЗАвПСП чл. 20), "„подал …, а когато … — в приход …“" (бр. 112/2003, § 13, ЗМДТ чл. 61е):
    # added words with a stop or a dash in them
    (
        regex.compile(
            r"\bнакрая\s+точката\s+се\s+заменя\s+със?\s+запетая\s+и\s+се\s+добавя\s+"
            r"„(?P<x>[^„“]*(?:\.\s+\p{Lu}|\s—\s)[^„“]*)“"
        ),
        r"накрая се добавя „, \g<x>“",
    ),
    # "а пред думата „комисията“ се поставя запетая" (ДВ бр. 63/2025, § 75, КЗ чл. 564)
    (
        regex.compile(rf"\bпред\s+{_THE_WORDS}\s+„(?P<a>[^„“]+)“\s+се\s+поставя\s+запетая\b"),
        r"думите „\g<a>“ се заменят с „, \g<a>“",
    ),
    # "а изречението „…“ се заличава" (ДВ бр. 54/2002, § 7, ЗЧРБ чл. 28а)
    (
        regex.compile(rf"\bизречението\s+(?P<q>{_QW})\s+се\s+заличава\b"),
        r"думите \g<q> се заличават",
    ),
    # "думите „със закон“ се заменят „с нормативен акт“" (ДВ бр. 24/2006, § 16, ЗА (1998) чл. 36):
    # the preposition is of the new words, as it is of the old
    (
        regex.compile(r"(?P<h>„с(?:ъс)?\s(?:[^„“]|„[^„“]*“)+“\s+се\s+заменят?)\s+(?=„с(?:ъс)?\s)"),
        r"\g<h> с ",
    ),
    # "в началото на второто изречение се добавя „…“ и се поставя запетая" (ДВ бр. 49/2025, § 15,
    # ЗМСФТРОМУ чл. 9)
    (
        regex.compile(
            r"\bв\s+началото\s+на\s+(?:(?P<n>първо|второ|трето|четвърто|пето)то\s+изречение|"
            r"изречение\s+(?P<n>първо|второ|трето|четвърто|пето))\s+се\s+добавя\s+"
            r"„(?P<x>[^„“]+)“\s+и\s+се\s+поставя\s+запетая"
        ),
        r"в изречение \g<n> в началото се добавя „\g<x>,“",
    ),
    # "а думата „режим“ навсякъде се заличава" (ДВ бр. 94/2019, § 42, ЗЕС чл. 17)
    (
        regex.compile(
            rf"(?P<w>\b(?:думите|думата)\s+{_QW})\s+навсякъде\s+(?=се\s+(?:заличава|заменя))"
        ),
        r"навсякъде \g<w> ",
    ),
    # "думите „А“ се заменят с „Б“ и запетаята пред тях (след тях) се заличава" (ДВ бр. 26/2025, §
    # 26, ЗДДФЛ чл. 66; бр. 20/2021, ЗЕС чл. 75)
    (
        regex.compile(
            r"\b(?:думите|думата)\s+„(?P<a>[^„“]+)“\s+се\s+заменят?\s+с(?:ъс)?\s+„(?P<b>[^„“]+)“\s+и\s+"
            r"запетаята\s+(?P<p>пред|след)\s+(?:тях|нея)\s+се\s+заличава\b"
        ),
        lambda m: (
            f"думите „, {m['a']}“ се заменят с „{m['b']}“"
            if m["p"] == "пред"
            else f"думите „{m['a']},“ се заменят с „{m['b']}“"
        ),
    ),
    # "накрая думите „…“ се заличават и се добавя „…“" (the words struck out end the text)
    (
        regex.compile(
            rf"\bнакрая\s+(?P<w>{_THE_WORDS}\s+{_QW})\s+се\s+заличават?\s+и\s+се\s+добавят?\s+"
            rf"(?={_QW})"
        ),
        r"\g<w> се заличават и накрая се добавя ",
    ),
    # "след думата „изисквания“ текстът до края се заличава и се добавя „…“" (ДВ бр. 53/2002, § 21,
    # ЗВО), "след думата „поименни“ се добавя „и безналични“, поставя се точка и текстът до края се
    # заличава" (бр. 47/2002, § 2, ЗОСОИ), "… се поставя запетая, добавя се „…“ и текстът докрая
    # се заличава" (бр. 96/2002, § 9, ЗПЗП): one new end
    (
        regex.compile(
            rf"(?P<h>\bслед\s+{_THE_WORDS}\s+{_QW})\s+текстът\s+до\s*края\s+се\s+заличава\s+и\s+се\s+"
            rf"добавя\s+(?P<x>{_QW})"
        ),
        r"\g<h> се добавя \g<x> и текстът докрая се заличава",
    ),
    (
        regex.compile(
            rf"(?P<h>\bслед\s+{_THE_WORDS}\s+{_QW})(?:(?P<k>\s+се\s+поставя\s+запетая\s*(?:,|и))\s+"
            rf"(?:се\s+добавя|добавя\s+се)\s+(?P<x>{_QW})|\s+се\s+добавя\s+(?P<x>{_QW}),\s+"
            r"поставя\s+се\s+точка)\s+и\s+"
            r"текстът\s+до\s*края\s+се\s+заличава\b"
        ),
        lambda m: (
            f"{m['h']} се добавя „{', ' if m['k'] else ''}{m['x'][1:-1]}“ и текстът докрая се "
            "заличава"
        ),
    ),
    # "думите „се включват …“ се заличават и се добавя изразът „се обособяват …“" (ДВ бр. 62/1992,
    # § 3, ЗУПГМЖСВ): no other place is named for the new words
    (
        regex.compile(
            rf"(?P<w>\b{_THE_WORDS}\s+{_QW})\s+се\s+заличават?\s+и\s+се\s+добавят?\s+"
            rf"(?:(?:изразът|думите|думата)\s+)?(?={_QW})"
        ),
        r"\g<w> се заменят с ",
    ),
    # "след съкращението „ВМП“ се поставя запетая, съюзът „и“ се заличава" (ДВ бр. 7/2013, § 128,
    # ЗВД чл. 350)
    (
        regex.compile(
            rf"\bслед\s+(?:{_THE_WORDS}|съкращението)\s+„(?P<a>[^„“]+)“\s+се\s+поставя\s+запетая"
            r"(?:,|\s+и)\s+съюзът\s+„(?P<c>и|или)“\s+се\s+заличава\b(?!\s+и\s+се\s+добавя)"
        ),
        r"думите „\g<a> \g<c>“ се заменят с „\g<a>,“",
    ),
    # "думите „с обема и“ се заменят с предлога „със“" (ДВ бр. 88/2023, § 48, ЗОП чл. 188)
    (
        regex.compile(r"(?P<h>\bсе\s+заменят?\s+с(?:ъс)?)\s+(?:предлога|съюза)\s+(?=„)"),
        r"\g<h> ",
    ),
    # "се заменят с „информационна система …, поддържана от Държавна агенция „Електронно
    # управление“ и след тях се поставя запетая" (ДВ бр. 94/2019, § 19, ЗЕУ чл. 26): one closing
    # quote for two
    (
        regex.compile(
            r"(?P<h>\bсе\s+заменят?\s+с(?:ъс)?\s+)(?P<b>„[^„“]*„[^„“]*“)“?\s+и\s+след\s+(?:тях|нея)\s+се\s+"
            r"поставя\s+запетая\b"
        ),
        r"\g<h>\g<b>,“",
    ),
    # "след думите „чл. 82“ запетаята и думите „ал. 2“ се заличават" (ДВ бр. 16/2022, § 40, ЗПФИ
    # § 4 ДР): the „ал. 2“ of that citation only
    (
        regex.compile(
            rf"\bслед\s+{_THE_WORDS}\s+„(?P<a>[^„“]+)“\s+запетаята\s+и\s+{_THE_WORDS}\s+„(?P<b>[^„“]+)“"
            r"\s+се\s+заличават?\b"
        ),
        r"думите „\g<a>, \g<b>“ се заменят с „\g<a>“",
    ),
    # "думите „обнародва в „Държавен вестник“ се заменят с „обявява в търговския регистър“ и се
    # поставя точка, а текстът докрая на изречението се заличава" (ДВ бр. 105/2011, § 33, ЗКИ чл.
    # 104)
    (
        regex.compile(
            rf"(?P<h>\bсе\s+заменят?\s+с(?:ъс)?\s+)(?P<b>{_QW})\s*(?:,|и)\s+(?:се\s+поставя|поставя\s+"
            r"се)\s+точка,?\s+(?:а|и)\s+текстът\s+до\s*края(?P<s>\s+на\s+изречението)?\s+се\s+заличава"
        ),
        r"\g<h>\g<b>, а след думите \g<b> текстът докрая\g<s> се заличава",
    ),
]


#: "след думите „контролна точка“ съюзът „и“ се заменя със „запетая“" (ДВ бр. 13/2017, §§ 6 and
#: 7, ППЗАДС): the name of the mark set in quotes; the text took the word
_COMMA_QUOTED_RE = regex.compile(r"(?<=се\s+заменят?\s+с(?:ъс)?\s+)„запетая“")
#: "точката и запетаята след думата „нарушение“ се заменя със запетая и се добавя „като е“" (ДВ
#: бр. 17/2021, § 62, ЗЗК чл. 101, ал. 1, т. 2): the mark, not the word before it
_SEMICOLON_AFTER_RE = regex.compile(
    r"точката\s+и\s+запетаята\s+след\s+(?:думите|думата)\s+„(?P<a>[^„“]+)“\s+се\s+заменят?\s+"
    r"със?\s+запетая(?:\s+и\s+се\s+добавят?\s+(?:(?:думите|думата)\s+)?„(?P<b>[^„“]+)“)?"
)


def _punctuation_as_words(text: str) -> str:
    text = _COMMA_QUOTED_RE.sub("запетая", text)
    text = _SEMICOLON_AFTER_RE.sub(
        lambda m: f"думите „{m['a']};“ се заменят с „{m['a']},{' ' + m['b'] if m['b'] else ''}“",
        text,
    )
    for rx, repl in _BESIDE_REWRITES:
        text = rx.sub(repl, text)
    for rx, repl in _WHOLE_REWRITES:
        text = rx.sub(repl, text)
    text = _WORDS_THEN_SENTENCE_RE.sub(_sentence_first, text)
    for rx, repl in _CURATION_REWRITES:
        text = rx.sub(repl, text)
    text = _WORDS_COMMA_WORDS_DEL_RE.sub(
        lambda m: (
            f"думите „{m['x']}“ и запетаята {m['w']} {m['p']} се заличават, а думите "
            f"„{m['y']}“ се заличават"
        ),
        text,
    )
    text = _COMMA_AND_WORD_DEL_RE.sub(
        lambda m: f"думите „{m['y'] or m['y2'] or m['y3']}“ и запетаята пред тях се заличават",
        text,
    )
    text = _REPLACE_THEN_COMMA_RE.sub(r"\g<head>,“", text)
    text = _COMMA_ADD_COMMA_RE.sub(
        lambda m: (
            f"се поставя запетая и се добавя „{m['y']}{',' if m['c'] else ''}“"
            if m["m"] == "запетая"
            else f"се добавя „– {m['y']}{',' if m['c'] else ''}“"
        ),
        text,
    )
    text = _CONJ_TO_COMMA_RE.sub(r"думата „\g<c>“ се заменя с „,“", text)
    for rx, repl in _PUNCT_REWRITES:
        text = rx.sub(repl, text)
    return text


#: Of several occurrences, the last one is meant ("накрая думата „X“ се заменя …")
LAST_NOTE = "at the end"
#: A reading: in the units named after it (slugs) every occurrence is meant, though ДВ does not
#: say „навсякъде“ (``every`` of an override, export.build)
EVERY_NOTE = "every place in "
#: A reading: in each unit named after it („chl-4/al-2=1“) the occurrence of that number is the one
#: meant (``place`` of an override, export.build)
PLACE_NOTE = "place read in "
#: A heading put after an article further on ("… се поставя след чл. 58"); ``to`` is the article
HEADING_MOVED = "heading moved"
#: A part of an annex taken from the issue's PDF (``parts``, export.build): its heading and lines
ANNEX_PART = "annex part"
#: The note on a change of words given by a reader (``words`` in data/bulk/text-readings.yaml):
#: the new words are ДВ's with their quotation marks as they stand
WORDS_READ = "words read"
#: "Поредни № 151 – 203 стават съответно 153 – 205.": the numbers of rows kept as lines of an
#: annex's text; ``old`` and ``new`` are the first and the last of them
ROWS_RENUMBERED = "rows renumbered"
#: A reading: a part of an annex that stands in one text (``part`` of an override, export.build);
#: ``old`` opens it, ``anchor`` opens what stands after it
TEXT_PART = "part of the text"
_ROWS_RENUMBERED_RE = _rx(
    r"^(?:Досегашните\s+п|П)оредни\s+№\s*(?P<a>\d+)\s*(?P<d>–|-|и)\s*(?P<b>\d+)\s+стават"
    r"(?:\s+съответно)?\s+(?:№\s*)?(?P<c>\d+)\s*(?:–|-|и)\s*(?P<e>\d+)\.?$"
)
_HEADING_MOVED_RE = _rx(
    r"^Наименованието\s+на\s+(?P<head>[^„“]+?)(?:\s+(?P<q>„(?:[^„“]++|(?&qq))*+“))?"
    r"\s+се\s+(?:поставя|премества)\s+след\s+(?P<after>чл\.\s*\d+[а-я]?)\.?$"
)
_EVERY_PAIR = (
    r"(?:думите|думата|числото|числата)\s+(?P<old>„(?:[^„“]|„[^„“]*“)+“)\s+се\s+заменят?\s+"
    r"с(?:ъс)?\s+„(?:[^„“]|„[^„“]*“)+“"
)
_EVERY_FIRST_RE = regex.compile(r"\bнавсякъде\s+" + _EVERY_PAIR, regex.I)
_EVERY_NEXT_RE = regex.compile(r"\s*(?:,|\s+и)\s+" + _EVERY_PAIR)


def _everywhere_lists(text: str) -> list[list[str]]:
    """The words replaced by each list of pairs that „навсякъде“ opens."""
    lists: list[list[str]] = []
    for m in _EVERY_FIRST_RE.finditer(text):
        olds, at = [_unquote(m["old"])], m.end()
        while (nxt := _EVERY_NEXT_RE.match(text, at)) is not None:
            olds.append(_unquote(nxt["old"]))
            at = nxt.end()
        if len(olds) > 1:
            lists.append(olds)
    return lists


#: "относно чл. 360о – 360т"; "§ 34 относно глава тридесет и четвърта „м“ и глава тридесет и
#: четвърта „н“, раздели I и II" (ЗИД на ЗКПО, ДВ бр. 110/2026, § 56)
#: "§ 25, т. 9 относно § 15д, ал. 1, т. 2, ал. 2, 3 и 6" (ДВ бр. 52/2022, ЗДДС): a § of the act
_ABOUT_AT_RE = regex.compile(
    r"\s+относно\s+(?=чл\.|член|глава\s|раздел\s|§\s*\d+[а-я]?,\s*(?:ал|т)\.)"
)
_ABOUT_END_RE = regex.compile(
    r"(?:,\s*(?:и\s+)?|\s+и\s+)(?:§|параграф)|,\s*(?:който|която|което|които)\s"
    r"|\s+влиза(?:т)?\s+в\s+сила|,\s*с\s+изключение|$"
)
#: „§ 43, т. 11 – относно чл. 47, ал. 4, т. 2, която …“ (ДВ бр. 98/2018, § 70, ЗАДС): a point
#: right after „ал. N,“ is a point of that paragraph
_ABOUT_END_POINT_RE = regex.compile(r"(?:(?<!\bал\.\s*\d+[а-я]?),\s*|,\s*и\s+|\s+и\s+)(?=т\.\s*\d)")
#: "параграф 3, т. 2, буква „а“ относно чл. 5, ал. 7, т. 4 и буква „б“, и т. 6, буква „а“" (ДВ
#: бр. 99/2019, § 11, КСО), "буква „а“ относно чл. 24, т. 9, букви „б“ и „в“, т. 3, буква „а“
#: относно …" (бр. 27/2025): after a letter of the §, the list goes on with the next letter or
#: with the next point that has one
_ABOUT_END_LETTER_RE = regex.compile(
    r",?\s+и\s+(?=буква\s+„)|,?\s+и\s+(?=т\.\s*\d+[а-я]?,\s*буква\s+„)"
    r"|(?<=\bт\.\s*\d+[а-я]?\b.*),\s*(?=т\.\s*\d+[а-я]?,\s*буква\s+„)"
)


#: An in-force clause on part of what a unit changes: "буква „а“ по отношение на промяната
#: на размера на глобата от лева в евро, буква „б“ …" (ДВ бр. 27/2026, § 197). The words run
#: to the next unit of the list, or the end of the clause.
PARTIAL_NOTE = "по отношение на"
_PARTIAL_RE = regex.compile(
    r"\s+по\s+отношение\s+на\s+(?P<what>.+?)"
    r"(?=,\s*(?:и\s+)?(?:т\.|§|чл\.|ал\.|параграф|буква|б\.)|\s+и\s+(?:т\.|§|чл\.|буква|б\.)|$)"
)


#: "Изпълнителният директор … издава заповед за одобряване на кадастралната карта …, която
#: влиза в сила от деня на обнародването й" (ДВ бр. 57/2016, § 33, ал. 2, ЗИД на ЗКИР): what
#: comes into force is an order, not the law. The whole law was dated four days early.
_OF_AN_ORDER_RE = regex.compile(
    r"\b(?:заповед(?:та|и|ите)?|разрешени(?:е|ето|я|ята)|решени(?:е|ето|я|ята))\b"
    r"(?:(?!\b[Зз]аконът\b|\b[Пп]остановлението\b)[^§])*(?:,\s*ко(?:я|е|и)то\s*|^)$",
    regex.I,
)


_ABOUT_IN_BRACKETS_RE = regex.compile(r"\s*\((?:само\s+)?относно\s+((?:чл\.|член)[^()]*)\)")


#: "§ 24 – по отношение на чл. 118, ал. 2 и 3" (ДВ бр. 14/2016, § 25, ЗВД), "§ 24 относно отмяна
#: на чл. 40 и 41" (бр. 86/2018, § 141, ЗОП), "§ 103 относно създаването на чл. 172б" (бр. 74/2006,
#: ЗЕ), "§ 1, т. 1, относно разпоредбата по чл. 11, ал. 1, т. 9" (бр. 65/2006, ЗООС): as
#: "относно чл. …"
_ABOUT_SAID_RE = regex.compile(
    r",?\s+(?:[–-]\s*)?(?P<b>\()?(?:(?:в\s+частта\s+)?относно|по\s+отношение\s+на)\s+"
    r"(?:(?:изменени(?:е|ето|ята)|промяната|създаване(?:то)?|отмяна(?:та)?|разпоредб(?:ата|ите))"
    r"\s+(?:в|на|по)\s+(?:нов[аи]?\s+)?)?(?=(?:чл\.|член|ал\.|т\.)\s*\d)"
)
_QUOTED = r"„(?:[^„“]|„[^„“]*“)*“"
_ABOUT_QUOTED_RE = regex.compile(
    r"\s+относно\s+(?:(?:заличаването|замяната|добавянето)\s+на\s+)?"
    rf"(?:думите|думата|числото)\s+{_QUOTED}(?:(?:,|\s+и)\s+(?:думите|думата|числото)\s+{_QUOTED})*"
    # „… относно думите „и отчетните регистри по чл. 124“ се заличават“ и т. 4“ (бр. 110/2026, ЗДДС)
    r"(?:\s+се\s+заличават?“)?(?=(?:,|\s+и)\s+(?:т\.\s*\d|буква\s+„))"
)
_NUMS = r"\d+[а-я]?(?:\s*(?:,|и|[–-])\s*\d+[а-я]?(?!\w))*"
_LETTERS = r"букв[аи]\s+„[а-я]{1,2}“(?:(?:,\s*|\s+и\s+|\s*[–-]\s*)„[а-я]{1,2}“)*"
_ITEMS = rf"т\.\s*{_NUMS}(?:,\s*{_LETTERS})?"
#: „ал. 10 и 11, т. 8“: after two paragraphs the point is not of the last one (ДВ бр. 12/2009, ЗНАП)
_PARAS = rf"ал\.\s*(?:\d+[а-я]?,\s*{_ITEMS}|{_NUMS})"
#: "т. 3 относно ал. 7, т. 5", "т. 4 относно ал. 8, т. 7 и ал. 9, т. 7", "т. 9 относно т. 49 и 50",
#: "буква „е“ – относно т. 71 – 74": the units of the provision a point of the § changes, named
#: without it (ДВ бр. 9/2017, § 28, ЗДвП; бр. 54/2012, § 70, ЗАДС; бр. 105/2014, § 46, ЗКПО)
_ABOUT_INSIDE_RE = regex.compile(
    r"(?:(?<=§\s*\d+[а-я]?)(?=\s+относно\s+(?:ал\.|т\.[^;§]*\sна\s+§))|(?<=\bт\.\s*(?:\d+[а-я]?\s*(?:,|и|[–-])\s*)*\d+[а-я]?)|(?<=\bбуква\s+„[а-я]{1,2}“))"
    r"(?:\s+от\s+преходните\s+и\s+заключителните\s+разпоредби)?"
    r"\s+(?P<in>\()?относно\s+"
    rf"(?P<what>{_PARAS}(?:(?:,\s*|\s+и\s+){_PARAS})*|{_ITEMS})"
    # „относно ал. 9 и 10 на чл. 30“, „т. 20 и 21 на чл. 35, ал. 1“ (ДВ бр. 95/2006, ЗЗВВХВС)
    r"(?:\s+на\s+чл\.\s*\d+[а-я]?(?:,\s*ал\.\s*\d+[а-я]?)?)?"
    r"(?:\s+(?:на\s+§\s*\d+[а-я]?\s+)?от\s+(?:допълнителн|преходн|заключителн)\w+"
    r"(?:\s+и\s+заключителн\w+)?\s+разпоредб\w+(?:\s+на\s+(?:Закона|Кодекса)\s[^,;§]*)?)?"
    r"(?(in)\))(?=\s*(?:$|[;.)])|,?\s*(?:и\s+)?(?:§|[Пп]араграф)|,?\s+ко(?:й|я|е|и)то\b|\s+влиза"
    r"|(?:,\s*(?:и\s+)?|\s+и\s+)(?:т\.\s*(?P<next>\d+)|буква\b))"
)


def inside_spans(clause: str) -> list[tuple[int, int, str]]:
    """The qualifiers of an in-force clause that name paragraphs or points without the article
    ("т. 3 относно ал. 7, т. 5"): (start, end, the words that name them). Which provision they are
    of, the steps of that point tell (``export.build``). A list whose next number may still be its
    own („т. 3 – относно ал. 3, т. 1 – 4, т. 5, буква „а“ и т. 6, и т. 4 – 8“, ДВ бр. 2/2018, § 25,
    ЗДвП) is left alone: a reading of data/bulk/moved-commencements.yaml says what it means."""
    out: list[tuple[int, int, str]] = []
    for m in _ABOUT_INSIDE_RE.finditer(clause):
        if m["next"] is not None and "т." in m["what"]:
            last = max(int(x) for x in regex.findall(r"\d+", m["what"][m["what"].rfind("т.") :]))
            if int(m["next"]) > last:
                continue
        out.append((m.start(), m.end(), m["what"]))
    return out


def about_in_brackets(text: str) -> str:
    """ "параграфи 9 (относно чл. 19, ал. 4), 53, 60 и 66 (относно чл. 98, ал. 5 и 6)" (ДВ бр.
    59/2010, § 77, ЗЛЗ; бр. 101/2009, § 77, ЗЗО): as "§ 9 относно чл. 19, ал. 4, § 53, …". The
    limit was dropped and the whole § waited for the later day."""
    # „§ 6, т. 3 (относно отмяната на чл. 193, ал. 3 …)“ (ДВ бр. 18/2005, ЗВ): in brackets too
    text = _ABOUT_SAID_RE.sub(lambda m: f" {m['b'] or ''}относно ", text)
    while (m := _ABOUT_IN_BRACKETS_RE.search(text)) is not None:
        head, tail = text[: m.start()], text[m.end() :]
        # a number of the list of §§, not of a point's
        kws = regex.findall(r"(?:§+|[Пп]араграф\w*|т\.|точк\w+|ал\.|чл\.|буква)(?=\s)", head)
        num = regex.search(r"(?:§+\s*|[Пп]араграф\w*\s+)?(\d+[а-я]?)$", head)
        if num is not None and kws and (kws[-1][0] == "§" or kws[-1][1:4] == "ара"):
            head = f"{head[: num.start()]}§ {num[1]}"
            tail = regex.sub(r"^(\s*,|\s+и)\s+(?=\d)", r"\1 § ", tail)
        text = f"{head} относно {m[1]}{tail}"
    return text


def about_spans(clause: str) -> list[tuple[int, int]]:
    """The "относно чл. …" qualifiers of an in-force clause, as (start, end) spans. Each
    runs to the next § named ("параграф 19 относно чл. 36а, ал. 5 и § 23 относно …", ЗИД
    на ЗОП, ДВ бр. 86/2018, § 141); after a point ("§ 14, … т. 10 относно чл. 182д, т. 11,
    12 …", ДВ бр. 66/2023, § 46), to the next point too: the list of points goes on."""
    out: list[tuple[int, int]] = []
    for m in _ABOUT_AT_RE.finditer(clause):
        # past the „§“ of a § of the act itself
        end = _ABOUT_END_RE.search(clause, m.end() + 1)
        stop = end.start() if end else len(clause)
        if (
            regex.search(r"\bт\.\s*\d+[а-я]?\s*$", clause[: m.start()])
            and (pt := _ABOUT_END_POINT_RE.search(clause, m.end(), stop)) is not None
        ) or (
            regex.search(r"\bбуква\s+„[а-я]{1,2}“\s*$", clause[: m.start()])
            and (pt := _ABOUT_END_LETTER_RE.search(clause, m.end(), stop)) is not None
        ):
            stop = pt.start()
        out.append((m.start(), stop))
    return out


_POINT_AFTER_DAY_RE = regex.compile(
    r"(?P<day>\bвлизат?\s+в\s+сила\s+(?:от|на)\s+(?:\d{1,2}\s+\p{L}+\s+\d{4}\s*г\.|деня\s+на\s+[^,;.§]{5,70})"
    r"(?:,\s+(?:и\s+)?|\s+и\s+))(?=(?P<of>т\.\s*\d|буква\s+„))"
)


def _same_paragraph(text: str) -> str:
    """ "параграф 34, т. 7, която влиза в сила от 1 януари 2016 г., т. 21, буква „а“ …, която
    влиза в сила от 1 юли 2015 г., и т. 2, …, които …" (ДВ бр. 105/2014, § 46, т. 3, ЗАДС): the
    points after a day are still of § 34, which only the first of them had."""
    shift = 0
    for m in _POINT_AFTER_DAY_RE.finditer(text):
        before = text[: m.start()]
        stop = max(before.rfind(";"), before.rfind("с изключение на"))
        secs = list(regex.finditer(r"(?:§|\b[Пп]араграф)\s*(\d+[а-я]?)(?!\w)", before))
        if not secs or secs[-1].start() < stop:
            continue
        name = f"§ {secs[-1][1]}, "
        if m["of"].startswith("б"):
            own = regex.sub(r"\bотносно\s[^;]*$", "", before[secs[-1].end() :])
            if not (pts := regex.findall(r"\bт\.\s*(\d+[а-я]?)(?!\w)", own)):
                continue
            name += f"т. {pts[-1]}, "
        at = m.end() + shift
        text = text[:at] + name + text[at:]
        shift += len(name)
    return text


_STRAY_AND_RE = regex.compile(r"(след\s+(?:думите|думата)\s+„[^„“]*“)\s+и\s+(се\s+добавя)")
#: "Отменя се чл. 38 от Закона за административните нарушения и наказания (обн., …)." (ДВ
#: бр. 94/1990, § 3): the verb first, the act after the units it repeals
_REPEAL_FIRST_RE = regex.compile(
    r"^Отменя(?P<pl>т)?\s+се\s+(?P<units>.+?)\s+(?:от|на)\s+(?P<act>[А-Я].*?)\.?\s*$"
)
#: "Алинея 2 става ал. 3." (ДВ бр. 12/1996, § 9, т. 2, ЗАНН чл. 34); "Точки 2, 2а, 3 и 4
#: стават съответно т. 3, 4, 5 и 6." (ДВ бр. 63/2006, § 21, ЗППЦК чл. 71, ал. 6):
#: "досегашната" left out
_BARE_RENUMBER_RE = regex.compile(
    r"^(?P<w>Алинеи|Алинея|Ал\.|Точки|Точка|Т\.)\s*(?=\d+[а-я]?(?:(?:,\s*|\s+и\s+)\d+[а-я]?)*"
    r"\s+(?:става|стават)\s+(?:съответно\s+)?(?:ал|т)\.)"
)
#: "Параграф 8 от преходните и заключителните разпоредби става § 16." (ДВ бр. 28/1992, § 37,
#: ЗСПЗЗ); "Параграф 18 става § 19." (бр. 48/1993, § 6); "Член 10а става чл. 10в и се изменя
#: така:" (бр. 28/1992, § 11, after its § 9 created a new чл. 10а): "досегашният" left out
_BARE_SEC_RENUMBER_RE = regex.compile(
    r"^(?P<w>Параграф|Член)\s+(?=\d+[а-я]?\s+(?:от\s+[^„“]*?разпоредби\s+)?става\s+"
    r"(?:§|параграф|чл\.|член)\s*\d)"
)
#: "Параграфи 16 и 17 стават съответно § 18 и 19." (ДВ бр. 61/1994, § 17, т. 3); "Параграфи 18
#: и 19 стават § 19 и 20." (бр. 23/1995, ППЗУПГМЖСВ)
_BARE_SECS_RENUMBER_RE = regex.compile(
    r"^Параграфи\s+(?=\d+[а-я]?(?:(?:,\s*|\s+и\s+)\d+[а-я]?)+\s+стават\s+(?:съответно\s+)?§\s*\d)"
)
#: "1. Параграф 5 се изменя и допълва, както следва: / а) създават се нови ал. 1 и 2:" (ДВ бр.
#: 61/1994, § 16, ППЗУПГМЖСВ): no new text follows, but the changes: read as "В § 5 се правят
#: следните изменения и допълнения:"
_CHANGED_AS_FOLLOWS_RE = regex.compile(
    r"^(?P<w>Параграф|Член|Алинея|Точка)\s+(?P<n>\d+[а-я]?)\s+се\s+изменя\s+и\s+(?:се\s+)?допълва,?\s+"
    r"както\s+следва\s*:\s*$"
)
#: "В ал. 1 на § 4а думите …" (ДВ бр. 105/1992, § 1, ЗСПЗЗ), "В ал. 2 на чл. 5 след думите …",
#: "Точка 2 на ал. 1 се изменя така:" (бр. 62/1992, ЗУЖВГМЖСВ): the unit of the unit named
#: after it, read as "§ 4а, ал. 1"
_UNIT_ON_UNIT_RE = regex.compile(
    r"(?<![\w.])(?P<x>(?:[Аа]л\.|[Аа]линея|[Тт]\.|[Тт]очка)\s*\d+[а-я]?)\s+на\s+"
    r"(?P<y>(?:чл\.|член|§|ал\.)\s*\d+[а-я]?(?:,\s*ал\.\s*\d+[а-я]?)?)(?![\w.]*\s+на\s+(?:чл|§))"
)
_UNIT_WORD = {"алинея": "ал.", "точка": "т.", "член": "чл."}


def _unit_on_unit(text: str) -> str:
    """Before the first quote only: the new text keeps its words."""
    q = text.find("„")
    head, tail = (text, "") if q < 0 else (text[:q], text[q:])
    for _ in range(3):
        new = _UNIT_ON_UNIT_RE.sub(lambda m: f"{_unit_word(m['y'])}, {_unit_word(m['x'])}", head)
        if new == head:
            break
        head = new
    return head + tail


def _unit_word(s: str) -> str:
    w = s.split(maxsplit=1)[0]
    return _UNIT_WORD.get(w.lower(), w.lower() if w[0] in "АТ" else w) + s[len(w) :]


_NEW_LAST_RE = regex.compile(
    r"(\bстават\s+(?:съответно\s+)?(?:ал|т)\.\s*\d+[а-я]?(?:(?:,\s*|\s+и\s+)\d+[а-я]?)*)\s+и\s+"
    r"нов[аи]?\s+"
    r"((?:ал|т)\.\s*\d)"
)
_BARE_RENUMBER_AS = {"Алинеи": "Досегашните ал. ", "Алинея": "Досегашната ал. ",
                     "Ал.": "Досегашната ал. ", "Точки": "Досегашните т. ",
                     "Точка": "Досегашната т. ", "Т.": "Досегашната т. "}  # fmt: skip
#: "числото „10 000“ се заменя с „40 000“, а числото „100 000“ – с „300 000“" (ДВ бр.
#: 11/1998, § 3, ЗАНН чл. 32, ал. 2): the second replacement without its verb
_SECOND_REPLACE_RE = regex.compile(
    r"\b(?:числото|числата|думата|думите|цифрата)\s+„(?P<o1>[^„“]*)“\s+се\s+заменя(?:т)?\s+"
    r"с(?:ъс)?\s+„(?P<n1>[^„“]*)“,\s+а\s+(?:числото|думата|думите|цифрата)\s+"
    r"„(?P<o2>[^„“]*)“\s*(?:[–—-]\s*)?с(?:ъс)?\s+„(?P<n2>[^„“]*)“\.?\s*$"
)
#: "буква „б“ на чл. 28": the unit of the unit named after it
_OF_UNIT_RE = regex.compile(r"^(?P<x>.+?)\s+на\s+(?P<y>(?:чл\.|§).+)$")
_NO_DOT_RE = regex.compile(r"(?<![а-яА-Я])(ал|чл)\s+(?=\d)")
_WORD_NUMBER_RE = regex.compile(
    r"(?<![а-яА-Я])((?:[Тт]очк|[Аа]лине|[Чч]лен|[Пп]араграф)[а-я]{0,2})(?=\d)"
)


_DROPS_RE = regex.compile(r"^(?P<head>.+?)\s+[–-]\s+отпада(?:т)?\s*\.?$")
_LISTED_BY_KIND_RE = regex.compile(
    rf"(?P<l>\bдумите\s+{_QW}(?:\s*,\s*{_QW})*\s+и\s+)"
    r"(?:думите|думата|абревиатурата|съкращението)\s+"
    rf"(?={_QW}(?:\s+и\s+{_QW})?\s+се\s+заменят\s+съответно\s+(?:с|със)\s)"
)
_WORDS_LEAD_RE = regex.compile(
    r"^(?P<w>(?:[Нн]авсякъде\s+(?:в\s+(?:закона|кодекса|правилника)\s+)?)?думите)\s*:\s*$"
)


#: "Досегашната глава деветнадесета става глава двадесет и трета.", "Досегашният дял втори
#: на част трета става дял трети." (ДВ бр. 109/2013, §§ 58 – 67, ЗДКИСДПКИ)
_HEADING_RENUMBER_RE = regex.compile(
    # "В глава девета досегашният раздел II става раздел III и наименованието му се изменя
    # така: „Раздел III Помирителни комисии …“" (ДВ бр. 57/2015, § 8, ЗЗП)
    r"^(?:[Вв]\s+(?P<in>(?:глава|част)\s+[^\s,.]+(?:\s+и\s+[^\s,.]+)?)\s+)?"
    r"[Дд]осегашн(?:ата|ият)\s+(?P<a>(?:глава|дял|раздел)\s+[^\s,.]+(?:\s+и\s+[^\s,.]+)?)"
    r"(?:\s+(?:на|от)\s+(?P<of>(?:част|глава)\s+[^\s,.]+(?:\s+и\s+[^\s,.]+)?))?"
    r"\s+става\s+(?P<b>(?:глава|дял|раздел)\s+[^\s,.]+(?:\s+и\s+[^\s,.]+)?)"
    r"(?:\s+и\s+наименованието\s+му\s+се\s+изменя\s+така\s*:\s*(?P<title>„.*“)?"
    # "Досегашната глава шеста става глава седма и в нея се правят следните изменения и
    # допълнения:" (ДВ бр. 27/2000, § 18, ЗЧАВ): its points below amend its articles
    r"|\s+и\s+в\s+нея\s+се\s+правят\s+следните\s+(?:изменения|допълнения)"
    r"(?:\s+и\s+(?:изменения|допълнения))?\s*:)?"
    # "… става раздел ХI и в него в чл. 187 се правят следните изменения:" (ДВ бр. 65/2006, §
    # 100, ЗВ): the points below amend its articles by their own numbers
    r"(?:\s+и\s+в\s+него\s+(?P<rest>в\s+.*))?\s*\.?\s*$"
)


_QUOTED_SECTION_RE = regex.compile(
    # "Във „II. Министерство на транспорта“" (ДВ бр. 42/2009); "В р. V думите …" (бр. 68/2013)
    r"(\b(?:[Вв]ъв|[Вв])\s+)(?:„([IVXХІ]{1,6})\.?\s+[А-Я][^„“]{3,}“|р\.\s*([IVXХІ]{1,6})(?=\s))"
)
_ROMAN_LOOKALIKES = str.maketrans("ХІ", "XI")
_QUOTED_SECTION_FIRST_RE = regex.compile(r"^„([IVXХІ]{1,6})\.?\s+[А-Я][^„“]{3,}“(?=\s+се\s)")
_ANNEX_TITLE_QUOTED_RE = regex.compile(
    r"(\b[Пп]риложение(?:то)?(?:\s*№\s*\d+[а-я]?)?\s+към\s+[^„“]*?)\s+„[^„“]+“,?(?=\s+в\s+раздел\s)"
)
_ANNEX_RETITLED_RE = regex.compile(
    r"^[Зз]аглавието\s+„Приложение\s+(?:№\s*(?P<a>\d+)\s+)?към\s[^„“]*“\s+се\s+заменя\s+с\s+"
    r"„Приложение\s+№\s*(?P<b>\d+)\s+към\s[^„“]*“(?:\s+и\s+(?P<rest>.*))?$"
)
#: "Досегашното приложение № 7 към чл. 73, ал. 2 става приложение № 8 към чл. 73, ал. 2." (ДВ
#: бр. 110/2013, § 27 on ППЗЧРБ); "Досегашното приложение № 4 към чл. 42, ал. 1, т. 2 става
#: приложение № 4 към чл. 42, ал. 1, т. 3 и се изменя така:" (ДВ бр. 67/2021, § 81 on ППЗФИ):
#: an annex renumbered, the units it is attached to named on both sides (engine round 6)
_ANNEX_RENUMBER_RE = regex.compile(
    r"^[Дд]осегашното\s+приложение\s+№\s*(?P<a>\d+)\s*(?P<as>[а-я])?(?:\s+към\s+[^„“]*?)?"
    r"\s+става\s+приложение\s+№\s*(?P<b>\d+)\s*(?P<bs>[а-я])?(?:\s+към\s+[^„“]*?)?"
    r"(?P<rest>\s+и\s+(?:се\s|в\s|във\s|думите\s|думата\s|наименованието\s|заглавието\s).*)?"
    r"\s*\.?\s*$"
)
#: „Приложение към чл. 99а става приложение № 1 към чл. 99а и се създава приложение № 2 …“ (ДВ бр.
#: 63/2025, § 11, ЗДвП): the act's one annex gets a number, its second with it
_ANNEX_NUMBERED_RE = regex.compile(
    r"^[Пп]риложение(?:то)?\s+към\s+[^„“№]*?\s+става\s+„?[Пп]риложение\s+№\s*(?P<b>\d+)\s*(?P<bs>[а-я])?"
    r"(?:\s+към\s+[^„“]*?)?“?(?:\s+и\s+(?P<rest>се\s+създава\s.*))?\s*\.?\s*$"
    r"|^[Вв]\s+приложението(?:\s+към\s+[^„“]*?)?\s+след\s+думата\s+„Приложение“\s+се\s+добавя\s+"
    r"„№\s*(?P<b2>\d+)“\s*\.?\s*$"
)
#: „Приложение № 6б към чл. 63к, ал. 1, т. 1 става приложение № 6б към чл. 63к, ал. 1.“ (ДВ бр.
#: 93/2019, § 27, ППЗЧРБ): the same annex, of another provision
_ANNEX_READDRESSED_RE = regex.compile(
    r"^[Пп]риложение\s+№\s*(?P<n>\d+)\s*(?P<s>[а-я])?\s+(?P<x>към\s+[^„“]+?)\s+става\s+"
    r"„?[Пп]риложение\s+№\s*(?P=n)\s*(?P=s)?\s+(?P<y>към\s+(?:(?!\s+и\s+в\s+не(?:го|я)\s)[^„“])+?)“?"
    # „… и в него се правят следните изменения:“ (ДВ бр. 59/2024, § 36, ППЗАДС, № 9в) opens the
    # points after it and is no part of the title
    r"(?:\s+и\s+в\s+не(?:го|я)\s+се\s+прав(?:и|ят)\s[^„“]*)?\s*[.:]?\s*$"
)
_ZONE_NAMED_RE = regex.compile(r"^\s*[Вв]\s+раздел(?:а)?\s+„(?P<z>[^„“]*разпоредб[аи])“\s+(?=\S)")
_ZONE_RETITLED_RE = regex.compile(
    r"^(?:\d+\.\s*)?(?:[Дд]осегашн(?:ите|ата|ият)\s+„(?P<a>[^„“]*разпоредб[аи])“\s+(?:разпоредби\s+)?"
    r"става(?:т)?\s+„(?P<b>[^„“]*разпоредб[аи])“"
    r"|(?:[Зз]аглавието|[Нн]аименованието)\s+„(?P<a2>[^„“]*разпоредб[аи])“\s+"
    r"(?:се\s+изменя\s+така\s*:|става|се\s+заменя\s+с(?:ъс)?)\s*„(?P<b2>[^„“]*разпоредб[аи])“)"
    r"(?:\s+и\s+в\s+(?:тях|нея|него)\s+се\s+правят\s+следните\s+\S+(?:\s+и\s+\S+)?\s*:)?\s*[.;]?$"
)
_GRAPHIC_RE = regex.compile(
    r"^Графичното\s+изображение\b[^„“]*\bда\s+се\s+приведе\s+в\s+съответствие\b[^„“]*\.?$"
)
#: "Приложения № 1 и 2 към чл. 8, ал. 1 се изменят, както следва:" (ДВ бр. 28/2000, § 14, ЗЗТ)
_WHOLE_ANNEXES_RE = regex.compile(
    r"^[Пп]риложения\s*(?:№\s*)?(?P<l>\d+(?:\s*(?:,|и)\s*(?:№\s*)?\d+)+)(?:\s+към\s+[^„:]*?)?"
    r"\s+се\s+изменят(?:\s+така|,?\s+както\s+следва)\s*:?\s*$"
)
#: "Досегашното приложение № 11 към чл. 53, ал. 1, т. 2 се изменя така:" (ДВ бр. 67/2021, § 95,
#: ППЗФИ); "Приложението към чл. 42 „Класификатор на дипломатическите длъжности“ се изменя
#: така:" (ДВ бр. 69/2011, § 50, ЗДС): the annex, never the article it belongs to
_WHOLE_ANNEX_RE = regex.compile(
    r"^(?:(?:[Дд]осегашното\s+)?(?P<rep>[Пп]риложение(?:то)?(?:\s*№\s*(?P<n>\d+)(?P<s>[а-ж][а-г]|[а-яa])?)?)"
    r"(?:\s+към\s+[^„:]*?)?(?:\s+„[^„“]*“)?"
    r"\s+се\s+изменя\s+така"
    r"|(?:[Сс]ъздава\s*се|[Сс]е\s+създава)\s*(?:ново\s+)?(?P<ins>приложение(?:\s*№\s*(?P<n2>\d+)"
    # "Създава се приложение към чл. 13, ал. 3:" (ДВ бр. 18/2025 on ЗВП (2011)): the act's one
    # annex, unnumbered (precision round 12)
    r"(?P<s2>[а-ж][а-г](?![а-я])|[а-яa])?|(?=\s+към\s)))(?:\s+към\s+[^„:]*?)?)\s*[:.]?\s*$"
)


#: "(Забележка на редакцията: виж приложението в PDF-а на броя)", "… виж този материал в
#: PDF-а на броя": the annex's text is in the issue's PDF only
_PDF_NOTE_RE = regex.compile(r"„?\(?Забележка\s+на\s+редакцията\s*:?[^)“]*PDF[^)“]*\)?“?")
#: "Създават се приложения № 7ж, 7з, 7и и 7к:", "Създават се приложения № 36 – 46:",
#: "Създават се приложение № 14а към чл. 80а, ал. 1 и приложение № 14б към чл. 80г, ал. 2:",
#: "Създава се приложение№ 4б:", "Създава се приложение 12б:", "Приложение № 1а се изменя
#: така:" (ДВ бр. 8/2007 – 65/2022 on ППЗАДС): annexes created or replaced whole
_ANNEXES_WHOLE_RE = regex.compile(
    r"^(?:(?:[Сс]ъздава(?:т)?\s*се|[Сс]е\s+създава(?:т)?)\s+(?:нов[ои]?\s+)?(?P<ins>.+?)"
    r"|(?P<rep>[Пп]риложени[ея]\s*(?:№\s*)?.+?)\s+се\s+изменя(?:т)?(?:\s+така|,?\s+както\s+следва))"
    r"\s*[:.]?\s*$"
)
_LATIN_ANNEX_A_RE = regex.compile(r"^(„?\s*Приложение\s*№\s*\d+)a(?=\s|към|$)")
_ANNEX_DESIG_RE = regex.compile(r"(?<![\w])(\d+)\s?((?<=\d)[а-ж][а-г]|[а-яa])?(?![\w])")
#: an annex's heading in the new text: „Приложение № 9a към …“, „Приложение № 9бкъм …“
_ANNEX_HEAD_RE = regex.compile(
    r"^„?\s*Приложение\s*№\s*(\d+)\s?((?<=\d)[а-ж][а-г]|[а-яa])?(?:(?=към)|(?![\dа-я]))", regex.I
)


def _annex_list(words: str) -> list[Segment] | None:
    """„приложения № 7ж, 7з, 7и и 7к“, „приложения № 36 – 46“, „приложение № 14а към чл.
    80а, ал. 1 и приложение № 14б към …“ → the annexes; None if the words name anything else."""
    # "Приложение № 10 към чл. 113, ал. 2, приложение № 11 към чл. 113, ал. 3 и приложение № 12
    # към чл. 113, ал. 4 се изменят така:" (ДВ бр. 101/2006, § 41, ППЗДДС)
    w = regex.sub(r"\s+към\s+(?:чл\.|§|глава).*?(?=(?:,|\s+и)\s+приложение|$)", "", words.strip())
    w = regex.sub(r"\s+към\s+(?:чл\.|§|глава).*$", "", w)
    if not regex.match(r"^[Пп]риложени[ея]\b", w):
        return None
    body = regex.sub(r"[Пп]риложени[ея]\s*№?", " ", w)
    if regex.search(
        r"[^\d\sа-яa,–\-]|\b(?!и\b)[а-я]{2,}|(?<=\d)(?![а-ж][а-г]\b)[а-я]{2,}",
        body.replace(" и ", " , "),
    ):
        return None
    out: list[Segment] = []
    rng = regex.fullmatch(r"\s*(\d+)\s*[–-]\s*(\d+)\s*", body)
    if rng is not None:
        a, b = int(rng[1]), int(rng[2])
        if not a < b <= a + 30:
            return None
        return [Segment(t="annex", n=n) for n in range(a, b + 1)]
    # "№ 5 и 6" (ДВ бр. 94/2010, § 24, ЗКПО; бр. 41/2003, § 82, ППЗЛОД): „и“ between the
    # numbers is no letter of the first
    for m in _ANNEX_DESIG_RE.finditer(regex.sub(r"\s+и\s+(?=\d)", ", ", body)):
        suf = (m[2] or "").replace("a", "а")
        out.append(Segment(t="annex", n=int(m[1]), s=letter_index(suf) if suf else 0))
    return out or None


def _annexes_whole(text: str, payload: list[str], unit: str, ctx: _Ctx) -> list[AmendOp] | None:
    """Annexes created or replaced whole where :func:`_whole_annex` does not read them
    (ДВ бр. 8/2007 – 65/2022 on ППЗАДС): several at once, each from its own heading in the
    new text on; and an annex whose text is in the issue's PDF only (the editor's note in
    its place, on the instruction's line or below): made with its heading, the note being
    no text of the act, as for a single quoted heading (precision round 12)."""
    t = text.strip()
    noted = _PDF_NOTE_RE.search(t) is not None
    t = _PDF_NOTE_RE.sub("", t).strip()
    t = regex.sub(r"\s*Министър\s*:.*$", "", t).strip()  # the signature run on (бр. 70/2006)
    m = _ANNEXES_WHOLE_RE.match(t)
    if m is None:
        return None
    words = m["ins"] or m["rep"]
    segs = _annex_list(words)
    if not segs:
        return None
    body = [x for x in payload if x.strip(" „“")]
    notes = [x for x in body if _PDF_NOTE_RE.fullmatch(x.strip())]
    body = [x for x in body if not _PDF_NOTE_RE.fullmatch(x.strip())]
    noted = noted or bool(notes)
    kind: OpKind = "insert" if m["ins"] else "replace"
    if len(segs) == 1 and (not noted or len(body) > 1) and _whole_annex(text) is not None:
        return None  # one annex with its text: _whole_annex's
    if not body and not noted:
        return None
    heads: list[tuple[int, Segment]] = []
    for i, x in enumerate(body):
        if (h := _ANNEX_HEAD_RE.match(x.strip())) is not None:
            suf = (h[2] or "").replace("a", "а").replace("A", "а").lower()
            heads.append((i, Segment(t="annex", n=int(h[1]), s=letter_index(suf) if suf else 0)))
    if body and [(s.n, s.s) for _, s in heads] != [(s.n, s.s) for s in segs]:
        return None
    if body and heads[0][0] != 0:
        return None
    ops: list[AmendOp] = []
    for k, seg in enumerate(segs):
        if body:
            a, b = heads[k][0], heads[k + 1][0] if k + 1 < len(heads) else len(body)
            chunk = body[a:b]
            if noted and len(chunk) == 1:
                chunk = ["„" + chunk[0].strip().strip("„“") + "“"]
        else:
            # the heading the instruction gives it: „Приложение № 14а към чл. 80а, ал. 1“
            mm = regex.search(
                rf"№\s*{seg.n}\s?{suffix_text(seg.s)}(?![\dа-я])"
                r"(\s+към\s+(?:(?!\s+и\s+приложение).)+)?",
                words,
            )
            tail = mm[1].rstrip() if mm is not None and mm[1] else ""
            chunk = [f"„Приложение № {seg.n}{suffix_text(seg.s)}{tail}“"]
        ops.append(AmendOp(kind=kind, unit=unit, raw=text, act=ctx.act, targets=[(seg,)],
                           payload=chunk, note="whole annex"))  # fmt: skip
    return ops


def _whole_annex(text: str) -> tuple[OpKind, Segment] | None:
    """An annex replaced or created whole, its new text below: (op kind, annex segment)."""
    m = _WHOLE_ANNEX_RE.match(text.strip())
    if m is None:
        return None
    n, suf = (m["n"], m["s"]) if m["rep"] else (m["n2"], m["s2"])
    suf = (suf or "").replace("a", "а")  # "приложение № 4a" with a Latin a (ДВ бр. 94/2007)
    seg = Segment(t="annex", n=int(n) if n else 0, s=letter_index(suf) if suf else 0)
    kind: OpKind = "replace" if m["rep"] else "insert"
    return kind, seg


_HEADING_RENUMBER_WHOLE_RE = regex.compile(
    r"^[Дд]осегашната\s+(?P<a>глава\s+[^\s,.]+(?:\s+„[а-я]“)?)(?:\s+с\s+(?P<arts>чл\.\s*[^„]*?))?"
    r"\s+става\s+(?P<b>глава\s+[^\s,.]+(?:\s+„[а-я]“)?)(?:\s+с\s+чл\.\s*[^„]*?)?"
    r"\s+и\s+се\s+изменя\s+така\s*:\s*$"
)


#: "Досегашните глави шеста, седма, осма и девета стават съответно седма, осма, девета и
#: десета." (ДВ бр. 110/1996, § 13, ЗТТИ): several headings of one kind at once
_HEADINGS_RENUMBER_RE = regex.compile(
    r"^[Дд]осегашните\s+(?P<k>глави|раздели|дялове)\s+(?P<a>[^„“:;]+?)\s+стават\s+"
    r"(?:съответно\s+)?(?:(?:глави|раздели|дялове)\s+)?(?P<b>[^„“:;]+?)\s*\.?\s*$"
)
_HEADING_WORD = {"глави": "глава", "раздели": "раздел", "дялове": "дял"}
#: "раздели II и III" (ДВ бр. 39/2005, § 9, ЗС), a subject of „се отменят“
_SECTIONS_RE = regex.compile(r"\s*[Рр]аздели\s+(?P<l>[^\s,]+(?:(?:,\s*|\s+и\s+)[^\s,]+)+)\s*$")
_LIST_SPLIT = regex.compile(r",\s*|\s+и\s+")


def _ordinal_headings(word: str, text: str) -> list[Segment] | None:
    """„шеста, седма, осма и девета“ → the chapters; „двадесет и трета“ stays one."""
    out: list[Segment] = []
    for c in text.split(","):
        chunk = c.strip()
        while chunk:
            ph = parse_heading(f"{word} {chunk}")
            if ph is None:
                return None
            out.append(ph[0])
            rest = ph[1].strip()
            if rest.startswith("и "):
                chunk = rest[2:].strip()
            elif rest:
                return None
            else:
                chunk = ""
    return out


def _headings_renumber(text: str) -> tuple[list[Path], list[Path]] | None:
    """Several chapters (раздели, дялове) renumbered at once, paired in order."""
    m = _HEADINGS_RENUMBER_RE.match(text.strip())
    if m is None:
        return None
    word = _HEADING_WORD[m["k"]]
    a, b = _ordinal_headings(word, m["a"]), _ordinal_headings(word, m["b"])
    if not a or not b or len(a) != len(b) or word != "глава":
        return None  # a раздел or дял would need its outer heading
    return [(x,) for x in a], [(x,) for x in b]


def _heading_renumber(text: str, ctx: _Ctx) -> tuple[Path, Path] | None:
    """A heading that gets a new number: a дял of its част, a раздел of its глава, a глава."""
    m = _HEADING_RENUMBER_RE.match(text.strip())
    if m is None:
        return None
    a, b = parse_heading(m["a"]), parse_heading(m["b"])
    if a is None or b is None or a[1] or b[1] or a[0].t != b[0].t:
        return None
    outer: Path = ()
    if a[0].t in ("division", "section"):
        want = "part" if a[0].t == "division" else "chapter"
        if m["of"] or m["in"]:
            o = parse_heading(m["of"] or m["in"])
            if o is None or o[1] or o[0].t != want:
                return None
            outer = (o[0],)
        else:
            outer = tuple(x for x in ctx.path if x.t == want)[:1]
            if not outer and a[0].t != "section":
                return None  # (a раздел with no глава named: the engine finds its глава)
    return (*outer, a[0]), (*outer, b[0])


#: "в т. 16 на приложението към …": a point of an annex named before the annex
_POINT_OF_ANNEX_RE = regex.compile(
    r"(?:\b[Вв]\s+)?(?<!,\s)\b(?P<u>(?:т\.|[Тт]очка)\s*\d+[а-я]?)\s+(?:на|от)\s+"
    r"(?P<a>приложени(?:ето|е)\b)"
)


def _point_of_annex(text: str) -> regex.Match[str] | None:
    """The first such point the instruction names itself, not one in its quoted words: „се
    добавя „а за дейността по т. 2 от приложение № 4 – и юридическо лице“" (ДВ бр. 106/2023,
    § 12, ЗМДТ чл. 61з, ал. 1)."""
    for m in _POINT_OF_ANNEX_RE.finditer(text):
        before = text[: m.start("u")]
        if before.count("„") <= before.count("“"):
            return m
    return None


#: "Точка 28 от приложението към чл. 9, ал. 1, т. 2 се изменя така:": a unit of an annex
_UNIT_OF_ANNEX_RE = regex.compile(
    r"^(?P<unit>(?:[Тт]очк[аи]|т\.)\s*\d+[а-я]?(?:\s*(?:,|и|–|-)\s*\d+[а-я]?)*)\s+от\s+"
    r"(?P<annex>приложение(?:то)?(?:\s+№\s*\d+(?:[а-ж][а-г]|[а-я])?)?\s+към\s+[^„]+?)\s+(?P<rest>се\s.*)$"
)
#: "В останалите текстове на закона:", "Навсякъде в закона:", "Навсякъде в правилника:" (ДВ
#: бр. 80/2010, § 45, ППЗЛОД): a lead, points below
_EVERYWHERE_LEAD_RE = regex.compile(
    r"^(?:[Нн]авсякъде\s+в\s+(?:закона|кодекса|правилника)"
    r"|[Вв]\s+останалите\s+(?:текстове|разпоредби)"
    r"\s+(?:на|от)\s+(?:закона|кодекса|правилника))\s*:\s*$"
)


_UNIT_STRUCK_RE = regex.compile(
    r"^((?:Алинея|Алинеи|Точка|Точки|Буква|Букви|Член|Членове|Параграф|Параграфи)\s+[^„“]*?)"
    r"\s+се\s+заличава(т?\.?)\s*$"
)


#: A zone named in the singular: it has one §
_SOLE_ZONE_RE = regex.compile(r"^(?:допълнителната|преходната|заключителната)\s+разпоредба\b",
                              regex.I)  # fmt: skip
_SOLE_PAR_RE = regex.compile(r"(?<!\w)параграф\s+единствен(?!\w)", regex.I)


#: "Досегашният раздел IV „Пристанищна администрация“ с чл. 113 - 115 става раздел V."
#: and "Досегашният раздел V „Пристанищни дейности …“ става раздел VII „Пристанищни дейности
#: … за обществен транспорт“." (ДВ бр. 24/2004, §§ 44, 55 on ЗМПВВППРБ)
_RENUMBER_NAMED_RE = regex.compile(
    r"^(?P<a>[Дд]осегашн(?:ата|ият)\s+(?:глава|раздел)\s+[^\s,.„]+)\s+„[^“]*(?:„[^“]*“[^“]*)?“"
    r"(?:\s+с\s+чл\.\s*[\dа-я]+(?:\s*(?:–|-|и|,)\s*[\dа-я]+)*)?"
    r"\s+става\s+(?P<b>(?:глава|раздел)\s+[^\s,.„]+)(?:\s+(?P<t>„.*“))?\s*\.?\s*$"
)


_IN_ANNEX_RE = regex.compile(r"^(?:Във|В)\s+(?=приложение\s+№\s*\d)")
_AND_IN_ANNEX_RE = regex.compile(r"\s+и\s+(?:във|в)\s+(?=приложение\s+№\s*\d)")


#: "и в приложение № 12 …" after the title of the first annex in quotes
_ANNEX_TITLE_RE = regex.compile(r"\s+„[^„“]*“(?=\s+(?:и\s+(?:във|в)\s|думите\s|думата\s|се\s))")


def _past_title(text: str, pos: int | None) -> int | None:
    if pos is not None and (m := _ANNEX_TITLE_RE.match(text, pos)) is not None:
        return m.end()
    return pos


#: "В чл. 189б в заглавието и в ал. 1 думата …", "В заглавието и в текста думите …"
_HEADING_AND_RE = regex.compile(
    r"(?:(?P<art>(?<!\w)чл\.\s*\d+[а-я]*\d*)(?P<c>,?\s+))?"
    r"(?P<in>\b(?:в|във)\s+)(?:заглавието|наименованието)\s+и\s+(?:в\s+)?"
    r"(?:(?P<text>текста)(?!\s+(?:преди|на)\b)|(?P<sub>(?:ал\.|алинея)\s*\d+[а-я]?))",
    regex.I,
)


def _heading_and_text(text: str) -> tuple[str, str, str | None] | None:
    """An instruction on the words of an article's heading and of its text, in one ("В чл. 2 в
    заглавието и в текста думите „или доказателства“ … се заличават", ДВ бр. 16/2018, § 4,
    т. 2; "в чл. 189б в заглавието и в ал. 1 думата „производители“ …", бр. 12/2015, § 75): the
    instruction without the heading, the article named, and the алинея named with it."""
    m = _HEADING_AND_RE.search(text)
    if m is None or "„" in text[: m.start()] or not regex.search(r"дум(?:ите|ата)\s", text):
        return None
    art, sub = m["art"], m["sub"]
    if art is None and m.start() > 0:
        return None
    unit = ", ".join(x for x in (art, sub) if x)
    put = unit if art is not None or not sub else f"{m['in']}{unit}"
    body = f"{text[: m.start()]}{put}{text[m.end() :]}".strip()
    return body[:1].upper() + body[1:], art or "", sub


_ORD_SENT = r"(?:първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно)"
_UNIT_RANK = {"чл": 0, "§": 0, "па": 0, "ал": 1, "т.": 2, "то": 2, "бу": 3, "б.": 3}
_LEAD_UNIT_RE = regex.compile(
    rf"(?P<named>{_UNIT_NAMED}|(?:буква|букви|б\.)\s*„[а-я]+“)|(?P<num>\d+[а-я]*\d*|„[а-я]+“)",
    regex.I,
)
_LEAD_SEP_RE = regex.compile(r"\s*,\s*(?:в\s+)?|\s+и\s+(?:в\s+)?|\s*[–-]\s*|\s+в\s+|\s+", regex.I)
_LEAD_QUAL_RE = regex.compile(
    rf",?\s+(?P<sent>изречени[ея]\s+{_ORD_SENT}(?:\s+и\s+{_ORD_SENT})?)(?!\w)"
    r"|\s+(?P<every>навсякъде)(?!\w)"
    r"|\s+в\s+(?P<lead>основния\s+текст|текста\s+преди\s+т\.\s*1)(?!\w)",
    regex.I,
)
_LEAD_EVERY_IN_RE = regex.compile(r"навсякъде\s+в\s+(?:текста\s+на\s+)?", regex.I)
_LEAD_END_RE = regex.compile(
    r"\s*,?\s*(?=(?:навсякъде\s+)?(?:след|пред|преди|думите|думата|абревиатур\w*|съкращени\w*|"
    r"числото|"
    r"цифрата|съюзът)\s)",
    regex.I,
)
#: "чл. 211, в наименованието на глава девета, чл. 284 …" (ДВ бр. 16/2010, § 136, ЗОВСРБ)
_LEAD_TITLE_RE = regex.compile(
    r"(?:наименованието|заглавието)\s+на\s+(?:глава|раздел)\s+[^\s,„]+(?:\s+„[а-я]“)?", regex.I
)
_LEAD_ZONE_RE = regex.compile(
    r"\s+(?:от|на)\s+(?:преходните|допълнителните|заключителните)(?:\s+и\s+\w+)?\s+разпоредби",
    regex.I,
)
_LEAD_NEXT_RE = regex.compile(r"(?:,\s*(?:а|и)|\s+и)\s+в\s+(?:чл\.|ал\.|т\.|§|изречени)|;")


def _units_joined(units: list[str]) -> str:
    """„чл. 222, ал. 1“ and „§ 1, т. 22 от допълнителните разпоредби“ (ДВ бр. 39/2005, § 135,
    ЗППЦК): „и“ before a §, or its т. 22 is read as ал. 1's."""
    out = units[0]
    for u in units[1:]:
        out += (" и " if u.startswith("§") else ", ") + u
    return out


def _qualified_units(text: str) -> list[str] | None:
    """An instruction whose units each have a qualifier of their own, once for each: "В чл.
    155 в ал. 1, изречение четвърто и в ал. 5, изречение първо думите …" (ДВ бр. 104/2026,
    § 11, ЗППЦК), "В ал. 2 и навсякъде в ал. 3 след думата …" (бр. 99/2025, § 27, ЗПФИ), "В
    ал. 4 и 5 и в ал. 6 в основния текст и в т. 1 и 3 …" (бр. 60/2017, § 12, ППЗРВСРБ). Read
    as one, only the units after the qualifier were changed. ``None`` when the units carry no
    qualifier in between, or the opening reads otherwise."""
    if (m0 := regex.match(r"^(?:В|Във)\s+", text)) is None:
        return None
    pos, prefix = m0.end(), "В "
    if (ma := _CTX_ACT_RE.match(text)) is not None:
        end = _skip_parens(text, ma.start("note"))
        if (mb := regex.match(r"\s*,?\s*(?:в|във)\s+", text[end:])) is None:
            return None
        prefix, pos = text[:end] + " в ", end + mb.end()
    # each: the units it stands under, its own words, its qualifier
    chains: list[tuple[list[tuple[int, str]], str, str]] = []
    path: list[tuple[int, str]] = []
    under: list[tuple[int, str]] = []
    words, sep, closed, every = "", "", False, False
    while True:
        if (me := _LEAD_EVERY_IN_RE.match(text, pos)) is not None:
            if words:
                chains.append((under, words, ""))
            words, closed, every, pos = "", True, True, me.end()
        if (mt := _LEAD_TITLE_RE.match(text, pos)) is not None:
            if words:
                chains.append((under, words, ""))
            chains.append(([], mt.group(0), "="))
            words, closed, pos = "", True, mt.end()
            if (mz := _LEAD_END_RE.match(text, pos)) is not None:
                pos = mz.end()
                break
            if (ms := _LEAD_SEP_RE.match(text, pos)) is None:
                return None
            sep, pos = ms.group(0), ms.end()
            continue
        if (mu := _LEAD_UNIT_RE.match(text, pos)) is None:
            return None
        if mu["named"]:
            rank = _UNIT_RANK.get(mu["named"][:2].strip().lower(), 3)
            if words and not closed and path and rank > path[-1][0]:
                words += f", {mu['named']}"
            else:
                if words:
                    chains.append((under, words, ""))
                under = [x for x in path if x[0] < rank]
                words = mu["named"]
            path = [*(x for x in path if x[0] < rank), (rank, mu["named"])]
        elif words:
            words += text[pos - len(sep) : mu.end()]  # "ал. 4 и 5": a number after a number
        else:
            return None
        closed, pos = False, mu.end()
        if (mo := _LEAD_ZONE_RE.match(text, pos)) is not None:
            words, pos = words + mo.group(0), mo.end()
        if every:
            chains.append((under, words, "навсякъде"))
            words, closed, every = "", True, False
        elif (mq := _LEAD_QUAL_RE.match(text, pos)) is not None:
            qual = mq["sent"] or ("навсякъде" if mq["every"] else "в текста преди т. 1")
            chains.append((under, words, qual))
            words, closed, pos = "", True, mq.end()
        if (mz := _LEAD_END_RE.match(text, pos)) is not None:
            pos = mz.end()
            break
        if (ms := _LEAD_SEP_RE.match(text, pos)) is None:
            return None
        sep, pos = ms.group(0), ms.end()
    if words:
        chains.append((under, words, ""))
    if len(chains) < 2 or not any(q for _, _, q in chains):
        return None
    rest = text[pos:]
    if {q for _, _, q in chains} <= {"", "навсякъде"}:
        # „навсякъде“ said of one unit of the list ("чл. 88, ал. 4 навсякъде, чл. 89, ал. 1 …",
        # ДВ бр. 105/2014, § 26) is read of them all, in one op
        listed = ", ".join(", ".join([*(x for _, x in over), own]) for over, own, _ in chains)
        return [f"{prefix}{listed} навсякъде {rest.removeprefix('навсякъде ')}"]
    cut = _LEAD_NEXT_RE.search(mask_quotes(rest))
    first = rest[: cut.start()].rstrip(" ,") + "." if cut is not None else rest
    out: list[str] = []
    plain: list[str] = []
    for k, (over, own, qual) in enumerate(chains):
        named = ", ".join([*(x for _, x in over), own])
        if qual == "=":
            out.append(f"{prefix}{own} {rest if k == len(chains) - 1 else first}")
            continue
        if not qual and k < len(chains) - 1:
            plain.append(named)
            continue
        if qual and plain:
            out.append(f"{prefix}{_units_joined(plain)} {first}")
            plain = []
        plain.append(named)
        joint = ", " if qual.startswith("изреч") else " " if qual else ""
        body = rest if k == len(chains) - 1 else first
        out.append(f"{prefix}{_units_joined(plain)}{joint}{qual} {body}")
        plain = []
    return out


def _two_annexes(text: str) -> tuple[str, str] | None:
    """ "В приложение № 1 към чл. 4, ал. 1 и в приложение № 2 към чл. 4, ал. 1 думите …": the
    instruction once for each annex, or ``None``."""
    if (m := _IN_ANNEX_RE.match(text)) is None or (a := ANNEX_RE.match(text, m.end())) is None:
        return None
    end1 = _past_title(text, _annex_of_end(text, a.end()))
    if end1 is None or (m2 := _AND_IN_ANNEX_RE.match(text, end1)) is None:
        return None
    if (b := ANNEX_RE.match(text, m2.end())) is None:
        return None
    end2 = _past_title(text, _annex_of_end(text, b.end()))
    if end2 is None or not text[end2:].strip():
        return None
    rest = text[end2:]
    return f"В {text[m.end() : end1]}{rest}", f"В {text[m2.end() : end2]}{rest}"


#: the name of a part of a form or a table: „Наименованието на клетка 23 се изменя така:“
_NAME_OF_A_PART_RE = regex.compile(
    r"^(?:Наименовани|Заглави)\w+\s+на\s+(?:клетк|колон|ред\b|полет|раздел|таблиц)", regex.I
)


_A_PART_RE = regex.compile(
    r"^[^„:]*(?:„[^“]*“[^„:]*)*?\b(?:формулата|описанието)\b[^„:]*(?:„[^“]*“[^„:]*)*?се\s+изменя\s+така",
    regex.I,
)


def part_of_annex(op: AmendOp, text: str) -> AmendOp:
    """An op on a whole annex, where the instruction under „В приложение № …“ names only a part
    of it that is no unit of ours: „Точка ХІV се отменя“ (ДВ бр. 50/2010, § 24 on ППЗСП, a form
    since shown as repealed), „В Стандартните указания за отказ т. III се изменя така:“ (ДВ бр.
    20/2022 on ЗЗП, прил. № 7), „Област 4 … се изменя така:“ (ДВ бр. 15/2019 on ППЗРАСРБ),
    „Първият ред …“, „Съдържанието на колона А …“. It never replaces or repeals the annex: it is
    logged as not applied, and the annex is marked partial."""
    if op.kind == "replace" and op.targets and not op.heading and _A_PART_RE.search(text):
        # "В ал. 1 формулата се изменя така:" (ДВ бр. 110/2013, § 13 on ППЗАДС чл. 58), "в чл. 5,
        # ал. 2, таблица № 1 описанието на кон…" (ДВ бр. 106/2023 on ЗМДТ, приложение № 2): the
        # words around the formula or the table's cell stay; the rest of the text is not theirs
        return replace(op, kind="unparsed", note="a part of the text")
    if (
        op.kind not in ("replace", "repeal")
        or op.sentence
        or op.note
        or not op.targets
        or not all(len(t) == 1 and t[0].t == "annex" for t in op.targets)
        or "приложени" in text.lower()
        or (op.heading and _NAME_OF_A_PART_RE.match(text) is None)
        or regex.match(r"^(?:Изменя\s+се|[Сс]е\s+изменя|Отменя\s+се)", text) is not None
    ):
        return op
    return replace(op, kind="unparsed", note="a part of the annex")


def classify_text(text: str, ctx: _Ctx, *, unit: str = "", payload: list[str] | None = None,
                  in_supplementary: bool = False) -> tuple[list[AmendOp], _Ctx]:  # fmt: skip
    """Classify one § / точка / буква of an amending act."""
    # "думите „…“ се заменят с „карта за пребиваване …“ на продължително пребиваващ …“" (ДВ бр.
    # 21/2012, § 26, ЗБЛД чл. 59): one opening mark for the new words and for the name they open
    # with; cut at the first closing mark, they would lose the rest without a word
    text = regex.sub(
        r"(\bсе\s+заменят?\s+с(?:ъс)?\s+)(„[^„“]+“\s+[а-я][^„“]*“)(?=\s*[;.]?\s*$)", r"\1„\2", text
    )
    if (
        ctx.path
        and ctx.path[0].t == "annex"
        and (
            rom := regex.match(
                # "В Стандартните указания за отказ т. III се изменя така:" (ДВ бр. 20/2022, § 37,
                # ЗЗП, приложение № 7): the heading its points stand under, in front
                r"^(?:В\s+[А-Я][^„\d:,]{5,60}?\s+(?=т\.)|(?P<in>В\s+))?(?P<w>т\.|[Тт]очка|[Рр]аздел)\s*(?P<n>[IVXІХ]+)(?!\w)(?P<rest>.*)$",
                text,
                flags=regex.DOTALL,
            )
        )
        is not None
        and (rom["w"].lower() != "раздел" or regex.match(r"\s+се\s+отменя", rom["rest"]))
    ):
        # "Точка VI се изменя така:" in приложение № 8 (ДВ бр. 79/2017, § 4 on ППЗЗДет),
        # "Точка ХІV се отменя." (ДВ бр. 50/2010, § 24 on ППЗСП): a part of a form under a
        # Roman number, its раздел; never the annex around it. In a part of the annex already
        # („В раздел I … в т. II“, ЗКФН) no unit of ours has it
        if len(ctx.path) > 1:
            return [
                AmendOp("unparsed", raw=text, unit=unit, act=ctx.act, targets=[ctx.path],
                        payload=payload or [], note="a point under a Roman number")
            ], ctx  # fmt: skip
        if regex.match(r"\s+се\s+(?:отменя|заличава)\s*[.;]?\s*$", rom["rest"]):
            sect = Segment(t="section", n=from_roman(rom["n"]))
            return [
                AmendOp("repeal", raw=text, unit=unit, act=ctx.act, targets=[(*ctx.path, sect)])
            ], ctx
        text = f"{'В раздел' if rom['in'] else 'Раздел'} {rom['n']}{rom['rest']}"
    # "думите „A“ и „B“ и в чл. 66 думите „C“ се заличават" (ДВ бр. 20/2000, § 3, ЗСБТ)
    if (
        two_places := regex.match(
            r"^(В\s+чл\.[^„]+?\s+дум\w+\s+(?:„[^“”]+“(?:,\s*|\s+и\s+)?)+?)\s+и\s+"
            r"в\s+(чл\.[^„]+?\s+дум\w+\s+„[^“”]+“)\s+се\s+заличават\.?\s*$",
            text,
        )
    ) is not None and not payload:
        del_ops: list[AmendOp] = []
        for part in (two_places[1].rstrip(), f"В {two_places[2]}"):
            part_ops, _ = classify_text(f"{part} се заличават.", ctx, unit=unit, payload=payload,
                                        in_supplementary=in_supplementary)  # fmt: skip
            del_ops += [replace(o, raw=text) for o in part_ops]
        return del_ops, ctx
    # "2. В чл. 76, ал. 4 „или на медицинските сестри …“ се заменят с „…“" (ДВ бр. 39/2024, §
    # 24, ЗЗО): „думите“ left out
    text = regex.sub(
        r"^(В\s+(?:чл|ал|т)\.\s*\d[^„]{0,60}?)\s+(?=„[^“”]+“\s+се\s+(?:заменят|заличават)\b)",
        lambda m: m[0] if regex.search(r"\p{L}{4,}$", m[1]) else f"{m[1]} думите ",
        text,
    )
    if "в сила" in text:
        text = _same_paragraph(about_in_brackets(text))
    text = _COMPANY_OPENS_RE.sub(r"\g<h>„", text)
    # "навсякъде думите „А“, „Б“ и абревиатурата „В“ се заменят съответно с „А1“, „Б1“ и „В1“"
    # (ДВ бр. 9/2024, § 64, ППЗОЗЗ): one list of three; read apart, „В“ took the first new words
    text = _LISTED_BY_KIND_RE.sub(r"\g<l>", text)
    text = _EVERYWHERE_IN_IT_RE.sub(r"\1 навсякъде", text)
    text = _IN_BOTH_SENTENCES_RE.sub("навсякъде", text)
    # "В§ 12 от преходните …" (ДВ бр. 80/2009, § 61, ЗЛОД), "навсякъдедумите „…“" (бр. 24/2018,
    # § 17, ЗППЦК): the space ДВ left out
    text = regex.sub(r"\b([Вв]ъ?в?)(?=§)", r"\1 ", text)
    text = regex.sub(r"\b([Нн]авсякъде)(?=думи\p{L}+\s*„)", r"\1 ", text)
    # "В наименованията на глави втора и седма и навсякъде в глави първа, втора, … думите" (ДВ
    # бр. 101/2010, § 45, ЗЗВВХВС): the chapters' names, and the texts of the second list
    if (
        nm := regex.match(
            r"^В\s+наименовани\w+\s+на\s+глав[аи]\s+([^„]{3,60}?)\s+и\s+навсякъде\s+в\s+"
            r"(глав[^„]+?)\s+(?=дум)",
            text,
        )
    ) is not None:
        rest = text[nm.end() :]
        ch_names = [x for x in regex.split(r",\s*|\s+и\s+", nm[1]) if x]
        ch_ops: list[AmendOp] = []
        for lead in (*(f"В наименованието на глава {x}" for x in ch_names), f"Навсякъде в {nm[2]}"):
            ch_got, _ = classify_text(f"{lead} {rest}", ctx, unit=unit, payload=payload,
                                   in_supplementary=in_supplementary)  # fmt: skip
            ch_ops += [replace(o, raw=text) for o in ch_got]
        return ch_ops, ctx
    if (chs := regex.match(r"^Навсякъде\s+в\s+глави\s+([^„]+?)\s+(?=дум)", text)) is not None:
        named = [x for x in regex.split(r",\s*|\s+и\s+", chs[1]) if x]
        if all(regex.fullmatch(r"\p{Ll}+(?:\s+\p{Ll}+)?", x) for x in named):
            text = f"Навсякъде в {', '.join('глава ' + x for x in named)} {text[chs.end() :]}"
    printed = text
    # "§ 78. Навсякъде в Закона за биологичното разнообразие (обн., ДВ, …) думите „…“" (ДВ бр.
    # 43/2008; бр. 28/2005, § 18 – 21; бр. 70/2004, § 10): as "В Закона … навсякъде думите"
    text = regex.sub(
        r"^Навсякъде\s+в\s+((?:Закона|Кодекса|\p{Lu}\p{L}+(?:ия|ния)\s+(?:закон|кодекс))[^„]*?"
        r"\((?:обн|Обн|ДВ)[^()]*\))\s*,?\s+(?=дум)",
        r"В \1 навсякъде ",
        text,
    )
    # "думите „системите на“ и думата „на“ съответно пред думите „X“ и „Y“ се заличават" (ДВ бр.
    # 45/2005, § 66, т. 3, ЗТИП): the words before X and Y go, X and Y stay
    text = regex.sub(
        r"думите\s+„([^„“]+)“\s+и\s+думата\s+„([^„“]+)“\s+съответно\s+пред\s+думите\s+"
        r"„([^„“]+)“\s+и\s+„([^„“]+)“\s+се\s+заличават",
        r"думите „\1 \3“ се заменят с „\3“ и думите „\2 \4“ се заменят с „\4“",
        text,
    )
    if text != printed:
        got, ctx = classify_text(text, ctx, unit=unit, payload=payload,
                                 in_supplementary=in_supplementary)  # fmt: skip
        return [replace(o, raw=printed) if o.raw == text else o for o in got], ctx
    # "В правилника навсякъде думите „…“ се заменят с …" (ДВ бр. 60/2014, § 6, ППЗП)
    text = regex.sub(
        r"^В\s+(закона|кодекса|правилника)\s+навсякъде\s+(?=дум)", r"Навсякъде в \1 ", text
    )
    if (rn := _RENUMBER_NAMED_RE.match(text.strip())) is not None:
        text = (
            f"{rn['a']} става {rn['b']}"
            + (f" и наименованието му се изменя така: {rn['t']}" if rn["t"] else "")
            + "."
        )
    if "„" not in text:
        # "думите “и на органите …” се заличават" (ДВ бр. 55/2007, § 37, ЗКВНВП чл. 63): the
        # words in curly quotes, as if in „…“ (AI review round 4)
        text = regex.sub(r"(?<=\s)“([^“”„]+)[”“]", r"„\1“", text)
    # "в) създават се букви “с - я”:" (ДВ бр. 65/2006, § 70, т. 1, б. „в“, ЗВ чл. 151, ал. 2,
    # т. 2): a range of letters in one pair of quotes
    text = regex.sub(r"\b([Бб]укви)\s+„([а-я])\s*[-–—]\s*([а-я])“", r"\1 „\2“ – „\3“", text)
    # "в § 2, изречение второ от преходните разпоредби пред думите …" (ДВ бр. 104/2020, § 51
    # on ЗДТ): the zone of the §, named after its sentence
    text = regex.sub(
        r"(§\s*\d+[а-я]?(?:,\s*(?:ал\.|т\.)\s*\d+[а-я]?)*),\s*(изречение\s+\w+)\s+"
        r"(от\s+(?:преходните\s+и\s+заключителните|преходните\s+и\s+допълнителните|"
        r"допълнителните\s+и\s+заключителните|преходните|допълнителните|заключителните)"
        r"\s+разпоредби)",
        r"\1 \3, \2",
        text,
    )
    if (hat := _heading_and_text(text)) is not None:
        plain, hat_art, hat_sub = hat
        hat_ops, hat_ctx = classify_text(plain, ctx, unit=unit, payload=payload,
                                         in_supplementary=in_supplementary)  # fmt: skip
        hat_named = _expand(_citations(hat_art)) if hat_art else [ctx.path]
        hat_in = _expand(_citations(hat_sub)) if hat_sub else []
        both: list[AmendOp] = []
        for o in hat_ops:
            if o.kind in ("replace-words", "delete-words", "insert-words") and not o.heading:
                for hq in hat_named:
                    whole = _merge(ctx.path, hq)
                    hat_at = _merge(whole, hat_in[0]) if hat_in else whole
                    if whole and hat_at in o.targets:
                        both.append(replace(o, targets=[whole], heading=True, raw=text))
            both.append(replace(o, raw=text) if o.raw == plain else o)
        if len(both) > len(hat_ops):
            return both, hat_ctx
    each = _qualified_units(text)
    if each is not None and each != [text]:
        parts = [classify_text(x, ctx, unit=unit, payload=payload if k == len(each) - 1 else None,
                               in_supplementary=in_supplementary)
                 for k, x in enumerate(each)]  # fmt: skip
        if all(po and all(o.kind != "unparsed" for o in po) for po, _ in parts):
            return [replace(o, raw=text) for po, _ in parts for o in po], parts[-1][1]
    # "а букви „г“ – „н“ стават съответно букви „в“ – „м“" (ДВ бр. 24/2004, § 6 on ППЗЗДет ДР
    # § 1, т. 11): as "досегашните букви …"
    text = regex.sub(
        r"(?:(?<=,\s+а\s+)букви|^Букви)(?=\s+„[а-я]“[^„“]*(?:„[а-я]“[^„“]*)*?\s+стават\s)",
        lambda m: "Досегашните букви" if m[0][0] == "Б" else "досегашните букви",
        text,
    )
    # "В приложение № 1 към чл. 4, ал. 1 и в приложение № 2 към чл. 4, ал. 1 думите „…“ се
    # заменят с „…“" (ДВ бр. 112/1999, ПМС № 237/1999, § 6, т. 3 on the ППЗВВ): the words in
    # each of the two annexes, not in a чл. 4, ал. 1 of the first
    if (two := _two_annexes(text)) is not None:
        ops1, _ = classify_text(two[0], ctx, unit=unit, payload=payload,
                                in_supplementary=in_supplementary)  # fmt: skip
        ops2, ctx2 = classify_text(two[1], ctx, unit=unit, payload=payload,
                                   in_supplementary=in_supplementary)  # fmt: skip
        if ops1 and ops2 and all(o.kind != "unparsed" for o in [*ops1, *ops2]):
            return [*ops1, *ops2], ctx2
    # "В ал. 7 накрая точката става запетая и се добавят думите „…“" (ДВ бр. 26/2001, § 3 on
    # ЗВСВГЗГФ): the words added after a comma, as „накрая се поставя запетая и се добавят …“
    # "В чл. 10, ал. 2 точката става запетая и се добавят думите „…“" (ДВ бр. 109/2001, § 2 on
    # ЗМДТ): "накрая" left out, the unit's final full stop
    text = regex.sub(
        r"(?:накрая\s+)?(?<!\S)точката\s+става\s+запетая\s+и\s+се\s+добав",
        "накрая се поставя запетая и се добав",
        text,
    )
    # "В чл. 40 т. 9 накрая се добавя запетая и се добавя „…“", "накрая се добавя запетая и
    # „…“": the comma and the words after it, as „накрая се поставя запетая и се добавя …“
    text = regex.sub(
        r"накрая\s+се\s+добавя\s+запетая\s+и\s+(?:се\s+добавят?\s+)?(?=(?:думите\s+|текстът\s+)?„)",
        "накрая се поставя запетая и се добавя ",
        text,
    )
    # "думите „A“, „B“, и „C“ се заменят съответно с …" (ДВ бр. 76/2005, § 49, ЗКНВП)
    if regex.search(r"\bсе\s+(?:заменят|заличават)\b", text):
        text = regex.sub(r"“,\s+и\s+(?=„)", "“ и ", text)
        # "думите „A“ и „B“ се заменят съответно „C“ и „D“" (ДВ бр. 117/2026, § 15 of the ЗИД
        # на ЗГ, on ЗЗТ): „с“ left out; § 16 has the same words with it
        text = regex.sub(r"“\s+се\s+заменят\s+съответно\s+(?=„)", "“ се заменят съответно с ", text)
    # "след думата „а“ и след думата „б“ се добавя „в“": the same words after each of them
    text = regex.sub(
        r"(?P<a>\b(?:след|пред|преди)\s+(?:думите|думата)\s+„[^„“]+“)"
        r"(?=\s+и\s+(?:след|пред|преди)\s+(?:думите|думата)\s+„[^„“]+“"
        r"(?P<add>\s+се\s+добавят?\s+(?:думите\s+|думата\s+)?„[^„“]+“))",
        lambda m: m["a"] + m["add"],
        text,
    )
    # "В чл. 14, ал. 3 … последното изречение се изменя така: „…“" (ДВ бр. 59/1998, § 11,
    # ЗСПЗЗ): the sentence alone, never the whole алинея
    text = regex.sub(
        r"\b(първо|второ|трето|четвърто|пето|шесто|седмо|осмо|девето|десето|последно)то\s+изречение\s+(?=се\s+изменя\s+така)",
        lambda m: f"изречение {m[1].lower()} ",
        text,
        flags=regex.IGNORECASE,
    )
    # "думите „чл. 49, ал. 1, т. 2 или 4 от Закона за противодействие на корупцията се заменят
    # с „чл. 75 …“" (ДВ бр. 16/2026, § 95, ЗОНПИ чл. 108, ал. 6): the first quote not closed
    if text.count("„") > text.count("“"):
        text = regex.sub(
            r"(\bдумите\s+„[^„“]{3,300}?)\s+(?=се\s+(?:заменят|заличават)\b)", r"\1“ ", text
        )
    # "В ал. 1 накрая точката се заличава и се добавя текстът „или други правоприемници. …“"
    # (ДВ бр. 107/1997, § 1, ЗВСВОНИ): the words go on after the unit's words, its full stop
    # dropped (the new words end with their own)
    text = regex.sub(
        r"накрая\s+точката\s+се\s+заличава\s+и\s+се\s+добав(?=я(?:т)?\s+(?:текстът\s+|думите\s+)?„[^„“]*[.;]“)",
        "накрая се добав",
        text,
    )
    # "Досегашният § 2 става § 4, като ал. 4 се отменя." (ДВ бр. 87/1995, § 3, т. 3, ЗВСВОНИ):
    # the change is in the unit under its new number, as "… и в него …"
    text = regex.sub(
        r"^([Дд]осегашн(?:ият|ата|ото)\s+[^„“,]+?\s+става\s+[^„“,]+?),\s+като\s+(?=\S)",
        lambda m: m[1] + (" и в нея " if m[1].lower().startswith("досегашната") else " и в него "),
        text,
    )
    # "Текстът на чл. 5 става ал. 1 и се създава ал. 2:" (ДВ бр. 107/1997, ЗОСОИ § 1, т. 3
    # on ЗВСВОНИ): "В чл. 5 текстът става ал. 1 и …"
    text = regex.sub(
        r"^(?:[Дд]осегашният\s+)?[Тт]екстът\s+на\s+(чл\.\s*\d+[а-я]?)\s+става\s+ал\.\s*1\b",
        r"В \1 текстът става ал. 1",
        text,
    )
    # "В чл. 1, ал. 1 … след думите „…“ се добавя текстът:" and the words on the line below (ДВ
    # бр. 107/1997, § 3 on ЗВСОИ)
    if (
        payload
        and len(payload) == 1
        and payload[0].lstrip().startswith("„")
        and regex.search(
            r"(?:думите|думата)\s+„[^„“]+“\s+се\s+добавят?\s+(?:текстът|думите):$", text
        )
    ):
        text, payload = f"{text[:-1]} {payload[0].strip()}", []
    # "В чл. 33, т. 4 след думата „бежанец“ се поставя запетая и се добавя:" and „хуманитарен
    # статут“ on the line below (ДВ бр. 54/2002, § 11, ЗЗО), "В ал. 1 в началото се добавя:"
    # (ДВ бр. 61/2002, § 74, ЗППЦК чл. 155), "В ал. 8 накрая се добавя:" (ДВ бр. 45/1995, § 26,
    # ЗСПЗЗ), "В ал. 7 се добавя ново второ изречение:": the words as if on the same line. Not
    # in an annex, where such a line is a row of its table or a field of its form
    if (
        payload
        and len(payload) == 1
        and not (ctx.path and ctx.path[0].t == "annex")
        and "приложени" not in text.lower()
        and (below := regex.match(r"^\s*(„[^„“]+“)", payload[0])) is not None
    ):
        if regex.search(
            r"(?:\bнакрая|\bв\s+началото|(?:думите|думата)\s+„[^„“]+“\s+се\s+поставя\s+запетая\s+и)"
            r"\s+се\s+добавя:$",
            text,
        ):
            text, payload = f"{text[:-1]} {below[1]}", []
        elif (
            ns := regex.search(
                r"\bсе\s+добавя\s+ново\s+(първо|второ|трето|четвърто|пето)\s+изречение\s*:$", text
            )
        ) is not None:
            text, payload = f"{text[: ns.start()]}се създава изречение {ns[1]}: {below[1]}", []
    # "Досегашното приложение № 5 към чл. 200а, ал. 6, т. 1, буква „а“ става приложение № 5 към
    # чл. 195, … и в наименованието думите „…“ се заменят с „…“" (ДВ бр. 105/2014, § 39, т. 20
    # and 21, ЗКПО): the annex keeps its number; what it is attached to changes, in its title
    # and in the words under it that repeat the title
    if (
        moved := regex.match(
            r"^Досегашното\s+приложение\s+№\s*(\d+[а-я]?)\s+към\s.+?\s+става\s+приложение\s+№\s*\1\s+"
            r"към\s.+?\s+и\s+в\s+наименованието\s+(думите\s+„.+“\s+се\s+заменят\s+с\s+„.+)$",
            text,
        )
    ) is not None:
        text = f"В приложение № {moved[1]} навсякъде {moved[2]}"
    # "В т. 3 думите по думите „чл. 234 и 235“ се заменят …" (ДВ бр. 86/2018, § 112, ЗОП чл. 236)
    text = regex.sub(r"\b(думите)\s+по\s+думите\s+(?=„)", r"\1 ", text)
    # "В чл. 293 се добавя т. 7:" (ДВ бр. 14/2017, § 132, ППЗИНЗС): "се създава"
    if payload and "приложени" not in text.lower():
        text = regex.sub(r"\bсе\s+добавя(?=\s+(?:т|ал)\.\s*\d+[а-я]?:$)", "се създава", text)
    # "…, а думите „Сигурност - военна полиция и военно контраразузнаване“ („Сигурност - ВП и
    # ВКР“)“ се заменят с „Военна полиция“." (ДВ бр. 44/2008, § 2, ППЗЗКИ чл. 119): a name in
    # its quotes, its short form after it, and one closing quote of the words' own pair
    text = regex.sub(
        r"\bдумите\s+(„[^„“]+“\s+\(„[^„“]+“\))“\s+се\s+заменят\s+с\s+(„[^„“]+“)",
        r"думите „\1“ се заменят с „\2“",
        text,
    )
    # "Алинея 1 на чл. 18 се изменя, както следва:" (ДВ бр. 27/1991, ЗУКТС): "се изменя така:"
    text = regex.sub(r"\bсе\s+изменя(т?),?\s+както\s+следва\s*:", r"се изменя\1 така:", text)
    # "дд) точка14 се отменя;" (ДВ бр. 67/2003, § 121, ЗКФН чл. 17, ал. 1): the word and the
    # number typed together still name т. 14, not the алинея around it
    q = text.find("„")
    head, tail = (text, "") if q < 0 else (text[:q], text[q:])
    # "Досегашната ал. 6 става ал 7." (ДВ бр. 71/2019, § 1, ЗВР чл. 24): the dot left out
    head = _NO_DOT_RE.sub(r"\1. ", head)
    # "Създават се чл. 19б, 19в и 19 г:" (ДВ бр. 97/2012, § 16, ЗА): a letter set apart
    head = regex.sub(
        # (not a conjunction or a preposition: "ал. 1 и 2", "чл. 5 в ал. 2")
        r"(\b(?:[Чч]л\.|[Чч]ленове)\s*(?:\d{1,3}[а-я]?\s*,\s*)*\d{1,3}[а-я]?\s+и\s+\d{1,3}"
        r"|\b(?:[Чч]л\.|[Чч]ленове)\s*\d{1,3}) (?![аивсоук]\b)([а-я])(?=\s*[:,;]|\s*$)",
        r"\1\2",
        head,
    )
    # "Създава се чл. 251г.1:" (ДВ бр. 103/2016, ЗЕС): a stacked suffix printed with a dot
    head = regex.sub(r"(\b[Чч]л\.\s*\d+[а-я])\.(\d{1,2})\b(?![.,]\d)", r"\1\2", head)
    # "Досегашният § 1 става параграф единствен.", "В параграф единствен на допълнителната
    # разпоредба се създават т. 7 …", "Досегашният параграф единствен става § 1 и в него:"
    # (ДВ бр. 112/2001, 92/2004, 41/2007, ЗЕЗ): the one § of its zone is its § 1, as a base
    # act's "Параграф единствен." is read (parse.structure)
    head = _SOLE_PAR_RE.sub("§ 1", head)
    text = _WORD_NUMBER_RE.sub(r"\1 ", head) + tail
    # "а след думите „Регламент 1060/2009“ и се добавя „както и в …“" (ДВ бр. 103/2012, §
    # 82, ЗКФН чл. 15, ал. 1, т. 15): a stray "и" before the verb
    text = _STRAY_AND_RE.sub(r"\1 \2", text)
    # "Алинея 2 се заличава." (ДВ бр. 60/1999, § 40, т. 2, ЗВО чл. 63): a unit struck out is
    # repealed
    text = _UNIT_STRUCK_RE.sub(r"\1 се отменя\2", text)
    if (wl := _WORDS_LEAD_RE.match(text.strip())) is not None:
        return [], replace(ctx, words=wl["w"])
    if "„" not in text and _EVERYWHERE_LEAD_RE.match(text.strip()) is not None:
        return [], replace(ctx, everywhere=True)
    if ctx.words and text.lstrip().startswith("„"):
        text = f"{ctx.words} {text.lstrip()}"
    said = text
    if (dr := _DROPS_RE.match(text.strip())) is not None:
        # "В Преходни и заключителни разпоредби Параграф 2, ал. 2 – отпада." / "… думите „с
        # изключение на“ – отпадат." (ДВ бр. 67/2023, §§ 2–5, ЗКПОМОДРДПУ): "отпада" for
        # "се отменя" / "се заличават"
        head = dr["head"]
        text = f"{head} се заличават." if "„" in head else f"{head} се отменя."
    if (ua := _UNIT_OF_ANNEX_RE.match(text.strip())) is not None:
        # "Точка 28 от приложението към чл. 9, ал. 1, т. 2 се изменя така:" (ДВ бр.
        # 107/2003, § 29, ЗОАРАКСД) = "В приложението към … точка 28 се изменя така:"
        unit_ = regex.sub(r"^[Тт]очк[аи]\s*", "т. ", ua["unit"])
        text = f"В {ua['annex']} {unit_} {ua['rest']}"
    text = _BARE_RENUMBER_RE.sub(lambda m: _BARE_RENUMBER_AS[m["w"]], text)
    text = _BARE_SEC_RENUMBER_RE.sub(
        lambda m: "Досегашният § " if m["w"] == "Параграф" else "Досегашният чл. ", text
    )
    text = _BARE_SECS_RENUMBER_RE.sub("Досегашните § ", text)
    if not payload and (cf := _CHANGED_AS_FOLLOWS_RE.match(text)) is not None:
        of_ = {"Параграф": "§", "Член": "чл.", "Алинея": "ал.", "Точка": "т."}[cf["w"]]
        text = f"В {of_} {cf['n']} се правят следните изменения и допълнения:"
    text = _unit_on_unit(text)
    # "Досегашните ал. 4, 5, 6 и 7 стават съответно ал. 5, 6, 7 и нова ал. 8." (ДВ бр.
    # 103/2012, § 53, т. 5, ЗППЦК чл. 119): the last new number is called new
    text = _NEW_LAST_RE.sub(r"\1 и \2", text)
    if (rf := _REPEAL_FIRST_RE.match(text)) is not None:
        # read as "В Закона … (обн., …) в чл. 28 буква „б“ се отменя"
        units = rf["units"]
        if (of := _OF_UNIT_RE.match(units)) is not None:
            units = f"в {of['y']} {of['x']}"
        text = f"В {rf['act']} {units} се отменя{rf['pl'] or ''}."
    if regex.match(r"^\s*Приложенията\b(?!\s+№)", text):
        # "Приложенията към чл. 4, т. 2 се изменят така:" (ДВ бр. 17/2026, § 41, ЗК (2018)):
        # every annex attached there replaced, never чл. 4, т. 2 itself
        return [AmendOp(kind="unparsed", unit=unit, raw=text, act=ctx.act, note="annex")], ctx
    # "думите „…“ с заменят с „…“" (ДВ бр. 62/2019, § 5, т. 4, ЗКН): „се“ misprinted
    text = regex.sub(r"(?<=“)\s+с\s+(?=замен(?:я|ят)\s)", " се ", text)
    # "… се заменят с думите “ със заповед на министъра …“." (ДВ бр. 45/1995, § 18, ЗСПЗЗ чл.
    # 26): the new words opened with a closing quote
    text = regex.sub(
        r"(\bсе\s+заменя(?:т)?\s+(?:с|със)\s+(?:думите\s+|думата\s+)?)“\s*(?=[^„“]+“\W*$)",
        r"\1„",
        text,
    )
    if payload and regex.search(r"\bсе\s+изменя(?:т)?\s+така\.$", text.rstrip()):
        # "Член 5 се изменя така." + its new text (ДВ бр. 102/2012, § 82, ЗЛПХМ)
        text = text.rstrip()[:-1] + ":"
    # "в приложението към чл. 9, ал. 1, т. 2 се отменя т. 30." (ДВ бр. 82/2012, § 143,
    # ЗОАРАКСД): the verb before the unit
    text = regex.sub(
        r"\s+се\s+отменя(т)?\s+((?:т\.|точк[аи])\s*\d+[а-я]?(?:\s*(?:,|и|–|-)\s*\d+[а-я]?)*)"
        r"\s*([.;])?\s*$",
        lambda m: f" {m[2]} се отменя{m[1] or ''}{m[3] or '.'}",
        text,
    )
    # "в приложението т. 39 „Далекосъобщителни дейности“ се заличава." (ДВ бр. 41/2007, §
    # 25, ЗОАРАКСД): a point, named by its words, struck out
    text = regex.sub(
        r"(?<!думите\s)(?<!думата\s)\b((?:т\.|точка)\s*\d+[а-я]?)\s+„[^„“]+“\s+се\s+заличава\b",
        lambda m: (
            m[0]
            if m.string[: m.start()].count("„") > m.string[: m.start()].count("“")
            else f"{m[1]} се отменя"
        ),
        text,
    )
    if (
        payload
        and len(payload) == 1
        and (mt := regex.search(r"\bсе\s+добавя\s+следният\s+текст\s*:\s*$", text))
        and payload[0].strip().startswith("„")
    ):
        # "В приложение № 1 … в т. 1 се добавя следният текст:" + „Текстът е разположен …“
        # (ДВ бр. 33/1999, § 1, ЗДПНЗРБ): sentences added at the end of the unit
        text = text[: mt.start()] + "накрая се добавя " + payload[0].strip().rstrip(" ;")
        payload = []
    # "в „IХ. Министерство на икономиката“ се създава т. 7" (ДВ бр. 78/2002 on ЗПСК, its
    # annex a list of companies by ministry): a раздел of an annex, named by its heading
    text = _QUOTED_SECTION_RE.sub(
        lambda m: (
            "в раздел " + (m[2] or m[3]).translate(_ROMAN_LOOKALIKES)
            if m[1][:1] == "в"
            else "В раздел " + (m[2] or m[3]).translate(_ROMAN_LOOKALIKES)
        ),
        text,
    )
    # "„VIII. Министерство на енергетиката и енергийните ресурси“ се изменя така:" (ДВ бр.
    # 65/2008, § 24, ЗПСК): the раздел, named first
    text = _QUOTED_SECTION_FIRST_RE.sub(
        lambda m: "Раздел " + m[1].translate(_ROMAN_LOOKALIKES), text
    )
    # "В приложението към чл. 3, ал. 1 „Списък на търговските дружества …“ в раздел IX …": the
    # annex's title, quoted after it, names nothing more
    text = _ANNEX_TITLE_QUOTED_RE.sub(r"\1", text)
    if (an := _ANNEX_RENUMBER_RE.match(text.strip())) is not None:
        src_a = Segment(t="annex", n=int(an["a"]), s=letter_index(an["as"]) if an["as"] else 0)
        dst_a = Segment(t="annex", n=int(an["b"]), s=letter_index(an["bs"]) if an["bs"] else 0)
        rest = (an["rest"] or "").strip()[2:].strip()  # past the „и“
        ops_an: list[AmendOp] = []
        if src_a != dst_a:
            ops_an.append(AmendOp(kind="renumber", unit=unit, raw=text, act=ctx.act,
                                targets=[(src_a,)], to=[(dst_a,)]))  # fmt: skip
        if (ch := regex.match(r"се\s+изменя\s+така\s*:?\s*", rest)) is not None:
            label = f"{an['b']}{an['bs'] or ''}"
            inline = rest[ch.end() :].strip()
            more, _ = classify_text(f"Приложение № {label} се изменя така:", ctx, unit=unit,
                                    payload=payload or ([inline] if inline else []))  # fmt: skip
            return ops_an + [replace(o, raw=text) for o in more], ctx
        if rest:
            more, _ = classify_text(rest[:1].upper() + rest[1:], replace(ctx, path=(dst_a,)),
                                    unit=unit, payload=payload)  # fmt: skip
            return ops_an + more, ctx
        if ops_an:
            return ops_an, ctx
    if (an := _ANNEX_NUMBERED_RE.match(text.strip())) is not None:
        number = Segment(t="annex", n=int(an["b"] or an["b2"]),
                         s=letter_index(an["bs"]) if an["bs"] else 0)  # fmt: skip
        ops_nu = [AmendOp(kind="renumber", unit=unit, raw=text, act=ctx.act,
                          targets=[(Segment(t="annex", n=0),)], to=[(number,)])]  # fmt: skip
        if an["rest"]:
            more, _ = classify_text(an["rest"][:1].upper() + an["rest"][1:], ctx, unit=unit,
                                    payload=payload)  # fmt: skip
            ops_nu += [replace(o, raw=text) for o in more]
        return ops_nu, ctx
    if (an := _ANNEX_READDRESSED_RE.match(text.strip())) is not None and not payload:
        same = Segment(t="annex", n=int(an["n"]), s=letter_index(an["s"]) if an["s"] else 0)
        return [AmendOp(kind="replace-words", unit=unit, raw=text, act=ctx.act, targets=[(same,)],
                        old=an["x"], new=an["y"])], ctx  # fmt: skip
    if (mr := _ANNEX_RETITLED_RE.match(text.strip())) is not None:
        # "Заглавието „Приложение към чл. 3, ал. 1“ се заменя с „Приложение № 1 към чл. 3, ал.
        # 1“ и в „I Министерство …“ се създава т. 39:" (ДВ бр. 20/2003, § 4, ЗПСК): the annex
        # gets a number; what follows the „и“ is an instruction within it
        src_a = Segment(t="annex", n=int(mr["a"]) if mr["a"] else 0)
        dst_a = Segment(t="annex", n=int(mr["b"]))
        ops0 = [AmendOp(kind="renumber", unit=unit, raw=text, act=ctx.act, targets=[(src_a,)],
                        to=[(dst_a,)])]  # fmt: skip
        rest = mr["rest"].strip()
        if rest:
            more, _ = classify_text(rest[:1].upper() + rest[1:], replace(ctx, path=(dst_a,)),
                                       unit=unit, payload=payload)  # fmt: skip
            return ops0 + more, ctx
        return ops0, ctx
    if (
        payload
        and len(payload) >= 2
        and (
            zw := regex.match(
                r"^(?:\d+\.\s*)?(?P<z>(?:Допълнителн|Преходн|Заключителн)\w+\s+"
                r"разпоредба)\s+се\s+изменя\s+така\s*:\s*$",
                text.strip(),
            )
        )
        and (zq0 := parse_zone(zw["z"].replace("ата ", "а ").lower())) is not None
        and parse_zone(payload[0].strip(" „“”.;")) == zq0
        and (sq := regex.match(r"^§\s*(\d+)\.\s", payload[1].lstrip("„“"))) is not None
        and not any(regex.match(r"^„?§\s*\d", x) for x in payload[2:])
    ):
        # "Допълнителната разпоредба се изменя така:" / „Допълнителна разпоредба“ / „§ 1. По
        # смисъла на правилника: …“ (ДВ бр. 18/2006, ПМС № 31/2006, § 32 on the ППЗП): the
        # zone's one §, replaced by the new text
        tgt: Path = (Segment(t="sec", n=int(sq[1]), zone=zq0),)
        body = ["„" + payload[1].lstrip("„“"), *payload[2:]]
        return [AmendOp(kind="replace", unit=unit, raw=text, act=ctx.act, targets=[tgt],
                        payload=body)], ctx  # fmt: skip
    if (zr2 := _ZONE_NAMED_RE.match(text)) is not None and (zq := parse_zone(zr2["z"])) is not None:
        # "В раздела „Заключителна разпоредба“ се правят следните изменения:" (ДВ бр. 87/1995,
        # § 3), "В раздел „Допълнителна разпоредба“ …" (бр. 51/1996, ЗВСВОНИ): that zone
        ctx = replace(ctx, path=(), zone=zq)
        rest_z = text[zr2.end() :]
        text = "В него " + rest_z if not rest_z[:1].isupper() else rest_z
    if (
        payload
        and len(payload) == 1
        and (
            zp := regex.match(
                r"^(?:\d+\.\s*)?(?:[Зз]аглавието|[Нн]аименованието)\s+„([^„“]*разпоредб[аи])“"
                r"\s+се\s+изменя\s+така\s*:\s*$",
                text.strip(),
            )
        )
        and parse_zone(payload[0].strip(" „“.;")) is not None
    ):
        # "Заглавието „Заключителна разпоредба“ се изменя така:" + „Преходни и заключителни
        # разпоредби“ on the next line (ДВ бр. 87/1995, § 3, ЗВСВОНИ)
        text = f"Заглавието „{zp[1]}“ се изменя така: „{payload[0].strip(' „“.;')}“"
        payload = []
    if (
        payload
        and (
            zc := regex.match(
                r"^(?:\d+\.\s*)?(?:[Сс]ъздава(?:т)?\s+се|[Сс]е\s+създава(?:т)?)"
                r"\s+(?:нов\s+)?(?:раздел\s+)?„(?P<z>[^„“]*разпоредб[аи])“\s*:\s*$",
                text.strip(),
            )
        )
        and parse_zone(zc["z"]) is not None
        and (
            secs := [
                m[1] for x in payload if (m := regex.match(r"^„?§\s*(\d+[а-я]?)\.", x.strip()))
            ]
        )
    ):
        # "Създава се раздел „Допълнителни разпоредби“:" + „Допълнителни разпоредби / § 1. …
        # / § 2. … / § 2а. …“ (ДВ бр. 79/1996, § 20, ЗСПЗЗ): the zone with the §§ it sets out
        sec_list = secs[0] if len(secs) == 1 else ", ".join(secs[:-1]) + " и " + secs[-1]
        text = f"Създават се „{zc['z']}“ с § {sec_list}:"
    if (zm2 := _ZONE_RETITLED_RE.match(text.strip())) is not None:
        za, zb = parse_zone(zm2["a"] or zm2["a2"]), parse_zone(zm2["b"] or zm2["b2"])
        if za is not None and za == zb:
            # "Заглавието „Допълнителна разпоредба“ става „Допълнителни разпоредби“" (ДВ бр.
            # 51/1996, § 2, ЗВСВОНИ): a zone's heading within its kind, nothing to apply
            return [AmendOp(kind="replace", unit=unit, raw=text, act=ctx.act, heading=True,
                            note="zone heading")], replace(ctx, path=(), zone=za)  # fmt: skip
        if za is not None and zb is not None and za != zb:
            # "Досегашните „Допълнителни и заключителни разпоредби“ стават „Преходни и
            # заключителни разпоредби“ и в тях се правят следните изменения:" (ДВ бр. 33/2000, §
            # 41, ЗТТИ); "Заглавието „Заключителна разпоредба“ се изменя така: „Преходни и
            # заключителни разпоредби“" (бр. 87/1995, § 3, ЗВСВОНИ): the zone's §§ are another
            # zone's from now on; the points below amend them there
            zop = AmendOp(kind="renumber", unit=unit, raw=text, act=ctx.act, note="zone",
                          targets=[(Segment(t="sec", n=0, zone=za),)],
                          to=[(Segment(t="sec", n=0, zone=zb),)])  # fmt: skip
            return [zop], replace(ctx, path=(), zone=zb)
    if (hm := _HEADING_MOVED_RE.match(text.strip())) is not None:
        # "Наименованието на глава …, раздел II „…“ се поставя след чл. 58." (ДВ бр. 95/2005, §
        # 22, ППЗНЗ): the heading stands further on; the articles it leaves go on in the раздел
        # before it
        names = [parse_heading(x[:1].upper() + x[1:]) for x in regex.split(r",\s*", hm["head"])]
        after = _expand(_citations(hm["after"]))
        if all(names) and len(after) == 1 and len(after[0]) == 1:
            return [AmendOp(kind="provision", unit=unit, raw=text, act=ctx.act,
                            targets=[tuple(x[0] for x in names if x)],
                            to=after, note=HEADING_MOVED)], ctx  # fmt: skip
    if in_annex(ctx.path) and (rn := _ROWS_RENUMBERED_RE.match(text.strip())) is not None:
        # "3. Досегашните поредни № 149 и 150 стават съответно 151 и 152." (ДВ бр. 59/2024, § 48,
        # ППЗАДС, приложение № 17аа)
        lo, hi, lo2, hi2 = (int(rn[g]) for g in "abce")
        if hi - lo == hi2 - lo2 and (hi - lo == 1 or (hi > lo and rn["d"] != "и")):
            return [AmendOp(kind="provision", unit=unit, raw=text, act=ctx.act,
                            targets=[ctx.path], old=f"{lo}-{hi}", new=f"{lo2}-{hi2}",
                            note=ROWS_RENUMBERED)], ctx  # fmt: skip
    if _GRAPHIC_RE.match(text.strip()):
        # "Графичното изображение на държавния печат … в приложение № 1 … да се приведе в
        # съответствие с изискванията по § 1." (ДВ бр. 33/1999, § 2, ЗДПНЗРБ): an image is
        # to be redrawn; no words of the act change
        return [AmendOp(kind="provision", unit=unit, raw=text, act=ctx.act,
                        note="graphic image")], ctx  # fmt: skip
    if payload and (_whole_annex(text) is not None or _ANNEXES_WHOLE_RE.match(text.strip())):
        # „Приложение № 1a към чл. 20, ал. 2“ with a Latin „a“ (ДВ бр. 26/2009, ПМС № 69, §
        # 27 on ППЗСП; бр. 8/2007, § 71 on ППЗАДС): the new annex's heading names the Cyrillic
        # one; „Приложение № 9бкъм чл. 56д“ (бр. 8/2007): its words set apart
        payload = [
            regex.sub(
                r"^(„?\s*Приложение\s*№\s*\d+[а-я]?)към\b",
                r"\1 към",
                _LATIN_ANNEX_A_RE.sub(r"\1а", x),
            )
            for x in payload
        ]
    if (aops := _annexes_whole(text, payload or [], unit, ctx)) is not None:
        return aops, ctx
    if payload and (mw2 := _WHOLE_ANNEXES_RE.match(text.strip())) is not None:
        # "Приложения № 1 и 2 към чл. 8, ал. 1 се изменят, както следва: „Приложение № 1 … /
        # Приложение № 2 …“" (ДВ бр. 28/2000, § 14, ЗЗТ): each annex whole, its new text from
        # its own title on; never чл. 8, ал. 1, whose text it would replace
        nums = [int(x) for x in regex.findall(r"\d+", mw2["l"])]
        heads: list[int] = [i for i in (
            next((i for i, x in enumerate(payload)
                  if regex.match(rf"^„?\s*Приложение\s*№\s*{n}(?!\d)", x.strip())), None)
            for n in nums
        ) if i is not None]  # fmt: skip
        if len(heads) == len(nums) and heads == sorted(heads) and heads[0] == 0:
            stops = [*heads[1:], len(payload)]
            return [
                AmendOp(kind="replace", unit=unit, raw=text, act=ctx.act,
                        targets=[(Segment(t="annex", n=n),)], payload=payload[a:b],
                        note="whole annex")
                for n, a, b in zip(nums, heads, stops, strict=True)
            ], ctx  # fmt: skip
        return [AmendOp(kind="unparsed", unit=unit, raw=text, act=ctx.act,
                        note="annexes replaced whole, their new texts not found")], ctx  # fmt: skip
    if payload and (aw := _whole_annex(text)) is not None:
        # "Приложение № 2 към чл. 6, ал. 1, т. 2 и 3 се изменя така:", "Създава се приложение
        # № 2а към чл. 35а:" (ДВ бр. 94/2007, §§ 61 – 65, ЗБР): the annex whole, with its units
        kind, seg = aw
        body = [x for x in payload[1:] if x.strip(" „“")]
        if body and all(regex.match(r"^„?\(?Забележка\s+на\s+редакцията", x) for x in body):
            # "„Приложение към чл. 99а, ал. 1 / Забележка на редакцията: виж приложението в
            # PDF-а на броя“" (ДВ бр. 60/2012 on ЗДвП): the annex is in the issue's PDF only;
            # it is made with its heading, the editor's note being no text of the law
            # (precision round 12)
            heading_only = [payload[0].rstrip("“") + "“"]
            return [AmendOp(kind=kind, unit=unit, raw=text, act=ctx.act, targets=[(seg,)],
                            payload=heading_only, note="whole annex")], ctx  # fmt: skip
        if any(regex.match(r"^„?\(?Забележка\s+на\s+редакцията", x) for x in body):
            # the annex cut from the issue PDF follows the note (build.with_pdf_annexes): the
            # note goes, the text stays
            payload = [
                payload[0],
                *(
                    x
                    for x in payload[1:]
                    if not regex.match(r"^„?\(?Забележка\s+на\s+редакцията", x)
                ),
            ]
        return [AmendOp(kind=kind, unit=unit, raw=text, act=ctx.act, targets=[(seg,)],
                        payload=payload, note="whole annex")], ctx  # fmt: skip
    if (mw := _HEADING_RENUMBER_WHOLE_RE.match(text.strip())) is not None and payload:
        # "Досегашната глава пета с чл. 49а – 53 става глава седма с чл. 85 – 87 и се изменя
        # така: „Глава седма …“" (ДВ бр. 102/2022, § 29, ЗПЗП): the chapter and its articles
        # give way to the new text under the new number, as "Глава втора се изменя така"
        ha, hb = parse_heading(mw["a"]), parse_heading(mw["b"])
        if ha is not None and hb is not None and not ha[1] and not hb[1] and ha[0].t == hb[0].t:
            # its articles named („с чл. 49а – 53“): the first and the last, whatever their
            # parents (a law put чл. 53 in beside them)
            arts = [x.start for x in _citations(mw["arts"] or "")] + [
                x.end for x in _citations(mw["arts"] or "") if x.end
            ]
            arts = sorted({path_slug(x): x for x in arts if len(x) == 1}.values(),
                          key=lambda x: (x[0].n, x[0].s))  # fmt: skip
            ends = [arts[0], arts[-1]] if arts else []
            return [AmendOp(kind="replace", unit=unit, raw=text, act=ctx.act,
                            targets=[(ha[0],), *ends], to=[(hb[0],)], payload=payload,
                            note="whole heading")], ctx  # fmt: skip
    if (hrs := _headings_renumber(text)) is not None:
        return [AmendOp(kind="renumber", unit=unit, raw=text, act=ctx.act, targets=hrs[0],
                        to=hrs[1])], ctx  # fmt: skip
    if (hr := _heading_renumber(text, ctx)) is not None:
        src_h, dst_h = hr
        hops = [AmendOp(kind="renumber", unit=unit, raw=text, act=ctx.act, targets=[src_h],
                        to=[dst_h])]  # fmt: skip
        mt = _HEADING_RENUMBER_RE.match(text.strip())
        if (
            mt is not None
            and not mt["title"]
            and payload
            and regex.search(r"наименованието\s+му\s+се\s+изменя\s+така\s*:\s*$", text)
        ):
            # "Досегашният раздел II става раздел III и наименованието му се изменя така:" +
            # „Лицензиране …“ on the line below (ДВ бр. 107/2002, § 57 on ЗЗО; precision round 11)
            joined = " ".join(x.strip() for x in payload).strip()
            title_ = joined if joined.startswith("„") and joined.endswith("“") else None
        else:
            title_ = mt["title"] if mt is not None else None
        if mt is not None and title_:
            title = title_[1:-1].strip()
            if (ph := parse_heading(title)) is not None and ph[1]:
                title = ph[1]  # „Раздел III Помирителни комисии …“: the words after the number
            hops.append(AmendOp(kind="replace", unit=unit, raw=text, act=ctx.act,
                                targets=[dst_h], payload=[f"„{title}“"], heading=True))  # fmt: skip
        if mt is not None and mt["rest"]:
            # "… и в него в чл. 187 се правят следните изменения:": the points below are чл. 187's
            more, ctx = classify_text(
                "В" + mt["rest"][1:], ctx, unit=unit, payload=payload,
                in_supplementary=in_supplementary,
            )  # fmt: skip
            hops += [o for o in more if o.kind != "unparsed"]
        return hops, ctx
    _LETTERED.clear()
    ops, out = _classify_text(text, ctx, unit=unit, payload=payload,
                              in_supplementary=in_supplementary)  # fmt: skip
    if (
        # nothing at all: "накрая се добавя „които включват …:" + "1. …" (ДВ бр. 88/2023, §
        # 104, ЗЛПХМ чл. 266а, ал. 5), taken for the lead of points below
        (not ops or (len(ops) == 1 and ops[0].kind == "unparsed"))
        and payload
        and (wp := _words_then_points(text, payload, ctx, unit, in_supplementary)) is not None
    ):
        ops, out = wp
    if (
        (sr := _SECOND_REPLACE_RE.search(text)) is not None
        and len(ops) == 1
        and ops[0].kind == "replace-words"
        and (ops[0].old, ops[0].new) == (sr["o1"], sr["n1"])
    ):
        ops.append(replace(ops[0], old=sr["o2"], new=sr["n2"], near=None))
    if text != said:
        for o in ops:
            if o.raw == text:
                o.raw = said  # the words as ДВ prints them
    for o in ops:
        for a, b in _LETTERED:
            # "1. Параграфи 4 – 4ж се изменят така:" under "В преходните и заключителните
            # разпоредби …" (ДВ бр. 98/1997, § 29, ЗСПЗЗ): the targets took the zone since
            ta = next((t for t in o.targets if _bare(t[len(t) - len(a) :]) == _bare(a)), None)
            tb = next((t for t in o.targets if _bare(t[len(t) - len(b) :]) == _bare(b)), None)
            if ta is not None and tb is not None and ta[:-1] == tb[:-1]:
                o.ranges.append((ta, tb))
    _LETTERED.clear()
    if ctx.everywhere:
        for o in ops:
            if o.kind in ("replace-words", "delete-words") and not o.targets:
                o.everywhere = True
    for o in ops:
        if o.kind == "replace" and o.heading and not o.targets and o.note is None:
            # "В допълнителната разпоредба: 1. Наименованието се изменя така: „Допълнителни
            # разпоредби“." (ДВ бр. 88/2026, § 2, ЗРЖМ): a zone's heading, singular made
            # plural; a zone is no unit, and its §§ stay where they are
            new = o.payload[0] if o.payload else text[text.rfind(":") + 1 :]
            zm = _ZONE_RX.search(text[: text.rfind(":")]) if ":" in text else None
            zone = ctx.zone or (zone_from_match(zm) if zm else None)
            if zone is not None and parse_zone(new.strip(" „“.;")) == zone:
                o.note = "zone heading"
    if len(ops) == 1 and ops[0].kind == "renumber" and payload and text.rstrip().endswith(":"):
        # "в чл. 4 досегашната ал. 4 „(отм., …)“ става ал. 6: „(6) …“" (ДВ бр. 103/2017, §
        # 37): the unit's new text comes with its new number
        ops[0].payload = list(payload)
    if (
        out.path
        and out.path[-1].t == "item"
        and text.rstrip().endswith(":")
        and regex.match(r"^(?:Във|В)\s+т\.\s*\d+[а-я]?\s*:$", text.strip())
    ):
        # "В т. 29:" heads instructions on the points of т. 29's own list
        out = replace(out, inner=True)
    return ops, out


_POINT_LINE_RE = regex.compile(r"^(\d+)\.\s*\S")
_WORDS_KINDS = ("replace-words", "append-words", "insert-words")


def _words_then_points(
    text: str, payload: list[str], ctx: _Ctx, unit: str, in_supplementary: bool
) -> tuple[list[AmendOp], _Ctx] | None:
    """New words that open a list, its points inside the same quote: "В ал. 2 накрая думите
    „заинтересована страна“ се заменят със „заинтересовано лице, като обхваща:" + "1. …;"
    … "4. … данни.“" (ДВ бр. 30/2018, § 31, ЗРАСРБ чл. 30). The words change, and the
    points are created under the unit, as "Създават се т. 1 – 4: „…“" would."""
    if payload[0].startswith("„") and text.rstrip().endswith(payload[0].strip()):
        payload = payload[1:]  # the new words, where the quote opened mid-line
    if not payload:
        return None
    last = payload[-1].rstrip(" .;,")
    if not (
        text.count("„") > text.count("“")
        and text.rstrip().endswith(":")
        and last.endswith("“")
        and "„" not in payload[0][:1]
    ):
        return None
    # letters under a точка: "… източници, като:" + "а) …, и" + "б) ….“" (ДВ бр. 35/2025, § 9,
    # ЗГ чл. 54, ал. 1, т. 2)
    letters = [letter_index(m[1]) for ln in payload if (m := regex.match(r"^\s*([а-я])\)\s", ln))]
    nums = letters or [int(m[1]) for ln in payload if (m := _POINT_LINE_RE.match(ln))]
    if not nums or nums != list(range(1, len(nums) + 1)):
        return None
    ops, out = _classify_text(f"{text.rstrip()}“.", ctx, unit=unit,
                              in_supplementary=in_supplementary)  # fmt: skip
    if not ops or any(o.kind not in _WORDS_KINDS for o in ops):
        return None
    targets = {tuple(o.targets) for o in ops}
    if len(targets) != 1 or len(ops[-1].targets) != 1:
        return None
    at = ops[-1].targets[0]
    points = replace(
        ops[-1], kind="insert", old=None, new=None, anchor=None, near=None, everywhere=False,
        sentence=None, heading=False, ranges=[],
        targets=[(*at, Segment(t="letter" if letters else "item", n=k)) for k in nums],
        payload=[f"„{payload[0]}", *payload[1:-1], last],
    )  # fmt: skip
    for o in (*ops, points):
        o.raw = text
    return [*ops, points], out


#: "В чл. 8, ал. 2 т. 1 и 3 се заличават." (ЗАРПОДМ), "Буква „б“ се заличава." (ЗБСППМН), "В
#: приложение № 2 т. 18, 25 и 28 се заличават." (ЗМПВВППРБ): units struck out are repealed
#: (precision round 11)
_UNITS_STRUCK_RE = regex.compile(
    r"(?<![„\w])(?P<u>(?:[Тт]\.|[Тт]очки|[Тт]очка|[Бб]уква|[Бб]укви|[Аа]л\.|"
    r"[Аа]линея|[Аа]линеи)\s*(?:„[а-я]“|\d+[а-я]?)(?:\s*(?:,|и)\s*"
    r"(?:„[а-я]“|\d+[а-я]?))*)\s+се\s+заличава(?P<t>т)?\b(?!\s+(?:думите|думата))"
)


_COMMAS_QUOTE_RE = regex.compile(r"(?<=^|[\s:]),,(?=[(\w§])")
_NAMED_HEADING_RE = regex.compile(
    r"^(?P<pre>.*?)се\s+създава\s+(?:нов\s+|нова\s+)?(?P<k>раздел|глава|дял)\s+"
    r"(?P<n>[IVXLІ]+[а-я]?|[а-я]+(?:\s+„[а-я]“)?)\s+(?:с\s+наименование\s+)?„(?P<name>.+)“\s*\.?\s*$"
)


#: A § that opens a line of new text: „§ 3. …“, „Параграф единствен. (1) …“
_NEW_SEC_RE = regex.compile(r"^„?\s*(?:§\s*(\d+)([а-я])?|Параграф\s+единствен)\.")


#: "Членове 10 и 11 от Закона за държавната собственост (обн., …) се отменят." (ДВ бр.
#: 117/1997, ЗМДТ, ПЗР § 8): the law named after its articles, as "В Закона … членове 10 и 11
#: се отменят". The act was lost and the repeal never made (curation, wave 1). "Член 52а от
#: Правилника за прилагане на Закона за тютюна …, приет с Постановление № 39 … (обн., …), се
#: изменя така:" (ДВ бр. 83/2006, § 12): a правилник or a наредба, and the comma after the note
_LAW_AFTER_UNIT_RE = regex.compile(
    r"^(?P<u>(?:Член|Членове|Алинея|Алинеи|Точка|Точки)\s+\d[^„“()]{0,80}?)\s+от\s+"
    r"(?P<act>(?:Закона\s+за\s+(?!изменение|допълнение)|Кодекса\s|[А-Я][а-я-]+\s+кодекс\b"
    r"|Правилника\s+за\s|Наредбата\s+за\s"
    r"|[А-Я][а-я-]+\s+процесуален\s+кодекс\b)[^„“()]{0,200}?)"
    r"(?P<note>\s*\((?:[^()]|\([^()]*\))*\))?,?\s+(?P<verb>се\s+(?:отменя|отменят|изменя|изменят)\b)"
)


#: "§ 5. В чл. 22, ал. 2 от Закона за местното самоуправление и местната администрация числото
#: „50 000“ се заменя с „500 000“." (ДВ бр. 33/1998): another law named with no „(обн., …)“
#: after it. The words after its name were read as part of it and the act was lost, with the
#: change, in silence (curation, wave 1). A bare „(ДВ)“ is put where the note belongs. So for
#: "§ 27. В Правилника за прилагане на Закона за насърчаване на заетостта се правят следните
#: изменения:" (ДВ бр. 66/2026, ПМС № 85/2026).
_LAW_WITHOUT_NOTE_RE = regex.compile(
    r"^(?P<head>(?:В|Във)\s+(?:(?:чл\.|§)\s*\d[^„“()]{0,80}?\s+(?:от|на)\s+)?"
    r"(?:(?:Правилника\s+за\s+прилагане\s+на\s+)?Закона\s+за\s+(?!изменение|допълнение)"
    r"|Кодекса\s+(?:за|на)\s+)[^„“().;:,]{3,220}?)"
    r"(?=\s*,?\s+(?:в\s+(?:чл\.|§)|чл\.|ал\.|т\.|числото|числата|думите|думата|изречение|"
    r"(?:след|преди|пред)\s+(?:думите|думата|чл\.)|накрая|навсякъде|"
    r"се\s+(?:създава|създават|отменя|отменят|правят|изменя|изменят|добавя|добавят|заличава"
    r"|заличават))(?![а-я]))"
)


def _classify_text(text: str, ctx: _Ctx, *, unit: str = "", payload: list[str] | None = None,
                   in_supplementary: bool = False) -> tuple[list[AmendOp], _Ctx]:  # fmt: skip
    """Classify one § / точка / буква of an amending act."""
    payload = payload or []
    # "а) в текста пред т. 1 накрая се поставя запетая …" (ДВ бр. 113/2007, § 22, ЗДДФЛ чл. 37)
    text = regex.sub(r"(\b[Тт]екст(?:а|ът))\s+пред\s+(?=т\.\s*\d|букв|б\.)", r"\1 преди ", text)
    # (not inside quoted words: "думите „за целите на чл. 24, ал. 2, т. 1, буква „в“ се
    # заличават", ДВ бр. 32/2009, § 4 on ЗДДФЛ, are words)
    text = _UNITS_STRUCK_RE.sub(
        lambda m: (
            m.group(0)
            if m.string[: m.start()].count("„") != m.string[: m.start()].count("“")
            or regex.search(r"(?:думите|думата)\s+„[^“]*$", m.string[: m.start()])
            else f"{m['u']} се отменя{m['t'] or ''}"
        ),
        text,
    )
    # "В чл. 49д се създава заглавие: „Съхраняване на документацията …“" (ДВ бр. 92/2018 on
    # ЗПОО), "Създава се заглавие: „Правомощия на кметовете на общини“." (бр. 47/2019 on
    # ЗАПСМП, under „В чл. 94р:“): an article's heading, put where it had none
    text = regex.sub(
        r"^(?P<a>(?:В|Във)\s+чл\.\s*\d+[а-я]*\s+)?(?:се\s+създава|[Сс]ъздава\s+се)\s+"
        r"заглавие\s*:?\s*(?=„(?![^“]*разпоредб))",
        lambda m: (
            f"{m['a'] or ''}заглавието се изменя така: "
            if m["a"]
            else "Заглавието се изменя така: "
        ),
        text,
    )
    # "в чл. 46, ал. 1, т. 8 се създава второ изречение: „…“" (ДВ бр. 122/1997, § 3, ЗМСМА)
    text = regex.sub(
        r"(?P<h>\bсе\s+(?:създава|добавя))\s+(?P<w>първо|второ|трето|четвърто|пето|шесто)\s+"
        r"изречение(?=\s*:)",
        r"\g<h> изречение \g<w>",
        text,
    )
    if (mb := _LAW_WITHOUT_NOTE_RE.match(text)) is not None:
        text = f"{mb['head']} (ДВ){text[mb.end('head') :]}"
    text = _LAW_AFTER_UNIT_RE.sub(
        lambda m: f"В {m['act']}{m['note'] or ''} {m['u'][:1].lower()}{m['u'][1:]} {m['verb']}",
        text,
    )
    # "В чл. 67 текстът става ал. 1." (ДВ бр. 96/2001 on ЗРТ): the article's text, as
    # "Досегашният текст става ал. 1"
    text = regex.sub(
        r"^((?:В|Във)\s+чл\.\s*\d+[а-я]*\s+)текстът\s+(?=става\s+ал\.\s*1\b)",
        r"\1досегашният текст ",
        text,
    )
    # "Основният текст става ал. 1." (ДВ бр. 2/2021, § 14 on ППЗЗДет), "сегашната ал. 4 става
    # ал. 5 и се изменя така:" (ДВ бр. 98/2020, § 2 on ППЗЗДет): as "досегашният …"
    text = regex.sub(
        r"^((?:(?:В|Във)\s+чл\.\s*\d+[а-я]*\s+)?)[Оо]сновният\s+текст\s+(?=става\s+ал\.\s*1\b)",
        lambda m: m[1] + ("досегашният" if m[1] else "Досегашният") + " текст ",
        text,
    )
    text = regex.sub(
        r"^((?:(?:В|Във)\s+[^„“]*?\s)?)([Сс])егашн(ата|ият|ото|ите|ия)"
        r"(?=\s+(?:ал\.|т\.|чл\.|алине|точк|бук|б\.)[^„]*?\s+(?:става|стават)\s)",
        lambda m: m[1] + ("Д" if m[2] == "С" else "д") + "осегашн" + m[3],
        text,
    )
    # "накрая се поставя запетайка" (ДВ бр. 101/2000 on ЗЗТ); "Точка 4 изменя така:" (ЗЗП)
    text = regex.sub(r"\bзапетайка\b", "запетая", text)
    text = regex.sub(r"(?<!\bсе\s)(?<=\S\s)изменя(т)?\s+така\b", r"се изменя\1 така", text)
    # "думите “ 300 до 1000“ се заменят" (ДВ бр. 61/2006 on ЗТИП); "думите „чл. 37, ал. 1 „се
    # заменят с" (бр. 92/2014 on ЗВД): a quote typed the wrong way round
    text = regex.sub(r"\b(думите|думата)\s+“\s*", r"\1 „", text)
    text = regex.sub(r"(?<=„[^„“]+)\s+„(?=се\s+(?:заменя|заличава))", "“ ", text)
    # "думите „§ 1, т. 4“ се заменят с § 1, т. 12“." (ДВ бр. 94/2005 on ЗТИП): the opening
    # quote of the new words left out
    text = regex.sub(
        r"(се\s+заменя(?:т)?\s+(?:с|със)\s+)(?=[^„“\s][^„“]{0,80}“\s*[.;]?\s*$)", r"\1„", text
    )
    # "В чл. 190г, т. 1 се създава буква „o“:" (ДВ бр. 23/2021 on ЗЗП), "Буква „e“ се изменя
    # така:" (бр. 102/2015 on ЗЗВВХВС): a Latin look-alike for the Cyrillic letter
    text = regex.sub(
        r"(?<=\b[Бб]укв[аи]\s+„)[aeopcxyk](?=“)", lambda m: "аеорсхук"["aeopcxyk".index(m[0])], text
    )
    # "В т. 7 към приложение № 7в към чл. 37б, ал. 1 след думите …", "Точка 14 към
    # приложение № 5 към чл. 27, ал. 1 се изменя така:" (ДВ бр. 7/2012, §§ 10 – 13 on
    # ППЗАДС): the point of the annex, the annex named after it
    text = regex.sub(
        r"^(\s*(?:\d+\.\s*)?)(?:(?P<in>[Вв])\s+т\.|(?P<pt>[Тт]очка))\s*(?P<n>\d+[а-я]?)\s+към\s+"
        r"(?P<an>приложение\s*№\s*\d+[а-я]?(?:\s+към\s+чл\.\s*\d+[а-я]?(?:,\s*ал\.\s*\d+)?"
        r"(?:,\s*т\.\s*\d+)?)?)(?=\s+(?:след|пред|в\s|думите|се\s))",
        lambda m: (
            f"{m[1]}В {m['an']}, в т. {m['n']}" if m["in"] else f"{m[1]}В {m['an']} точка {m['n']}"
        ),
        text,
    )
    # "В глава втора „Нотариус“ раздел V „Стажант-нотариус“ с чл. 43-45 се отменя" (ДВ бр.
    # 18/2003, § 24, ЗННД): the articles went, the раздел stayed
    text = regex.sub(
        r"^(?P<h>В\s+глава\s+[\p{L}\d]+(?:\s+„[а-я]“)?)\s+„[^„“]{3,}“,?\s+(?=раздел\s+[IVXІХ]+\b)",
        r"\g<h>, ",
        text,
    )
    # "В глава седма наименоването на раздел I се изменя така" (ДВ бр. 26/2008, § 46, ЗНЗ), "В
    # глава седма, раздел II наименованието се изменя така": it was the глава that got the name
    text = regex.sub(r"\bнаименоването\b", "наименованието", text)
    text = regex.sub(
        r"^(?P<h>(?:\d+\.\s*)?В\s+глава\s+[\p{L}\d]+(?:\s+„[а-я]“)?),?\s+(?P<s>раздел\s+[IVXІХ]+[а-я]?)"
        r"\s+(?P<n>наименованието|заглавието)\s+(?=се\s+изменя\b)",
        r"\g<h> \g<n> на \g<s> ",
        text,
    )
    # "Раздел ІІІа на глава четвърта се отменя." (ДВ бр. 60/2018, § 20 on ППЗАДС): the
    # раздел of that глава, as „В глава четвърта раздел ІІІа се отменя.“
    text = regex.sub(
        r"^(\s*(?:\d+\.\s*)?)(Раздел\s+\S+)\s+(?:на|от)\s+(глава\s+\S+)\s+(се\s+отменя\b)",
        lambda m: f"{m[1]}В {m[3]} раздел {m[2].split(maxsplit=1)[1]} {m[4]}",
        text,
    )
    # "Вчл. 30 се правят следните изменения" (ДВ бр. 78/2010, §§ 12 and 26, бр. 59/2024, § 2
    # on ППЗАДС): the preposition glued to the unit
    text = regex.sub(r"^(\s*(?:\d+\.\s*|[а-я]\)\s*)?)(В|в)(?=(?:чл|ал|т)\.\s*\d)", r"\1\2 ", text)
    # "Създава се нова ал. 3: ,,(3) В срока по ал. 1 …“" (ДВ бр. 24/2018 on ЗБЛД, бр. 97/2017
    # on ЗТМТМ): two commas typed for the opening quote
    text = _COMMAS_QUOTE_RE.sub("„", text)
    payload = [_COMMAS_QUOTE_RE.sub("„", x) for x in payload]
    if not payload and (mh := _NAMED_HEADING_RE.match(text)) is not None:
        # "След чл. 107з се създава раздел II с наименование „Административни наказания“."
        # (ДВ бр. 95/2009 on ЗАДС), "След чл. 112 се създава нов раздел IV „Изграждане на нови
        # пристанища …“." (ДВ бр. 24/2004 on ЗМПВВППРБ): the heading's new text is its name
        # (дял втори of ДВ бр. 67/2003, § 43, КЗОО too)
        kind_ = mh["k"].lower()
        text = f"{mh['pre']}се създава {kind_} {mh['n']}:"
        payload = [f"„{kind_.capitalize()} {mh['n']}", f"{mh['name']}“"]
    row_name = ctx.row  # a row of an annex's table named by its words above this point
    if (
        len(payload) == 1
        and payload[0].lstrip().startswith("„")
        and regex.search(r"\bсе\s+заменя(?:т)?\s+с(?:ъс)?\s*$", text)
    ):
        # "В чл. 83, ал. 5 думите „…“ се заменят с" + "„и/или чрез …“." on a line of its own
        # (ДВ бр. 42/2019, § 4): the new words are the next line
        text, payload = f"{text} {payload[0].strip()}", []
    if (
        len(payload) == 1
        and payload[0].lstrip().startswith("„")
        and regex.search(r"\bнакрая\s+се\s+добавя(?:т)?\s+текстът\s*:\s*$", text)
    ):
        # "а) в ал. 1 накрая се добавя текстът:" + „Закона за Държавния застрахователен
        # институт (обн., …); …“ on a line of its own (ДВ бр. 107/1997, ЗОСОИ § 1, т. 1 on
        # ЗВСВОНИ чл. 2, ал. 1): the words go on after the unit's
        text, payload = f"{text.rstrip()[:-1].rstrip()} {payload[0].strip()}", []
    if (
        (mu := _point_of_annex(text)) is not None
        and (ma := ANNEX_RE.match(text, mu.start("a"))) is not None
        and (end := _annex_of_end(text, ma.end())) is not None
    ):
        # "… в т. 16 на приложението към чл. 9, ал. 1, т. 2 думата …", "т. 40 от
        # приложението към чл. 9, ал. 1, т. 2 се отменя" (ДВ бр. 59/2010, бр. 92/2011,
        # ЗОАРАКСД): read as "в приложението към …, в т. 16 думата …"
        unit_ = regex.sub(r"^[Тт]очка\s*", "т. ", mu["u"])
        lead = text[: mu.start()].rstrip()
        text = f"{lead} в {text[mu.start('a') : end]}, в {unit_} {text[end:].lstrip(' ,')}".lstrip()
        text = text[:1].upper() + text[1:]
    annex = _read_annex(text, ctx) if not ctx.annex else None
    if annex is None and (ctx.annex or _ANNEX_CTX_RE.match(text)):
        # "В приложенията …": no one annex named; so the points under it
        ctx = replace(ctx, annex=True)
        return [AmendOp(kind="unparsed", unit=unit, raw=text, act=ctx.act, note="annex")], ctx
    # "В чл. 60, ал. 1 и 3, чл. 88, ал. 4 навсякъде, чл. 89, ал. 1, … думите „републиканския
    # бюджет“ се заменят с „държавния бюджет“" (ДВ бр. 105/2014, § 26, ЗДДС): "навсякъде"
    # inside the list does not end it; the words go wherever they are in each unit
    mid = regex.search(r"(?<=\d[а-я]?)\s+навсякъде\s*,\s*(?=(?:чл|ал|т)\.\s*\d)", text)
    if mid is not None:
        text = f"{text[: mid.start()]}, {text[mid.end() :]}"
    if annex is not None:
        # "В приложението към закона в част I се правят следните допълнения:" (ДВ бр.
        # 88/2023, § 30): the annex, and the part of it named, is the context
        ctx, rest = annex
        if (mi := regex.match(r"^(?:във|в)\s+", rest, regex.I)) is not None:
            ctx, rest = _read_context("В " + rest[mi.end() :], ctx)
        elif regex.match(r"^(?:чл|ал|т)\.\s*\d", rest) and not ctx.path[1:]:
            # "В приложение № 1, чл. 3, ал. 3, т. 2 се правят следните изменения:" (ДВ бр.
            # 153/1998, § 32, т. 31 on ЗМДТ): the unit of the annex named after a comma
            ctx, rest = _read_context("В " + rest, ctx)
        # "В приложение № 2 към чл. 3 точка 5 се отменя.": the point, not the whole annex
        rest = regex.sub(r"^[Тт]очк[аи]\s+(?=\d)", "т. ", rest)
    else:
        ctx, rest = _read_context(text, ctx)
        if (
            ctx.act is not None
            and not ctx.path
            and (bare := rest.lstrip(" ,"))
            and (an := _read_annex(bare[:1].upper() + bare[1:], ctx)) is not None
        ):
            # "В Закона за ограничаване на … (обн., …) в приложението към чл. 9, ал. 1, т. 2,
            # в т. 25 след думата …" (ДВ бр. 87/2005, § 17, ЗОАРАКСД): the annex after the act
            ctx, rest = an
            if (mi := regex.match(r"^(?:във|в)\s+", rest, regex.I)) is not None:
                ctx, rest = _read_context("В " + rest[mi.end() :], ctx)
    if (tab := _read_table(rest, ctx)) is not None:
        # a cell, a row or a column of an annex's table (ДВ бр. 31/2018, § 21 on ЗУЗСО)
        ctx, rest = tab
    # "В т. 20, колона 6 изречение второ и думите „за здравна защита …“ се заличават." (ДВ бр.
    # 31/2018, § 21 on ЗУЗСО): the sentence and, apart from it, the words; the words first,
    # so the sentence keeps its number
    rest = regex.sub(
        r"(?:^|(?<=^[^„]*,\s*))(изречение\s+\w+)\s+и\s+((?:думите|думата)\s+„[^„“]+“)\s+се\s+"
        r"заличава(?:т)?",
        r"\2 се заличават, а \1 се заличава",
        rest,
    )
    if (tops := _table_ops(rest, ctx, unit, payload)) is not None:
        return tops, ctx
    rest = regex.sub(r"\bбувка\b", "буква", rest)  # "се създава бувка „г“" (ДВ бр. 88/2023, § 30)
    rest = regex.sub(r"“(?=се\s)", "“ ", rest)  # "„възражения“се добавя" (ДВ бр. 50/2008)
    rest = _close_nested(rest)
    # "В § 1а накрая се поставя запетая и се добавя „и въвежда изисквания на Директива
    # (ЕС) 2022/362 … инфраструктури." (ДВ бр. 63/2025, § 9): the last quote is never
    # closed; it closes before the instruction's final mark
    last = rest.rfind("„")
    if (
        last >= 0
        and "“" not in rest[last:]
        and rest.count("„") > rest.count("“")
        and regex.search(r"[.;]\s*$", rest)
    ):
        rest = regex.sub(r"\s*([.;])\s*$", r"“\1", rest)
    rest = _close_last(rest)
    rest = _punctuation_as_words(rest)
    # "думите по „чл. 234 и 235“ се заменят" (ДВ бр. 86/2018, § 112): a misplaced quote
    rest = regex.sub(r"\b(думите|думата)\s+по\s+(?=„)", r"\1 ", rest)
    # "след чл. 479 се създава наименование „Раздел V Решение по …“" (ДВ бр. 63/2017, § 100)
    # = "се създава раздел V „Решение по …“"
    rest = regex.sub(
        r"се\s+създава\s+наименование\s+„(?P<k>Раздел|Глава)\s+(?P<n>[IVXLІ]+[а-я]?)\s+(?P<t>[^“]+)“",
        lambda m: f"се създава {m['k'].lower()} {m['n']} „{m['t']}“",
        rest,
    )
    ops: list[AmendOp] = []
    everywhere = bool(RE_EVERYWHERE.search(rest)) or mid is not None
    here = list(ctx.many) if ctx.many else ([ctx.path] if ctx.path else [])

    def op(kind: OpKind, **kw: Any) -> AmendOp:
        o = AmendOp(kind=kind, unit=unit, raw=text, act=ctx.act, everywhere=everywhere, **kw)
        ops.append(o)
        return o

    if in_annex(ctx.path) and regex.match(
        r"^\s*(?:\d+\.\s*)?Текстът\s+(?:след|преди)\s+(?:секция|подразделение|думите|реда?)\s",
        rest,
        regex.I,
    ):
        # "1. Текстът след секция „Моля да бъда регистриран …:“ се изменя така:" (ДВ бр.
        # 2/2016, § 62 on ППЗАДС, приложение № 7а): a stretch of a form's words, no unit; not
        # the whole form
        op("unparsed", targets=[ctx.path[:1]], note="part of a form")
        return ops, ctx
    m_after = regex.match(
        r"^\s*(?:[а-я]\)\s*|\d+\.\s*)?след\s+т\.\s*(?P<n>\d+)(?P<s>[а-я])?\s+се\s+добавя\s*:\s*$",
        rest,
        regex.I,
    )
    if (
        in_annex(ctx.path)
        and m_after is not None
        and payload
        and not regex.match(r"^\s*„?\s*\d+[а-я]?\.\s", payload[0])
    ):
        # "г) след т. 11 се добавя: „Предоставям следната информация относно …:“." (ДВ бр.
        # 25/2019, §§ 28 – 58 on ППЗАДС): words of the form after the point and before the
        # next, no point of their own; they go on after the point's words, where the form's
        # lines between its points are read (murtvi.parse.structure._form_lists)
        after_words = " ".join(x.strip() for x in payload).strip()
        after_words = regex.sub(r"[;.]\s*$", "", after_words).strip()
        if after_words.startswith("„") and after_words.endswith("“"):
            after_words = after_words[1:-1].strip()
        after = Segment(
            t="item", n=int(m_after["n"]), s=letter_index(m_after["s"]) if m_after["s"] else 0
        )
        op(
            "append-words",
            targets=[_merge(ctx.path, (after,))],
            new=after_words,
            note="after the point",
        )
        # "3. След т. 10 се добавя:" (ДВ бр. 25/2019, § 38): in the list the § names
        ops[-1].row = row_name if NAMED_ROW in ctx.path else None
        return ops, ctx
    in_chapter = len(ctx.path) == 1 and ctx.path[0].t == "chapter"
    hd = regex.match(r"наименованието\s+„(?P<h>Раздел\s+[^“]+)“\s+се\s+заличава\b", rest)
    if in_chapter and hd is not None and (h := parse_heading(hd.group("h"))) is not None:
        # "В глава деветнадесета наименованието „Раздел І Предаване на съд“ се заличава"
        # (ДВ бр. 63/2017, § 37): the heading goes, its articles stay in the chapter
        op("repeal", targets=[(*ctx.path, h[0])], note="heading only")
        return ops, ctx
    hc = regex.match(r"(?:[Нн]аименованието|[Зз]аглавието)\s+„(?P<h>[^„“]+)“\s+се\s+заличава\b",
                     rest)  # fmt: skip
    if hc is not None and not ctx.path and parse_zone(hc.group("h")) is not None:
        # "Заглавието „Преходни и заключителни разпоредби“ се заличава." (ДВ бр. 112/2001, §
        # 23, ЗЕЗ): a zone is no unit, its §§ stay
        op("repeal", targets=[], note="zone heading")
        return ops, ctx
    if (
        hc is not None
        and not ctx.path
        and (h := parse_heading(hc.group("h"))) is not None
        and h[0].t == "chapter"
    ):
        # "Наименованието „Глава втора Дейност на Българската агенция за експортно
        # застраховане“ се заличава." (ДВ бр. 112/2001, § 5, ЗЕЗ): the chapter's heading goes,
        # its articles go on in the chapter before it
        op("repeal", targets=[(h[0],)], note="heading only")
        return ops, ctx

    consumed: list[tuple[int, int]] = []

    def free(m: regex.Match[str]) -> bool:
        return all(m.end() <= a or m.start() >= b for a, b in consumed)

    # Matches first, in any order; then, in document order, each op takes the citations
    # written since the previous op ("В ал. 1 думите … се заменят с …, а в ал. 2 …"), or
    # inherits the previous op's units ("… и в нея думите …" after "става ал. 6").
    found: list[tuple[int, int, OpKind, dict[str, Any]]] = []
    for m in RE_TRUNCATE.finditer(rest):
        consumed.append(m.span())
        p = m.group("p") or m.group("p2") or m.group("p3")
        mark = _TRUNCATE_MARK[" ".join(p.split())] if p else None
        kw_end: dict[str, Any] = {
            "anchor": _unquote(m.group("anchor") or m.group("anchor2")),
            "new": mark,
            "note": "to end",
        }
        found.append((m.start(), m.end(), "delete-words", kw_end))
    for m in RE_FINAL_MARK.finditer(rest):
        consumed.append(m.span())
        marks = {"old": _MARK_OF[" ".join(m.group("old").split())],
                 "new": _TRUNCATE_MARK[" ".join(m.group("new").split())]}  # fmt: skip
        if m.group("conj"):
            # "т. 1 точката и запетаята се заменят със запетая и се добавя съюзът „и“"
            marks["new"] += f" {m.group('conj')}"
        found.append((m.start(), m.end(), "replace-words", {**marks, "note": "final mark"}))
    for m in RE_CONJ_COMMA.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        a = _unquote(m.group("anchor"))
        found.append((m.start(), m.end(), "replace-words",
                      {"old": f"{a} {_unquote(m.group('old'))}", "new": f"{a},"}))  # fmt: skip
    for m in RE_CONJ_DELETE.finditer(rest):
        if not free(m):
            continue
        if not regex.search(r"\sсъюз", m.group(0)) and _MORE_THERE_RE.match(rest, m.end()):
            continue
        consumed.append(m.span())
        a = _unquote(m.group("anchor"))
        if m.group("comma"):
            # "… съюзът „и“ се заличава и се поставя запетая" (ДВ бр. 64/2025, § 67, ЗДвП)
            found.append((m.start(), m.end(), "replace-words",
                          {"old": f"{a} {_unquote(m.group('old'))}", "new": f"{a},"}))  # fmt: skip
            continue
        kw_del: dict[str, Any] = {"old": _unquote(m.group("old")), "near": a}
        found.append((m.start(), m.end(), "delete-words", kw_del))
    for m in RE_CONJ_COMMA_AFTER.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        a = _unquote(m.group("anchor"))
        found.append((m.start(), m.end(), "replace-words",
                      {"old": f"{a} {_unquote(m.group('old'))}", "new": f"{a},"}))  # fmt: skip
    for m in RE_COMMA_CONJ.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        a = _unquote(m.group("anchor") or m.group("anchor2"))
        found.append((m.start(), m.end(), "replace-words",
                      {"old": f"{a},", "new": f"{a} {_unquote(m.group('new'))}"}))  # fmt: skip
    for m in RE_COMMA_ONLY.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        kw_comma: dict[str, Any] = {
            "anchor": _unquote(m.group("anchor")),
            "new": ",",
            "note": "след",
        }
        found.append((m.start(), m.end(), "insert-words", kw_comma))
    for m in RE_REPLACE_WORDS_LIST.finditer(rest):
        olds = [_unquote(q) for q in _top_quotes(m.group("olds"))]
        news = [_unquote(q) for q in _top_quotes(m.group("news"))]
        if len(news) == 1:
            news = news * len(olds)
        if len(olds) != len(news):
            continue
        consumed.append(m.span())
        for old_w, new_w in zip(olds, news, strict=True):
            found.append((m.start(), m.end(), "replace-words", {"old": old_w, "new": new_w}))
    for m in RE_REPLACE_WORDS_LIST_LOOSE.finditer(rest):
        if not free(m):
            continue
        olds = [_unquote(f"„{q}“") for q in regex.split(r"“\s*(?:,|и)\s*„", m.group("olds"))]
        news = [_unquote(q) for q in _top_quotes(m.group("news"))]
        if len(olds) != len(news):
            continue
        consumed.append(m.span())
        for old_w, new_w in zip(olds, news, strict=True):
            found.append((m.start(), m.end(), "replace-words", {"old": old_w, "new": new_w}))
    for m in RE_DELETE_WORDS_LIST.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        for q in _top_quotes(m.group("olds")):
            found.append((m.start(), m.end(), "delete-words", {"old": _unquote(q)}))
    for m in RE_AFTER_REPLACE_WORDS.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        found.append((m.start(), m.end(), "replace-words",
                      {"old": _unquote(m.group("old")), "new": _unquote(m.group("new")),
                       "near": _unquote(m.group("anchor"))}))  # fmt: skip
    for m in RE_REPLACE_WORDS_AFTER.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        found.append((m.start(), m.end(), "replace-words",
                      {"old": _unquote(m.group("old")), "new": _unquote(m.group("new")),
                       "near": _unquote(m.group("anchor"))}))  # fmt: skip
    for m in RE_REPLACE_WORDS.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        new_w = _unquote(m.group("new"))
        if m.group("with") is None and (wm := regex.match(r"(?:с|със)\s+", new_w)) is not None:
            # "думите „…“ се заменят „с ал. 2, т. 9 …“" (ДВ бр. 104/2026, § 23, ЗПФИ чл. 290): the
            # "с" set inside the quote
            new_w = new_w[wm.end() :]
        kw_rw: dict[str, Any] = {"old": _unquote(m.group("old")), "new": new_w}
        found.append((m.start(), m.end(), "replace-words", kw_rw))
    for m in RE_WORDS_TO_COMMA.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        found.append((m.start(), m.end(), "replace-words",
                      {"old": _unquote(m.group("old")), "new": ","}))  # fmt: skip
    for m in RE_REPLACE_WORDS_ELLIPTIC_LIST.finditer(rest):
        olds = regex.findall(r"„([^„“]+)“", m.group("olds"))
        news = regex.findall(r"„([^„“]+)“", m.group("news"))
        if not free(m) or len(olds) != len(news):
            continue
        consumed.append(m.span())
        # the longer forms first, so "инвеститорът" is not read as "инвеститор" + "ът"
        for ow, nw in sorted(zip(olds, news, strict=True), key=lambda p: -len(p[0])):
            found.append((m.start(), m.end(), "replace-words", {"old": ow, "new": nw}))
    for m in RE_REPLACE_WORDS_ELLIPTIC.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        kw_el = {"old": _unquote(m.group("old")), "new": _unquote(m.group("new"))}
        found.append((m.start(), m.end(), "replace-words", kw_el))
    for m in RE_READ_AS.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        kw_ra = {"old": _unquote(m.group("old")), "new": _unquote(m.group("new"))}
        found.append((m.start(), m.end(), "replace-words", kw_ra))
    for m in RE_REPLACE_WORDS_SHARED.finditer(rest):
        if not free(m):
            continue
        items = regex.split(r"“?\s*(?:,|и)\s*„", m.group("olds"))
        if len(items) == 1 and "„" not in m.group("olds"):
            continue  # one plain quote: the strict patterns read it
        olds = [_unquote(f"„{q.removesuffix('“')}“") for q in items]
        news = [_unquote(f"„{q}“") for q in regex.split(r"“\s*(?:,|и)\s*„", m.group("news"))]
        if len(news) == 1:
            news = news * len(olds)
        if len(olds) != len(news) or (len(olds) > 1 and not m.group("resp") and len(set(news)) > 1):
            continue
        consumed.append(m.span())
        for old_w, new_w in zip(olds, news, strict=True):
            found.append((m.start(), m.end(), "replace-words", {"old": old_w, "new": new_w}))
    if not consumed and (ml := RE_REPLACE_WORDS_LOOSE.search(rest)):
        consumed.append(ml.span())
        found.append((ml.start(), ml.end(), "replace-words",
                      {"old": _unquote(f"„{ml.group('old')}“"),
                       "new": _unquote(f"„{ml.group('new')}“"),
                       "note": "unbalanced quotes"}))  # fmt: skip
    for m in RE_INSERT_WORDS.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        # "след думите „чл. 107, т. 3“ се добавят думите „буква „а“.“" (ДВ бр. 15/2012, § 4,
        # ППЗДДС чл. 73, ал. 4): the full stop after a quoted name closes the instruction,
        # not the added words, which go mid-sentence
        new_w = regex.sub(r"(?<=“)\.$", "", _unquote(m.group("new")))
        found.append((m.start(), m.end(), "insert-words",
                      {"anchor": _unquote(m.group("anchor")), "new": new_w,
                       "note": m.group("pos").lower()}))  # fmt: skip
    if not consumed and (mx := RE_INSERT_WORDS_LOOSE.search(rest)):
        consumed.append(mx.span())
        found.append((mx.start(), mx.end(), "insert-words",
                      {"anchor": mx.group("anchor"), "new": mx.group("new"),
                       "note": mx.group("pos").lower() + "; unbalanced quotes"}))  # fmt: skip
    for m in RE_APPEND_WORDS.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        kw_app: dict[str, Any] = {"new": _unquote(m.group("new"))}
        if m.group("endsent"):
            kw_app["sentence"] = m.group("endsent").lower()
        found.append((m.start(), m.end(), "append-words", kw_app))
    for m in RE_PREPEND_WORDS.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        lead = _unquote(m.group("new")) + ("," if m.group("comma") else "")
        found.append((m.start(), m.end(), "prepend-words", {"new": lead}))
    if (
        not consumed
        and (mb := RE_APPEND_BARE.search(rest)) is not None
        and "„" not in rest[: mb.start()]
        and not regex.search(r"(?:изречени|т\.|точк|букв|ал\.|алине)\w*\s*$", rest[: mb.start()])
        and not regex.search(
            r"\b(?:началото|накрая|края|след|преди|пред)\b", rest[: mb.start()], regex.I
        )
    ):
        consumed.append(mb.span())
        found.append((mb.start(), mb.end(), "append-words", {"new": _unquote(mb.group("new"))}))
    for m in RE_DELETE_WORDS_AND_SENTENCE.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        # the sentence first: the words, in an earlier sentence, keep its number
        found.append((m.start(), m.end(), "delete-words", {"sentence": m.group("w").lower()}))
        found.append((m.start(), m.end(), "delete-words",
                      {"old": _unquote(m.group("old")), "sentence": None}))  # fmt: skip
    for m in RE_DELETE_WORDS.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        found.append((m.start(), m.end(), "delete-words", {"old": _unquote(m.group("old"))}))
    for m in RE_DELETE_SENTENCE.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        found.append((m.start(), m.end(), "delete-words", {"sentence": m.group("w").lower()}))
    for m in RE_DELETE_SENTENCES.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        # the later sentence first, so the earlier one keeps its number
        words = [*regex.split(r",\s+", m.group("a")), m.group("b")]
        for w in reversed(words):
            found.append((m.start(), m.end(), "delete-words", {"sentence": w.lower()}))
    implied = False
    for m in RE_RENUMBER.finditer(rest):
        if not free(m):
            continue
        consumed.append(m.span())
        if regex.search(r"изречени", m.group("from"), regex.I) or (
            regex.match(r"текст", m.group("from"), regex.I)
            and regex.match(r"\s*изречение", rest[m.end() :], regex.I)
        ):
            # "досегашното изречение трето става изречение четвърто"; "досегашният текст на
            # алинеята става изречение първо и се изменя така: „…“" (ДВ бр. 48/2023, § 32):
            # the sentence ops that follow say it all
            implied = True
            continue
        # "Досегашната т. 29 „29. е компетентен орган … букви „в“, „г“ …“ става т. 30" (ДВ бр.
        # 67/2025, § 13, ЗКФН чл. 12, ал. 1): the old unit's quoted words cite nothing
        src = _citations(regex.sub(r"\s+„(?:\(\d+[а-я]?\)|\d+[а-я]?\.)\s.*$", "", m.group("from")))
        cm = parse_citation(rest, m.end())
        dst = list(cm.targets) if cm else []
        found.append((m.start(), cm.end if cm else m.end(), "renumber",
                      {"targets": _resolve(ctx, src), "to": _resolve(ctx, dst)}))  # fmt: skip
    if (mr := RE_REPLACE.search(rest)) and free(mr):
        consumed.append(mr.span())
        if regex.match(r"\s*Приложение\b", rest[: mr.start()]):
            # "Приложение № 1 към чл. 8, ал. 4 се изменя така:" (ДВ бр. 17/2019, § 2, т.
            # 100): an annex, which our paths do not model; never the unit it is attached to
            found.append((mr.start(), mr.end(), "unparsed", {"targets": [], "note": "annex"}))
        elif (
            hm := regex.match(r"\s*((?:Глава|Раздел)\s.*?)\s+с\s+(?=чл\.)", rest[: mr.start()])
        ) and (h := parse_heading(hm.group(1).strip())) is not None:
            # "Глава десета с чл. 75 – 88 се изменя така: „Глава десета …“" (ДВ бр. 60/1999,
            # § 49, ЗВО): the heading is replaced with its articles
            hp = (*ctx.path, h[0]) if h[0].t == "section" and ctx.path else (h[0],)
            arts = _resolve(ctx, _citations(rest[hm.end() : mr.start()]))
            found.append((mr.start(), mr.end(), "replace",
                          {"payload": payload, "targets": [hp, *arts]}))  # fmt: skip
        elif (
            (
                hw := regex.fullmatch(
                    r"\s*((?:Глава|Раздел|глава|раздел)\s.+?)\s*", rest[: mr.start()]
                )
            )
            and (h := parse_heading(hw.group(1)[:1].upper() + hw.group(1)[1:])) is not None
            and not h[1].strip()
            and (
                h[0].t == "chapter"
                or in_chapter
                # "„VIII. Министерство на …“ се изменя така:" in an annex (ДВ бр. 65/2008, §
                # 24, ЗПСК): a раздел of the annex, with its points
                or (h[0].t == "section" and ctx.path[:1] and ctx.path[0].t == "annex")
                # "5. Раздел VII се изменя така: „Раздел VII … Чл. 67. …“" (ДВ бр. 40/2015, § 1,
                # ППЗОВСРБ): a раздел of no глава named; the engine finds it
                or (h[0].t == "section" and not ctx.path)
            )
            and (not ctx.act or (h[0].t == "section" and not ctx.path))
        ):
            # "Глава втора се изменя така: „Глава втора …“" and "В глава шеста раздел III се
            # изменя така: „Раздел III …“" (ДВ бр. 95/2005, § 2 and § 33, ЗИ): the heading and
            # every unit under it, replaced by the new text
            if h[0].t == "section" and ctx.path[:1] and ctx.path[0].t == "annex":
                hp = (ctx.path[0], h[0])
            else:
                hp = (*ctx.path, h[0]) if h[0].t == "section" else (h[0],)
            kw_h = {"payload": payload, "targets": [hp], "note": "whole heading"}
            found.append((mr.start(), mr.end(), "replace", kw_h))
        else:
            found.append((mr.start(), mr.end(), "replace", {"payload": payload}))
    if (
        (mi := RE_INSERT.search(rest))
        and free(mi)
        # "изречение първо се изменя така: „Всяка значима банка създава комитет …“" (ДВ бр.
        # 106/2018, § 19, ЗКИ чл. 73в): a verb inside the new text is no instruction
        and not (rest.count("„", 0, mi.start()) > rest.count("“", 0, mi.start()))
    ):
        what = mi.group("what")
        if what and not regex.match(r"^(?:следн|така)", what):
            consumed.append(mi.span())
            tgts = _citations(what)
            heading = parse_heading(what)
            headings = [heading] if heading is not None else []
            if heading is None and (
                mh := regex.match(
                    r"^раздели\s+((?:\S+,\s*)*\S+)\s+и\s+(\S+)$", what.strip(), regex.I
                )
            ):
                # "В глава девета се създават раздели Iа и Iб:" (ДВ бр. 62/2016, § 86); "…
                # след чл. 73 се създават раздели VIа, VIб и VIв:" (ДВ бр. 95/2009, § 43, ЗАДС)
                names = [*regex.split(r",\s*", mh.group(1)), mh.group(2)]
                hs = [parse_heading(f"раздел {x}") for x in names]
                headings = [h for h in hs if h is not None] if all(hs) else []
            if (
                not payload
                and (
                    mn := regex.match(
                        r"^\s*наименования\s+„(?P<a>Глава\s(?:[^„“]|„[^„“]*“)+)“\s+и\s+"
                        r"„(?P<b>Раздел\s(?:[^„“]|„[^„“]*“)+)“\s*\.?\s*$",
                        what,
                    )
                )
                and (ha := parse_heading(mn["a"])) is not None
                and parse_heading(mn["b"]) is not None
            ):
                # "След чл. 10 се създават наименования „Глава трета „а“ Адвокати от
                # Европейския съюз“ и „Раздел I Общи положения“." (ДВ бр. 97/2012, § 4, ЗА):
                # the глава and its first раздел, over the articles that follow
                payload = [f"„{mn['a']}", f"{mn['b']}“"]
                headings, tgts = [ha], []
            named = regex.match(
                r"^наименование(?:\s+(?P<h>(?:раздел|глава)\s+\S+))?$", what.strip(), regex.I
            )
            if named is not None and not headings:
                # "След чл. 187 се създава наименование раздел ІІа: „Раздел ІІа „…““ (ДВ бр.
                # 1/2011, § 59); "преди чл. 307 се създава наименование: „Раздел І …“" (бр.
                # 62/2016, § 166): a heading alone, named in the clause or by its new text
                if not payload and (mq := regex.search(r":\s*(„.*)$", rest)) is not None:
                    payload = [mq.group(1).rstrip(" .;")]
                hn = parse_heading(named.group("h")) if named.group("h") else None
                if hn is None and payload:
                    hn = parse_heading(payload[0].lstrip("„").strip())
                headings = [hn] if hn is not None else []
                tgts = []
            paths = _resolve(ctx, tgts)
            if (
                not paths
                and not headings
                and (zn := parse_zone(regex.sub(r"^(?:нов[аи]?\s+)|[„“]", "", what.strip())))
                and (secs := [i for i, x in enumerate(payload or []) if _NEW_SEC_RE.match(x)])
            ):
                # "Създават се преходни и заключителни разпоредби: „ПРЕХОДНИ И ЗАКЛЮЧИТЕЛНИ /
                # РАЗПОРЕДБИ / § 3. …“" (ДВ бр. 35/1999, § 27, ЗАЗ; бр. 100/1996, § 6, ЗДТ; бр.
                # 88/2005, § 40, ЗПУ, „Параграф единствен.“): a zone is no unit, its §§ are
                payload = [
                    regex.sub(r"^(„?\s*)Параграф\s+единствен\.", r"\1§ 1.", x)
                    for x in (payload or [])[secs[0] :]
                ]
                payload[0] = "„" + payload[0].lstrip("„ ")
                paths = [
                    _apply_zone((Segment(t="sec", n=int(m[1] or 1),
                                         s=letter_index(m[2]) if m[2] else 0),), zn)
                    for x in payload for m in _NEW_SEC_RE.finditer(x)
                ]  # fmt: skip
            if (zr := _ZONE_RX.search(what)) is not None and regex.search(
                r"разпоредб[аи]\s+с\s+(?:нов|нови)\s+§", what, regex.I
            ):
                # "След чл. 409 се създава допълнителна разпоредба с нов § 1:" (ДВ бр.
                # 62/2016, § 203): the § of that zone
                paths = [_apply_zone(p, zone_from_match(zr)) for p in paths]
            if (zd := regex.search(r"подразделение\s+„([^“]+)“", what)) is not None and (
                zm := _ZONE_RX.search(zd.group(1))
            ) is not None:
                paths = [_apply_zone(p, zone_from_match(zm)) for p in paths]
            if headings:
                # "В глава пета се създава раздел Xa с чл. 67а – 67г" (ДВ бр. 62/2024,
                # § 25): the раздел of that глава
                # (only a раздел nests: base slugs are "glava-5/razdel-10a", but "glava-33b"
                # under any част)
                ch = tuple(x for x in ctx.path if x.t == "chapter")
                # "В част втора се създава дял шести с чл. 227с" (ДВ бр. 64/2020, § 46,
                # ЗПФИ): a дял nests in its част ("chast-2/dyal-4" in the base)
                parts = tuple(x for x in ctx.path if x.t == "part")
                hps: list[Path] = [
                    (*ch, h[0]) if h[0].t == "section"
                    else (*parts, h[0]) if h[0].t == "division"
                    else (h[0],)
                    for h in headings
                ]  # fmt: skip
                if in_annex(ctx.path):
                    # "В приложение № 2 към глава деветнадесета „а“ се създава част трета:"
                    # (ДВ бр. 18/2020, § 63, т. 2): a част of the annex
                    hps = [_merge(ctx.path, (h[0],)) for h in headings]
                paths = [*hps, *paths]
            if (
                not payload
                and _SENT_MENTION_RE.match(what.strip()) is not None
                and (fresh := _top_quotes(rest[mi.end() :]))
                and regex.match(r"\s*„", rest[mi.end() :])
                and regex.search(r"създава(?:т)?\s+(?:се\s+)?(?:нов[ои]\s+)?изречени", text) is None
            ):
                # "… добавя се ново изречениевторо: „…“, а досегашното изречение второ …" (ДВ бр.
                # 24/2010, § 64, ППЗАДС чл. 80), "се съдава изречение трето: „…“" (ibid.): the
                # engine finds the text of a new sentence by „създава“; here it is given
                payload = [fresh[0]]
            kw: dict[str, Any] = {"payload": payload, "note": None if paths else what.strip()}
            # a раздел with no глава named: the engine nests it in the глава of the article
            # the clause places it by ("След чл. 187", "преди чл. 307")
            place = regex.search(r"(?:след|преди)\s+чл\.\s*(\d+[а-я]?)", rest[: mi.start()],
                                 regex.I)  # fmt: skip
            # (precision round 11: also "След чл. 107з се създава раздел II …", ЗАДС)
            alone = bool(headings) and len(paths) == len(headings)  # no articles with it
            if (
                (named is not None or alone)
                and paths
                and paths[0][0].t == "section"
                and (place is not None)
            ):
                kw["anchor"] = f"чл. {place.group(1)}"
            if paths:
                kw["targets"] = paths
            elif (sm := _SENT_MENTION_RE.match(what.strip())) is not None:
                kw["sentence"] = sm.group("w").lower()  # "създава се изречение второ"
            elif regex.fullmatch(r"изречени[ея]", what.strip(), regex.I) and regex.search(
                r"\bнакрая\s+(?:се\s+)?$", rest[: mi.start()], regex.I
            ):
                # "Накрая се създават нови изречения: „…“" (ДВ бр. 98/1997, § 13, ЗСПЗЗ чл.
                # 14): after the unit's last sentence
                kw["sentence"] = "последно"
            found.append((mi.start(), mi.end(), "insert", kw))
    for m in RE_REPEAL.finditer(rest):
        if not free(m):
            # "Досегашната ал. 2 става ал. 3 и в нея т. 1 се отменя." (ДВ бр. 70/2024, § 1, т.
            # 2, ЗКИ чл. 1): the points of the renumbered unit; the op takes them from the
            # words before it, as "в нея" says
            # The same after any other command, the clause naming units only: „думите „…“ се
            # заличават и т. 4 се отменя“ (ДВ бр. 105/2005, § 79, ЗРТ), „…, а буква „б“ се
            # отменя“ (бр. 20/2014, § 1, ППЗИНЗС), „става ал. 1 и в нея в т. 2 буква „в“ се
            # отменя“ (бр. 56/2002, § 6, ЗМДТ): the repeal was dropped (curation, wave 2)
            mv = regex.search(
                r"(?:\s+и|,\s+(?:а|и))\s+(?:в\s+(?:нея|него),?\s+)?(?:в\s+)?"
                r"(?:(?:(?:т|ал|б)\.|точк[аи]|алине[яи]|букв[аи])\s*"
                r"(?:\d+[а-я]?|„[а-я]+“|\s+и\s+|\s*,\s*|\s*[–-]\s*)+[\s,]*(?:(?:и|в)\s+)?)+"
                r"(?P<verb>\s*се\s+отменя(?:т)?\b)$",
                rest[m.start() : m.end()],
            )
            if mv is not None and all(
                m.start() + mv.start() >= b or m.start() + mv.end() <= a for a, b in consumed
            ):
                v0 = m.start() + mv.start("verb")
                consumed.append((v0, m.end()))
                found.append((v0, m.end(), "repeal", {}))
            continue
        consumed.append(m.span())
        subject = m.group("subject")
        if regex.match(r"\s*(?:в\s+)?приложени", subject, regex.I):
            # "Приложение № 11 към чл. 71, ал. 5 се отменя" (ДВ бр. 86/2018, § 129 on ЗОП):
            # the annex, never the unit it is attached to; anything else named in it
            # ("Приложение № 1, т. 3 се отменя") is not read
            whole = _annexes(subject)
            kw_annex: dict[str, Any] = {"targets": whole} if whole else {"note": "annex"}
            found.append((m.start("subject"), m.end(), "repeal" if whole else "unparsed",
                          {"targets": [], **kw_annex}))  # fmt: skip
            continue
        local = _citations(subject)
        kw_rep: dict[str, Any] = {"targets": _resolve(ctx, local)} if local else {}
        # "Досегашната глава осемнадесета „…“ с чл. 152 – 159 се отменя" (ДВ бр. 105/2014,
        # § 18, after § 17 created a new глава осемнадесета): the old one, by its number
        head = regex.sub(r"^\s*[Дд]осегашн(?:ата|ият|ото|ия|а)\s+(\w)", lambda x: x[1].upper(),
                         subject)  # fmt: skip
        # a heading in capitals as written ("Глава …"), or a дял of the част named before
        # ("В част трета дял първи …"); a lower-case "глава" after a част stays as before
        cap = head.strip()[:1].upper() + head.strip()[1:]
        if (
            ctx.act
            # "… (обн., …), глава четвърта „Лицензиране на …“ се отменя." (ДВ бр. 89/2016, §
            # 38 on ППЗЗДет): with its title, and its articles, as written
            and regex.match(
                r"\s*глава\s+\S+(?:\s+„[^„“]*+(?:„[^„“]*+“[^„“]*+)*+“)?(?:\s+с\s+чл\.[^„“]*)?\s*$",
                head,
            )
            and not any(x.t == "part" for x in ctx.path)
        ):
            # "В Закона за статистиката (обн., …) глава осма се отменя." (ДВ бр. 74/2002, §
            # 106): the act named, then its chapter in lower case
            head = head.strip()[:1].upper() + head.strip()[1:]
        if (regex.match(r"\s*(?:Част|Дял|Глава)\b", head) or regex.match(r"\s*дял\b", head)) and (
            h := parse_heading(cap)
        ):
            # "Глава двадесет и шеста с чл. 368 и 369 се отменя" (ДВ бр. 32/2010): the
            # chapter goes with its articles (a new one may be created in its place); "В част
            # трета дял първи с чл. 171 – 193 се отменя" (ДВ бр. 109/2013, § 55, ЗДКИСДПКИ):
            # a дял of its част
            rep_head: Path = (h[0],)
            if h[0].t == "division":
                mp = regex.search(r"\b(?:на|от)\s+(част\s+\S+)", subject)
                pp = parse_heading(mp.group(1)) if mp else None
                part = (
                    (pp[0],)
                    if pp and pp[0].t == "part"
                    else tuple(x for x in ctx.path if x.t == "part")[:1]
                )
                rep_head = (*part, h[0])
            kw_rep["targets"] = [rep_head, *kw_rep.get("targets", [])]
        elif (
            in_chapter
            and regex.match(r"\s*[Рр]аздел\b", subject)
            and (h := parse_heading(subject.strip()[:1].upper() + subject.strip()[1:]))
        ):
            # "В глава деветнадесета раздел ІІ с чл. 254, 255, 256 и 257 се отменя" (ДВ бр.
            # 63/2017, § 46)
            kw_rep["targets"] = [(*ctx.path, h[0]), *kw_rep.get("targets", [])]
        elif (
            in_chapter
            and (mr := _SECTIONS_RE.match(subject)) is not None
            and all(hs := [parse_heading(f"Раздел {x}") for x in _LIST_SPLIT.split(mr["l"])])
            and all(not x[1] for x in hs if x is not None)
        ):
            # "В глава седма раздели II и III се отменят." (ДВ бр. 39/2005, § 9, ЗС): those
            # раздели, not the глава (раздел I with чл. 28 stays)
            kw_rep["targets"] = [*((*ctx.path, x[0]) for x in hs if x is not None),
                                 *kw_rep.get("targets", [])]  # fmt: skip
        elif (
            not ctx.path
            and not ctx.act
            and not local
            and (
                mr := regex.match(
                    r"\s*[Рр]аздел(?:и)?\s+(?P<l>[IVXІХ]+[а-я]?(?:(?:\s*,\s*|\s+и\s+)"
                    r"[IVXІХ]+[а-я]?)*)\s*$",
                    subject,
                )
            )
            is not None
            and all(hs := [parse_heading(f"Раздел {x}") for x in _LIST_SPLIT.split(mr["l"])])
            and all(not x[1] for x in hs if x is not None)
        ):
            # "Раздели VI, VII и VIII се отменят." (ДВ бр. 18/2006, ПМС № 31/2006, § 31 on the
            # ППЗП): раздели of no глава named; the engine finds the one глава that has them
            kw_rep["targets"] = [(x[0],) for x in hs if x is not None]
            kw_rep["note"] = "section of no chapter named"
        if sms := regex.search(
            r"\bизречени(?:е|я)\s+(?P<a>\w+)(?:\s+и\s+(?P<b>\w+))?\s*$", subject.strip(), regex.I
        ):
            # "В чл. 201, ал. 2 изречение второ се отменя": the sentence, not the алинея;
            # "изречения второ и трето" — the later one first, so the numbering holds
            for w in [x for x in (sms.group("b"), sms.group("a")) if x]:
                found.append((m.start("subject"), m.end(), "delete-words",
                              {**kw_rep, "sentence": w.lower()}))  # fmt: skip
            continue
        found.append((m.start("subject"), m.end(), "repeal", kw_rep))

    prev_end = 0
    prev_targets: list[Path] | None = None
    prev_sentence: str | None = None
    prev_heading = False
    prev_kind: str | None = None
    first = len(ops)
    for start, end, kind, kw in sorted(found, key=lambda f: f[0]):
        seg = mask_quotes(rest[prev_end:start]) if start >= prev_end else ""
        cits = _citations(rest[prev_end:start]) if start >= prev_end else []
        sm = None
        for sm in _SENT_MENTION_RE.finditer(seg):  # noqa: B007 — the last mention wins
            pass
        if "targets" not in kw and not (kind == "insert" and "sentence" not in kw):
            kw["targets"] = _resolve(ctx, cits) if cits else (prev_targets or here)
            if cits and prev_targets and regex.search(r"\bв\s+(?:нея|него)\b", seg):
                # "Досегашната ал. 10 става ал. 13 и в нея в текста преди т. 1 думите …"
                # (бр. 107/2020): "т. 1" of the renumbered unit; "Досегашният чл. 152г става
                # чл. 152д и в него, в ал. 5 думите …" (бр. 85/2023, § 89, ЗКИ)
                kw["targets"] = [_merge(prev_targets[-1], p) for p in _expand(cits)]
            elif (
                prev_kind == "renumber"
                and cits
                and prev_targets
                and len(prev_targets) == 1
                and prev_targets[0][-1].t == "para"
                and cits[0].start[0].t == "item"
                and regex.match(r"\s*,?\s*и\s+в\s+(?:т\.|точка)", seg)
            ):
                # "Досегашната ал. 5 става ал. 6 и в т. 1 след думите …" (ДВ бр. 82/2023, §
                # 22, т. 6, ЗДОИ чл. 41ж): т. 1 of the renumbered алинея (curation, wave 1)
                kw["targets"] = [_merge(prev_targets[0], p) for p in _expand(cits)]
        elif kind == "insert" and "targets" not in kw:
            kw["targets"] = []
        also: str | None = None  # a second sentence named with the first
        if kind != "insert" and "sentence" not in kw:
            if sm is not None:
                kw["sentence"] = sm.group("w").lower()
                if sm.group("w2") and kind in ("replace-words", "delete-words", "insert-words"):
                    also = sm.group("w2").lower()
            elif not cits and prev_targets is not None:
                kw["sentence"] = prev_sentence
        if kind == "insert" and kw.get("sentence"):
            kw["targets"] = _resolve(ctx, cits) if cits else (prev_targets or here)
        if regex.search(r"(?:в|във)\s+(?:заглавието|наименованието)", seg, regex.I):
            kw["heading"] = True
        elif prev_heading and not cits and "targets" in kw and kw["targets"] == prev_targets:
            # "В наименованието на глава шеста запетаята … се заменя със съюза „и“, а думите
            # „и продукти“ се заличават" (ДВ бр. 114/2003, § 22, ЗЗВВХВС): the words after
            # the first edit are in the same heading
            kw["heading"] = True
        if (kind == "replace" or kw.get("heading")) and (
            hm := _HEADING_OF_RE.search(seg)
        ) is not None:
            kw["heading"] = True
            # the unmasked words ("глава трета „а“": a quoted letter suffix is masked in seg)
            raw_seg = rest[prev_end:start] if start >= prev_end else ""
            of = raw_seg[hm.start("of") :].strip(" ,") if hm.group("of") else ""
            if not cits and of and (hp := _heading_path(of)):
                # "В глава петдесет и шеста наименованието на раздел I …": the раздел of
                # that глава
                kw["targets"] = [_merge(ctx.path, hp)]
        if (
            kw.get("heading")
            and len(kw.get("targets") or []) == 2
            and _HEADING_AND_UNIT_RE.search(seg) is not None
            and kw["targets"][0]
            and kw["targets"][0][-1].t == "art"
            and kw["targets"][1]
            and kw["targets"][1][0].t in ("para", "item")
        ):
            # "В заглавието на чл. 77а и в ал. 1 думите „чл. 96, ал. 9“ се заменят с „…“"
            # (ДВ бр. 116/2026, § 9, ППЗДДС): the words in the article's heading and in its
            # ал. 1, two edits
            art, local = kw["targets"]
            op(kind, **{**kw, "targets": [art]})
            kw["targets"], kw["heading"] = [_merge(art, local)], False
        o = op(kind, **kw)
        if also is not None:
            # the same words in the other sentence: words changed in one sentence leave the
            # sentences' numbering as it was
            op(kind, **{**kw, "sentence": also})
        if (
            kind == "insert"
            and prev_kind == "renumber"
            and prev_targets is not None
            and len(prev_targets) == 1
            and regex.search(r"\bв\s+(?:нея|него)\b", seg)
            and all(t and seg_rank(t[0]) > seg_rank(prev_targets[0][-1]) for t in o.targets)
        ):
            # "Досегашният чл. 24а става чл. 24ж и в него се създава ал. 8:" (ДВ бр. 54/2012, §
            # 8, ЗАДС): the new ал. 8 is of the article under its new number
            o.targets = [_merge(prev_targets[0], t) for t in o.targets]
        prev_targets = list(o.to) if kind == "renumber" else list(o.targets)
        prev_kind = kind
        prev_sentence = o.sentence
        prev_heading = o.heading
        prev_end = max(prev_end, end)
    _sentence_deletes_last(ops, first)
    # A words instruction no pattern took (unbalanced quotes in ДВ: „и „Процедури …“) is
    # logged, never dropped: "думите „…“" outside every match becomes an unparsed op.
    masked = mask_quotes(rest)
    for mw in regex.finditer(r"(?<!\w)думите?\s", masked):
        if all(not (a <= mw.start() < b) for a, b, _, _ in found):
            op("unparsed", targets=here, note="words instruction not understood")
            break
    before_it = 0  # where the clause before ends
    general: tuple[str | None, str | None] | None = None  # the law's own day: (ISO, rule)
    for m in RE_IN_FORCE.finditer(rest):
        subject = rest[: m.start()]
        # Only the clause right before "влиза в сила" names its subject.
        # a sentence end, not the period of "чл. 192" (ЗК, ДВ бр. 96/2017, § 41, т. 2)
        stops = [x.start() for x in regex.finditer(r"(?<!\b(?:чл|ал|т|б|бр|г|изр))\.\s", subject)]
        cut = max(stops[-1] if stops else -1, subject.rfind("с изключение на"),
                  subject.rfind(", а "))  # fmt: skip
        # "§ 8 и 9, които влизат в сила от 1 декември 2017 г., и § 41 …, която влиза в сила
        # от 20 май 2019 г." (ДВ бр. 97/2017, § 52): § 8 and 9 have their day already
        cut = max(cut, before_it - 1)
        before_it = m.end()
        clause = subject[cut + 1 :] if cut >= 0 else subject
        # "Заповедта се обнародва в „Държавен вестник“ и влиза в сила от деня на обнародването
        # й" (ЗПУО, ДВ бр. 79/2015, § 16, ал. 10): the order's day, not the law's (§ 60)
        if regex.match(r"\W*(?:Заповед(?:та|ите)|Договор(?:ът|ите)|Решени(?:ето|ята))\b", clause):
            continue
        # "т. 9, 10 (относно думите „след думите „глава първа“ се поставя запетая и се добавя
        # „глава първа „а“), т. 11 и 16, …, буква „аа“ относно думите „в текста преди т. 1 …“;
        # § 48, …, 53 – 57" (ДВ бр. 61/2025, § 61): a quoted instruction whose quotes ДВ does
        # not close would swallow the list after it
        # "§ 9, т. 2 - относно думите “12 месеца”, които влизат в сила от деня на обнародването"
        # (ДВ бр. 21/2006, § 15, ЗСПД): the words only, not the renumbering beside them, which
        # makes room for the new ал. 2 (split_partial)
        clause = regex.sub(
            r"(?<=\d|“)\s*(?:[–-]\s*|\s)относно\s+думите\s+(?=„[^„“]+“\s*(?:,|$))",
            f" {PARTIAL_NOTE} думите ",
            clause,
        )
        # "§ 6, 7, 60, 61 (относно добавянето на думите „и 309б“) и 63" (ДВ бр. 46/2007, § 77)
        clause = regex.sub(
            r"\s*\(относно\s+(?:(?:добавянето|заличаването|замяната)\s+на\s+)?думите\s"
            r"[^()]*\)",
            "",
            clause,
        )
        if _ISSUED_UNDER_RE.match(regex.sub(r"\b(чл|ал|т|бр|г)\.", r"\1", clause)):
            clause = ""
        for lo, hi, _ in reversed(inside_spans(clause)):
            clause = clause[:lo] + clause[hi:]
        # "§ 32, т. 3 относно § 1, т. 13 от допълнителните разпоредби" (ДВ бр. 23/2013, ЗЧРБ): a §
        # of the amended act is no § of this law
        for lo, hi in reversed(about_spans(clause)):
            if regex.match(r"\s+относно\s+§", clause[lo:hi]):
                clause = clause[:lo] + clause[hi:]
        # "§ 51, т. 2 относно изречение първо, т. 3, буква „б“ и т. 14" (ДВ бр. 97/2017, § 62,
        # ЗДвП): the points after the sentence are of § 51 too
        clause = regex.sub(
            r"(?<=\d|“)(?:,|\s+относно)?\s+изречени[ея]\s+\p{L}+(?=(?:,|\s+и)\s+(?:т\.|буква\b))",
            "",
            clause,
        )
        # "§ 45, т. 4, буква „а“ относно заличаването на думите „…“ и т. 5", "§ 97, т. 1 относно
        # думите „…“ и думите „…“ и числото „166“ и т. 12" (ДВ бр. 64/2025, § 113, ЗДвП): the
        # points after the words are of that § too
        clause = _ABOUT_QUOTED_RE.sub("", clause)
        clause = regex.sub(r"\s+относно\s+думите\s+„[^;]*;(?=\s*§)", ",", clause)
        # "т. 6 – относно част втора на приложение № 2 към глава деветнадесета „а“, и т. 7"
        # (ДВ бр. 104/2013, § 5), "§ 18, т. 2 в частта относно „…“" (бр. 24/2019, § 45): the
        # words narrow the unit before them and name no unit of their own
        # "§ 30 в частта относно чл. 123и3, ал. 1 и 2" (ДВ бр. 27/2026, § 197) names articles:
        # an "относно" span, read by export.build.split_by_clauses; not stripped here
        # "§ 41 относно т. 17, буква „а“, която влиза в сила от 20 май 2019 г." (ДВ бр. 97/2017,
        # § 52), "§ 37 относно т. 1 – 3" (бр. 41/2019): the points of the § itself, not the whole
        # §; but "§ 16 относно т. 54, 55 … на § 1 от допълнителната разпоредба" (бр. 106/2008)
        # are the amended act's
        clause = regex.sub(
            r"(?P<s>(?:§|\bпараграф)\s*\d+[а-я]?),?\s+относно\s+(?=т\.\s*\d)(?![^;§]*\sна\s+§)",
            r"\g<s>, ",
            clause,
            flags=regex.I,
        )
        clause = regex.sub(
            r"\s*(?:[–-]\s*|\bв\s+частта\s+)относно\s(?!\s*(?:чл\.|член))"
            r".*?(?=,\s*(?:и\s+)?(?:т\.|§|чл\.|ал\.|параграф|буква)|\s+и\s+(?:т\.|§|чл\.)|$)",
            "",
            clause,
        )
        clause = regex.sub(r"\bв\s+частта\s+(?=относно\s+(?:чл\.|член))", "", clause)
        # "§ 170, т. 1, буква „а“ по отношение на промяната на размера на глобата от лева в
        # евро, буква „б“ по отношение на …, буква „г“ и т. 2 – 8" (ДВ бр. 27/2026, § 197):
        # the words narrow the unit before them to part of what it changes; the list goes on.
        # Each narrowed unit gets a clause of its own, its note the words (split_partial)
        partial: list[tuple[int, str]] = []
        while (mp := _PARTIAL_RE.search(clause)) is not None:
            partial.append((mp.start(), " ".join(mp.group("what").split())))
            clause = clause[: mp.start()] + clause[mp.end() :]
        narrowed: list[tuple[Path, str]] = []
        for at, what in partial:
            before = _citations(clause[:at])
            if before and not before[-1].is_range:
                narrowed.append((before[-1].start, what))
        # "т. 6, и т. 7": a serial comma, the list goes on
        clause = regex.sub(
            r",\s+и\s+(?=(?:т\.|ал\.|буква|б\.)\s*\d|(?:буква|б\.)\s*„)", " и ", clause
        )
        # "§ 14, т. 7 и 8, т. 10 относно чл. 182д, т. 11, 12 …" (ДВ бр. 66/2023, § 46): the
        # units after "относно" qualify т. 10 (export.build.split_by_clauses); the list of
        # the clause goes on after them
        for lo, hi in reversed(about_spans(clause)):
            sec = regex.findall(r"(?:§|[Пп]араграф)\s*(\d+[а-я]?)", clause[:lo])
            pt = _ABOUT_END_POINT_RE.match(clause, hi)
            if sec and pt is not None:
                clause = f"{clause[:hi]}, § {sec[-1]}, {clause[pt.end() :]}"
        # "§§ 26, 27 (т. 1, буква „б“, т. 2, 4, 5 и 6), 28, 29" (ДВ бр. 101/2009, § 77): the
        # points in parentheses are of the § before them, and the list of §§ goes on
        if regex.match(r"\W*(?:\d+\.\s*)?(?:параграфи|§)\s*\d", clause, regex.I):
            clause = regex.sub(
                r"(?<![\w„])(\d+[а-я]?)\s*\(((?:т|чл|ал)\.[^()]*)\)(\s*,|\s+и)\s+(?=\d)",
                lambda x: f"§ {x[1]}, {x[2]}{x[3]} § ",
                clause,
            )
            # "параграфи 31 и 43 (т. 1), които …" (the same §, т. 5): the last of the list
            clause = regex.sub(
                r"(?<![\w„])(\d+[а-я]?)\s*\((т\.[^()]*)\)(?=\s*(?:,\s*ко(?:й|я|е|и)то\b|$))",
                r"§ \1, \2",
                clause,
            )
        # "глава шеста, раздели I, II и III и § 58" (ДВ бр. 79/2015, § 60, т. 1, ЗПУО): three of
        # the nine раздели of the глава
        clause = regex.sub(
            r"\bраздели\s+([IVXІХ]+[а-я]?(?:(?:,\s*|\s+и\s+)[IVXІХ]+[а-я]?)+)(?!\w)",
            lambda x: ", ".join(f"раздел {n}" for n in regex.split(r",\s*|\s+и\s+", x[1])),
            clause,
        )
        tg = _citations(clause)
        if not tg and _OF_AN_ORDER_RE.search(clause):
            continue
        iso = rule = None
        if m.group("rn") or m.group("rm") or m.group("ry"):
            # only of provisions named, from the day the first clause gives the law, or else from
            # the third day after ДВ („Параграфи 7 и 8 влизат в сила 6 месеца след влизането в
            # сила на закона.“, the whole of § 39 of ДВ бр. 96/2026 on ЗЧОД)
            if not tg:
                continue
            by = general or (None, "promulgation+3d")
            if m.group("rn"):
                k = m.group("rn").lower()
                num = int(k) if k.isdigit() else _NUM_WORDS[k]
                u = "m" if m.group("ru").lower().startswith("м") else "y"
            else:
                k = (m.group("rm") or m.group("ry")).rstrip("-").lower()
                num = int(k) if k.isdigit() else _MONTH_PREFIX[k]
                u = "m" if m.group("rm") else "y"
            if by[0] is not None:
                day = dt.date.fromisoformat(by[0])
                months = day.month - 1 + num * (1 if u == "m" else 12)
                year, month = day.year + months // 12, months % 12 + 1
                last = calendar.monthrange(year, month)[1]
                iso, rule = dt.date(year, month, min(day.day, last)).isoformat(), "date"
            else:
                rule = f"{by[1]}+{num}{u}"
        elif m.group("euro"):
            iso, rule = EURO_DAY, "date"
        elif m.group("eu"):
            iso, rule = ACCESSION_DAY, "date"
        elif m.group("mon"):
            iso = f"{m.group('y')}-{_MONTHS[m.group('mon').lower()]:02d}-{int(m.group('d')):02d}"
            rule = "date"
        elif m.group("dd"):
            mm = m.group("mm").upper().translate(str.maketrans("ХІ", "XI"))
            month = int(mm) if mm.isdigit() else _ROMAN_MONTH[mm]
            iso = f"{m.group('yy')}-{month:02d}-{int(m.group('dd')):02d}"
            rule = "date"
        elif m.group("mn"):
            k = m.group("mn").rstrip("-").lower()
            num = int(k) if k.isdigit() else _MONTH_PREFIX[k]
            rule = f"promulgation+{num}m"
        elif m.group("yn"):
            k = m.group("yn").rstrip("-").lower()
            rule = f"promulgation+{int(k) if k.isdigit() else _MONTH_PREFIX[k]}y"
        elif m.group("next"):
            rule = "month after promulgation"
        elif m.group("dn"):
            k = m.group("dn").rstrip("-").lower()
            rule = f"promulgation+{int(k) if k.isdigit() else _NUM_WORDS[k]}d"
        elif m.group("unit"):
            k = m.group("n").lower()
            num = int(k) if k.isdigit() else _NUM_WORDS[k]
            u = m.group("unit").lower()
            rule = f"promulgation+{num}" + ("d" if u.startswith("д") else
                                            "m" if u.startswith("м") else "y")  # fmt: skip
        else:
            rule = "promulgation"
        heads: list[Path] = []
        for hm in regex.finditer(r"(?<!\w)(?:глава|раздел|част|дял)\s", clause, regex.I):
            if (h := parse_heading(clause[hm.start() :])) is not None:
                heads.append((h[0],))
        whole = [p for p in heads + _expand(tg) if all(p != nq for nq, _ in narrowed)]
        if general is None and not whole and not narrowed:
            general = (iso, rule)
        o = AmendOp(kind="set-in-force", unit=unit, raw=text, act=None,
                    targets=whole, in_force=iso, in_force_rule=rule)  # fmt: skip
        ops.append(o)
        for nq, what in narrowed:
            ops.append(AmendOp(kind="set-in-force", unit=unit, raw=text, act=None, targets=[nq],
                               in_force=iso, in_force_rule=rule,
                               note=f"{PARTIAL_NOTE} {what}"))  # fmt: skip

    # "Навсякъде в закона означенията на единиците за измерване „км/ч“, „кг“, „куб. см“,
    # „т“, „км/час“ и „мм“ се заменят съответно с „km/h“, „kg“, „cm3“, „t“, „km/h“ и „mm“"
    # (ДВ бр. 54/2010, § 34, ЗДвП): a unit symbol only after a number, never „т.“ of a point
    if regex.search(r"означенията\s+на\s+единиците\s+за\s+измерване", text):
        for o in ops:
            if o.kind == "replace-words":
                o.note = "; ".join(x for x in (o.note, "unit symbol") if x)
    # "В чл. 18, ал. 8 след думата „данни“ се поставя запетая, а думата „проект“ се заменя с
    # „идеен проект“" (ДВ бр. 86/2018, § 7, ЗОП): "конкурс за проект" stays everywhere in
    # ЗОП; the "проект" meant is the one after "данни"
    for prev_op, next_op in itertools.pairwise(ops):
        if (
            prev_op.kind == "insert-words"
            and prev_op.anchor
            and next_op.kind == "replace-words"
            and next_op.old
            # its own place named ("след думите „Б“ съюзът „и“ се заменя …") goes before
            and not next_op.near
        ):
            next_op.near = prev_op.anchor
    # "Досегашният текст става ал. 1 и в нея се създават т. 4 и 5:" (ДВ бр. 63/2017, § 2,
    # НПК чл. 25): "в нея" is the new ал. 1, so the points are its own
    for prev_op, next_op in itertools.pairwise(ops):
        if (
            prev_op.kind == "renumber"
            and len(prev_op.to) == 1
            and prev_op.to[0][-1].t == "para"
            and (
                regex.search(r"\bв\s+н(?:ея|его)\b", text)
                if not prev_op.targets
                # "Досегашната ал. 9 става ал. 10 и в нея се създава т. 6:" (ДВ бр. 54/2020, §
                # 2, т. 8, ЗТИП чл. 34а): the point is ал. 10's, not the article's
                else next_op.kind == "insert"
                and regex.search(r"\bв\s+н(?:ея|его)\s+се\s+създават?\b", text)
            )
        ):
            al = prev_op.to[0]
            next_op.targets = [
                (*al, *t[len(al) - 1 :]) if len(t) >= len(al) and t[: len(al) - 1] == al[:-1]
                and t[len(al) - 1].t in ("item", "letter") else t
                for t in next_op.targets
            ]  # fmt: skip
    # "думата „Общността“ се заменя с „Европейския съюз“, а думите „в рамките на Общността
    # или извън нея“ се заменят с „в рамките на Европейския съюз или извън него“" (ДВ бр.
    # 94/2010, § 29, ЗДДС): the words that contain the others go first, or they are gone
    for i in range(len(ops)):
        for j in range(i + 1, len(ops)):
            a_, b_ = ops[i], ops[j]
            if (
                a_.kind == b_.kind == "replace-words"
                and a_.old and b_.old and a_.old != b_.old and a_.old in b_.old
            ):  # fmt: skip
                ops[i], ops[j] = b_, a_
    # "В чл. 199, ал. 2, т. 2 думите „както и“ се заличават и навсякъде думите „или факс“
    # се заменят с „както и факс“" (ДВ бр. 88/2023, § 53, ЗОП): „навсякъде“ before an op's
    # own words, inside the instruction
    for o in ops:
        if o.old and regex.search(
            rf"навсякъде\s+(?:думите|думата|числото|числата)\s+„{regex.escape(o.old)}“"
            # "а думите „чл. 13, ал. 2“ навсякъде се заменят" (ДВ бр. 42/2015, ЗСРС чл. 29)
            rf"|(?:думите|думата|числото|числата)\s+„{regex.escape(o.old)}“\s+навсякъде\s+се\s"
            # "и в него навсякъде думите „чл. 53а“ се заменят с „чл. 53з“ и думите „чл. 53б“ се
            # заменят с „чл. 53и“" (ДВ бр. 97/2012, § 37, ЗФ чл. 53л): one „навсякъде“ for both
            r"|\bв\s+(?:него|нея|тях)\s+навсякъде\s+(?:думите|думата)\s+„[^„“]+“\s+се\s+заменят?\s+"
            rf"с(?:ъс)?\s+„[^„“]+“\s+и\s+(?:думите|думата)\s+„{regex.escape(o.old)}“\s+се\s+замен",
            text,
        ):
            o.everywhere = True
    # "и в него навсякъде думите „чл. 53а“ се заменят с „чл. 53з“ и думите „чл. 53б“ се
    # заменят с „чл. 53и“" (ДВ бр. 97/2012, § 37, ЗФ чл. 53л): one list, its head holds for
    # every pair ("а думите …" opens another clause)
    for olds in _everywhere_lists(text):
        for o in ops:
            if o.kind == "replace-words" and o.old in olds:
                o.everywhere = True
    # "и навсякъде след думите „по произход“ се добавя „по смисъла на …“" (ДВ бр. 64/2020, § 35,
    # ЗППЦК чл. 148ж), "и навсякъде в текста след думата „собственици“ …" (бр. 65/2003, § 23, ЗУТ)
    for o in ops:
        if o.kind == "insert-words" and o.anchor and regex.search(
            rf"\bнавсякъде\s+(?:в\s+(?:текста|него|нея)\s+)?(?:след|преди?)\s+{_ANCH}\s+"
            rf"„{regex.escape(o.anchor)}“", text, regex.I,
        ):  # fmt: skip
            o.everywhere = True
    # "и в нея навсякъде думите „и специалности“ и „и специалностите“ се заличават" (ДВ бр.
    # 27/2024, § 49, ЗПОО чл. 64): the whole list
    for m in regex.finditer(
        rf"\bнавсякъде\s+{_WORDS}\s+(?P<l>„[^„“]+“(?:(?:,|\s+и)\s+(?:{_WORDS}\s+)?„[^„“]+“)*)"
        r"\s+се\s+заличават?", text, regex.I,
    ):  # fmt: skip
        for o in ops:
            if o.kind == "delete-words" and o.old and f"„{o.old}“" in m["l"]:
                o.everywhere = True
    # "В т. 46 накрая думата „Костенец“ се заменя с „Момин проход“" (ДВ бр. 55/2018, § 27, ЗВ,
    # приложение № 2), "а накрая думите „и с. Волуяк“ се заменят …" (бр. 90/1999, § 1, ЗТДСОГГ
    # чл. 2, ал. 2, т. 20): of several, the last
    for o in ops:
        if (
            o.kind in ("replace-words", "delete-words")
            and o.old
            and not o.everywhere
            and regex.search(
                rf"накрая\s+{_WORDS}\s+„{regex.escape(o.old)}“?\s+се\s+за(?:меня|личава)", text
            )
        ):
            o.note = "; ".join(x for x in (o.note, LAST_NOTE) if x)
    # "В секция „Адрес:“ думите „лице по чл. 76в от закона“ се заменят с …" (ДВ бр. 59/2024,
    # § 43, ППЗАДС, приложение № 11): the words that follow the title of the section
    # "в секция „Идентификационен номер“ след думите „X“ се добавя „A“, а в секция „Адрес“ след
    # думите „X“ се добавя „B“" (ДВ бр. 2/2016, § 80, приложение № 10): each in its own
    sections = list(regex.finditer(r"\bв\s+секция(?:та)?\s+„([^„“]+)“", text, regex.I))
    for o in ops:
        at = text.find(f"„{o.new}") if o.kind == "insert-words" and o.new else -1
        if o.near is None and (heads_ := [m[1] for m in sections if m.end() <= at]):
            o.near = heads_[-1].rstrip(":") + ":"
    if titled := regex.search(rf"\bв\s+секция(?:та)?\s+„([^„“]+:)“\s+{_WORDS}\s+„", text, regex.I):
        for o in ops:
            if o.kind in ("replace-words", "delete-words") and o.near is None:
                o.near = titled[1]
    # "в текста преди т. 1" = the lead-in of the unit, not т. 1 itself.
    if regex.search(
        r"в\s+текста\s+преди\s+(?:т\.|точка|ал\.|алинея|б\.|буква|подб\.|подбуква)", text, regex.I
    ):
        # "в текста преди т. 1 и в т. 1 и 2 думите „левовата равностойност на“ се
        # заличават" (ЗВЕРБ, ДВ бр. 70/2024, § 37, т. 16 on ЗДДС чл. 152, ал. 5): the lead-in
        # and the points, one op each
        both = regex.search(
            r"в\s+текста\s+преди\s+(?:т\.|точка|ал\.|алинея|б\.|буква|подб\.|подбуква)\s*\S+\s+и\s+в\s+",
            text, regex.I,
        )  # fmt: skip
        points: set[int] = set()
        if both:
            split: list[AmendOp] = []
            for o in ops:
                split.append(o)
                if o.kind != "set-in-force" and len(o.targets) > 1:
                    rest_op = replace(o, targets=o.targets[1:])
                    o.targets = o.targets[:1]
                    split.append(rest_op)
                    points.add(id(rest_op))
            ops[:] = split
        # "1. В т. 1: а) в текста преди т. 1 думите „спази реда или начина за“ се заличават"
        # (ДВ бр. 104/2020, § 60, ЗДДС чл. 186, ал. 1): inside т. 1, "преди т. 1" is a slip
        # for "преди буква „а“": the lead-in of т. 1 itself
        own = regex.search(r"в\s+текста\s+преди\s+т\.\s*(\d+)\b", text, regex.I)
        if own and ctx.path and ctx.path[-1].t == "item" and ctx.path[-1].n == int(own.group(1)):
            for o in ops:
                if o.targets == [ctx.path]:
                    o.targets = [(*ctx.path, Segment(t="letter", n=1))]
        # "В чл. 93, ал. 1 и 2 в текста преди т. 1 думите …" (ДВ бр. 110/2026, § 22, ЗДДС): the
        # lead-in of each алинея of the list; read as the last one's т. 1, the others were lost
        if (many := _LEAD_OF_LIST_RE.search(mask_quotes(text))) is not None:
            listed = [p[-1] for p in _expand(_citations(many["list"])) if p]
            for o in ops:
                if len(o.targets) == 1 and len(o.targets[0]) > 1 and len(listed) > 1:
                    t = o.targets[0]
                    if t[-2] in (listed[0], listed[-1]):
                        o.targets = [(*t[:-2], seg, t[-1]) for seg in listed]
        lead_pt = regex.search(r"в\s+текста\s+преди\s+(?:т\.|точка)\s*(\d+)\b", text, regex.I)
        for o in ops:
            if id(o) not in points and lead_pt and o.kind == "prepend-words" and o.targets:
                # "в ал. 1 в текста преди т. 1 в началото се добавя „По време на извънредното
                # положение …“" (ДВ бр. 44/2020, § 12, т. 9 on ЗМДВИПОРНСМГ чл. 13): the
                # words open the lead-in, not т. 1
                n_ = int(lead_pt.group(1))
                pts = [t for t in o.targets if len(t) > 1 and t[-1].t == "item" and t[-1].n == n_]
                others = [t for t in o.targets if t not in pts]
                o.targets = others or list(dict.fromkeys(t[:-1] for t in pts))
                if pts:
                    points.add(id(o))  # the target is the lead-in's own unit already
        for o in ops:
            if id(o) in points:
                continue
            if (
                lead_pt
                and o.targets
                and all(
                    t[-1].t == "item" and t[-1].n != int(lead_pt.group(1)) for t in o.targets if t
                )
            ):
                # "В ал. 1 в текста преди т. 1 думата „Правоотношението“ се заменя с „Право-
                # мощията“, а в т. 8 накрая се добавя „от Закона за …“" (ДВ бр. 84/2023, § 3 on
                # ЗОНПИ чл. 11): the second clause is of т. 8, not of the lead-in
                continue
            if (
                lead_pt
                and (o.old or o.anchor)
                and regex.search(
                    rf",\s+а\s+в\s+(?:т\.|точка)\s*{lead_pt.group(1)}\s+"
                    r"(?:(?:след\s+)?(?:думите|думата|числото)\s+)„"
                    + regex.escape(str(o.old or o.anchor)),
                    text,
                )
            ):
                # "В текста преди т. 1 думите … се заменят с „Комисията“, а в т. 1 думата
                # „кодекса“ се заменя с …" (ДВ бр. 92/2017, § 105, КСО чл. 246, ал. 9): the
                # second clause is of т. 1 itself
                continue
            # "в текста преди т. 1 изречение второ се изменя така" (ДВ бр. 29/2019, § 17):
            # a sentence of the lead-in
            # "в текста преди буква „а“ в началото се добавя „придобива“" (ДВ бр. 62/2017, § 30,
            # ЗППЦК чл. 114, ал. 3, т. 1)
            if o.kind in (
                "replace-words", "delete-words", "insert-words", "append-words", "prepend-words"
            ) or (o.kind == "replace" and o.sentence):  # fmt: skip
                o.note = "; ".join(x for x in (o.note, "lead text") if x)
            elif o.kind == "insert" and o.sentence and lead_pt:
                # "в текста преди т. 1 се създава ново изречение второ: „…“" (ДВ бр. 51/2016, § 33,
                # ЗЗБ чл. 56, ал. 1): a sentence of the unit that has т. 1
                o.targets = [
                    t[:-1] if len(t) > 1 and t[-1].t == "item" and t[-1].n == int(lead_pt.group(1))
                    else t
                    for t in o.targets
                ]  # fmt: skip
    # "в изречение първо думите … се заменят с …, в изречение второ думите … се заменят с …, а в
    # двете изречения думата „март“ се заменя с „април“" (ДВ бр. 103/2020, § 18, ЗЗО чл. 45, ал.
    # 33; read as „а навсякъде“): the last words are not of the sentence named before them
    for o in ops:
        if (
            o.sentence
            and o.old
            and regex.search(
                r",\s+а\s+навсякъде\s+(?:думите|думата|числото)\s+„" + regex.escape(o.old), text
            )
        ):
            o.sentence, o.everywhere = None, True
    # "текстът преди т. 1 се изменя така: „…“" replaces the lead-in alone (ДВ бр. 86/2018)
    # "основният текст се изменя така: „Последният ден от срока по ал. 1 изтича:“" (ДВ бр.
    # 62/2024, § 11): the same, in the wording of the Council of Ministers' decrees
    if regex.search(
        r"текстът\s+преди\s+(?:т\.|точка|ал\.|алинея|б\.|буква|подб\.|подбуква)", text, regex.I
    ):
        for o in ops:
            if o.kind == "replace":
                o.note = "; ".join(x for x in (o.note, "lead text") if x)
    # "основният текст се изменя така: „Последният ден от срока по ал. 1 изтича:“" (ДВ бр.
    # 62/2024, § 11): the same, said of the unit itself (not of its т. 1)
    elif regex.search(r"основният\s+текст", text, regex.I):
        for o in ops:
            if o.kind == "replace":
                o.note = "; ".join(x for x in (o.note, "main text") if x)
    elif (
        mt := regex.match(r"\s*(?:\d+\.\s*)?Текстът\s+се\s+изменя\s+така\s*:?\s*", text)
    ) is not None:
        # "§ 3. В чл. 2 се правят следните изменения: 1. Текстът се изменя така: „Опасни химични
        # вещества и препарати са … категории:“ 2. В т. 4 …" (ДВ бр. 114/2003 on ЗЗВВХВС): a new
        # lead-in that ends in a colon and brings no points of its own keeps the unit's points
        new = " ".join([text[mt.end() :], *payload]).strip()
        if regex.search(r":[“\s.]*$", new) and not any(
            regex.match(r"\s*„?\s*(?:\d+[а-я]?\.|[а-я]\))\s", x) for x in payload[1:]
        ):
            for o in ops:
                if o.kind == "replace" and not o.sentence:
                    o.note = "; ".join(x for x in (o.note, "main text") if x)
    if not ops:
        is_context_only = text.rstrip().endswith(":") and (
            rest != text or regex.search(r"се\s+правят\s+следните", text) is not None
        )
        if annex is not None and rest.strip(" :"):
            # "В приложение № 4 към чл. 137, т. 3 накрая се добавя нов ред:" (ДВ бр.
            # 108/2007, § 35, т. 4 on ЗКПО): an edit we do not read, not a context
            is_context_only = False
        if is_context_only or implied or regex.search(r"се\s+правят\s+следните", rest):
            pass
        elif in_supplementary and ctx.act is None:
            op("provision")
        else:
            op("unparsed", targets=here)
    ops = _with_exceptions(ops)
    if regex.search(r"(?:\bт\.|\bточк[аи])\s*\d+\.\d", regex.sub(r"„[^“]*“", "", text)):
        # "в буква „д“ т. 2.2 и т. 3 се отменят" (ДВ бр. 16/2018, § 4, ЗПИПИАОИ): a point
        # numbered "2.2" is no unit of ours; read as т. 2 it would strike the whole point
        for o in ops:
            if (
                in_annex(o.targets[0] if o.targets else ())
                and o.kind in ("replace-words", "delete-words", "insert-words")
                and len(o.targets) == 1
                and o.targets[0][-1].t == "item"
                and (o.old or o.anchor)
            ):
                # "В приложение № 14 … в т. 2.5 на обяснителните бележки думите „Когато се
                # издава е-АДД …“ се заменят …" (ДВ бр. 28/2014, § 8 on ППЗАДС): an annex's
                # point „2.5.“ is words of its т. 2; the words, if т. 2 has them once
                o.note = "; ".join(x for x in (o.note, "decimal point") if x)
            elif o.targets and o.kind not in ("unparsed", "provision"):
                o.kind, o.note = "unparsed", "decimal point"
    mh = _EVERYWHERE_IN_RE.match(text)
    in_heads = _heading_list(mh.group("h")) if mh is not None else None
    if in_heads:
        # "Навсякъде в глава трета, раздели I и II, глава четвърта, … думите „разрешение“ и
        # „разрешението“ се заменят съответно с „лиценз“ и „лиценза/ът“." (ДВ бр. 39/2005,
        # § 137, ЗППЦК): everywhere in those headings
        for o in ops:
            if o.everywhere and not o.targets and o.kind.endswith("-words"):
                o.targets = list(in_heads)
                o.note = "; ".join(x for x in (o.note, EXCEPTED_NOTE) if x)
    if annex is not None:
        for o in ops:
            if o.kind == "replace" and any(len(t) == 1 for t in o.targets):
                # "В приложение № 1 към чл. 32, ал. 1 наименованието на колона 2 се изменя
                # така: „Код по КН“." (ДВ бр. 14/2022, § 47 on ЗДДС): something inside the
                # annex we do not name, never the whole annex
                o.kind, o.targets, o.note = "unparsed", [], "annex"
            elif (
                o.kind in ("replace", "insert", "repeal")
                and regex.search(r"\bколон", text)
                and not any(t and t[-1].t == "col" for t in o.targets)
            ):
                # "в част III „Разходи по овърдрафта“, т. 4 колона втора се изменя така:" (ДВ
                # бр. 91/2012, § 3 on ЗПК): one cell of a table's row; the row as a unit holds
                # every column, so it is not to be replaced whole
                o.kind, o.note = "unparsed", "annex column"
    # "7. Досегашната ал. 6 става ал. 7 и в нея:" — its points (а), б), …) speak of ал. 7;
    # so with an article: "Досегашният чл. 9б става чл. 9г и в него се правят следните
    # изменения и допълнения:" (ДВ бр. 84/2023, § 5 on ЗМИП)
    ren = [o for o in ops if o.kind == "renumber" and len(o.to) == 1]
    if ren and (
        mren := regex.search(
            r"и\s+в\s+(?:нея|него)(?:,?\s+в\s+(?P<sub>(?:ал\.|т\.)\s*\d+[а-я]?))?"
            r"(?:\s+се\s+правят\s+следните\s+\S+(?:\s+и\s+\S+)?)?\s*:\s*$",
            text,
        )
    ):
        to = ren[-1].to[0]
        # "Досегашният чл. 195 става чл. 264 и в него в ал. 1 се правят следните допълнения:"
        # (ДВ бр. 109/2013, § 61, ЗДКИСДПКИ; AI review round 3): its points are of that ал.
        if mren.group("sub") and (sc := parse_citation(mren.group("sub"), 0)) is not None:
            to = _merge(to, sc.targets[0].start)
        ctx = _Ctx(ctx.act, to, ctx.zone, ctx.stacked)
    if in_annex(ctx.path) and (mc := _IN_IT_COLUMN_RE.search(text)) is not None:
        # "Досегашната т. 61 става т. 60 и в нея в колона 6 думите „…“ се заменят …" (ДВ бр.
        # 31/2018, § 21 on ЗУЗСО): the words are in that cell of the row
        col = _column_number(mc.group(1))
        for o in ops:
            if col is not None and o.kind != "renumber":
                o.targets = [(*x, Segment(t="col", n=col)) if x and x[-1].t == "item" else x
                             for x in o.targets]  # fmt: skip
    if ctx.row is None and row_name is not None and NAMED_ROW in ctx.path:
        ctx = replace(ctx, row=row_name)
    for o in ops:
        if ctx.row is not None and o.row is None and any(NAMED_ROW in x for x in o.targets):
            o.row = ctx.row
    return ops, ctx


_EXCEPT_RE = regex.compile(
    r"^(?P<new>.*?)“?,\s+с\s+изключение\s+на\s+(?P<units>.+?),\s+където\s+"
    r"(?:думата|думите)\s+„(?P<old>[^“]+)“?$"
)
_EXCEPT_NEW_RE = regex.compile(
    r",\s+където\s+(?:думата|думите)\s+„(?P<old>[^“]+)“\s+се\s+заменя(?:т)?\s+с(?:ъс)?\s+"
    r"„(?P<new>.+?)“?\.?$"
)


def _heading_list(text: str) -> list[Path] | None:
    """ "глава втора, глава трета, раздели II и IV, глава пета" → глава 2, глава 3 раздел
    II, глава 3 раздел IV, глава 5: a раздел is of the глава named before it, and a глава
    followed by its раздели stands for those раздели only."""
    out: list[Path] = []
    chapter: Path | None = None
    pending = False  # the last глава named, not yet taken whole
    for tok in regex.split(r",\s*|\s+и\s+(?=глава|раздел)", text.strip()):
        m = regex.match(r"^(глава|раздели?)\s+(.+)$", tok.strip())
        if m is None:
            return None
        if m.group(1) == "глава":
            if pending and chapter is not None:
                out.append(chapter)
            h = parse_heading(f"Глава {m.group(2)}")
            if h is None:
                return None
            chapter, pending = (h[0],), True
            continue
        if chapter is None:
            return None
        for r in regex.split(r"\s+и\s+|,\s*", m.group(2)):
            h = parse_heading(f"Раздел {r}")
            if h is None:
                return None
            out.append((*chapter, h[0]))
        pending = False
    if pending and chapter is not None:
        out.append(chapter)
    return out


_EVERYWHERE_IN_RE = regex.compile(
    r"^Навсякъде\s+в\s+(?P<h>(?:глава|раздел)\s.+?)\s+(?:думите|думата)\s+„"
)
#: The second op of "… с изключение на <headings>, където …", or the ops of "Навсякъде в
#: <headings> думите …": the headings named; one the
#: act does not have is passed over (ДВ бр. 8/2003, § 8, т. 3 names "глава трета, раздели
#: II и IV" of ЗППЦК, whose глава трета has раздели I – III)
EXCEPTED_NOTE = "the headings excepted"


def _with_exceptions(ops: list[AmendOp]) -> list[AmendOp]:
    """ "Навсякъде в закона думата „комисията“ се заменя със „заместник-председателя, …“,
    с изключение на глава втора, …, където думата „комисията“ се заменя с „Комисията за
    финансов надзор“" (ДВ бр. 8/2003, § 8, т. 3, ЗКФН on ЗППЦК): two ops, one everywhere
    but in those headings, one in them."""
    out: list[AmendOp] = []
    for o in ops:
        m = _EXCEPT_RE.match(o.new or "") if o.kind == "replace-words" and o.everywhere else None
        m2 = _EXCEPT_NEW_RE.search(o.raw) if m else None
        heads = _heading_list(m.group("units")) if m else None
        if m is None or m2 is None or not heads or o.targets:
            out.append(o)
            continue
        new = m.group("new")
        if new.count("„") > new.count("“"):
            new += "“"
        out.append(replace(o, new=new, exclude=heads))
        out.append(
            replace(
                o,
                old=m2.group("old"),
                new=m2.group("new"),
                targets=heads,
                note="; ".join(x for x in (o.note, EXCEPTED_NOTE) if x),
            )
        )
    return out


def classify_act(act: ParsedAct) -> list[AmendOp]:
    """All ops of an amending act, in document order."""
    by_slug: dict[str, ParsedUnit] = {u.slug: u for u in act.units}
    ctxs: dict[str, _Ctx] = {}
    ops: list[AmendOp] = []
    prev: dict[str, list[AmendOp]] = {}  # the ops of the last unit under each parent
    for u in act.units:
        if u.is_heading:
            continue
        parent_ctx = ctxs.get(u.parent or "", _Ctx())
        if u.parent and u.parent not in by_slug:
            parent_ctx = _Ctx()
        top = u.path[0]
        supplementary = top.t == "sec" and top.zone is not None
        text = " ".join(u.text_lines)
        if not text:
            ctxs[u.slug] = parent_ctx
            continue
        unit_ops, ctx = classify_text(
            text, parent_ctx, unit=u.slug, payload=u.quoted, in_supplementary=supplementary
        )
        ctxs[u.slug] = ctx
        follow_new_unit(unit_ops, prev.get(u.parent or ""))
        prev[u.parent or ""] = unit_ops
        ops.extend(unit_ops)
    return ops


def follow_new_unit(ops: list[AmendOp], before: list[AmendOp] | None) -> None:
    """ "2. В ал. 4 се създава нова т. 8: „…“ 3. Досегашната т. 8 става т. 9." (ДВ бр.
    110/2026, § 12 of the ЗИД на ЗДДФЛ): the old т. 8 that makes room for the new one is
    the т. 8 of ал. 4, which the previous item of the same § named; so with a list: "а) в
    ал. 1 се създава нова т. 10: „…“ б) досегашните т. 10 и 11 стават съответно т. 11 и 12."
    (ДВ бр. 64/2020, § 47, ЗКФН чл. 25).

    The same holds down a cascade written top-down: "а) в ал. 2 се създава нова т. 1: „…“
    б) досегашната т. 1 става т. 2 и се изменя така: „…“ в) досегашната т. 2 става т. 3."
    (ДВ бр. 103/2017, § 11, ЗБН чл. 25): the т. 2 of в) is the one б) wrote, in ал. 2, and
    the new text of б) is for that т. 2."""
    if not before:
        return
    for o in ops:
        if o.kind != "renumber" or not o.targets or len(o.targets) != len(o.to):
            continue
        new = [t for b in before if b.kind == "insert" and b.act == o.act for t in b.targets]
        new += [t for b in before if b.kind == "renumber" and b.act == o.act for t in b.to]
        src = o.targets[0]
        parent = src[:-1]
        if any(len(a) != len(src) or a[:-1] != parent or b[:-1] != parent
               for a, b in zip(o.targets, o.to, strict=True)):  # fmt: skip
            continue
        for t in new:
            if len(t) > len(src) and t[-1] == src[-1] and t[: len(src) - 1] == parent:
                was = list(o.to)
                o.targets = [(*t[:-1], a[-1]) for a in o.targets]
                o.to = [(*t[:-1], b[-1]) for b in o.to]
                for x in ops:  # "… става т. 2 и се изменя така": the same т. 2
                    if x is not o and x.act == o.act and x.targets == was:
                        x.targets = list(o.to)
                break


__all__ = [
    "AmendOp",
    "OpKind",
    "classify_act",
    "classify_text",
    "extract_in_force",
    "follow_new_unit",
    "inside_spans",
    "says_in_force",
    "unread_in_force",
    "unread_in_force_text",
]
