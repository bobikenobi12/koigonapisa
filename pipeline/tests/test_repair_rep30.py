# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The day of a repeal older than our text (``struckFrom``): from the text's own note and from the
repealing law."""

from __future__ import annotations

from types import SimpleNamespace as Space
from typing import Any

import pytest

from murtvi.amend.engine import ActState
from murtvi.bulk.repeals import keep_reasons, law_days
from murtvi.export import build
from murtvi.export.aireview import fingerprint
from murtvi.export.build import _version, check_voided, put_repeal_days, seed_state
from murtvi.model import Act, DvIssue, Version
from murtvi.parse.seed import read_note, read_seed
from murtvi.parse.structure import parse_structure
from murtvi.refs.registry import RegistryAct
from murtvi.timeline import Source, run

SEED = """КОДЕКС НА ТРУДА
Обн. ДВ. бр.26 от 1 Април 1986г., изм. ДВ. бр.25 от 16 Март 2001г., \
изм. ДВ. бр.18 от 25 Февруари 2003г., изм. ДВ. бр.66 от 25 Юли 2008г., \
изм. ДВ. бр.61 от 29 Юли 2025г., изм. ДВ. бр.99 от 30 Октомври 2026г.
Чл. 1. Първа.
Чл. 2. (Отм. - ДВ, бр. 25 от 2001 г., в сила от 31.03.2001 г.)
Чл. 3. (Отм. - ДВ, бр. 18 от 2003 г.)
Чл. 4. (Отм. - ДВ, бр. 66 от 2008 г., в сила от 16.07.2008 г.)
Чл. 5. (Отм. - ДВ, бр. 61 от 2025 г., в сила от 31.01.2026 г.)
Чл. 6. (Отм. - ДВ, бр. 25 от 2001 г.)
"""
START = "2026-11-03"
DAYS = {
    "kt": {
        "18/2003": {"idMat": 1, "days": [
            {"by": "§ 19, т. 1", "day": "2003-03-01", "rule": "", "units": ["chl-3"]}]},
        "61/2025": {"idMat": 2, "why": "6 месеца", "days": [
            {"by": "§ 32", "day": "2026-01-30", "rule": "", "units": ["chl-5"],
             "noteSays": "2026-01-31"}]},
    }
}  # fmt: skip


def source(number: int, day: str, title: str = "x", **kw: bool) -> Source:
    dv = DvIssue(year=int(day[:4]), number=number, date=day)
    return Source(id=title, title=title, short="x", dv=dv, url="", sha256="", id_mat=0, **kw)


def state() -> tuple[Source, Any, ActState]:
    doc = read_seed(SEED, type_word="КОДЕКС")
    src = source(99, "2026-10-30", seed=True)
    parsed = parse_structure(doc.lines)[0]
    return src, Space(seed=doc, base_act=parsed, base=src, slug="kt"), seed_state(parsed, doc, src)


def struck(st: ActState, src: Source) -> dict[str, str | None]:
    hist = run(st, src, START, [])
    return {s: _version(recs[0], {}).struckFrom for s, recs in hist.versions.items()}


# ---------------------------------------------------------------- the day of a repeal


def test_the_note_or_the_law_gives_the_day(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(build, "_repeal_days", lambda: DAYS)
    src, c, st = state()
    put_repeal_days("kt", st)
    assert struck(st, src) == {
        "chl-1": None,
        "chl-2": "2001-03-31",  # the note
        "chl-3": "2003-03-01",  # the law: three days after ДВ
        "chl-4": None,  # in force before its own issue
        "chl-5": "2026-01-30",  # the law, which the note misstates
        "chl-6": None,  # nothing says the day: never three days by default
    }
    known = build.repeal_sources(c)
    assert known["chl-2"] == {"2001-03-31"} and known["chl-5"] == {"2026-01-30"}
    assert known["chl-6"] == set() and "chl-1" not in known


@pytest.mark.parametrize(
    ("unit", "issue", "day", "why"),
    [
        ("chl-1", "18/2003", "2003-03-01", "not repealed in the seed"),
        ("chl-3", "19/2003", "2003-03-01", "not repealed by"),
        ("chl-2", "25/2001", "2001-03-20", "its note: 2001-03-31"),
    ],
)
def test_a_day_that_does_not_fit_the_text_stops_the_act(
    monkeypatch: pytest.MonkeyPatch, unit: str, issue: str, day: str, why: str
) -> None:
    law = {"idMat": 1, "days": [{"day": day, "units": [unit]}]}
    monkeypatch.setattr(build, "_repeal_days", lambda: {"kt": {issue: law}})
    with pytest.raises(ValueError, match=why):
        put_repeal_days("kt", state()[2])


def test_the_day_of_a_note_is_that_of_its_repeal() -> None:
    # НК чл. 142а, ал. 7: a day after the next issue is the next change's
    note = ("отм. – ДВ, бр. 50 от 1995 г., предишна ал. 6 – ДВ, бр. 16 от 2019 г., "
            "в сила от 1.03.2019 г.")  # fmt: skip
    assert read_note(note).in_force is None
    # НК чл. 362: ДВ бр. 38/2007, § 23 said 1.01.2008, бр. 89/2007, § 2 made it 1.12.2007
    note = ("Отм. – ДВ, бр. 38 от 2007 г., в сила от 01.12.2007 г., изм. относно влизането в сила "
            "– ДВ, бр. 89 от 2007 г.")  # fmt: skip
    assert read_note(note).in_force == "2007-12-01"
    # КТ чл. 7, ал. 3: the day of the earlier change is not the repeal's
    note = "Нова – ДВ, бр. 52 от 2004 г., в сила от 01.08.2004 г., отм. – ДВ, бр. 48 от 2006 г."
    assert read_note(note).in_force is None


ACT = RegistryAct(slug="zgv", title="Закон за въздухоплаването", short="ЗВ", kind="zakon",
                  aliases=())  # fmt: skip
TITLE = "Закон за изменение и допълнение на Закона за въздухоплаването"


def days(*clause: str, day: str = "2021-02-23", units: str = "chl-43 chl-51/al-3") -> Any:
    lines = ["ЗАКОН", "за изменение и допълнение на Закона за въздухоплаването",
             "§ 1. Член 43 се отменя.", "§ 2. В чл. 51 ал. 3 се отменя.", *clause]  # fmt: skip
    got = law_days(source(16, day, TITLE), lines, ACT, [], units.split())
    return {u: (by, d) for u, (by, d, _) in got.items()}


def test_a_clause_that_names_single_paragraphs_is_honoured() -> None:
    # ДВ бр. 16/2021, § 50 (ЗГВ): „… влизат в сила 12 месеца след обнародването …“
    assert days("§ 3. Параграф 1 влиза в сила 12 месеца след обнародването на закона в "
                "„Държавен вестник“.") == {
        "chl-43": ("§ 1", "2022-02-24"), "chl-51/al-3": ("§ 2", "2021-02-27")}  # fmt: skip


def test_the_clause_of_the_law_or_three_days_when_it_has_none() -> None:
    assert days("§ 3. Законът влиза в сила от 1 март 2021 г.")["chl-43"][1] == "2021-03-01"
    assert days()["chl-43"][1] == "2021-02-27"
    # a unit no § repeals has no day
    assert days(units="chl-7") == {}


def test_a_clause_nobody_reads_leaves_the_day_open() -> None:
    assert days("§ 3. Законът влиза в сила от датата на присъединяване на Република България "
                "към Споразумението.") == {}  # fmt: skip


def test_a_note_that_differs_needs_a_reason() -> None:
    new: dict[str, Any] = {
        "kt": {"61/2025": {"days": [{"noteSays": "2026-01-31"}]}, "18/2003": {"days": [{}]}}
    }
    assert keep_reasons(new, {}) == ["kt 61/2025"]
    assert keep_reasons(new, {"kt": {"61/2025": {"why": "§ 61"}}}) == []
    assert new["kt"]["61/2025"]["why"] == "§ 61"


def act(struck_from: str | None, slug: str = "chl-3", **kw: Any) -> Act:
    v = Version.model_validate({
        "span": {"from": START}, "status": "repealed",
        "cause": {"type": "repealed", "dv": {"year": 2003, "number": 18, "date": "2003-02-25"}},
        **({"struckFrom": struck_from} if struck_from else {}), **kw,
    })  # fmt: skip
    unit = Space(slug=slug, versions=[v], parallel=None)
    made: Act = Space(units=[unit], summary=Space(slug="kt"))  # type: ignore[assignment]
    return made


def test_the_export_takes_a_day_only_with_a_source_and_between_the_issue_and_our_text() -> None:
    known = {"chl-3": {"2003-03-01"}, "chl-6": set[str]()}
    check_voided(act("2003-03-01"), known)
    check_voided(act(None), known)
    # a unit cited under the repealed article has the article's day (complete_seeded)
    check_voided(act("2003-03-01", "chl-3/al-2"), known)
    for day, slug, why in (
        ("2003-02-24", "chl-3", "not between"),
        (START, "chl-3", "not between"),
        ("2003-03-02", "chl-3", "no source"),
        ("2003-03-01", "chl-6", "no source"),
        ("2003-03-01", "chl-7", "no source"),
    ):
        with pytest.raises(ValueError, match=why):
            check_voided(act(day, slug), known)


def test_the_committed_days_are_possible() -> None:
    for slug, issues in build._repeal_days().items():
        for issue, law in issues.items():
            year = issue.split("/")[1]
            assert int(year) >= 2003, (slug, issue)
            assert all(d["day"][:4] >= year or d["rule"].startswith("от ") for d in law["days"])
            assert ("why" in law) == any("noteSays" in d for d in law["days"]), (slug, issue)


def test_the_day_changes_no_verdict() -> None:
    finding = {"asOf": "2026-12-28", "kind": "repealed", "tgt": {"act": "kt", "slug": "chl-3"}}
    src = {"slug": "chl-1", "versions": [{"span": {"from": START}, "status": "live", "text": "x"}]}
    old = {"slug": "chl-3", "versions": [{"span": {"from": START}, "status": "repealed"}]}
    now = {**old, "versions": [{**old["versions"][0], "struckFrom": "2003-03-01"}]}  # type: ignore[dict-item]
    assert fingerprint(finding, src, old) == fingerprint(finding, src, now)
