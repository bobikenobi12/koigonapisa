# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Faults the sample readers of 31.12.2026 found in today's text and in the dates, each in ДВ's
own words."""

from __future__ import annotations

from dataclasses import replace

from murtvi.export import build
from murtvi.export.build import Consolidated, consolidate_sources
from murtvi.legal.paths import parse_heading, parse_slug
from murtvi.parse.amending import AmendOp
from murtvi.parse.structure import parse_structure
from tests.test_curation_wave1 import _run
from tests.test_failed_steps import ZID, src
from tests.test_heldback_round1 import _live

ZAKON = ["ЗАКОН", "за примерните препратки"]
AMENDS = ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки"]


def _text(base: list[str], order: list[str], slug: str = "chl-1") -> str | None:
    st, steps = _run(base, order)
    assert all(s.ok for s in steps), [s.reason for s in steps]
    return _live(st)[slug]


def _act(
    base: list[str], *amendments: tuple[int, str, list[str]], day: str = "2005-01-04"
) -> Consolidated:
    return consolidate_sources(
        slug="zpp",
        short="ЗПП",
        title="Закон за примерните препратки",
        kind="zakon",
        base=(src("zpp", 12, day), [*ZAKON, *base]),
        amendments=[(src(f"zid-{n}", n, d, ZID), [*AMENDS, *lines]) for n, d, lines in amendments],
    )


# ------------------------------------------------------------------ the remaining texts


def test_the_remaining_texts_hold_the_sentence_no_point_names() -> None:
    """ДВ бр. 24/2026, § 84 on ЗТИС чл. 31, ал. 2: т. 4 names изречение второ, т. 5 „в
    останалите текстове“ reaches изречение първо."""
    st, _ = _run(
        ["Чл. 1. С молба се иска вписване. Молбата се подава в срок.", "Чл. 2. Няма молба."],
        ["§ 1. В закона се правят следните изменения:",
         "1. В чл. 1, изречение второ думата „Молбата“ се заменя с „Искането“.",
         "2. В останалите текстове на закона думите „молба“ и „Молбата“ се заменят съответно с "
         "„искане“ и „Искането“."],
    )  # fmt: skip
    live = _live(st)
    assert live["chl-1"] == "С искане се иска вписване. Искането се подава в срок."
    assert live["chl-2"] == "Няма искане."


# ------------------------------------------------------------------ marks changed with words


def test_a_conjunction_added_after_the_comma_that_replaces_the_full_stop() -> None:
    """ДВ бр. 41/2001 on ЗБГ чл. 12, т. 5; чл. 13; чл. 15, т. 2."""
    assert _text(
        ["Чл. 1. Лице, което:", "1. знае езика.", "2. друго."],
        ["§ 1. В чл. 1, т. 1 накрая точката се заменя със запетая и след нея се добавя "
         "съюзът „и“."],
        "chl-1/t-1",
    ) == "знае езика, и"  # fmt: skip
    assert _text(
        ["Чл. 1. Условията по т. 2, 4 и 5 се прилагат."],
        ["§ 1. В чл. 1 съюзът „и“ след цифрата „4“ се заменя със запетая, а след цифрата „5“ "
         "се добавя „и 6“."],
    ) == "Условията по т. 2, 4, 5 и 6 се прилагат."  # fmt: skip
    assert _text(
        ["Чл. 1. Лице, което:", "1. е осиновено от български гражданин.", "2. друго."],
        ["§ 1. В чл. 1, т. 1 след думата „гражданин“ се добавя „при условията на пълно "
         "осиновяване“, а точката се заменя с точка и запетая."],
        "chl-1/t-1",
    ) == "е осиновено от български гражданин при условията на пълно осиновяване;"  # fmt: skip


def test_the_comma_the_conjunction_leaves_behind() -> None:
    """„думите „и 3“ се заменят с „3 и 5““: "т. 2 3 и 5" is no text ДВ quotes."""
    assert _text(
        ["Чл. 1. Лицата по чл. 5, т. 1, 2 и 3 подават искане."],
        ["§ 1. В чл. 1 думите „и 3“ се заменят с „3 и 5“."],
    ) == "Лицата по чл. 5, т. 1, 2, 3 и 5 подават искане."  # fmt: skip
    assert _text(
        ["Чл. 1. Застраховател или застрахователен посредник отговаря."],
        ["§ 1. В чл. 1 думите „или застрахователен посредник“ се заменят със „застрахователен "
         "посредник или друго лице“."],
    ) == "Застраховател, застрахователен посредник или друго лице отговаря."  # fmt: skip
    # one thing only: there is no list to go on
    assert _text(
        ["Чл. 1. Комисията приема правила и решение."],
        ["§ 1. В чл. 1 думите „и решение“ се заменят с „решение“."],
    ) == "Комисията приема правила решение."  # fmt: skip


def test_new_words_that_are_no_list_take_no_comma() -> None:
    """ДВ бр. 79/2024, § 54 (ЗНФОИСУ чл. 55), бр. 36/2009, § 12 (ЗТОТК), бр. 45/2002, § 15 (ЗВЗ)."""
    for base, order, now in (
        ("Правилата се документират и предоставят на лицата.",
         "думите „и предоставят“ се заменят с „писмено и се предоставят“",
         "Правилата се документират писмено и се предоставят на лицата."),
        ("Проследяват се от донора и реципиента.",
         "думите „и реципиента“ се заменят с „до реципиента и обратно“",
         "Проследяват се от донора до реципиента и обратно."),
        ("Спазват търговската и служебна тайна.",
         "думите „и служебна тайна“ се заменят с „тайна и изискванията за служебна тайна“",
         "Спазват търговската тайна и изискванията за служебна тайна."),
    ):  # fmt: skip
        assert _text([f"Чл. 1. {base}"], [f"§ 1. В чл. 1 {order}."]) == now


def test_a_conjunction_added_before_the_last_member_takes_the_place_of_the_comma() -> None:
    """ДВ бр. 26/2025, § 27 on ЗКПО, ДР § 1, т. 85."""
    assert _text(
        ["Чл. 1. Облагат се по глава първа, глава втора."],
        ["§ 1. В чл. 1 след думите „глава първа“ се добавя „и“."],
    ) == "Облагат се по глава първа и глава втора."  # fmt: skip


def test_the_first_number_struck_from_a_list_takes_its_comma() -> None:
    """ДВ бр. 59/2024, § 42 on ППЗАДС прил. 10."""
    assert _text(
        ["Чл. 1. Лице по чл. 76в, чл. 76у, 76ц и 76л от закона."],
        ["§ 1. В чл. 1 думите „чл. 76в“ се заличават."],
    ) == "Лице по чл. 76у, 76ц и 76л от закона."  # fmt: skip


def test_a_new_first_number_of_a_list_has_a_comma_after_it() -> None:
    """ДВ бр. 61/2025, § 45 on НПК чл. 172, ал. 2."""
    assert _text(
        ["Чл. 1. Прилага се за престъпления по чл. 219, ал. 4 и чл. 220."],
        ["§ 1. В чл. 1 след думите „за престъпления по“ се добавя „чл. 193, ал. 4“."],
    ) == "Прилага се за престъпления по чл. 193, ал. 4, чл. 219, ал. 4 и чл. 220."  # fmt: skip


def test_the_place_named_for_a_conjunction_holds_after_words_were_added() -> None:
    """ДВ бр. 85/2023, § 84 on ЗКФН чл. 1, ал. 2, т. 5."""
    text = _text(
        ["Чл. 1. Надзор над лицата, както и над други по Регламент 1, Регламент 3 и Регламент 4."],
        ["§ 1. В чл. 1 след думите „Регламент 1“ се добавя „и Регламент 2“, след думите "
         "„Регламент 3“ съюзът „и“ се заменя със запетая и накрая се добавя „и Регламент 5“."],
    )  # fmt: skip
    assert text is not None
    assert "както и над други" in text and "Регламент 3, Регламент 4" in text


def test_an_added_member_that_repeats_the_word_before_it_stands_after_a_comma() -> None:
    """ДВ бр. 103/2009, § 13 on ЗДСл чл. 87."""
    assert _text(
        ["Чл. 1. Не се командироват бременни жени."],
        ["§ 1. В чл. 1 след думата „жени“ се добавя „жени в напреднал етап на лечение“."],
    ) == "Не се командироват бременни жени, жени в напреднал етап на лечение."  # fmt: skip


def test_what_is_said_of_the_member_before_stands_without_a_comma() -> None:
    """ДВ бр. 25/2022, § 2 on ЗПФИ чл. 3, ал. 3."""
    assert _text(
        ["Чл. 1. Решава относно посредниците или субектите под надзор."],
        ["§ 1. В чл. 1 думите „или субектите под надзор“ се заменят с „по чл. 9а или субектите "
         "под надзор“."],
    ) == "Решава относно посредниците по чл. 9а или субектите под надзор."  # fmt: skip


def test_two_numbers_cited_in_a_row_are_a_list() -> None:
    """ДВ бр. 15/2018, § 13 on КСО чл. 345, ал. 2; ДВ бр. 101/2009, § 62 on ЗЗО чл. 106."""
    assert _text(
        ["Чл. 1. Мерките по чл. 344, ал. 2 се прилагат."],
        ["§ 1. В чл. 1 след думите „по чл. 344, ал. 2“ се добавя „чл. 344а, ал. 1 и чл. 346а“."],
    ) == "Мерките по чл. 344, ал. 2, чл. 344а, ал. 1 и чл. 346а се прилагат."  # fmt: skip
    assert _text(
        ["Чл. 1. Нарушенията по чл. 103, чл. 104 и глава трета се наказват."],
        ["§ 1. В чл. 1 след „чл. 104“ се добавя „105а – 105ж“."],
    ) == "Нарушенията по чл. 103, чл. 104, 105а – 105ж и глава трета се наказват."  # fmt: skip


# ------------------------------------------------------------------ words written twice


def test_a_name_that_is_whole_already_is_not_lengthened_again() -> None:
    """ДВ бр. 98/2008, § 42, т. 2 on ЗСтат чл. 6 and 9."""
    st, steps = _run(
        ["Чл. 1. Териториалните статистически бюра.", "Чл. 2. В статистически бюра."],
        ["§ 1. Навсякъде в закона думите „статистически бюра“ се заменят с „териториални "
         "статистически бюра“."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1"] == "Териториалните статистически бюра."
    assert _live(st)["chl-2"] == "В териториални статистически бюра."


def test_a_word_is_replaced_where_it_stood_and_not_in_the_words_just_added() -> None:
    """ДВ бр. 54/2014, § 3 on ЗВВ чл. 16."""
    assert _text(
        ["Чл. 1. Срокът от 15 дни се удължава веднъж."],
        ["§ 1. В чл. 1 след думите „15 дни“ се добавя „веднъж годишно“, а думата „веднъж“ се "
         "заменя с „общо два пъти“."],
    ) == "Срокът от 15 дни веднъж годишно се удължава общо два пъти."  # fmt: skip


def test_words_quoted_for_another_law_are_not_the_laws_own() -> None:
    """ЗБАБХ, § 28 of the ПЗР on the Закон за храните, and the later „навсякъде в закона“."""
    st, _ = _run(
        ["Чл. 1. Министърът на земеделието и храните ръководи.",
         "§ 1. В чл. 6, ал. 2 от Закона за храните накрая се добавя „съгласувано с Министърът на "
         "земеделието и храните“."],
        ["§ 1. Навсякъде в закона думите „Министърът на земеделието и храните“ се заменят с "
         "„Министърът на земеделието“."],
    )  # fmt: skip
    live = _live(st)
    assert live["chl-1"] == "Министърът на земеделието ръководи."
    assert any("земеделието и храните“" in (t or "") for t in live.values())


# ------------------------------------------------------------------ headings

FILL = [f"Чл. {n}. Текст." for n in range(4, 14)]


def _units(lines: list[str]) -> dict[str, tuple[str | None, str]]:
    (act,) = parse_structure([*ZAKON, *lines])
    return {u.slug: (u.heading, "\n".join(u.text_lines)) for u in act.units}


def test_the_last_row_of_a_table_is_no_heading() -> None:
    """ДВ бр. 19/2009, Закон за транслитерацията, чл. 4 – 7."""
    u = _units(["Чл. 1. Буквите се предават, както следва:", "А, а A, a", "Я, я Ya, ya",
                "Чл. 2. Името се изписва:", "България Bulgaria", "Чл. 3. Друго.",
                *FILL])  # fmt: skip
    assert u["chl-1"][1].endswith("А, а A, a\nЯ, я Ya, ya")
    assert u["chl-2"] == (None, "Името се изписва:\nБългария Bulgaria")
    assert u["chl-3"] == (None, "Друго.")


def test_the_second_line_of_a_title_is_no_heading_of_an_article() -> None:
    """ДВ бр. 20/2012, ЗРВСРБ, глава трета, раздел VI."""
    lines = ["Глава първа", "ОБЩИ", "Раздел VI", "Подготовка на резервистите.",
             "Подготовка на гражданите", "Чл. 1. Текст."]  # fmt: skip
    u = _units([*lines, *FILL])
    assert u["chl-1"][0] is None
    assert u["glava-1/razdel-6"][0] == "Подготовка на резервистите. Подготовка на гражданите"
    # where the articles have headings, the line is the article's
    headed = [x for n in range(4, 14) for x in (f"Предмет {n}", f"Чл. {n}. Текст.")]
    assert _units([*lines, *headed])["chl-1"][0] == "Подготовка на гражданите"


def test_section_headings_set_with_a_small_l_or_a_space() -> None:
    """„Раздел l“ (ДВ бр. 70/2004, ЗЗдр), „Раз дел III“ (ДВ бр. 102/2008)."""
    for line, n in (("Раздел l", 1), ("Раз дел III", 3)):
        h = parse_heading(line)
        assert h is not None and (h[0].t, h[0].n) == ("section", n)


# ------------------------------------------------------------------ days


def test_a_term_after_the_laws_own_day_is_counted_from_that_day() -> None:
    """ДВ бр. 32/2026, ЗОТ, § 10: чл. 51 twelve months after the law's own day."""
    c = _act(["Чл. 1. Едно.", "Чл. 2. Две.", "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА",
              "§ 1. Законът влиза в сила от 1 март 2005 г., с изключение на чл. 2, който влиза в "
              "сила 12 месеца след влизането в сила на този закон."])  # fmt: skip
    live = [v for v in c.history.versions["chl-2"] if v.status == "live"]
    assert c.history.base_in_force == "2005-03-01"
    assert live[0].start == "2006-03-01"


