# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs of the acts held back by one item (wave 12, rep17)."""

from __future__ import annotations

import pytest

from murtvi.export import build


def test_an_annex_of_the_pdf_goes_after_the_line_its_entry_names(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """ДВ бр. 77/2005, ЗООС: one note for two annexes, under the first; приложение № 2 is put in
    after its own heading and the note stays where it is."""
    lines = [
        "§ 98. Приложение № 1 се изменя така:",
        "„Приложение № 1 към чл. 92, т. 1",
        "(Забележка на редакцията: виж приложенията в PDF-а на броя)",
        "§ 99. Приложение № 2 се изменя така:",
        "„Приложение № 2 към чл. 93, ал. 1, т. 1 и 2",
        "“",
        "§ 100. Приложение № 3 се изменя така:",
    ]
    got = build.with_pdf_annexes(863, lines)
    assert got[:5] == lines[:5] and got[-2:] == lines[-2:]
    assert got[5] == "Инвестиционни предложения"
    assert "д) паркове със специално предназначение." in got
    with pytest.raises(ValueError, match="found 0"):
        build.with_pdf_annexes(863, lines[:4])
