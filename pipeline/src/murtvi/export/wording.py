# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The Bulgarian sentences of a finding (``explanation.bg``, ``anchors[].fact``).

They are shown on the page of every problem and served by the API and MCP, so they follow the
site's rules (.claude/skills/bulgarian-copy/SKILL.md, apps/web/lib/glossary/style.json): short
sentences, the terms of the glossary, no English words, no raw names of kinds, and agreement
with the kind of unit: „Алинеята е отменена“, „Членът е отменен“, „Приложението е отменено“.
tests/test_wording.py runs every sentence here through the banned patterns.
"""

from __future__ import annotations

import datetime as dt
import re
from collections.abc import Sequence
from typing import NamedTuple

from murtvi.model import Segment


class Noun(NamedTuple):
    """The name of a kind of unit and what agrees with it."""

    bare: str  # член
    the: str  # Членът
    such: str  # такъв
    end: str  # отменен + end: "", "а", "о"


def _m(bare: str, the: str) -> Noun:
    return Noun(bare, the, "такъв", "")


def _f(bare: str, the: str) -> Noun:
    return Noun(bare, the, "такава", "а")


_ACT = _m("акт", "Актът")
_NOUNS: dict[str, Noun] = {
    "part": _f("част", "Частта"),
    "division": _m("дял", "Дялът"),
    "chapter": _f("глава", "Главата"),
    "section": _m("раздел", "Разделът"),
    "art": _m("член", "Членът"),
    "para": _f("алинея", "Алинеята"),
    "item": _f("точка", "Точката"),
    "letter": _f("буква", "Буквата"),
    "sec": _m("параграф", "Параграфът"),
    "annex": Noun("приложение", "Приложението", "такова", "о"),
    "row": _m("ред", "Редът"),
    "col": _f("колона", "Колоната"),
}


def noun(path: Sequence[Segment]) -> Noun:
    return _NOUNS.get(path[-1].t, _ACT) if path else _ACT


def date(iso: str) -> str:
    """2023-07-01 → 01.07.2023 г., as the site writes a day."""
    d = dt.date.fromisoformat(iso)
    return f"{d.day:02d}.{d.month:02d}.{d.year} г."


def issue(number: int, year: int) -> str:
    return f"ДВ, бр. {number} от {year} г."


def stop(sentence: str) -> str:
    """The sentence with one full stop: „… от 2014 г.“ has it already."""
    return sentence if sentence.endswith((".", ".“")) else sentence + "."


def start(sentence: str) -> str:
    return sentence[:1].upper() + sentence[1:]


# --------------------------------------------------------------------------- what is wrong


def cites(src: str, tgt: str) -> str:
    return stop(f"{src} препраща към {tgt}")


def dangling(path: Sequence[Segment]) -> str:
    n = noun(path)
    return (
        f"{start(n.such)} {n.bare} няма в нито една редакция на акта, възстановена от"
        " „Държавен вестник“."
    )


def absent(path: Sequence[Segment], as_of: str) -> str:
    n = noun(path)
    return f"Към {date(as_of)} {n.such} {n.bare} няма."


def not_repealed_but_gone(path: Sequence[Segment], since: str) -> str:
    n = noun(path)
    return f"{n.the} не е отменен{n.end} изрично, а е отпаднал{n.end}, считано от {date(since)}"


def number_given_away(number: str, by: str) -> str:
    """„чл. 34б, ал. 8“ became ал. 10 and another алинея took the number."""
    return (
        f"С изменението, обнародвано в {by}, номерът „{number}“ е даден на друг, преномериран"
        " текст, в който тази разпоредба не се съдържа."
    )


def new_text_without(unit: str, by: str) -> str:
    return stop(
        f"Новата редакция на {unit}, в която тази разпоредба не се съдържа, е обнародвана в {by}"
    )


def gone(path: Sequence[Segment], since: str, by: str) -> str:
    n = noun(path)
    return f"{n.the} е отпаднал{n.end}, считано от {date(since)} ({by})."


def text_now(label: str) -> str:
    return stop(f"Текстът, към който е сочела препратката, сега е {label}")


def act_repealed(kind: str, by: str | None, provision: str | None) -> str:
    """„Целият закон е отменен (ДВ, бр. 30 от 2006 г., § 2, т. 2 от ПЗР на АПК).“"""
    where = ", ".join(x for x in (by, provision) if x)
    return f"Целият {kind} е отменен{f' ({where})' if where else ''}."


#: the words were written while the cited act was in force, and nobody has touched them since
WRITTEN_BEFORE_REPEAL = "Думите са писани преди отмяната и оттогава не са променяни."


def repealed(path: Sequence[Segment], by: str | None, from_note: bool = False) -> str:
    n = noun(path)
    where = f" ({by}{', по бележка в консолидирания текст' if from_note else ''})" if by else ""
    return f"{n.the} е отменен{n.end}{where}."


LEADS_NOWHERE = "Препратката не води до действаща разпоредба."


def voided(path: Sequence[Segment], ruling: str | None, by: str | None) -> str:
    n = noun(path)
    where = f" ({ruling}, {by})" if ruling and by else ""
    return f"{n.the} е обявен{n.end} за противоконституцион{_NEN[n.end]}{where} и не се прилага."


_NEN = {"": "ен", "а": "на", "о": "но"}


def pending(path: Sequence[Segment]) -> str:
    n = noun(path)
    return f"{n.the} е обнародван{n.end}, но още не е в сила."


ANOTHER_TEXT_THEN = "Когато е приета препратката, под този номер е стоял друг текст."
PROBABLY_NEEDS_UPDATE = "Препратката вероятно трябва да бъде актуализирана."


def renumbered_to(label: str, since: str | None, by: str | None) -> str:
    where = f" (считано от {date(since)}, {by})" if since and by else ""
    return stop(f"След преномериране той е {label}{where}")


def changed_since(since: str, by: str) -> str:
    return f"Номерът сочи към друг текст, считано от {date(since)} ({by})."


class Holder(NamedTuple):
    """One of the two provisions under one number."""

    by: str | None  # None: the text as first promulgated
    text: str


def two_hold_it(pair: tuple[Holder, Holder] | None) -> str:
    said = "В сила са две разпоредби с този номер"
    if pair is None:
        return said + "."

    def one(h: Holder) -> str:
        where = f"обнародвана в {h.by}" if h.by else "от първоначално обнародвания текст"
        return f"{where} („{' '.join(h.text.split())}…“)"

    return f"{said}: едната е {one(pair[0])}, а другата е {one(pair[1])}."


WHICH_OF_TWO = (
    "Един и същ номер е даден с два закона на различни разпоредби и от препратката не личи"
    " коя от двете се има предвид."
)


def other(kind: str) -> str:
    return stop(f"Вид на проблема: {kind}")


# --------------------------------------------------------------------------- what it rests on

#: ends the caveats that make a finding a signal; dropped when a check lifts the finding
SO_A_SIGNAL = " Затова проблемът е „За проверка“."


def publisher(name: str) -> str:
    """„Министерство на вътрешните работи (mvr.bg)“ without the site's address."""
    return re.sub(r"\s*\([a-z0-9.\-]+\)$", "", name)


