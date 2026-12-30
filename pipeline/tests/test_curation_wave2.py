# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Curation, wave 2 (docs/SCALE.md, „What „curated“ means“): what reading the most cited acts
against ДВ found. Each rule with the ДВ wording that called for it."""

from __future__ import annotations

import pytest

from tests.test_curation_wave1 import _run
from tests.test_heldback_round1 import _live


def test_a_sentence_repealed_after_a_renumbering() -> None:
    """ДВ бр. 18/2003, § 32, т. 1 on ЗННД чл. 69: the repeal was dropped without a word."""
    st, steps = _run(
        ["Чл. 1. Съветът има трима членове. Избира се всеки."],
        ["§ 1. В чл. 1 се правят следните изменения и допълнения:", "1. Досегашният текст става "
         "ал. 1 и в нея изречение второ се отменя.", "2. Създава се ал. 2:", "„(2) Нова.“"],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/al-1"] == "Съветът има трима членове."
    assert _live(st)["chl-1/al-2"] == "Нова."


@pytest.mark.parametrize(
    ("words", "left"),
    [
        ("последното изречение се отменя", "Едно. Две."),
        ("второто изречение се отменя", "Едно. Три."),
        ("изречение второ и трето се отменят", "Едно."),
        ("изречения първо, второ и трето се отменят", ""),
    ],
)
def test_the_sentence_is_repealed_not_the_paragraph(words: str, left: str) -> None:
    st, steps = _run(
        ["Чл. 1. (1) Едно. Две. Три.", "(2) Друго."], [f"§ 1. В чл. 1, ал. 1 {words}."]
    )
    assert all(s.ok for s in steps)
    assert _live(st).get("chl-1/al-1", "") == left
    assert _live(st)["chl-1/al-2"] == "Друго."
