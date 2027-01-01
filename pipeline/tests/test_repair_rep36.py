# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs rep36: forms the draft check met in the texts of bills, and those of ДВ бр. 117/2026."""

from __future__ import annotations

from typing import Any

from murtvi.export.build import build_units, consolidate_sources
from murtvi.model import DvIssue
from murtvi.timeline import Source

TITLE = "Закон за примерните препратки"
GENITIVE = "Закона за примерните препратки"


def _source(n: int, date: str, title: str) -> Source:
    return Source(id=f"s{n}", title=title, short="ЗИД", url=f"https://example.org/{n}", sha256="",
                  id_mat=n, dv=DvIssue(year=int(date[:4]), number=n, date=date))  # fmt: skip


def _after(base: list[str], lines: list[str]) -> tuple[dict[str, Any], list[str]]:
    c = consolidate_sources(
        slug="proba", short="ЗПП", title=TITLE, kind="law",
        base=(_source(1, "2000-01-01", TITLE), ["ЗАКОН", "за примерните препратки", *base]),
        amendments=[(_source(80, "2023-09-19", f"Закон за изменение и допълнение на {GENITIVE}"),
                     ["ЗАКОН", f"за изменение и допълнение на {GENITIVE}", *lines])],
        genitive=GENITIVE,
    )  # fmt: skip
    failed = [f"{s.op.raw[:60]}: {s.reason}" for _, s in c.history.steps if not s.ok]
    return {u.slug: u for u in build_units(c)}, failed


def _text(u: Any) -> str:
    return u.versions[-1].text or ""


def test_a_new_article_in_lower_case() -> None:
    """Bill 49-302-01-24, § 19; ДВ бр. 80/2023 prints „Чл. 52в.“."""
    units, failed = _after(
        ["Чл. 52. Стар.", "Чл. 53. Друг."],
        ["§ 19. Създава се чл. 52а:", "„чл. 52а. (1) Първа.", "(2) Втора.“"],
    )
    assert failed == []
    assert _text(units["chl-52a/al-1"]) == "Първа."
    assert _text(units["chl-52a/al-2"]) == "Втора."


def test_the_name_of_a_zone_is_replaced() -> None:
    """Bill 002-01-33, § 4 on ЗЕТ."""
    units, failed = _after(
        ["Чл. 1. Едно.", "Допълнителна разпоредба",
         "§ 1. По смисъла на закона „лице“ е всяко лице."],
        ["§ 4. Наименованието „Допълнителна разпоредба“ се заменя с „Допълнителни разпоредби“.",
         "§ 5. Създава се § 2 в допълнителните разпоредби:", "„§ 2. Второ.“"],
    )  # fmt: skip
    assert failed == []
    assert _text(units["dr/par-2"]) == "Второ."
    assert _text(units["dr/par-1"]).startswith("По смисъла")


def test_an_abbreviation_gives_way_to_another_at_every_place() -> None:
    """ДВ бр. 117/2026, § 3, т. 2 on ЗППМ чл. 6, ал. 5."""
    units, failed = _after(
        ["Чл. 6. (1) Едно.", "(5) Пробите се дават на ИАСАС, а ИАСАС ги пази."],
        ["§ 3. В чл. 6, ал. 5 абревиатурата „ИАСАС“ се заменя с „ИАСРЗ“."],
    )
    assert failed == []
    assert _text(units["chl-6/al-5"]) == "Пробите се дават на ИАСРЗ, а ИАСРЗ ги пази."


def test_respectively_without_its_preposition() -> None:
    """ДВ бр. 117/2026, § 15 of the ЗИД на ЗГ, on ЗЗТ."""
    units, failed = _after(
        ["Чл. 1. Това е Агенция по горите.", "Чл. 2. До Агенцията по горите."],
        ["§ 15. Навсякъде в закона думите „Агенция по горите“ и „Агенцията по горите“ се заменят "
         "съответно „Агенция по горите и рибарството“ и „Агенцията по горите и рибарството“."],
    )  # fmt: skip
    assert failed == []
    assert _text(units["chl-1"]) == "Това е Агенция по горите и рибарството."
    assert _text(units["chl-2"]) == "До Агенцията по горите и рибарството."


def test_transitional_and_final_provisions_of_an_act_with_final_ones_alone() -> None:
    """ДВ бр. 117/2026, § 53 on ЗМР."""
    units, failed = _after(
        ["Чл. 1. Едно.", "Заключителни разпоредби",
         "§ 4. (1) Едно.", "(2) Комисията на агенцията."],
        ["§ 53. В преходните и заключителните разпоредби в § 4, ал. 2 думата „агенцията“ се "
         "заменя с „дирекцията“."],
    )  # fmt: skip
    assert failed == []
    assert _text(units["zr/par-4/al-2"]) == "Комисията на дирекцията."