def seed(short: str, when: str, by: str) -> str:
    return (
        f" Текстът на {short} към {date(when)} е взет от официален консолидиран текст"
        f" ({publisher(by)}), а не от ДВ. Измененията след тази дата са нанесени по ДВ."
    )


def before_seed(short: str, when: str) -> str:
    return (
        f" Цитиращият текст е отпреди {date(when)}, а от тази дата е най-ранният текст на"
        f" {short}, с който разполагаме. Възможно е цитираната разпоредба да е съществувала"
        f" по-рано.{SO_A_SIGNAL}"
    )


AMBIGUOUS_PARA = (
    " Точката е цитирана без алинея, а в члена такава точка има в повече от една алинея."
    f" Не личи коя алинея се има предвид.{SO_A_SIGNAL}"
)
LOST_DASH = (
    " Вероятно това е диапазон с изпуснато тире (като „т. 13“ вместо „т. 1 – 3“): разпоредбата"
    f" няма толкова точки, а изброяването продължава с по-големи номера.{SO_A_SIGNAL}"
)


def unknown_base(short: str, by: str) -> str:
    return (
        f" Текстът на {short} отпреди {by} не е публикуван в интернет. Разпоредбите, които"
        " оттогава не са изменяни изцяло, са възстановени само отчасти."
        f"{SO_A_SIGNAL}"
    )


