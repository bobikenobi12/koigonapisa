# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Changes ДВ made to annexes whose points, rows and fields stand in one text (wave 14)."""

from __future__ import annotations

from dataclasses import replace

from murtvi.amend.engine import ActState, Change, apply_group, running_span
from murtvi.amend.forms import capitals_standing
from murtvi.model import Segment
from murtvi.parse.amending import TEXT_PART, AmendOp, _Ctx, classify_text
from murtvi.parse.normalize import normalize_inline
from murtvi.parse.structure import parse_structure


def _state(text: str, *, no: str = " № 1", slug: str = "pril-1") -> ActState:
    lines = ["ЗАКОН", "за проба", "Чл. 1. Едно.", f"Приложение{no} към чл. 1", "СПИСЪК"]
    st = ActState.from_parsed(parse_structure(lines)[0], "base")
    st.nodes[slug].text = text
    return st


def _ops(text: str, payload: list[str] | None = None) -> list[AmendOp]:
    return classify_text(normalize_inline(text), _Ctx(), unit="§ 1", payload=payload or [])[0]


def _do(st: ActState, ops: list[AmendOp]) -> None:
    change = Change("amended", "a", (Segment(t="sec", n=1),), "§ 1")
    for step in apply_group(st, [(o, change) for o in ops]):
        assert step.ok, (step.op.raw, step.reason)


LIST = (
    "16. Площадки над 1350 т. 17. Инсталации с места за: а) 40 000 бройлери, или б) 750 "
    "свине. 18. Инсталации: а) за целулоза; б) с капацитет над 20 т. 19. Кариери."
)


def test_a_point_of_an_annex_kept_as_one_text() -> None:
    # ДВ бр. 98/2018, § 32, ЗООС, приложение № 1
    st = _state(LIST)
    new = "„17. Инсталации с места за: а) 85 000 бройлери, или б) 900 свине.“"
    _do(st, _ops("В приложение № 1 т. 17 се изменя така:", [new]))
    _do(st, _ops("В приложение № 1, т. 18, буква „б“ числото „20“ се заменя с „200“."))
    assert st.nodes["pril-1"].text == (
        "16. Площадки над 1350 т. 17. Инсталации с места за: а) 85 000 бройлери, или б) 900 "
        "свине. 18. Инсталации: а) за целулоза; б) с капацитет над 200 т. 19. Кариери."
    )


def test_a_number_named_in_the_text_opens_no_point() -> None:
    text = "1. Данните по т. 2. Втори данни. 2. Други. 3.1. Трети."
    got = running_span(text, Segment(t="item", n=2))
    assert got is not None and text[got[0] : got[1]] == "2. Други. " and got[2]
    assert running_span("1. Едно. 2. Две. 2. Две пак.", Segment(t="item", n=2)) is None


def test_points_with_a_decimal_number() -> None:
    # ДВ бр. 39/2016, § 141, ИК; бр. 2/2016, § 86, ППЗАДС
    st = _state("2.1. Избран е този с гласове от общината. 2.2. Поле „Дата“: попълва се. "
                "2.3. Друго. 5.2. Действителни са над квотата.")  # fmt: skip
    _do(st, _ops("В приложение № 1 в т. 2.1 след думата „общината“ се добавя „без празните“."))
    _do(st, _ops("В приложение № 1 се създава т. 2.2а:", ["„2.2а. Поле „Превозвач“: попълва се.“"]))
    _do(
        st,
        _ops("В приложение № 1 т. 5.2 се изменя така:", ["„5.2. Действителни са над 7 на сто.“"]),
    )
    assert st.nodes["pril-1"].text == (
        "2.1. Избран е този с гласове от общината без празните. 2.2. Поле „Дата“: попълва се. "
        "2.2а. Поле „Превозвач“: попълва се. 2.3. Друго. 5.2. Действителни са над 7 на сто."
    )


def test_the_dots_of_a_form_in_another_number() -> None:
    # ДВ бр. 29/2023, § 24 and 26, ППЗСПД, приложения № 4 и 8
    st = _state(
        "Ученикът е записан в.............. форма на обучение в клас, месец .../...... г. Подпис"
    )
    _do(st, _ops("В приложение № 1 думите „в... форма на обучение“ се заличават."))
    _do(st, _ops("В приложение № 1 след думите „месец ..../.... г.“ се добавя „или е отписан“."))
    assert st.nodes["pril-1"].text == (
        "Ученикът е записан в клас, месец .../...... г. или е отписан Подпис"
    )


