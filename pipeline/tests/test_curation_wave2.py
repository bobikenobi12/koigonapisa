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


@pytest.mark.parametrize(
    ("words", "gone"),
    [
        # ДВ бр. 105/2005, § 79, ЗРТ
        ("думите „и бета“ се заличават и т. 3 се отменя", ["t-3"]),
        # ДВ бр. 71/2008, § 9, ЗМПВВППРБ чл. 115к
        ("думата „Алфа“ се заменя с „Гама“, думата „бета“ се заличава и т. 2 - 3 се отменят",
         ["t-2", "t-3"]),
        # ДВ бр. 20/2014, § 1, ППЗИНЗС чл. 7
        ("т. 1, буква „а“ след думата „а“ се добавя „и в“, а буква „б“ се отменя", ["t-1/b-b"]),
    ],
)  # fmt: skip
def test_a_repeal_after_another_command(words: str, gone: list[str]) -> None:
    st, steps = _run(
        ["Чл. 1. (1) Алфа и бета:", "1. едно:", "а) а;", "б) б;", "2. две;", "3. три."],
        [f"§ 1. В чл. 1, ал. 1{',' if words.startswith('т.') else ''} {words}."],
    )
    assert all(s.ok for s in steps)
    left = {"t-1", "t-1/b-a", "t-1/b-b", "t-2", "t-3"} - set(gone)
    assert {k.removeprefix("chl-1/al-1/") for k in _live(st) if k.count("/") > 1} == left


def test_a_repeal_in_the_text_that_became_a_paragraph() -> None:
    """ДВ бр. 56/2002, § 6, ЗМДТ чл. 1; ДВ бр. 17/2020, § 40, ЗТ (2013) чл. 128."""
    st, steps = _run(
        ["Чл. 1. Алфа:", "1. едно:", "а) а;", "б) б;", "в) в;", "2. две."],
        ["§ 1. В чл. 1 се правят следните изменения:", "1. Досегашният текст става ал. 1 и в нея "
         "в т. 1 буква „а“ и буква „б“ се отменят."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert set(_live(st)) == {"chl-1", "chl-1/al-1", "chl-1/al-1/t-1", "chl-1/al-1/t-1/b-v",
                              "chl-1/al-1/t-2"}  # fmt: skip


def test_the_conjunction_goes_not_the_word_before_it() -> None:
    """ДВ бр. 53/2014, § 51, т. 2 on ЗЗКИ, приложение № 1: „сигурност“ was deleted."""
    st, steps = _run(
        ["Чл. 1. Ползват ги службите за сигурност и службите за обществен ред."],
        ["§ 1. В чл. 1 съюзът „и“ след думата „сигурност“ се заличава, поставя се запетая и след "
         "думите „обществен ред“ се добавя „и отрядът“."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1"] == (
        "Ползват ги службите за сигурност, службите за обществен ред и отрядът."
    )


def test_the_second_verb_left_out() -> None:
    """ДВ бр. 109/2007, § 10, т. 14 on ЗЗКИ чл. 134, ал. 1."""
    st, steps = _run(
        ["Чл. 1. Актовете се съставят от длъжности лица, а постановленията – от ръководителя."],
        ["§ 1. В чл. 1 думата „длъжности“ се заменя с „длъжностни“, а думите „от ръководителя“ с "
         "„от председателя“."],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1"] == (
        "Актовете се съставят от длъжностни лица, а постановленията – от председателя."
    )


def test_a_paragraph_created_in_the_renumbered_article() -> None:
    """„Досегашният чл. 24а става чл. 24ж и в него се създава ал. 8“ (ДВ бр. 54/2012, § 8, ЗАДС)."""
    st, steps = _run(
        ["Чл. 24а. (1) А.", "(2) Б."],
        ["§ 1. Досегашният чл. 24а става чл. 24ж и в него се създава ал. 3:", "„(3) В.“"],
    )
    assert all(s.ok for s in steps)
    assert _live(st)["chl-24zh/al-3"] == "В."


def test_a_sentence_added_after_the_letters() -> None:
    """ДВ бр. 12/2022, § 2, т. 11 on ЗАДС чл. 4, т. 38: the sentences that close the point stand
    after its letters."""
    st, steps = _run(
        ["Чл. 1. По този закон:", "38. „малка“ е тази, която:", "а) е една;", "б) е сама. Не е "
         "малка тази, която е дъщерна."],
        ["§ 1. В чл. 1, т. 38 накрая се създава изречение пето: „Счита се произведеното.“"],
    )  # fmt: skip
    assert all(s.ok for s in steps)
    assert _live(st)["chl-1/t-38/b-b"] == (
        "е сама. Не е малка тази, която е дъщерна. Счита се произведеното."
    )