def test_a_part_of_the_act_in_force_before_the_rest() -> None:
    """ДВ бр. 31/2025, § 9: § 7 from the day of the promulgation."""
    c = _act(["Чл. 1. Едно.", "Чл. 2. Две.", "ЗАКЛЮЧИТЕЛНИ РАЗПОРЕДБИ",
              "§ 1. Законът влиза в сила от 1 март 2005 г., с изключение на чл. 2, който влиза в "
              "сила от деня на обнародването му в „Държавен вестник“."])  # fmt: skip
    assert [v.start for v in c.history.versions["chl-2"] if v.status == "live"] == ["2005-01-04"]
    assert [v.start for v in c.history.versions["chl-1"] if v.status == "live"] == ["2005-03-01"]


def test_a_section_of_a_chapter_that_waits_does_not_hold_back_the_chapter() -> None:
    """ДВ бр. 63/2002, ЗБИЯЕ, §§ 7 and 8; ДВ бр. 33/2016, § 8."""
    c = _act(
        ["Глава първа", "ОБЩИ", "Раздел I", "Едно", "Чл. 1. Едно.", "Раздел II", "Две",
         "Чл. 2. Две.", "Глава втора", "ДРУГИ", "Раздел I", "Три", "Чл. 3. Три.", "Раздел II",
         "Четири", "Чл. 4. Четири.", "ЗАКЛЮЧИТЕЛНИ РАЗПОРЕДБИ",
         "§ 1. Раздел II от глава първа и раздел I от глава втора влизат в сила от 1 юли 2005 г.",
         "§ 2. Глава втора, раздел II влиза в сила от 1 август 2005 г."]
    )  # fmt: skip
    day = {s: next(v.start for v in c.history.versions[s] if v.status == "live")
           for s in ("chl-1", "chl-2", "chl-3", "chl-4")}  # fmt: skip
    assert day == {"chl-1": "2005-01-08", "chl-2": "2005-07-01", "chl-3": "2005-07-01",
                   "chl-4": "2005-08-01"}  # fmt: skip


