# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Sources the recipes missed: a ruling that writes the act's name with an article, a law the
crawl leaves out by its title, an act of ДВ HTML corrected only in the issue's PDF."""

from __future__ import annotations

from pathlib import Path

from murtvi.bulk import census, recipes
from murtvi.bulk.__main__ import _index


def test_a_ruling_that_writes_the_name_with_an_article() -> None:
    """КС Решение № 1/2006 (ДВ бр. 23/2006) voids чл. 5, ал. 2 „от Закона за Конституционния
    съд“; the law is titled „Закон за Конституционен съд“ (ДВ бр. 67/1991)."""
    title = "Закон за Конституционен съд"
    a = census.Act(key=title.lower(), base=(67, 1991), kind="zakon", title=title)
    a.names.add("Закона за Конституционен съд")
    void = "1. Обявява за противоконституционни чл. 5, ал. 2 от Закона за Конституционния съд."
    assert recipes.voids([void], a)
    assert not recipes.voids([void.replace("Обявява за", "Отхвърля искането за")], a)
    b = census.Act(key="x", base=(1, 2000), kind="zakon", title="Закон за съдебната власт")
    b.names.add("Закона за съдебната власт")
    assert not recipes.voids([void], b)


def test_the_index_has_the_laws_the_crawl_leaves_out_by_their_title(tmp_path: Path) -> None:
    """The ratification of ДВ бр. 11/2012 amends чл. 22, ал. 2 of Закон за българското
    гражданство in its one § (data/bulk/index-additions.jsonl)."""
    empty = tmp_path / "laws.jsonl"
    empty.write_text("", encoding="utf-8")
    _, by, _ = _index(empty)
    (m,) = [x for x in by[60939]["mentions"] if x["role"] == "amend"]
    assert m["key"] == "закон за българското гражданство"
    assert 60939 not in _index(empty, "2012-01-01")[1]


def test_a_correction_only_the_pdf_has_joins_the_html_sources() -> None:
    """„Поправка“ of ЗДРВЗ (ДВ бр. 37/2003): the act keeps its HTML base, and the issue its
    history note names is no longer unresolved."""
    g = recipes.Generated(
        act="x", base={"idMat": 100327}, unresolved=[(37, 2003)],
        amendments=[{"idMat": 1, "date": "2005-01-01", "number": 19, "year": 2005}],
    )  # fmt: skip
    pdf = {"number": 37, "year": 2003, "date": "2003-04-22"}
    got = g.with_pdf(g.base or {}, [{"short": "Поправка", "act": "Поправка в …", "pdf": pdf}])
    assert got.base == {"idMat": 100327} and got.unresolved == []
    assert [e["date"] for e in got.amendments] == ["2003-04-22", "2005-01-01"]
