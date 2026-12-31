# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Sources the recipes missed: a ruling that writes the act's name with an article, a law the
crawl leaves out by its title, an act of ДВ HTML corrected only in the issue's PDF."""

from __future__ import annotations

import json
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
    path = tmp_path / "laws.jsonl"
    path.write_text(json.dumps({"kind": "issue-done", "id_obj": 1, "id_mat": -1}) + "\n")
    assert 60939 not in _index(path)[1]  # an index that has not read бр. 11/2012
    path.write_text(json.dumps({"kind": "issue-done", "id_obj": 2943, "id_mat": -2943}) + "\n")
    _, by, _ = _index(path)
    (m,) = [x for x in by[60939]["mentions"] if x["role"] == "amend"]
    assert m["key"] == "закон за българското гражданство"
    assert 60939 not in _index(path, "2012-01-01")[1]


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


def test_a_correction_before_the_act_is_in_force_waits_for_it() -> None:
    """ЗДВ (ДВ бр. 89/1995, in force 7.11.1995), corrected in бр. 92/1995 of 17.10.1995."""
    from murtvi.export.build import from_entry
    from murtvi.model import DvIssue
    from murtvi.timeline import Group, Source

    def day(title: str, in_force: str) -> str:
        src = Source(id="s", title=title, short="x", url="", sha256="", id_mat=0,
                     dv=DvIssue(year=1995, number=92, date="1995-10-17"))  # fmt: skip
        g = Group(src, (), "Поправка", [], in_force, "default", 1)
        return from_entry(src, [g], "1995-11-07")[0].in_force

    assert day("Поправка в Закона за „Държавен вестник“", "1995-10-21") == "1995-11-07"
    assert day("Поправка в Закона за „Държавен вестник“", "1996-01-05") == "1996-01-05"
    assert day("Закон за изменение на Закона за „Държавен вестник“", "1995-10-21") == "1995-10-21"


def test_units_the_act_puts_in_force_before_itself() -> None:
    """ЗАРИДСНПНП (ДВ бр. 62/2018, § 9): in force six months after ДВ, but чл. 4, ал. 4 and § 8
    from the day of ДВ. They start then, and what holds them; the rest waits for the act."""
    from murtvi.amend.engine import ActState
    from murtvi.model import DvIssue
    from murtvi.parse.structure import parse_structure
    from murtvi.timeline import Source, run

    lines = ["ЗАКОН", "за проба", "Чл. 1. Едно.", "Чл. 4. (1) Две.", "(4) Наредба.", "Чл. 5. Три."]
    state = ActState.from_parsed(parse_structure(lines)[0], "base")
    src = Source(id="base", title="Закон за проба", short="ЗП", url="", sha256="", id_mat=1,
                 dv=DvIssue(year=2018, number=62, date="2018-07-27"))  # fmt: skip
    got = run(state, src, "2019-01-28", [], base_early={"chl-4/al-4": "2018-07-27"}).versions
    live = {k: next(v.start for v in vs if v.status != "pending") for k, vs in got.items()}
    assert live["chl-4"] == live["chl-4/al-4"] == "2018-07-27"
    assert live["chl-4/al-1"] == live["chl-1"] == live["chl-5"] == "2019-01-28"
    assert [v.status for v in got["chl-1"]] == ["pending", "live"]
    assert [v.status for v in got["chl-4/al-4"]] == ["live"]
