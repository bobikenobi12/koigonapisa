# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Curation, wave 1 (docs/SCALE.md, „What „curated“ means“): what reading a sample of eighteen
acts against ДВ found. Each rule with the ДВ wording that called for it."""

from __future__ import annotations

from typing import Any

import pytest
import yaml

from murtvi import config
from murtvi.amend.engine import ActState, Change, Step, apply_group
from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.export.build import _pdf_readings
from murtvi.model import Segment
from murtvi.parse.structure import parse_structure
from tests.test_heldback_round1 import TITLE, _live, _ok


def _run(base: list[str], *zids: list[str]) -> tuple[ActState, list[Step]]:
    """The base act and each amending law after it, as :func:`test_heldback_round1._run`."""
    title = ["ЗАКОН", "за примерните препратки"]
    st = ActState.from_parsed(parse_structure([*title, *base])[0], "base")
    head = ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки"]
    steps: list[Step] = []
    for k, zid in enumerate(zids, start=1):
        tops = split_instructions([*head, *zid, "Законът е приет от 99-ото Народно събрание."])
        located, _ = ops_for_act(tops, own=True, target_title=TITLE)
        groups: dict[str, list[Any]] = {}
        for loc in located:
            groups.setdefault(loc.top.label, []).append(loc.op)
        for i, ops in enumerate(groups.values(), start=1):
            ch = Change("amended", f"zid{k}", (Segment(t="sec", n=i),), f"§ {i}")
            steps += apply_group(st, [(o, ch) for o in ops])
    return st, steps


def test_the_text_after_the_words_goes_not_the_words() -> None:
    """ДВ бр. 29/2006, § 7, т. 6, б. „б“ on ЗКИР чл. 16, ал. 3: „текстът след думите “по чл.
    35а” се заличава“. The words went and the text after them stayed."""
    st, steps = _run(
        ["Чл. 1. Агенцията издава скици по чл. 35а, както и извършва свързаните с тях измервания."],
        ["§ 1. В чл. 1 текстът след думите „по чл. 35а“ се заличава."],
    )
    _ok(steps)
    assert _live(st)["chl-1"] == "Агенцията издава скици по чл. 35а."


def test_a_range_repeal_over_a_unit_already_repealed() -> None:
    """ДВ бр. 23/2021, § 8, т. 4 on ЗЗП: „Членове 104 – 121 се отменят.“, чл. 120 repealed by
    ДВ бр. 18/2011: the other seventeen stayed in force."""
    st, steps = _run(
        ["Чл. 1. Първи.", "Чл. 2. Втори.", "Чл. 3. Трети.", "Чл. 4. Четвърти.", "Чл. 5. Пети."],
        ["§ 1. Член 3 се отменя."],
        ["§ 1. В глава първа се правят следните изменения:", "1. Членове 2 – 4 се отменят."],
    )
    _ok(steps)
    assert sorted(k for k, v in _live(st).items() if v) == ["chl-1", "chl-5"]


def test_the_comma_after_the_words_added() -> None:
    """ДВ бр. 66/2023, § 17 and § 4, т. 1 on ЗЗДН чл. 14, ал. 1 and чл. 3, т. 8."""
    st, steps = _run(
        ["Чл. 1. В процеса страните разполагат с равни права.",
         "Чл. 2. Молба подава настойник, попечител или приемен родител."],
        ["§ 1. В чл. 1 след думата „страните“ се поставя запетая и се добавя „както и лицата, "
         "посочени в чл. 13, ал. 2, т. 1 и 2“ и се поставя запетая.",
         "§ 2. В чл. 2 думите „или приемен родител“ се заменят с „лице, на което са възложени "
         "грижи за детето, или лице, на което детето е поверено“ и пред тях се поставя запетая."],
    )  # fmt: skip
    _ok(steps)
    live = _live(st)
    assert live["chl-1"] == (
        "В процеса страните, както и лицата, посочени в чл. 13, ал. 2, т. 1 и 2, разполагат с "
        "равни права."
    )
    assert live["chl-2"] == (
        "Молба подава настойник, попечител, лице, на което са възложени грижи за детето, или "
        "лице, на което детето е поверено."
    )


def test_the_dash_and_the_words() -> None:
    """ДВ бр. 15/2013, § 83 on ЗЗП чл. 165, ал. 1: „тирето и думите „…“ се заличават“."""
    st, steps = _run(
        ["Чл. 1. (1) Комисията е юридическо лице на бюджетна издръжка – второстепенен "
         "разпоредител с бюджетни кредити, със седалище София.", "(2) Друго."],
        ["§ 1. В чл. 1, ал. 1 тирето и думите „второстепенен разпоредител с бюджетни кредити“ "
         "се заличават."],
    )  # fmt: skip
    _ok(steps)
    assert _live(st)["chl-1/al-1"] == (
        "Комисията е юридическо лице на бюджетна издръжка, със седалище София."
    )


def test_everywhere_reaches_headings() -> None:
    """ДВ бр. 64/2007, § 29, т. 2 on ЗЧСИ: the headings of чл. 38, 39 and глава втора, раздел IV
    kept „помощник-изпълнител“."""
    st, steps = _run(
        ["Глава първа", "ПОМОЩНИК-ИЗПЪЛНИТЕЛ", "Загубване на правомощията на помощник-изпълнител",
         "Чл. 1. Правомощията на помощник-изпълнителя се прекратяват."],
        ["§ 1. Навсякъде думите „помощник-изпълнител“ и „помощник-изпълнителя“ се заменят "
         "съответно с „помощник-частен съдебен изпълнител“ и „помощник-частния съдебен "
         "изпълнител“."],
    )  # fmt: skip
    _ok(steps)
    assert st.nodes["chl-1"].text == (
        "Правомощията на помощник-частния съдебен изпълнител се прекратяват."
    )
    heads = {n.slug: n.heading for n in st.ordered() if n.heading}
    assert heads["chl-1"] == "Загубване на правомощията на помощник-частен съдебен изпълнител"


def test_everywhere_whatever_the_first_letter() -> None:
    """ДВ бр. 53/2010, § 9 on ЗА чл. 19а."""
    st, steps = _run(
        ["Чл. 1. (1) Съдът допуска чуждестранният адвокат да пледира.",
         "(2) Чуждестранният адвокат упражнява действия."],
        ["§ 1. В чл. 1 навсякъде след думите „чуждестранният адвокат“ се поставя запетая и се "
         "добавя „оказващ съдействие“."],
    )  # fmt: skip
    _ok(steps)
    assert (
        _live(st)["chl-1/al-2"] == "Чуждестранният адвокат, оказващ съдействие упражнява действия."
    )


def test_words_added_once_where_the_words_stand_twice() -> None:
    """ДВ бр. 82/2023, § 22, т. 6 on ЗДОИ чл. 41ж: „Досегашната ал. 5 става ал. 6 и в т. 1 след
    думите „държавен орган“ се добавя „…““."""
    st, steps = _run(
        ["Чл. 1. (1) Първа.", "(2) Таксите се определят:",
         "1. събирани от държавен орган – с тарифа;", "2. от общината – с решение."],
        ["§ 1. В чл. 1 се правят следните изменения и допълнения:",
         "1. Създава се нова ал. 2:", "„(2) Нова.“",
         "2. Досегашната ал. 2 става ал. 3 и в т. 1 след думите „държавен орган“ се добавя „и "
         "неговите териториални звена“."],
    )  # fmt: skip
    _ok(steps)
    assert _live(st)["chl-1/al-3/t-1"] == (
        "събирани от държавен орган и неговите териториални звена – с тарифа;"
    )


def test_an_article_written_anew_drops_its_repealed_paragraph() -> None:
    """ДВ бр. 49/2014, § 45 on ЗКИР чл. 52: ал. 6, repealed by бр. 36/2004, stayed under the
    article written anew with two алинеи."""
    st, steps = _run(
        ["Чл. 1. (1) Първа.", "(2) Втора.", "(3) Трета."],
        ["§ 1. В чл. 1 ал. 3 се отменя."],
        ["§ 1. Член 1 се изменя така:", "„Чл. 1. (1) Нова първа.", "(2) Нова втора.“"],
    )
    _ok(steps)
    assert "chl-1/al-3" not in {n.slug for n in st.ordered()}


def test_the_first_paragraph_without_its_number() -> None:
    """ДВ бр. 44/1996, ЗОбС чл. 7, and бр. 49/2025, ЗМСФТРОМУ чл. 17: the text before „(2)“ is
    ал. 1, and later laws amend it as ал. 1."""
    st, steps = _run(
        ["Чл. 1. Имотите не могат да се придобиват по давност.", "(2) Имотите не се отчуждават."],
        ["§ 1. В чл. 1, ал. 1 думата „Имотите“ се заменя с „Имотите и вещите“.",
         "§ 2. Създава се чл. 2:", "„Чл. 2. Органите отчитат:", "1. вида;", "2. размера.",
         "(2) Друго правило.“"],
    )  # fmt: skip
    _ok(steps)
    live = _live(st)
    assert live["chl-1/al-1"] == "Имотите и вещите не могат да се придобиват по давност."
    assert live["chl-2/al-1"] == "Органите отчитат:"
    assert live["chl-2/al-1/t-2"] == "размера."


def test_headings_put_after_an_article_take_the_articles_that_follow() -> None:
    """ДВ бр. 97/2012, § 4 on ЗА."""
    st, steps = _run(
        ["Глава първа", "ЧУЖДЕСТРАННИ АДВОКАТИ", "Чл. 1. Първи.", "Чл. 2. Втори.",
         "Глава втора", "ДРУГИ", "Чл. 3. Трети."],
        ["§ 1. След чл. 1 се създават наименования „Глава първа „а“ Адвокати от Европейския "
         "съюз“ и „Раздел I Общи положения“."],
    )  # fmt: skip
    _ok(steps)
    by = {n.slug: n for n in st.ordered()}
    assert by["glava-1a"].heading == "Адвокати от Европейския съюз"
    assert by["glava-1a/razdel-1"].heading == "Общи положения"
    assert by["chl-2"].parent == "glava-1a/razdel-1"
    assert by["chl-3"].parent == "glava-2"


def test_an_orders_commencement_is_not_the_laws() -> None:
    """ДВ бр. 57/2016, § 33, ал. 2 of the ЗИД на ЗКИР: an order „влиза в сила от деня на
    обнародването й“; the law came into force on the third day."""
    from murtvi.parse.amending import extract_in_force
    from murtvi.parse.structure import parse_structure

    act = parse_structure([
        "ЗАКОН", "за изменение на Закона за примерните препратки", "§ 1. В чл. 1 ал. 2 се отменя.",
        "Преходни и заключителни разпоредби",
        "§ 2. (1) Първа.",
        "(2) Изпълнителният директор издава заповед за одобряване на кадастралната карта за "
        "неурбанизираната територия, която влиза в сила от деня на обнародването й в „Държавен "
        "вестник“.",
    ])[0]  # fmt: skip
    assert extract_in_force(act) == []


def test_section_six_with_a_small_l() -> None:
    """ДВ бр. 55/2004, ЗА: „Раздел Vl“."""
    from murtvi.legal.paths import parse_heading, path_slug

    h = parse_heading("Раздел Vl")
    assert h is not None and path_slug((h[0],)) == "razdel-6"


def test_a_sentence_past_the_sixth() -> None:
    """ДВ бр. 33/2024, § 3, т. 1 on ЗСПЗЗ чл. 37в: „В ал. 2 изречение седмо се изменя така:“
    replaced the whole ал. 2."""
    st, steps = _run(
        ["Чл. 1. Едно. Две. Три. Четири. Пет. Шест. Седем."],
        ["§ 1. В чл. 1 изречение седмо се изменя така: „Ново седмо.“"],
    )
    _ok(steps)
    assert _live(st)["chl-1"] == "Едно. Две. Три. Четири. Пет. Шест. Ново седмо."


def test_articles_of_another_law_named_first() -> None:
    """ДВ бр. 117/1997, ЗМДТ, ПЗР § 8: „Членове 10 и 11 от Закона за държавната собственост
    (обн., …) се отменят.“: no step was made."""
    from murtvi.legal.paths import path_slug

    tops = split_instructions([
        "ЗАКОН", "за местните данъци и такси", "Чл. 1. Текст.",
        "ПРЕХОДНИ И ЗАКЛЮЧИТЕЛНИ РАЗПОРЕДБИ",
        "§ 8. Членове 10 и 11 от Закона за държавната собственост (обн., ДВ, бр. 44 от 1996 г.; "
        "изм., бр. 104 от 1996 г., бр. 55 и 61 от 1997 г.) се отменят.",
        "Законът е приет от 38-ото Народно събрание.",
    ])  # fmt: skip
    located, _ = ops_for_act(tops, own=False, target_title="Закон за държавната собственост")
    assert [(x.op.kind, [path_slug(t) for t in x.op.targets]) for x in located] == [
        ("repeal", ["chl-10", "chl-11"])
    ]


def test_a_section_voided_by_its_heading() -> None:
    """КС Решение № 6/2013, ДВ бр. 65/2013, on ЗДС: чл. 41а – 41д stayed in force."""
    from murtvi.legal.paths import path_slug
    from murtvi.parse.ks import ks_ops

    ops = ks_ops(
        ["РЕШИ:",
         "Обявява за противоконституционни чл. 38, ал. 3, чл. 39, ал. 1, изречение второ и раздел "
         "ІІ „Обезщетение за ползване на имот – частна собственост“ в глава трета от Закона за "
         "държавната собственост и чл. 30 от Закона за общинската собственост."],
        ["Закона за държавната собственост"],
    )  # fmt: skip
    got = {path_slug(t) for o in ops if o.note == "ks-voided" for t in o.targets}
    assert got == {"chl-38/al-3", "glava-3/razdel-2"}


def test_a_title_on_two_lines() -> None:
    """ДВ бр. 34/2000, ЗКИР, глава единадесета."""
    act = parse_structure([
        "ЗАКОН", "за примерните препратки", "Глава първа", "ОСПОРВАНЕ НА ВПИСВАНЕ.",
        "ПОПРАВКА НА ВПИСВАНЕ", "Чл. 1. Текст.",
    ])[0]  # fmt: skip
    assert act.units[0].heading == "ОСПОРВАНЕ НА ВПИСВАНЕ. ПОПРАВКА НА ВПИСВАНЕ"


def test_one_lev_is_denominated() -> None:
    """ДВ бр. 98/1997, ЗСПЗЗ чл. 35, ал. 9: „се равнява на 1 лев“, which ДВ бр. 70/2024, § 49
    quotes as „0,001 лев“."""
    from murtvi.parse.dvpdf import denominate_leva

    assert denominate_leva("равнява на 1 лев.", small=True) == "равнява на 0,001 лев."


def test_a_dash_or_a_comma_put_with_the_words() -> None:
    """ДВ бр. 24/2018, § 47, т. 1 on ЗЧРБ чл. 24, ал. 1, т. 17, and бр. 83/2019, § 66, т. 2 on
    ЗОЗ чл. 18, ал. 5."""
    st, steps = _run(
        ["Чл. 1. (1) Право имат:", "1. жертва на трафика на хора;",
         "(2) Агенцията, при която са книгата уведомява."],
        ["§ 1. В чл. 1, ал. 1, т. 1 накрая се поставя тире и се добавя „по реда на чл. 24н“.",
         "§ 2. В чл. 1, ал. 2 думите „Агенцията, при която са книгата“ се заменят с "
         "„Регистърът, при който са книгата“ и се поставя запетая."],
    )  # fmt: skip
    _ok(steps)
    assert _live(st)["chl-1/al-1/t-1"] == "жертва на трафика на хора – по реда на чл. 24н;"
    assert _live(st)["chl-1/al-2"] == "Регистърът, при който са книгата, уведомява."


def test_two_sentences_written_anew() -> None:
    """ДВ бр. 52/2025, § 29, т. 7 on ЗЧРБ чл. 33п, ал. 15."""
    st, steps = _run(
        ["Чл. 1. Първо. Второ. Трето."],
        ["§ 1. В чл. 1 изречения първо и второ се изменят така: „Ново едно. Ново две.“"],
    )
    _ok(steps)
    assert _live(st)["chl-1"] == "Ново едно. Ново две. Трето."


def test_a_second_sentence_created() -> None:
    """ДВ бр. 122/1997, § 3 on ЗМСМА чл. 46, ал. 1, т. 8."""
    st, steps = _run(
        ["Чл. 1. Кметът:", "1. осигурява реда;", "2. друго."],
        ["§ 1. В чл. 1, т. 1 се създава второ изречение: „има правомощията по чл. 68;“."],
    )
    _ok(steps)
    assert _live(st)["chl-1/t-1"] == "осигурява реда; има правомощията по чл. 68;"


def test_the_articles_heading_on_the_instructions_line() -> None:
    """ДВ бр. 18/2003, § 39 on ЗННД чл. 80."""
    st, steps = _run(
        ["Старо заглавие", "Чл. 1. Старо."],
        ["§ 1. Член 1 се изменя така: „Обжалване и влизане в сила на решението",
         "Чл. 1. (1) Ново.", "(2) Второ.“"],
    )  # fmt: skip
    _ok(steps)
    assert st.nodes["chl-1"].heading == "Обжалване и влизане в сила на решението"
    assert _live(st)["chl-1/al-2"] == "Второ."


def test_a_new_title_on_two_lines() -> None:
    """ДВ бр. 42/1999, § 18 on ЗОЗ."""
    st, steps = _run(
        ["Глава първа", "СТАРО", "Чл. 1. Текст."],
        ["§ 1. Заглавието на глава първа се изменя така:", "„ИЗПЪЛНЕНИЕ ВЪРХУ ЦЕННА КНИГА,",
         "ВЗЕМАНЕ И ДЯЛ“."],
    )  # fmt: skip
    _ok(steps)
    assert st.nodes["glava-1"].heading == "ИЗПЪЛНЕНИЕ ВЪРХУ ЦЕННА КНИГА, ВЗЕМАНЕ И ДЯЛ"


def test_the_year_with_a_space_before_its_full_stop() -> None:
    """ДВ бр. 41/2011, § 5 on ЗННД: „Законът влиза в сила от 1 юли 2011 г .“"""
    from murtvi.parse.amending import extract_in_force

    act = parse_structure([
        "ЗАКОН", "за изменение на Закона за примерните препратки", "§ 1. В чл. 1 ал. 2 се отменя.",
        "Заключителна разпоредба", "§ 5. Законът влиза в сила от 1 юли 2011 г .",
    ])[0]  # fmt: skip
    assert [o.in_force for o in extract_in_force(act)] == ["2011-07-01"]


_LSG = "Закон за местното самоуправление и местната администрация"


def _of_ours(lines: list[str]) -> list[tuple[str, list[str]]]:
    from murtvi.legal.paths import path_slug

    tops = split_instructions([
        "ЗАКОН", "за общинските бюджети", "Чл. 1. Текст.",
        "ПРЕХОДНИ И ЗАКЛЮЧИТЕЛНИ РАЗПОРЕДБИ", *lines,
        "Законът е приет от 38-ото Народно събрание.",
    ])  # fmt: skip
    located, _ = ops_for_act(tops, own=False, target_title=_LSG)
    return [(x.op.kind, [path_slug(t) for t in x.op.targets]) for x in located]


def test_this_law_repeals_units_of_another() -> None:
    """ДВ бр. 33/1998, § 4, and бр. 130/1998, § 9, on ЗМСМА: whole articles and глава девета
    „Област“ stayed in force, and no step was reported missed."""
    genitive = "Закона за местното самоуправление и местната администрация"
    assert _of_ours([
        "§ 4. Този закон отменя:",
        f"1. Член 51, ал. 2, чл. 52, ал. 2 и 3, чл. 53 и 58 от {genitive} (обн., ДВ, бр. 77 от "
        "1991 г.; изм. и доп., бр. 24, 49 и 65 от 1995 г.).",
        "2. Член 5, ал. 3 от Закона за пътищата (обн., ДВ, бр. 93 от 1969 г.).",
        "§ 9. Този закон отменя глава девета „Област“ от " + genitive + " (обн., ДВ, бр. 77 от "
        "1991 г.).",
    ]) == [
        ("repeal", ["chl-51/al-2", "chl-52/al-2", "chl-52/al-3", "chl-53", "chl-58"]),
        ("repeal", ["glava-9"]),
    ]  # fmt: skip


def test_another_law_named_without_its_note() -> None:
    """ДВ бр. 33/1998, § 5."""
    assert _of_ours([
        "§ 5. В чл. 22, ал. 2 от Закона за местното самоуправление и местната администрация "
        "числото „50 000“ се заменя с „500 000“.",
    ]) == [("replace-words", ["chl-22/al-2"])]  # fmt: skip


def test_an_article_written_anew_with_paragraphs_that_wait() -> None:
    """ДВ бр. 105/2016, §§ 39 and 54 on ЗОЗ чл. 37: ал. 3 and 4 of the new text later."""
    from murtvi.export.build import split_by_clauses
    from murtvi.parse.amending import extract_in_force

    lines = [
        "ЗАКОН", "за изменение на Закона за примерните препратки",
        "§ 1. Член 1 се изменя така:", "„Чл. 1. (1) Ново едно.", "(2) Ново две:", "1. точка;",
        "(3) Ново три.“",
        "Заключителна разпоредба",
        "§ 2. Законът влиза в сила от 1 януари 2017 г., с изключение на § 1 относно чл. 1, ал. 2 "
        "и 3, които влизат в сила от 1 септември 2018 г.",
    ]  # fmt: skip
    clauses = extract_in_force(parse_structure(lines)[0])
    located, _ = ops_for_act(split_instructions(lines), own=True, target_title=TITLE)
    located = [x for x in located if x.op.kind != "set-in-force"]
    ops = split_by_clauses(located, clauses, "2016-12-30")
    assert [(x.in_force or ("",))[0] for x in ops] == ["2017-01-01", "2018-09-01", "2018-09-01"]
    st, _ = _run(["Чл. 1. (1) Старо едно.", "(2) Старо две."], [])
    change = Change("amended", "zid1", (Segment(t="sec", n=1),), "§ 1")
    assert st.apply(ops[0].op, change).ok
    assert _live(st) == {
        "chl-1": "", "chl-1/al-1": "Ново едно.", "chl-1/al-2": "Старо две.",
    }  # fmt: skip
    for x in ops[1:]:
        assert st.apply(x.op, change).ok
    assert _live(st) == {
        "chl-1": "", "chl-1/al-1": "Ново едно.", "chl-1/al-2": "Ново две:",
        "chl-1/al-2/t-1": "точка;", "chl-1/al-3": "Ново три.",
    }  # fmt: skip


def test_a_range_whose_ends_come_later() -> None:
    """ДВ бр. 82/2023, §§ 21 and 32 on ЗУЕС: чл. 47б – 47г of „чл. 47а – 47е“ were lost."""
    from murtvi.export.build import split_by_clauses
    from murtvi.parse.amending import extract_in_force

    lines = [
        "ЗАКОН", "за изменение на Закона за примерните препратки",
        "§ 1. Създават се чл. 2а – 2г:", "„Чл. 2а. Едно.", "Чл. 2б. Две.", "Чл. 2в. Три.",
        "Чл. 2г. Четири.“",
        "Заключителна разпоредба",
        "§ 2. Законът влиза в сила от 1 януари 2023 г., с изключение на § 1 относно чл. 2а и "
        "чл. 2г, които влизат в сила от 31 декември 2024 г.",
    ]  # fmt: skip
    clauses = extract_in_force(parse_structure(lines)[0])
    located, _ = ops_for_act(split_instructions(lines), own=True, target_title=TITLE)
    located = [x for x in located if x.op.kind != "set-in-force"]
    st, _ = _run(["Чл. 1. А.", "Чл. 2. Б.", "Чл. 3. В."], [])
    change = Change("amended", "zid1", (Segment(t="sec", n=1),), "§ 1")
    ops = split_by_clauses(located, clauses, "2022-12-30")
    first = [x for x in ops if x.in_force and x.in_force[0] == "2023-01-01"]
    assert all(st.apply(x.op, change).ok for x in first)
    assert [k for k in _live(st) if k.startswith("chl-2")] == ["chl-2", "chl-2b", "chl-2v"]
    assert all(st.apply(x.op, change).ok for x in ops if x not in first)
    assert "chl-2a" in _live(st) and "chl-2g" in _live(st)


def test_a_dash_ordered_away_where_the_text_has_a_comma() -> None:
    """ДВ бр. 15/2013, § 88 on ЗАвП чл. 2, ал. 3: the act has „, второстепенен …“, no dash."""
    st, steps = _run(
        ["Чл. 1. Агенцията е юридическо лице към министерството, второстепенен разпоредител "
         "с бюджетни средства, със седалище София."],
        ["§ 1. В чл. 1 тирето и думите „второстепенен разпоредител с бюджетни средства“ се "
         "заличават."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert "второстепенен" not in _live(st)["chl-1"]


def test_words_added_and_the_rest_deleted() -> None:
    """ДВ бр. 74/2016, § 27, т. 30 on ЗТРРЮЛНЦ чл. 36, ал. 1: the old end stayed."""
    st, steps = _run(
        ["Чл. 1. (1) То е пречка друг търговец да бъде вписан под същата фирма. Действието спира.",
         "(2) Фирмата е неотчуждима."],
        ["§ 1. В чл. 1, ал. 1, изречение първо след думата „търговец“ се добавя „или юридическо "
         "лице да бъдат вписани“ и текстът докрая се заличава.",
         "§ 2. В чл. 1, ал. 2 след думата „Фирмата“ се добавя „и наименование са неотчуждими“ и "
         "текстът докрая се заличава."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/al-1"] == (
        "То е пречка друг търговец или юридическо лице да бъдат вписани. Действието спира."
    )
    assert _live(st)["chl-1/al-2"] == "Фирмата и наименование са неотчуждими."


def test_quotes_closed_and_opened_between_two_new_points() -> None:
    """ДВ бр. 57/2015, § 27, т. 2 on ЗЗП ДР § 13: т. 45 stood in the words of т. 44."""
    st, steps = _run(
        ["Чл. 1. По този закон:", "1. едно;", "2. две."],
        ["§ 1. В чл. 1 се създават т. 3 и 4:", "„3. „Пребиваване“ е понятието (Рим I).“",
         "„4. „Процедура“ е процедура.“"],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/t-3"] == "„Пребиваване“ е понятието (Рим I)."
    assert _live(st)["chl-1/t-4"] == "„Процедура“ е процедура."


def test_longer_words_deleted_first() -> None:
    """ДВ бр. 18/2003, § 47 on ЗННД чл. 14, ал. 3 and чл. 16: „или“ and „и на“ stayed."""
    st, _ = _run(
        ["Чл. 1. За вписване на помощник-нотариус или стажант-нотариус е достатъчно заявление.",
         "Чл. 2. Правата на помощник-нотариуса и на стажант-нотариуса; спират."],
        ["§ 1. Навсякъде в закона думите „стажант-нотариус“, „или стажант-нотариус“, "
         "„стажант-нотариуса“ и „и на стажант-нотариуса“ се заличават."],
    )  # fmt: skip
    assert _live(st)["chl-1"] == "За вписване на помощник-нотариус е достатъчно заявление."
    assert _live(st)["chl-2"] == "Правата на помощник-нотариуса; спират."


def test_words_replaced_and_a_later_sentence_repealed() -> None:
    """ДВ бр. 18/2003, § 8, т. 2 on ЗННД чл. 14, ал. 4: изречение трето stayed."""
    st, steps = _run(
        ["Чл. 1. Срокът е едномесечен. Той тече от вписването. Преписи се изпращат."],
        ["§ 1. В чл. 1, изречение първо думата „едномесечен“ се заменя с „двумесечен“ и "
         "изречение трето се отменя."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1"] == "Срокът е двумесечен. Той тече от вписването."


def test_text_added_with_its_own_mark_and_the_rest_deleted() -> None:
    """ДВ бр. 123/1997, § 4, т. 1 on ЗННД чл. 14, ал. 2, т. 4."""
    st, steps = _run(
        ["Чл. 1. Прилагат се:", "1. договор за наем, а при други – съгласие;", "2. диплома."],
        ["§ 1. В чл. 1, т. 1 след думите „договор за наем“ се добавя текстът „декларация за "
         "произход;“ и текстът докрая се заличава."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/t-1"] == "договор за наем декларация за произход;"


def test_closing_sentences_go_after_the_new_last_letter() -> None:
    """ДВ бр. 82/2023, § 26 on ЗДОИ ДР § 1, т. 4: „г“ stood after the closing sentences."""
    st, steps = _run(
        ["Чл. 1. По този закон:", "1. организация е лице:", "а) едно;", "б) две на друго лице. "
         "Организация е и болницата."],
        ["§ 1. В чл. 1, т. 1:", "1. В буква „б“ след думите „друго лице“ се добавя „или“.",
         "2. Създава се буква „в“:", "„в) над 50 на сто от капитала.“"],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/t-1/b-b"] == "две на друго лице или"
    assert _live(st)["chl-1/t-1/b-v"] == "над 50 на сто от капитала. Организация е и болницата."


def test_the_paragraph_named_in_full_at_the_head_of_the_text() -> None:
    """ДВ бр. 38/2018, § 36, т. 4 on ЗЕ чл. 100: „ал. 3“ where the text has „Алинея 3“."""
    st, steps = _run(
        ["Чл. 1. (1) Едно.", "(2) Алинея 1 не се прилага за сделки."],
        ["§ 1. В чл. 1:", "1. Досегашната ал. 2 става ал. 3 и в нея думите „ал. 1“ се заменят "
         "с „ал. 2“.", "2. Създава се нова ал. 2:", "„(2) Две.“"],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/al-3"] == "Алинея 2 не се прилага за сделки."


def _read_cuts() -> list[str]:
    p = config.data_dir() / "dvpdf" / "readings.yaml"
    return sorted(yaml.safe_load(p.read_text(encoding="utf-8")))


@pytest.mark.parametrize("cut", _read_cuts())
def test_every_reading_of_a_cut_is_in_it_once(cut: str) -> None:
    """A place read twice in ``data/dvpdf/readings.yaml`` stopped five acts in a batch, hours
    after it was written (ДВ бр. 104/1996, the heading of ЗННД чл. 46)."""
    text = (config.data_dir() / "dvpdf" / cut).read_text(encoding="utf-8")
    assert _pdf_readings(f"dvpdf/{cut}", text) != text