PARTIAL = " Данните са непълни: поне едно от измененията не е нанесено."
DERIVED = " Данните са получени, като са нанесени измененията, обнародвани в ДВ."
VERBATIM = " Данните са взети дословно от ДВ."


def in_range(quote: str) -> str:
    return (
        f" Препратката е част от диапазон („{quote}“), чиито други разпоредби действат."
        f" Читателят може да я проследи.{SO_A_SIGNAL}"
    )


# --------------------------------------------------------------------------- how sure it is

UNREVIEWED = (
    "Проблемът още не е проверен от юрист, затова степента му на сигурност е най-много „Вероятно“."
)
#: as exports before 28.12.2026 wrote it; a review may still meet it in an older export
UNREVIEWED_BEFORE = (
    "Непрегледано от юрист: до първия кръг човешки преглед проблемът е най-много „Вероятно“.",
    "Непрегледано от юрист: до първия кръг човешки преглед находката е най-много „Вероятно“.",
)
AUTOMATIC = (
    "Препратката засяга акт, сглобен автоматично, затова степента на сигурност е най-много"
    " „За проверка“."
)
AUTOMATIC_BEFORE = (
    "Препратката засяга автоматично сглобен акт, затова проблемът е най-много „За проверка“.",
    "Препратката засяга автоматично сглобен акт, затова находката е най-много „За проверка“.",
)
AI_STEP = (
    " Част от измененията на засегнатата разпоредба са нанесени с ИИ, затова степента на"
    " сигурност остава най-много „За проверка“."
)
AI_HOLDS = (
    "Проблемът е сверен с текста в „Държавен вестник“ от ИИ, а не от юрист. Затова е"
    " „Вероятно“, а не „Потвърдено от юрист“."
)
CONFIRMED = "Двама юристи провериха проблема по „Държавен вестник“ и го потвърдиха."


def lift(text: str, caps: Sequence[str], new: str) -> str:
    """``text`` with its cap sentence (one of ``caps``) replaced by ``new``, and without the
    remarks that it is only „За проверка“, which are no longer so."""
    text = text.replace(SO_A_SIGNAL, "")
    for cap in caps:
        if cap in text:
            return text.replace(cap, new)
    return f"{text} {new}".strip()


# --------------------------------------------------------------------------- the anchors' facts

_CHANGED = {
    "enacted": "приет",
    "amended": "изменен",
    "inserted": "създаден",
    "renumbered": "преномериран",
    "repealed": "отменен",
    "ks-voided": "обявен{end} за противоконституцион{nen}",
    "lapsed": "отпаднал",
    "seed": "по консолидирания текст",
}


def fact_changed(label: str, path: Sequence[Segment], change: str, by: str) -> str:
    end = noun(path).end
    word = _CHANGED[change]
    if "{" in word:
        word = word.format(end=end, nen=_NEN[end])
    elif change != "seed":
        word += end
    return f"{label}: {word}, {by}"


def fact_created(label: str, path: Sequence[Segment], by: str, since: str, text: str) -> str:
    return f"{label}: създаден{noun(path).end}, {by}, в сила от {date(since)}: „{text}“"


def fact_gone(label: str, path: Sequence[Segment], unit: str, by: str) -> str:
    return f"{label}: отпаднал{noun(path).end} с новата редакция на {unit}, {by}"


def fact_never(label: str) -> str:
    return f"{label}: няма такава разпоредба нито в обнародвания текст, нито в измененията"
