# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Words an instruction replaces or strikes out that stand in the unit more than once: which of
the places ДВ means."""

from __future__ import annotations

import pytest

from tests.test_curation_wave1 import _run
from tests.test_curation_wave10 import _script
from tests.test_heldback_round1 import _live


@pytest.mark.parametrize(
    ("base", "order", "after"),
    [
        # ДВ бр. 54/2014, § 3 (ЗВВ чл. 16): not the word the same § has just added
        (
            "Те имат право на отдих до 15 дни и на рехабилитация до 30 дни веднъж годишно.",
            "след думите „15 дни“ се добавя „веднъж годишно“ и думата „веднъж“ се заменя с "
            "„общо два пъти“.",
            "Те имат право на отдих до 15 дни веднъж годишно и на рехабилитация до 30 дни общо "
            "два пъти годишно.",
        ),
        # ДВ бр. 13/2020, § 22 (ЗПУПС чл. 67, ал. 4): the place named by a number
        (
            "Ползвателят и доставчикът договарят, че не се прилагат чл. 91, 92 и чл. 93, ал. 1.",
            "след числото „92“ съюзът „и“ се заменя със запетая и след думите „чл. 93, ал. 1“ се "
            "добавя „и чл. 94“.",
            "Ползвателят и доставчикът договарят, че не се прилагат чл. 91, 92, чл. 93, ал. 1 и "
            "чл. 94.",
        ),
        # ДВ бр. 105/2016, § 12 (ЗУО чл. 35, ал. 2, т. 3): … or by an abbreviation
        (
            "За газификация и пиролиза на батерии (НУБА) и превозни средства (ИУМПС).",
            "след абревиатурата „(НУБА)“ съюзът „и“ се заменя със запетая, а след "
            "абревиатурата „(ИУМПС)“ се добавя „и части“.",
            "За газификация и пиролиза на батерии (НУБА), превозни средства (ИУМПС) и части.",
        ),
        # ДВ бр. 55/2018, § 27 (ЗВ, приложение № 2); бр. 90/1999, § 1 (ЗТДСОГГ)
        (
            "Момин проход – община Костенец, Костенец.",
            "накрая думата „Костенец“ се заменя с „Момин проход“.",
            "Момин проход – община Костенец, Момин проход.",
        ),
        # ДВ бр. 1/2002, § 17 (КСО чл. 20, ал. 2, т. 1): not the „и“ inside a name
        (
            "Вноски за „Общо заболяване и майчинство“ и „Трудова злополука и болест“.",
            "съюзът „и“ се заменя със запетая.",
            "Вноски за „Общо заболяване и майчинство“, „Трудова злополука и болест“.",
        ),
        # ДВ бр. 79/2019, § 12 (ЗДС чл. 78, ал. 2): one body for another
        (
            "Министерството на културата води регистър. Преписът се пази в Министерството на "
            "културата.",
            "думите „Министерството на културата“ се заменят с „Министерството на културата и "
            "туризма“.",
            "Министерството на културата и туризма води регистър. Преписът се пази в "
            "Министерството на културата и туризма.",
        ),
        # ДВ бр. 39/2005, § 127 (ЗППЦК чл. 212, ал. 4): the new form is the subject's alone
        (
            "Когато заместник-председателя установи нарушение, банката уведомява "
            "заместник-председателя.",
            "думата „заместник-председателя“ се заменя със „заместник-председателят“.",
            "Когато заместник-председателят установи нарушение, банката уведомява "
            "заместник-председателя.",
        ),
        # ДВ бр. 115/2025, § 39 (ЗДДС чл. 132а): other words, the first as before
        (
            "Лице, регистрирано по този закон, може да се регистрира по този закон.",
            "думите „този закон“ се заменят с „чл. 100“.",
            "Лице, регистрирано по чл. 100, може да се регистрира по този закон.",
        ),
        # ДВ бр. 13/2017, § 6 (ППЗАДС чл. 55а, ал. 4): the mark named in quotes
        (
            "Данни за контролна точка и номер.",
            "след думите „контролна точка“ съюзът „и“ се заменя със „запетая“.",
            "Данни за контролна точка, номер.",
        ),
        # ДВ бр. 17/2021, § 62 (ЗЗК чл. 101, ал. 1, т. 2): the mark after the word, not the word
        (
            "Да докаже нарушение; необходимо е комисията да няма данни за нарушение.",
            "точката и запетаята след думата „нарушение“ се заменя със запетая и се добавя „като "
            "е“, а след думата „необходимо“ думата „е“ се заличава.",
            "Да докаже нарушение, като е необходимо комисията да няма данни за нарушение.",
        ),
    ],
)
def test_the_place_meant(base: str, order: str, after: str) -> None:
    st, steps = _run([f"Чл. 1. {base}"], [f"§ 1. В чл. 1 {order}"])
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert _live(st)["chl-1"] == after


def test_a_body_named_in_every_paragraph_of_an_article() -> None:
    """ДВ бр. 39/2005, § 134 on ЗППЦК чл. 29: the article is named, its три алинеи have it."""
    st, steps = _run(
        ["Чл. 1. (1) Комисията за надзор отказва лиценз.",
         "(2) Отказът на Комисията за надзор се мотивира."],
        ["§ 1. В чл. 1 думите „Комисията за надзор“ се заменят с „комисията“."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/al-2"] == "Отказът на комисията се мотивира."


def test_everywhere_holds_for_the_whole_list() -> None:
    """ДВ бр. 97/2012, § 37 on ЗФ чл. 53л: „в него навсякъде думите „А“ се заменят с „Б“ и думите
    „В“ се заменят с „Г““; a clause that opens with „а“ is another one."""
    base = ["Чл. 1. По чл. 5, чл. 6 и чл. 7 се вписва, а по чл. 5, чл. 6 и чл. 7 се пази."]
    st, steps = _run(
        base,
        ["§ 1. Досегашният чл. 1 става чл. 2 и в него навсякъде думите „чл. 5“ се заменят с "
         "„чл. 8“ и думите „чл. 6“ се заменят с „чл. 9“, а думите „чл. 7“ се заменят с „чл. 10“."],
    )  # fmt: skip
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert _live(st)["chl-2"] == (
        "По чл. 8, чл. 9 и чл. 10 се вписва, а по чл. 8, чл. 9 и чл. 7 се пази."
    )


def test_a_step_that_took_the_first_of_several_places_waits_for_a_reader() -> None:
    """The facts of an act list it, and item (b) fails until ``places`` settles it."""
    audit, curation = _script("curation-audit"), _script("curation")
    base = ["Чл. 1. Срокът тече от срока по договора.", "Чл. 2. Срокът тече от деня."]

    def firsts(order: str) -> dict[str, list[str]]:
        _, steps = _run(base, [f"§ 1. {order}"])
        assert all(s.ok for s in steps), [s.reason for s in steps]
        out: dict[str, list[str]] = audit.first_places(
            [{"ok": s.ok, "dv": "бр. 1/2020", "instruction": "§ 1", "warnings": s.warnings,
              "op": {"kind": s.op.kind, "old": s.op.old, "raw": s.op.raw}} for s in steps]
        )  # fmt: skip
        return out

    got = firsts("В чл. 1 думата „от“ се заменя с „след“.")
    assert not got  # the words stand once
    base[0] = "Чл. 1. Искането по закона се подава, а искането по закона се разглежда."
    got = firsts("В чл. 1 думите „по закона“ се заменят с „по чл. 2“.")
    assert [w for ws in got.values() for w in ws] == [
        "2 occurrences of „по закона“ in chl-1; the first changed"
    ]
    assert not firsts("В чл. 1 навсякъде думите „по закона“ се заменят с „по чл. 2“.")

    f = {
        "missingIssues": [], "silentIssues": [], "missingMaterials": [], "inCensus": True,
        "openKeys": [], "firstPlaces": got, "promulgated": None, "base": "html", "provisions": 2,
        "findings": [], "partialTops": [], "openAnnex": 0, "annexesModelled": "modelled",
        "annexes": [], "lastAmended": {},
    }  # fmt: skip
    (key,) = got
    said = {"act": "x", "read": "2026-12-31", "export": "run-1"}
    judged = curation.judge(f, {})
    assert judged["steps"] == "fail"
    assert judged["open"]["steps"]["placeNotSettled"] == [key]
    assert curation.judge(f, {**said, "places": {key: {"kind": "open"}}})["steps"] == "fail"
    why = "ДВ бр. 1/2020, § 1: искането се подава по новия член; второто място е за друго."
    ok = {**said, "places": {key: {"kind": "first", "why": why}}}
    assert not curation.problems_of("x", ok)
    assert curation.judge(f, ok)["steps"] == "pass"
    assert curation.judge({**f, "missingIssues": ["1/2020"]}, ok)["issues"] == "unread"
    assert curation.problems_of(
        "x", {**said, "places": {key: {"kind": "first", "why": "така е прочетено"}}}
    )
    assert curation.problems_of("x", {**said, "places": {key: {"kind": "last", "why": why}}})


def test_a_section_of_an_annex_named_by_its_title() -> None:
    """ДВ бр. 59/2024, § 43 on ППЗАДС, приложение № 11."""
    st, steps = _run(
        ["Чл. 1. Идентификационен номер: (на лице по чл. 5) Адрес: (на обект или лице по чл. 5)"],
        ["§ 1. В чл. 1 в секция „Адрес:“ думите „лице по чл. 5“ се заменят с „лице по чл. 7“."],
    )  # fmt: skip
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert _live(st)["chl-1"] == (
        "Идентификационен номер: (на лице по чл. 5) Адрес: (на обект или лице по чл. 7)"
    )
    # words stand between: ДВ's own words do not settle it, a reader does
    assert [w for s in steps for w in s.warnings] == [
        "2 occurrences of „лице по чл. 5“ in chl-1; the first changed"
    ]


def test_every_place_of_one_unit_read_so() -> None:
    """``every`` of an override (ДВ бр. 18/2006, § 17 on ППЗП чл. 51): all places of the unit it
    names; the other units stay as the instruction has them, and one without the words fails."""
    from dataclasses import replace

    from murtvi.export.build import Recipe, consolidate_sources
    from tests.test_failed_steps import TITLE, ZID, src

    end = "§ 1. Законът влиза в сила от деня на обнародването му в „Държавен вестник“."
    base = ["ЗАКОН", "за примерните препратки", "Чл. 1. Край пътя и на пътя.", "Чл. 2. Към шосето.",
            "Чл. 3. По пътя и до пътя.", "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА", end]  # fmt: skip
    zid = ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки",
           "§ 1. В чл. 1, 2 и 3 думата „пътя“ се заменя с „улицата“.",
           "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА", "§ 2. Законът влиза в сила от 1 юли 2023 г."]  # fmt: skip
    am = replace(src("zid-zpp-2023-50", 50, "2023-06-20", ZID), id_mat=777)
    read = {"instruction": "§ 1", "was": ["chl-1", "chl-2", "chl-3"], "every": ["chl-1"]}

    def run(r: Recipe | None) -> tuple[list[str], list[str], list[str]]:
        c = consolidate_sources(
            slug="zpp", short="ЗПП", title=TITLE, kind="zakon",
            base=(src("zpp", 12, "2019-02-08"), base), amendments=[(am, zid)], recipe=r,
        )  # fmt: skip
        log = c.step_log()
        return (
            [c.history.versions[f"chl-{i}"][-1].node.text for i in (1, 2, 3)],
            [w for s in log for w in s.get("warnings") or []],
            [t["slug"] for s in log if not s["ok"] for t in s["op"]["targets"]],
        )

    was, _, missed = run(None)
    assert was == ["Край улицата и на пътя.", "Към шосето.", "По улицата и до пътя."]
    assert missed == ["chl-2"]
    now, said, missed = run(Recipe("zpp", {}, [{"idMat": 777, "overrides": [read]}]))
    assert now == ["Край улицата и на улицата.", "Към шосето.", "По улицата и до пътя."]
    assert missed == ["chl-2"]
    assert said == [
        "2 occurrences of „пътя“ in chl-1; all changed: read so",
        "2 occurrences of „пътя“ in chl-3; the first changed",
    ]


def test_one_body_for_several_is_the_first_place() -> None:
    """ДВ бр. 16/2010, § 8 on ЗОВСРБ чл. 27, т. 6: ДВ бр. 98/2016, § 7 quotes the second place."""
    st, steps = _run(
        ["Чл. 1. Длъжностите в министерството и удостояване на офицери от министерството."],
        ["§ 1. В чл. 1 думата „министерството“ се заменя с „Министерството на отбраната, "
         "структурите на пряко подчинение и Българската армия“."],
    )  # fmt: skip
    assert _live(st)["chl-1"] == (
        "Длъжностите в Министерството на отбраната, структурите на пряко подчинение и "
        "Българската армия и удостояване на офицери от министерството."
    )
    assert steps[0].warnings == ["2 occurrences of „министерството“ in chl-1; the first changed"]


@pytest.mark.parametrize(
    ("order", "after"),
    [
        # ДВ бр. 50/2010, § 56 (ЗПОО чл. 25): the conjunction, not the letter of „Прием“
        ("съюзът „и“ се заменя със запетая и след думата „изкуствата“ се добавя „и в спортни "
         "училища“.",
         "Прием в професионалните колежи, в училищата по изкуствата и в спортни училища"),
        # ДВ бр. 59/2016, § 35 (ЗПОО, раздел IV): the one after the words ДВ names
        ("след думата „колежи“ съюзът „и“ се заличава.",
         "Прием в професионалните колежи в училищата по изкуствата"),
    ],
)  # fmt: skip
def test_a_word_of_a_heading_is_not_a_letter_of_another(order: str, after: str) -> None:
    base = [
        "Прием в професионалните колежи и в училищата по изкуствата",
        "Чл. 1. Приемът е по наредба.",
    ]
    st, steps = _run(base, [f"§ 1. В заглавието на чл. 1 {order}"])
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert st.nodes["chl-1"].heading == after
