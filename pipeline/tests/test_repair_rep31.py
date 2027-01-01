# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What ДВ applies only until a day: the provision ends with it (``build.ended``), and the audit
finds the clauses whose day is over and whose provision still stands (``bulk.until``)."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path
from typing import Any

import pytest

from murtvi.bulk import until
from murtvi.export import build
from murtvi.export.build import Consolidated, consolidate_sources
from murtvi.model import DvIssue
from murtvi.timeline import Source

ROOT = Path(__file__).resolve().parents[2]
SAYS = "Параграфи 1 и 2 се прилагат до 31 декември 2022 г. включително."
ACT = ["ЗАКОН", "за проба",
       "Чл. 1. Ставката е 20 на сто и 5 на сто за хляб.",
       "Чл. 2. Данъкът се внася до 14-о число."]  # fmt: skip
LAW = ["ЗАКОН", "за изменение и допълнение на Закона за проба (обн., ДВ, бр. 10 от 2016 г.)",
       "§ 1. Създава се чл. 3:", "„Чл. 3. (1) Ваксините са с нулева ставка.",
       "(2) Алинея 1 се прилага за доставките в страната.“",
       "§ 2. В чл. 2 накрая се добавя „на следващия месец“.",
       "Преходни и заключителни разпоредби", f"§ 11. {SAYS}"]  # fmt: skip


def _source(title: str, number: int, year: int, id_mat: int) -> Source:
    dv = DvIssue(number=number, year=year, date=f"{year}-06-01")
    return Source(id=f"s-{number}-{year}", title=title, short="ЗИД", dv=dv,
                  url=f"https://dv.parliament.bg/DVWeb/showMaterialDV.jsp?idMat={id_mat}",
                  sha256="0" * 64, id_mat=id_mat)  # fmt: skip


def _built(monkeypatch: pytest.MonkeyPatch, ends: list[dict[str, Any]]) -> Consolidated:
    def readings(form: str = "overrides") -> dict[int, list[dict[str, Any]]]:
        return {7: ends} if form == "ends" else {}

    monkeypatch.setattr(build, "_text_readings", readings)
    return consolidate_sources(
        slug="zp", short="ЗП", title="Закон за проба", kind="zakon",
        base=(_source("Закон за проба", 10, 2016, 1), ACT),
        amendments=[(_source("Закон за изменение и допълнение на Закона за проба", 50, 2020, 7),
                     LAW)],
    )  # fmt: skip


def _end(**more: Any) -> dict[str, Any]:
    return {"act": "zp", "instruction": "§ 11", "path": "par-11", "says": SAYS,
            "from": "2023-01-01", **more}  # fmt: skip


def test_a_provision_ends_with_its_last_day(monkeypatch: pytest.MonkeyPatch) -> None:
    c = _built(monkeypatch, [_end(units=["chl-3"])])
    last = c.history.versions["chl-3/al-1"][-1]
    assert (last.start, last.status) == ("2023-01-01", "repealed")
    assert c.history.versions["chl-3/al-1"][-2].stop == "2023-01-01"
    cause = build._cause(last, {})
    assert cause.type == "lapsed"
    assert cause.dv is not None and (cause.dv.number, cause.dv.year) == (50, 2020)
    assert cause.by is not None and cause.by.label.startswith("§ 11 ")


