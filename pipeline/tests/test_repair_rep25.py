# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs of words joined, broken or left behind in today's text (wave 13)."""

from __future__ import annotations

from murtvi.amend.engine import ActState, Change, apply_group
from murtvi.amend.instructions import Instruction, Located
from murtvi.export.build import defer_to_pending
from murtvi.model import DvIssue, Segment
from murtvi.parse.amending import _Ctx, classify_text
from murtvi.parse.normalize import join_broken_words, normalize_inline
from murtvi.parse.structure import parse_structure
from murtvi.timeline import Group, Source, run


def _state(*lines: str) -> ActState:
    return ActState.from_parsed(parse_structure(["ЗАКОН", "за проба", *lines])[0], "base")


def _do(st: ActState, source: str, text: str, payload: list[str] | None = None) -> None:
    ops, _ = classify_text(normalize_inline(text), _Ctx(), unit="§ 1", payload=payload or [])
    change = Change("amended", source, (Segment(t="sec", n=1),), "§ 1")
    for step in apply_group(st, [(o, change) for o in ops]):
        assert step.ok, (text, step.reason)


def test_words_for_a_quoted_name_stand_apart_from_the_next_word() -> None:
    # ППЗНЗ чл. 8, ал. 1 (ДВ бр. 98/2010, „Бюро по труда“и:), бр. 26/2024, § 4
    st = _state("Чл. 8. (1) Съветът е към дирекция „Бюро по труда“и:", "1. извършва контрол.")
    _do(st, "a", "В чл. 8, ал. 1 думите „дирекция „Бюро по труда“ се заменят с "
        "„поделение на Агенцията по заетостта“.")  # fmt: skip
    assert st.nodes["chl-8/al-1"].text == "Съветът е към поделение на Агенцията по заетостта и:"


def test_a_word_broken_in_a_narrow_column_is_one_word() -> None:
    # ДВ бр. 26/2020, § 20, ЗАРПОДМ, приложение № 2; the other registers have the words whole
    lines = ["№ на по-", "ръч-", "ката", "коли-", "чества (бр.)", "дву- и тристранни", "вклю-",
             "чително", "поръчката за количества"]  # fmt: skip
    assert join_broken_words(lines) == [
        "№ на поръчката", "количества (бр.)", "дву- и тристранни", "вклю-", "чително",
        "поръчката за количества",
    ]  # fmt: skip


def test_a_unit_repealed_while_it_waited_waits_no_longer() -> None:
    # ЗЧРБ чл. 10, ал. 3: ДВ бр. 9/2011, § 8 for the day of the Schengen decision (10.07.2018),
    # repealed by бр. 97/2016, § 15
    base = parse_structure(["ЗАКОН", "за проба", "Чл. 10. (1) Едно.", "(2) Две."])[0]
    groups = []
    for k, (line, payload, dv, day) in enumerate(
        (("В чл. 10 се създава ал. 3:", ["„(3) Три.“"],
          DvIssue(year=2011, number=9, date="2011-01-28"), "2018-07-10"),
         ("В чл. 10, ал. 3 се отменя.", [],
          DvIssue(year=2016, number=97, date="2016-12-06"), "2016-12-10"))
    ):  # fmt: skip
        ops = classify_text(line, _Ctx(), unit="§ 1", payload=payload)[0]
        src = Source(f"law-{k}", "", "", dv, "", "", k)
        where = Instruction((), line, 0)
        groups.append(Group(src, (), "§ 1", [Located(o, where, where) for o in ops], day, "", k))
    first = Source("base", "", "", DvIssue(year=1998, number=153, date="1998-12-23"), "", "", 0)
    hist = run(ActState.from_parsed(base, "base"), first, "1998-12-27", defer_to_pending(groups))
    got = [(v.start, v.stop, v.status, v.source.id) for v in hist.versions["chl-10/al-3"]]
    assert got == [
        ("2011-01-28", "2016-12-10", "pending", "law-0"),
        ("2016-12-10", None, "repealed", "law-1"),
    ]


def _edited(unit: str, *instructions: str) -> str:
    st = _state("Чл. 1. (1) " + unit, "(2) Друго.")
    for x in instructions:
        _do(st, "a", "В чл. 1, ал. 1 " + x)
    return st.nodes["chl-1/al-1"].text