def test_a_part_of_a_form_named_by_its_first_words() -> None:
    # ДВ бр. 80/2010, § 43, ППЗЛОД, приложение № 4; the dots of the rest stay as they are
    op = AmendOp(kind="replace-words", unit="§ 1", raw="", note=TEXT_PART,
                 targets=[(Segment(t="annex", n=1),)])  # fmt: skip
    st = _state("Период от ... до ... 1. Мечка 2. Вълк 3. Сърна Общо: 2 часа")
    _do(st, [replace(op, old="2. Вълк", anchor="3. Сърна", new="")])
    _do(st, [replace(op, old="", anchor="Общо:", payload=["„4. Коза“"])])
    assert st.nodes["pril-1"].text == "Период от ... до ... 1. Мечка 3. Сърна 4. Коза Общо: 2 часа"


def test_the_one_annex_gets_a_number_and_another_provision() -> None:
    # ДВ бр. 63/2025, § 11, ЗДвП; бр. 28/2018, § 20, ЗАПСП; бр. 93/2019, § 27, ППЗЧРБ
    st = _state("Размери", no="", slug="pril")
    said = (
        "Приложение към чл. 1 става приложение № 1 към чл. 1 и се създава приложение № 2 "
        "към чл. 9, ал. 4:"
    )
    _do(st, _ops(said, ["„Приложение № 2 към чл. 9, ал. 4", "ОБРАЗЕЦ НА ПИСМО“"]))
    assert st.nodes["pril-1"].text == "Размери"
    assert "pril-2" in st.nodes
    (op,) = _ops("В приложението към чл. 71г, ал. 2 след думата „Приложение“ се добавя „№ 1“.")
    assert op.kind == "renumber" and op.to == [(Segment(t="annex", n=1),)]
    (op,) = _ops(
        "Приложение № 6б към чл. 63к, ал. 1, т. 1 става приложение № 6б към чл. 63к, ал. 1."
    )
    assert (op.old, op.new) == ("към чл. 63к, ал. 1, т. 1", "към чл. 63к, ал. 1")


def test_a_field_of_a_form_keeps_the_comma_and_the_space_before_it() -> None:
    # ДВ бр. 100/1997, § 56, ППЗОЗЗ, приложение № 1
    st = _state(
        "за нуждите на ........., за обект ......, ........ от: ....... към МЗХП, 199... г."
    )
    _do(st, _ops("В приложение № 1 думите „към МЗХП“ се заменят с „към МЗГ“."))
    assert st.nodes["pril-1"].text == (
        "за нуждите на ........., за обект ......, ........ от: ....... към МЗГ, 199... г."
    )


def test_the_points_after_a_new_address_are_no_part_of_the_title() -> None:
    # ДВ бр. 59/2024, § 36, ППЗАДС
    (op,) = _ops(
        "Приложение № 9в към чл. 56д, ал. 2 и чл. 58б, ал. 2 става приложение № 9в към "
        "чл. 58б, ал. 2 и в него се правят следните изменения:"
    )
    assert (op.old, op.new) == ("към чл. 56д, ал. 2 и чл. 58б, ал. 2", "към чл. 58б, ал. 2")


def test_words_left_in_capitals_by_a_step_that_changed_others() -> None:
    # ДВ бр. 25/2019, § 59, ППЗАДС: „НАЧАЛНИКА НА МИТНИЦА“ of the forms
    def said(text: str, old: str = "митница", new: str = "териториална дирекция") -> str | None:
        return capitals_standing(text, old, new, f"Думите „{old}“ се заменят с „{new}“.")

    assert said("ДО НАЧАЛНИКА НА МИТНИЦА ......") == "МИТНИЦА"
    assert said("АГЕНЦИЯ „МИТНИЦИ“, Митница София") is None
    assert said("МИНИСТЕРСТВО НА ТРУДА И ГОРИТЕ", "труда", "труда и горите") is None
    assert said("РИОСВ", "риосв", "инспекцията") == "РИОСВ"
