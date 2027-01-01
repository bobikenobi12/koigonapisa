# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs rep36: forms the draft check met in the texts of bills."""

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
        ["Чл. 1. Едно.", "Допълнителна разпоредба", "§ 1. По смисъла на закона „лице“ е всяко лице."],
        ["§ 4. Наименованието „Допълнителна разпоредба“ се заменя с „Допълнителни разпоредби“.",
         "§ 5. Създава се § 2 в допълнителните разпоредби:", "„§ 2. Второ.“"],
    )  # fmt: skip
    assert failed == []
    assert _text(units["dr/par-2"]) == "Второ."
    assert _text(units["dr/par-1"]).startswith("По смисъла")