def test_a_word_is_not_said_twice_where_two_texts_meet() -> None:
    # КСО чл. 140, ал. 4 (ДВ бр. 27/2026, § 45); ЗЕ чл. 219, ал. 1 (бр. 49/2007, § 5)
    assert _edited("Редът се определя от Агенцията.", "след думата „определя“ се добавя "
                   "„с инструкция, издадена от“.") == (
        "Редът се определя с инструкция, издадена от Агенцията.")  # fmt: skip
    assert _edited("Наказва се с глоба от 500 до 5000 лв.", "думите „500 до 5000“ се заменят "
                   "с „от 1000 до 8000“.") == "Наказва се с глоба от 1000 до 8000 лв."  # fmt: skip
    # ППЗДДС чл. 23, ал. 5 (бр. 24/2017, § 5); „страна на“ is no „на на“
    assert _edited("За целите на изречение първо на чл. 9 извън територията на страната.", "думите "
                   "„изречение първо на чл. 9“ се заменят с „на чл. 9, т. 1“.") == (
        "За целите на чл. 9, т. 1 извън територията на страната.")  # fmt: skip
    # a letter of a number is no word
    assert _edited("Лицето по чл. 57д е длъжно да плати.", "думите „чл. 57д“ се заменят с "
                   "„чл. 57е“.") == "Лицето по чл. 57е е длъжно да плати."  # fmt: skip


def test_the_full_stop_of_the_instruction_stays_in_it() -> None:
    # ЗБН чл. 85, ал. 9 (бр. 33/2019, § 13); КСО чл. 9, ал. 2, т. 2 (бр. 1/2014, § 1)
    assert _edited("По реда на ал. 1 – 7, той има право.", "думите „ал. 1 – 7“ се заменят с "
                   "„ал. 1 – 6.“") == "По реда на ал. 1 – 6, той има право."  # fmt: skip
    assert _edited("Глоба до 500 лв., ако не плати.", "думите „до 500 лв.“ се заменят с "
                   "„до 1000 лв.“") == "Глоба до 1000 лв., ако не плати."  # fmt: skip


def test_marks_left_behind_by_deleted_words() -> None:
    # ППЗДАНС чл. 110д (бр. 108/2013), ЗДДФЛ чл. 29 (бр. 106/2023), ЗЧОД ДР § 1 (бр. 96/2026),
    # ЗКН чл. 90, ал. 3 (бр. 17/2021)
    assert _edited("Служебни: карти, знаци, оръжия.", "думите „карти, знаци“ се заличават.") == (
        "Служебни: оръжия.")  # fmt: skip
    assert _edited("Стопанство (билки, гъби и плодове) и лов.", "думите „гъби и плодове“ се "
                   "заличават.") == "Стопанство (билки) и лов."  # fmt: skip
    assert _edited("Обектът – при охрана; имуществото – при друго.", "думите „имуществото – при "
                   "друго“ се заличават.") == "Обектът – при охрана."  # fmt: skip
    assert _edited("Срокът е 20 години. Когато е за услуги, изменението се вписва.", "думите "
                   "„Когато е за услуги“ се заличават.") == (
        "Срокът е 20 години. Изменението се вписва.")  # fmt: skip


def test_the_quotation_marks_of_a_name_replaced_in_part() -> None:
    # ЗПБ чл. 22б, ал. 4, т. 2 (бр. 56/2015, § 3); ЗПФИ ДР § 4, ал. 3 (бр. 71/2026, § 64)
    assert _edited("Съоръжения „категория Б“ – всички останали.", "думите „категория Б“ – всички“ "
                   "се заменят с „категория „Б“ са всички“.") == (
        "Съоръжения категория „Б“ са всички останали.")  # fmt: skip
    assert _edited("Той, наричан „Регламент (ЕС) 2017/565“, се прилага.", "думите „наричан "
                   "„Регламент“ се заменят с „наричан „Делегиран регламент“.") == (
        "Той, наричан „Делегиран регламент (ЕС) 2017/565“, се прилага.")  # fmt: skip


def test_a_space_follows_the_comma_new_words_begin_with_and_the_leva_stand_once() -> None:
    # КСО чл. 262, ал. 1, т. 6 (бр. 112/2003, § 3); ЗРА чл. 62, ал. 2 (бр. 94/2005, § 79)
    assert _edited("Лицата с дейност или като земеделски производители.", "думите „или като "
                   "земеделски“ се заменят с „,като земеделски“.") == (
        "Лицата с дейност, като земеделски производители.")  # fmt: skip
    assert _edited("Санкция от 200 до 800 лв.", "думите „от 200 до 800“ се заменят с „от 400 до "
                   "1000 лв“.") == "Санкция от 400 до 1000 лв."  # fmt: skip