def test_no_amendment_is_in_force_before_the_act_it_amends() -> None:
    """ДВ бр. 107/2003, § 29 on ЗОАРАКСД чл. 13, five days ahead of the law itself."""
    c = _act(
        ["Чл. 1. Едно.", "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА", "§ 1. Законът влиза в сила от 1 юли 2005 г."],
        (30, "2005-04-05", ["§ 1. В чл. 1 думата „Едно“ се заменя с „Две“."]),
    )
    v = [x for x in c.history.versions["chl-1"] if x.status == "live"]
    assert [(x.start, x.node.text) for x in v] == [("2005-07-01", "Две.")]


# ------------------------------------------------------------------ readings


def test_the_readings_stand_in_the_words_of_dv() -> None:
    reads = build._material_reads()
    for id_mat in (916, 20303, 66287, 105545, 115968, 120011, 199540, 200116):
        assert reads[id_mat], id_mat


def test_the_postponed_clause_of_the_law_on_clean_air() -> None:
    """ДВ бр. 104/2026, § 14: only some equipment waits until 12.03.2027."""
    s = replace(src("zid-zchav", 104, "2026-11-17", ZID), id_mat=247342)
    late = AmendOp(
        "set-in-force", "§ 14", "", targets=[parse_slug("par-3")], in_force="2027-03-12",
        in_force_rule="date",
    )  # fmt: skip
    out = [o for o in build.move_commencement(s, [late]) if o.kind == "set-in-force"]
    assert [(o.targets, o.in_force_rule) for o in out] == [([], "promulgation")]
