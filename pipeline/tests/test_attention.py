# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Problems that need another look before an export is published (murtvi.export.attention)."""

from __future__ import annotations

from typing import Any

from murtvi.export import attention

DAY = "2026-12-28"


def unit(*versions: tuple[str, str, str | None]) -> dict[str, Any]:
    return {"versions": [{"status": s, "span": {"from": a, "to": b}} for s, a, b in versions]}


def problem(slug: str) -> dict[str, Any]:
    return {"id": "p", "asOf": DAY, "tgt": {"act": "b", "slug": slug}}


OLD = unit(("live", "2000-01-01", None))


def test_a_withheld_problem_is_gone_or_the_same() -> None:
    line = {"id": "p", "fingerprint": "f"}
    assert attention.withheld([line], {}) == ([], ["p"])
    assert attention.withheld([line], {"p": ("f", "signal")}) == ([], [])
    for found in (("g", "signal"), ("f", "probable")):
        assert len(attention.withheld([line], {"p": found})[0]) == 1
    assert attention.withheld([{"id": "p"}], {"p": ("f", "signal")})[0]  # no fingerprint


def test_a_repealed_provision_with_a_new_one_coming() -> None:
    dead = ("repealed", "2014-01-01", "2027-01-01")
    us = {"b": {"chl-1": unit(("live", "2000-01-01", "2014-01-01"), dead,
                              ("pending", "2027-01-01", None)), "chl-2": OLD}}  # fmt: skip
    assert attention.coming([problem("chl-1")], us) == [("p", "chl-1", "2027-01-01")]
    assert attention.coming([problem("chl-1/al-2")], us) == [("p", "chl-1", "2027-01-01")]
    assert attention.coming([problem("chl-2"), problem("chl-2/al-9"), problem("chl-3")], us) == []


def test_a_level_left_out() -> None:
    us = {"b": {k: OLD for k in ("chl-1", "chl-1/al-1", "chl-1/al-1/t-1", "chl-1/al-2")}}
    want = [("p", "chl-1/t-1", "chl-1/al-1/t-1")]
    assert attention.skipped([problem("chl-1/t-1")], us) == want
    us["b"]["chl-1/al-2/t-1"] = OLD  # two: not clear which
    assert attention.skipped([problem("chl-1/t-1")], us) == []
