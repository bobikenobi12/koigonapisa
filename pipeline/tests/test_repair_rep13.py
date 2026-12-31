# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Words struck out or added at every place of a unit without „навсякъде“, and an order for the
whole act in a second unit under one number."""

from __future__ import annotations

import pytest

from murtvi.amend.engine import ActState
from murtvi.parse.structure import parse_structure
from tests.test_curation_wave1 import _run
from tests.test_curation_wave10 import _script
from tests.test_engine_round3 import _apply
from tests.test_heldback_round1 import _live


def _two_fives() -> ActState:
    """ДВ бр. 41 and бр. 101/2003 each make an ал. 5 of ППЗЛОД чл. 108."""
    st = ActState.from_parsed(
        parse_structure(
            ["ЗАКОН", "за примерните препратки", "Чл. 1. (1) Управлението издава билети.",
             "(2) Отчетът се пази."]
        )[0],
        "base",
    )  # fmt: skip
    for day, order in (
        ("2003-05-12", ["§ 1. В чл. 1 се създава ал. 3:", "„(3) Служителите помагат.“"]),
        ("2003-11-22", ["§ 2. В чл. 1 се създава нова ал. 3:",
                        "„(3) Лицата уведомяват държавното лесничейство за това.“"]),
    ):  # fmt: skip
        steps = _apply(st, order, day)
        assert all(s.ok for s in steps), [s.reason for s in steps]
    assert [h.nodes[0].text for h in st.held] == [
        "Лицата уведомяват държавното лесничейство за това."
    ]
    return st


@pytest.mark.parametrize(
    ("order", "aside"),
    [
        ("Навсякъде в закона думите „държавното лесничейство“ се заменят с „горското стопанство“.",
         "Лицата уведомяват горското стопанство за това."),
        ("В чл. 1 навсякъде думите „държавното лесничейство“ се заменят с „горското стопанство“.",
         "Лицата уведомяват горското стопанство за това."),
        ("Навсякъде в закона думите „за това“ се заличават.",
         "Лицата уведомяват държавното лесничейство."),
        # the number itself is the first unit's, as before
        ("В чл. 1, ал. 3 навсякъде думата „помагат“ се заменя с „пречат“.",
         "Лицата уведомяват държавното лесничейство за това."),
    ],
)  # fmt: skip
def test_an_order_for_the_whole_act_reaches_the_second_unit(order: str, aside: str) -> None:
    st = _two_fives()
    steps = _apply(st, [f"§ 3. {order}"], "2011-01-01")
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert [h.nodes[0].text for h in st.held] == [aside]
    said = [w for s in steps for w in s.warnings if "kept aside too" in w]
    assert bool(said) == ("помагат" not in order)
    assert _live(st)["chl-1/al-1"] == "Управлението издава билети."


def test_a_step_that_changed_all_of_several_places_waits_for_a_reader() -> None:
    """„се заличават“ without „навсякъде“: item „steps“ fails until ``places`` says ``all``."""
    audit, curation = _script("curation-audit"), _script("curation")
    base = ["Чл. 1. Искането по закона се подава, а жалбата по закона се разглежда."]

    def places(order: str) -> dict[str, list[str]]:
        _, steps = _run(base, [f"§ 1. {order}"])
        assert all(s.ok for s in steps), [s.reason for s in steps]
        out: dict[str, list[str]] = audit.first_places(
            [{"ok": s.ok, "dv": "бр. 1/2020", "instruction": "§ 1", "warnings": s.warnings,
              "op": {"kind": s.op.kind, "old": s.op.old, "raw": s.op.raw}} for s in steps]
        )  # fmt: skip
        return out

    assert not places("В чл. 1 навсякъде думите „по закона“ се заличават.")
    assert not places("В чл. 1 думите „се подава“ се заличават.")
    got = places("В чл. 1 думите „по закона“ се заличават.")
    assert list(got.values()) == [["2 occurrences of „по закона“ in chl-1; all changed"]]
    (key,) = got
    f = {
        "missingIssues": [], "silentIssues": [], "missingMaterials": [], "inCensus": True,
        "openKeys": [], "firstPlaces": got, "promulgated": None, "base": "html", "provisions": 2,
        "findings": [], "partialTops": [], "openAnnex": 0, "annexesModelled": "modelled",
        "annexes": [], "lastAmended": {},
    }  # fmt: skip
    said = {"act": "x", "read": "2026-12-31", "export": "run-1"}
    why = "ДВ бр. 1/2020, § 1: и двете места са за искания по закона."
    judged = curation.judge(f, {})
    assert judged["open"]["steps"]["placeNotSettled"] == [key]
    for kind, item in (("open", "fail"), ("first", "fail"), ("all", "pass")):
        d = {**said, "places": {key: {"kind": kind, "why": why}}}
        assert not curation.problems_of("x", d)
        assert curation.judge(f, d)["steps"] == item, kind
    # ``all`` does not settle a step that took the first place, nor one key with both
    ok = {**said, "places": {key: {"kind": "all", "why": why}}}
    first = "2 occurrences of „X“ in chl-1; the first changed"
    assert curation.judge({**f, "firstPlaces": {key: [first]}}, ok)["steps"] == "fail"
    assert curation.judge({**f, "firstPlaces": {key: [*got[key], first]}}, ok)["steps"] == "fail"
    bare = {**said, "places": {key: {"kind": "all", "why": "така е прочетено"}}}
    assert curation.problems_of("x", bare)


@pytest.mark.parametrize(
    ("base", "order", "after"),
    [
        # ДВ бр. 99/2001, § 19 (ЗДСл чл. 118, т. 5): a whole word, not a part of one
        (["Чл. 1. Бил е министър-председател, заместник министър-председател, министър."],
         "след думата „министър“ се поставя запетая и се добавя „заместник-министър“.",
         "Бил е министър-председател, заместник министър-председател, министър, "
         "заместник-министър."),
        # ДВ бр. 24/2010, § 21 (ППЗАДС чл. 30): the act, not „от закона“ of a citation
        (["Чл. 1. След проверка на изискванията на закона в срока по чл. 49 от закона се издава."],
         "след думата „закона“ се добавя „и актовете по прилагането му“.",
         "След проверка на изискванията на закона и актовете по прилагането му в срока по чл. 49 "
         "от закона се издава."),
        # ДВ бр. 22/2015, § 15 (ЗБН чл. 62, ал. 1): the citation as quoted, not a longer one
        (["Чл. 1. Исковете по чл. 60 се предявяват, а исковете по чл. 60, ал. 5 – в срок."],
         "след думите „по чл. 60“ се добавя „и по чл. 135“.",
         "Исковете по чл. 60 и по чл. 135 се предявяват, а исковете по чл. 60, ал. 5 – в срок."),
        # ДВ бр. 96/2017, § 26 (ЗОС чл. 8, ал. 9): the sentence named before the words
        (["Чл. 1. Съветът приема програма. Програмата се приема до март."],
         "в изречение първо след думата „приема“ се добавя „план и“, а в изречение второ думата "
         "„март“ се заменя с „май“.",
         "Съветът приема план и програма. Програмата се приема до май."),
        # ДВ бр. 99/2017, § 13 (ЗЛЗ чл. 105): not the words the same § has just added
        (["Чл. 1. Наемът на дружество се одобрява от собственика на капитала."],
         "след думата „дружество“ се добавя „с общинско участие в капитала“, а след думата "
         "„капитала“ се добавя „или от съвета“.",
         "Наемът на дружество с общинско участие в капитала се одобрява от собственика на "
         "капитала или от съвета."),
        # ДВ бр. 13/2020, § 41 (ЗВД чл. 143, ал. 3): not in the title of an ordinance
        (["Чл. 1. При унищожаване на племенни животни по Наредба № 47 от 11 ноември 2003 г. за "
          "производство на племенни майки (обн., ДВ, бр. 103 от 2003 г.) се съставя акт."],
         "думата „племенни“ се заличава.",
         "При унищожаване на животни по Наредба № 47 от 11 ноември 2003 г. за производство на "
         "племенни майки (обн., ДВ, бр. 103 от 2003 г.) се съставя акт."),
        # ДВ бр. 60/2014, § 8 (ППЗЧРБ чл. 51, ал. 7): „структури на“ needs its word
        (["Чл. 1. Уведомява се дирекция „Миграция“ – МВР, от компетентните структури на МВР."],
         "абревиатурата „МВР“ се заличава.",
         "Уведомява се дирекция „Миграция“, от компетентните структури на МВР."),
        # ДВ бр. 99/2025, § 13 (ЗЕС чл. 226): the dash before a list stays without its first item
        (
            ["Чл. 1. За пакетни услуги – условията за продължаване, условията за прекратяване."],
            "думите „условията за продължаване“ се заличават.",
            "За пакетни услуги – условията за прекратяване.",
        ),
        # ДВ бр. 34/2006, § 22 (ЗЛЗ чл. 41)
        (
            ["Чл. 1. Данни за заведението – номер и партида, номер на делото, име, седалище, код;"],
            "думите „номер и партида, номер на делото“ се заличават.",
            "Данни за заведението – име, седалище, код;",
        ),
        # ДВ бр. 119/2002, § 34 (ЗМДТ чл. 107)
        (
            ["Чл. 1. За издаване на скица за недвижим имот – от 1,4 до 3,5 лв.;"],
            "думите „от 1,4 до 3,5 лв.“ се заличават.",
            "За издаване на скица за недвижим имот;",
        ),
        # ДВ бр. 24/2019, § 4 (ЗЗДет чл. 46, ал. 4, т. 2)
        (
            ["Чл. 1. За неизпълнение по чл. 17а, т. 14 - 16, а постановлението се издава."],
            "числото „16“ и тирето пред него се заличават.",
            "За неизпълнение по чл. 17а, т. 14, а постановлението се издава.",
        ),
        # ДВ бр. 41/2009, § 10 (ЗНИ чл. 22б, ал. 1)
        (
            ["Чл. 1. Елементи - местни пътища - публична собственост, от изградения."],
            "думите „местни пътища“ се заличават.",
            "Елементи - публична собственост, от изградения.",
        ),
        # ДВ бр. 110/2013, § 15 (ППЗЧРБ чл. 47, ал. 6): not in the title of a regulation
        (
            [
                "Чл. 1. Издава се разрешение за пребиваване по Регламент (ЕО) № 1030/2002 на "
                "Съвета от 13 юни 2002 г. относно формата на разрешенията за пребиваване."
            ],
            "след думата „пребиваване“ се добавя „и работа“.",
            "Издава се разрешение за пребиваване и работа по Регламент (ЕО) № 1030/2002 на "
            "Съвета от 13 юни 2002 г. относно формата на разрешенията за пребиваване.",
        ),
        # ДВ бр. 123/1997, § 13 (ЗННД чл. 71): not in the words the same § strikes
        (
            ["Чл. 1. Членове с 10-годишен стаж, а за председател – с 10-годишен стаж на нотариус."],
            "след думата „10-годишен“ се добавя „юридически“, а думите „а за председател – с "
            "10-годишен стаж на нотариус“ се заличават.",
            "Членове с 10-годишен юридически стаж.",
        ),
        # ДВ бр. 96/2017, § 26 (ЗОС чл. 8, ал. 9), the text before the points
        (
            ["Чл. 1. Съветът приема програма. Програмата се приема до март."],
            "в текста преди т. 1 в изречение първо след думата „приема“ се добавя „план и“.",
            "Съветът приема план и програма. Програмата се приема до март.",
        ),
        # ДВ бр. 25/2011, § 27 (ЗАПСП чл. 89); бр. 24/2018, § 10 (ЗАДС чл. 53)
        (["Чл. 1. Записът не е бил законно публикуван, но е бил законно разгласен."],
         "пред думата „разгласен“ думата „законно“ се заличава.",
         "Записът не е бил законно публикуван, но е бил разгласен."),
        (["Чл. 1. При смърт или при промяна на правната форма при вливане."],
         "след думите „правната форма“ се поставя запетая, а думата „при“ се заличава.",
         "При смърт или при промяна на правната форма, вливане."),
        # ДВ бр. 36/2009, § 8 (ЗТОТК чл. 13): not inside words the same § replaces
        (["Чл. 1. Вземане и/или преработка се извършва от лице, в чийто лиценз са посочени "
          "присаждане и/или преработка на тъкани."],
         "думите „и/или преработка“ се заличават, а думите „са посочени присаждане и/или "
         "преработка на тъкани“ се заменят с „са посочени дейностите“.",
         "Вземане се извършва от лице, в чийто лиценз са посочени дейностите."),
        # ДВ бр. 56/2003, § 42 (ЗКНВП чл. 65): the end is cut after the first
        (["Чл. 1. Отчет за количествата препарати, а търговците – за внесените препарати."],
         "след думата „препарати“ се поставя точка и текстът до края се заличава.",
         "Отчет за количествата препарати."),
        # ДВ бр. 41/2018, § 9 (ППЗНИ чл. 46): not before what the same § has just added
        (["Чл. 1. Разходи, свързани с проекта, като пътни разноски, ползвани за проекта; други "
          "разходи не са допустими."],
         "след думите „пътни разноски“ се поставя запетая и се добавя „разходи за настаняване“, "
         "а след думата „проекта“ текстът докрая се заличава.",
         "Разходи, свързани с проекта, като пътни разноски, разходи за настаняване, ползвани за "
         "проекта."),
    ],
)  # fmt: skip
def test_the_place_that_can_be_meant(base: list[str], order: str, after: str) -> None:
    st, steps = _run(base, [f"§ 1. В чл. 1 {order}"])
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert _live(st)["chl-1"] == after
    assert not [w for s in steps for w in s.warnings if w.endswith("; all changed")]


def test_the_points_under_a_paragraph_are_named_when_meant() -> None:
    """ДВ бр. 101/2020, § 31 on ППЗНСО чл. 81, ал. 2; with the words in the points alone, there."""
    base = ["Чл. 1. (1) Делата съдържат документи:", "1. документи за стаж;", "2. други документи.",
            "(2) Списък:", "1. копия;", "2. други копия."]  # fmt: skip
    st, steps = _run(
        base,
        ["§ 1. В чл. 1 се правят следните допълнения:",
         "1. В ал. 1 след думата „документи“ се добавя „или копия“.",
         "2. В ал. 2 след думата „копия“ се добавя „и преписи“."],
    )  # fmt: skip
    assert all(s.ok for s in steps), [s.reason for s in steps]
    live = _live(st)
    assert live["chl-1/al-1"] == "Делата съдържат документи или копия:"
    assert live["chl-1/al-1/t-1"] == "документи за стаж;"
    assert live["chl-1/al-2/t-1"] == "копия и преписи;"
    assert live["chl-1/al-2/t-2"] == "други копия и преписи."


@pytest.mark.parametrize(
    ("order", "after"),
    [
        # ДВ бр. 64/2020, § 35 (ЗППЦК чл. 148ж); бр. 65/2003, § 23 (ЗУТ чл. 38)
        (
            "думата „Отчет“ се заменя с „Доклад“ и навсякъде след думата „орган“ се добавя "
            "„по чл. 2“.",
            "Доклад на орган по чл. 2 до друг орган по чл. 2.",
        ),
        (
            "думата „Отчет“ се заменя с „Доклад“ и навсякъде в текста след думата „орган“ се "
            "добавя „по чл. 2“.",
            "Доклад на орган по чл. 2 до друг орган по чл. 2.",
        ),
        # ДВ бр. 27/2024, § 49 (ЗПОО чл. 64)
        ("навсякъде думите „друг“ и „орган“ се заличават.", "Отчет на до."),
    ],
)
def test_everywhere_before_words_added_or_a_list_struck(order: str, after: str) -> None:
    st, steps = _run(["Чл. 1. Отчет на орган до друг орган."], [f"§ 1. В чл. 1 {order}"])
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert _live(st)["chl-1"] == after
    assert not [w for s in steps for w in s.warnings if "all changed" in w]


def test_each_section_of_a_form_takes_its_own_words() -> None:
    """ДВ бр. 2/2016, § 80 on ППЗАДС, приложение № 10."""
    st, steps = _run(
        ["Чл. 1. Идентификационен номер: (на временен получател) Адрес: (на временен получател)"],
        ["§ 1. В чл. 1 в секция „Идентификационен номер“ след думите „временен получател“ се "
         "добавя „или номер по чл. 76“, а в секция „Адрес“ след думите „временен получател“ се "
         "добавя „или на лице по чл. 76“."],
    )  # fmt: skip
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert _live(st)["chl-1"] == (
        "Идентификационен номер: (на временен получател или номер по чл. 76) Адрес: (на временен "
        "получател или на лице по чл. 76)"
    )


def test_a_place_read_so() -> None:
    """``place`` of an override (ДВ бр. 69/2003, § 14 on ЗМСМА чл. 21, ал. 1, т. 6)."""
    from dataclasses import replace

    from murtvi.export.build import Recipe, consolidate_sources
    from tests.test_failed_steps import TITLE, ZID, src

    end = "§ 1. Законът влиза в сила от деня на обнародването му в „Държавен вестник“."
    base = ["ЗАКОН", "за примерните препратки", "Чл. 1. Съветът приема бюджета и приема отчета.",
            "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА", end]  # fmt: skip
    zid = ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки",
           "§ 1. В чл. 1 след думата „приема“ се добавя „и изменя“.",
           "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА", "§ 2. Законът влиза в сила от 1 юли 2023 г."]  # fmt: skip
    am = replace(src("zid-zpp-2023-50", 50, "2023-06-20", ZID), id_mat=777)

    def run(place: int) -> tuple[str, list[str], bool]:
        read = {"was": ["chl-1"], "kind": "insert-words", "quoted": "приема",
                "place": {"chl-1": place}}  # fmt: skip
        c = consolidate_sources(
            slug="zpp", short="ЗПП", title=TITLE, kind="zakon",
            base=(src("zpp", 12, "2019-02-08"), base), amendments=[(am, zid)],
            recipe=Recipe("zpp", {}, [{"idMat": 777, "overrides": [read]}]),
        )  # fmt: skip
        (s,) = [x for x in c.step_log() if x["op"]["kind"] == "insert-words"]
        return c.history.versions["chl-1"][-1].node.text, s.get("warnings") or [], s["ok"]

    assert run(1) == (
        "Съветът приема и изменя бюджета и приема отчета.",
        ["2 occurrences of „приема“ in chl-1; place 1 changed: read so"], True,
    )  # fmt: skip
    assert run(2)[0] == "Съветът приема бюджета и приема и изменя отчета."
    assert not run(3)[2]
