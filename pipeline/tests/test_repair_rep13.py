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
    assert [h.nodes[0].text for h in st.held] == ["Лицата уведомяват държавното лесничейство за това."]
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