def test_nothing_is_left_of_a_quotation_or_of_a_list_struck() -> None:
    # ЗЖТ чл. 56 (бр. 92/2006, § 35); ЗЗО чл. 37, ал. 4 (бр. 54/2014, § 7)
    assert _edited("Във верига „от врата до врата“ се ползват два вида.", "думите „от врата до "
                   "врата“ се заличават.") == "Във верига се ползват два вида."  # fmt: skip
    assert _edited("Членове на семейството; пострадали при отбраната, ветерани.", "думите "
                   "„пострадали при отбраната“ се заличават.") == (
        "Членове на семейството; ветерани.")  # fmt: skip


def test_the_first_word_of_a_list_put_before_the_same_word() -> None:
    # КСО чл. 216а, ал. 1 (бр. 25/2026, § 42, т. 6)
    st = _state("Чл. 1. (1) Фондовете за пенсии по схеми са длъжни.", "(2) Друго.")
    _do(st, "a", "В чл. 1, ал. 1 в началото се добавя „Фондовете за пенсии“ и се поставя запетая.")
    assert st.nodes["chl-1/al-1"].text == (
        "Фондовете за пенсии, фондовете за пенсии по схеми са длъжни."
    )


def test_the_lead_text_that_begins_with_its_term_in_quotation_marks() -> None:
    # ЗПУ ДР § 1, т. 18 (бр. 53/2019, § 64, т. 5): one opening mark is printed for two
    st = _state("Чл. 1. „Услуга“ е работа:", "1. първо;", "2. второ.")
    _do(st, "a", "В чл. 1 текстът преди т. 1 се изменя така: „Услуга“ е пощенска работа:“.")
    assert st.nodes["chl-1"].text == "„Услуга“ е пощенска работа:"


def test_the_last_words_of_the_new_text_are_not_said_twice() -> None:
    # ЗВ чл. 135, ал. 1, т. 8 (бр. 65/2006)
    assert _edited("Наредба за рибовъдство и за развъждане на черупкови организми.", "думите "
                   "„рибовъдство и за развъждане на“ се заменят с „обитаване от риби и черупкови "
                   "организми“.") == (
        "Наредба за обитаване от риби и черупкови организми.")  # fmt: skip


def test_a_full_stop_put_after_a_word_takes_no_other_full_stop() -> None:
    # ППЗДС чл. 61, ал. 1 (бр. 61/2011, § 23): the new words are only a full stop
    assert _edited("До 500 000 лв., с имот, след 1 юни 1973 г. и по-късно, имота, освен ако друго.",
                   "след думата „имота“ се поставя точка и текстът до края се заличава.") == (
        "До 500 000 лв., с имот, след 1 юни 1973 г. и по-късно, имота.")  # fmt: skip


def test_a_heading_keeps_its_own_marks() -> None:
    from murtvi.export.build import heading_marks

    # ППЗРАСРБ, глава втора (бр. 19/2011); КЗ, дял втори; КСО чл. 169а (бр. 67/2003); ЗВСН прил. 2
    for was, now in (
        ("Придобиване на научна степен „доктор", "Придобиване на научна степен „доктор“"),
        ("ОТГОВОРНОСТ“ НА АВТОМОБИЛИСТИТЕ", "„ОТГОВОРНОСТ“ НА АВТОМОБИЛИСТИТЕ"),
        ("„Пенсионен договор", "Пенсионен договор"),
        (". Термини за захарта", "Термини за захарта"),
        ("„Едно“ и „друго“", "„Едно“ и „друго“"),
        # one mark closes both names, as ДВ prints them (ЗЗБ, глава девета)
        ("Фонд „Център „Закрила“", "Фонд „Център „Закрила“"),
    ):
        assert heading_marks(was) == now
    assert heading_marks(None) is None
    assert heading_marks(".") is None


def test_a_heading_has_no_comma_left_at_its_end() -> None:
    # ТЗ чл. 712 (бр. 38/2006, § 135, т. 1)
    st = _state("Действие на решението, вписване и обнародване", "Чл. 1. Решението действа.")
    _do(st, "a", "В чл. 1 в заглавието думите „вписване и обнародване“ се заличават.")
    assert st.nodes["chl-1"].heading == "Действие на решението"