def test_words_limited_in_time_go_and_the_earlier_come_back(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    c = _built(monkeypatch, [_end(words=[
        {"unit": "chl-2", "old": " на следващия месец"},
        {"unit": "chl-1", "old": "5 на сто", "new": "7 на сто"}])])  # fmt: skip
    assert c.history.versions["chl-2"][-1].node.text == "Данъкът се внася до 14-о число."
    assert "7 на сто за хляб" in (c.history.versions["chl-1"][-1].node.text or "")
    assert build._cause(c.history.versions["chl-2"][-1], {}).type == "amended"


def test_the_end_of_another_act_is_not_this_ones(monkeypatch: pytest.MonkeyPatch) -> None:
    c = _built(monkeypatch, [_end(act="other", units=["chl-3"])])
    assert c.history.versions["chl-3/al-1"][-1].status == "live"


def test_the_words_of_the_clause_must_stand_in_the_law(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValueError, match="does not say"):
        _built(monkeypatch, [_end(says="Параграф 3 се прилага до 2030 г.", units=["chl-3"])])


@pytest.mark.parametrize(
    ("line", "day", "sections", "targets"),
    [
        (f"§ 11. {SAYS}", "2022-12-31", ("par-1", "par-2"), ()),
        ("§ 52. Разпоредбите на чл. 6, ал. 3, т. 1 и чл. 12б, ал. 1, т. 2 се прилагат до 4 "
         "декември 2011 г.", "2011-12-04", (), ("chl-6/al-3/t-1", "chl-12b/al-1/t-2")),
        ("§ 70. Параграф 14 и § 62, т. 1, букви „б“ и „в“ влизат в сила от 1 декември 2020 г. и "
         "се прилагат до 31 декември 2021 г.", "2021-12-31",
         ("par-14", "par-62/t-1/b-b", "par-62/t-1/b-v"), ()),
    ],
)  # fmt: skip
def test_clauses(line: str, day: str, sections: tuple[str, ...], targets: tuple[str, ...]) -> None:
    (c,) = until.clauses([line])
    assert (c.day, c.sections, c.targets) == (day, sections, targets)


@pytest.mark.parametrize(
    "line",
    [
        "„§ 49. Разпоредбата на чл. 93, ал. 6 не се прилага до 31 март 2011 г.“",
        "§ 8. Правото на преотстъпване на данък съгласно чл. 184 се прилага до 31 декември 2027 г.",
        "§ 142. Разпоредбите на чл. 118, ал. 1 се прилагат до влизането в сила на наредбата.",
    ],
)
def test_what_is_no_clause_of_a_last_day(line: str) -> None:
    assert until.clauses([line]) == []


def test_the_latest_law_gives_the_day() -> None:
    def law(year: int, day: str) -> until.Read:
        return until.Read("", (year, 1), [], until.moved([
            "§ 4. В Закона за изменение на Закона за проба (обн., ДВ, бр. 50 от 2020 г.) в § 11 "
            f"от преходните разпоредби думите „31 декември 2022 г.“ се "
            f"заменят с „{day} г.“."]))  # fmt: skip

    days = until.last_days([law(2022, "30 юни 2022"), law(2021, "31 декември 2025")])
    assert days == {((50, 2020), "§ 11"): "2022-06-30"}


def _audited(c: Consolidated, days: dict[Any, str]) -> list[dict[str, Any]]:
    units = [
        {"slug": s, "versions": [
            {"span": {"from": r.start, **({"to": r.stop} if r.stop else {})}, "status": r.status,
             "text": r.node.text, "cause": {"type": r.node.change.type if r.node.change else ""}}
            for r in rs]}
        for s, rs in c.history.versions.items()
    ]  # fmt: skip
    act = {"summary": {"title": "Закон за проба"}, "units": units}
    read = {7: until.Read("Закон за изменение и допълнение на Закона за проба", (2020, 50),
                          until.clauses(LAW), [])}  # fmt: skip
    return until.standing(act, c.step_log(), read, days, "2026-12-28")


def test_a_day_that_is_over_is_reported_until_the_provision_ends(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    (row,) = _audited(_built(monkeypatch, []), {})
    assert row["key"] == "50/2020 § 11" and row["day"] == "2022-12-31"
    assert row["units"] == ["chl-2", "chl-3", "chl-3/al-1", "chl-3/al-2"]
    assert _audited(_built(monkeypatch, []), {((50, 2020), "§ 11"): "2030-12-31"}) == []
    ended = _built(
        monkeypatch,
        [_end(units=["chl-3"], words=[{"unit": "chl-2", "old": " на следващия месец"}])],
    )
    assert _audited(ended, {}) == []


def _curation() -> Any:
    spec = importlib.util.spec_from_file_location("curation", ROOT / "scripts" / "curation.py")
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["curation"] = mod
    spec.loader.exec_module(mod)
    return mod


def test_it_is_an_open_point_until_the_record_settles_it() -> None:
    cur = _curation()
    facts = {
        "missingIssues": [], "silentIssues": [], "missingMaterials": [], "inCensus": True,
        "openKeys": [], "base": "html", "start": "2016-06-01", "provisions": 3, "findings": [],
        "lastAmended": {}, "partialTops": [], "openAnnex": 0, "annexesModelled": None,
        "annexes": [], "ended": [{"key": "50/2020 § 11", "units": ["chl-3/al-1"]}],
    }  # fmt: skip
    got = cur.judge(facts, {})
    assert got["steps"] == "fail"
    assert got["open"]["steps"]["ended"] == ["50/2020 § 11 chl-3/al-1"]
    why = "ДВ бр. 50/2020 не казва какво стои след срока."
    for kind, want in (("limitation", "pass"), ("open", "fail")):
        rec = {"act": "zp", "read": "x", "export": "x",
               "ended": {"50/2020 § 11": {"kind": kind, "why": why}}}  # fmt: skip
        assert cur.judge(facts, rec)["steps"] == want
        assert cur.problems_of("zp", rec) == []
