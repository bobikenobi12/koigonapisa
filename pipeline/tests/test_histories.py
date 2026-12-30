# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What replaying the most-cited acts from their first day (or a stated later one) needed of
the engine, each as a general rule, in the ДВ's own words."""

from __future__ import annotations

from dataclasses import replace

from murtvi.export.build import act_forms, consolidate_sources
from murtvi.parse.amending import _Ctx, classify_text
from murtvi.refs.registry import Registry
from tests.test_sample_round5 import ZID_HEAD, ZID_TAIL, _consolidate, _src


def _ops(text: str) -> list[tuple[str, str | None, str | None, str | None]]:
    return [(o.kind, o.anchor, o.old, o.new) for o in classify_text(text, _Ctx(), unit="x")[0]]


def test_the_conjunction_and_the_comma_open_a_clause_of_their_own() -> None:
    """ДВ бр. 16/2021, §§ 2–61: a name quoted inside the words is closed by one quote; what
    follows it is the next change, not more of the words."""
    assert _ops(
        "В чл. 1, ал. 2 след думите „председателя на Държавна агенция „Национална сигурност“ "
        "съюзът „или“ се заменя със запетая."
    ) == [("replace-words", None, "или", ",")]
    assert _ops(
        "В чл. 1, ал. 2 след думите „дирекция „Първа“ се добавя „дирекция „Технически операции“ "
        "и запетаята и думите „дирекция „Стара“ се заличават."
    ) == [
        ("insert-words", "дирекция „Първа“", None, "дирекция „Технически операции“"),
        ("delete-words", None, "дирекция „Стара“", None),
    ]


def test_former_titles_are_names_of_the_act(registry: Registry) -> None:
    """„В Кодекса за задължително обществено осигуряване …“ (ДВ бр. 1/2002) is КСО."""
    kso = registry.get("kso")
    assert "Кодекса за задължително обществено осигуряване" in act_forms(kso)
    assert set(kso.forms) <= set(act_forms(kso))


BASE = ["ЗАКОН", "за примерните препратки", "ОБЩА ЧАСТ", "Глава първа", "ОБЩИ",
        "Чл. 1. Едно.", "ОСОБЕНА ЧАСТ", "Глава първа", "ПЪРВА", "Чл. 2. Две.",
        "Глава втора", "ВТОРА", "Чл. 3. Три.", "Чл. 4. Четири.", "Заключителни разпоредби",
        "§ 1. Законът влиза в сила от деня на обнародването му."]  # fmt: skip


def test_a_zone_heading_inside_a_new_chapter_is_its_text() -> None:
    """ДВ бр. 61/2025, § 9 (НК): the new глава ends with its own „Допълнителна разпоредба“ and a
    член; the §§ after it are still the amending act's body."""
    zid = [*ZID_HEAD, "§ 1. Създава се глава втора „а“ с чл. 3а – 3в:", "„Глава втора „а“",
           "НОВА", "Раздел I", "Същински", "Чл. 3а. Нов.", "Раздел II", "Други", "Чл. 3б. Нов.",
           "Допълнителна разпоредба", "Чл. 3в. Последен.“", "§ 2. Член 4 се отменя.",
           *ZID_TAIL]  # fmt: skip
    c = _consolidate(BASE, (61, "2025-07-29", zid))
    assert c.failed == []
    v = c.history.versions
    assert v["chl-3v"][-1].node.text == "Последен."
    assert v["chl-4"][-1].status == "repealed"


def test_sections_of_a_new_chapter_go_in_its_part() -> None:
    """The same chapter is in the особена част, and its разделите with it."""
    zid = [*ZID_HEAD, "§ 1. В част втора се създава глава трета с чл. 5:", "„Глава трета",
           "НОВА", "Раздел I", "Същински", "Чл. 5. Нов.“", *ZID_TAIL]  # fmt: skip
    c = _consolidate(BASE, (61, "2025-07-29", zid))
    got = [k for k in c.history.versions if "razdel" in k]
    assert got == ["chast-2/glava-3/razdel-1"]


def test_a_voided_wording_gives_back_the_points_it_dropped() -> None:
    """КРБ, чл. 130а, ал. 2 (ДВ бр. 106/2023, § 16; КС Решение № 13/2024): the points of the
    old wording come back with it."""
    title = "Закон за примерните препратки"
    zid_t = "Закон за изменение и допълнение на Закона за примерните препратки"
    base = ["ЗАКОН", "за примерните препратки", "Чл. 1. (1) Съветът:", "1. избира;",
            "2. назначава.", "(2) Друго.", "Заключителни разпоредби",
            "§ 1. Законът влиза в сила от деня на обнародването му."]  # fmt: skip
    zid = [*ZID_HEAD, "§ 1. В чл. 1 ал. 1 се изменя така:", "„(1) Съветът решава.“", *ZID_TAIL]
    ruling = ["РЕШЕНИЕ № 13", "РЕШИ:",
              "Обявява за противоконституционен § 1 от Закона за изменение и допълнение на Закона"
              " за примерните препратки (ДВ, бр. 106 от 2023 г.)."]  # fmt: skip
    c = consolidate_sources(
        slug="zpp", short="ЗПП", title=title, kind="zakon",
        base=(_src("zpp", 12, "2009-02-08", title), base),
        amendments=[(_src("zid106", 106, "2023-12-22", zid_t), zid),
                    (replace(_src("ks66", 66, "2024-08-06", "Решение № 13"), ks=True), ruling)],
    )  # fmt: skip
    assert c.failed == []
    v = c.history.versions
    assert v["chl-1/al-1"][-1].node.text == "Съветът:"
    assert v["chl-1/al-1/t-2"][-1].status == "live"
    assert v["chl-1/al-1/t-2"][-1].node.text == "назначава."
