# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Words struck out or added at every place of a unit without „навсякъде“, and an order for the
whole act in a second unit under one number."""

from __future__ import annotations

import pytest

from murtvi.amend.engine import ActState
from murtvi.parse.structure import parse_structure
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
