# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The annexes of ППЗДДС: one instruction read as several changes of words, a part of an annex
without a heading, a list of annexes each with its own article."""

from types import SimpleNamespace

import pytest

from murtvi.amend.engine import _balance_quotes
from murtvi.amend.instructions import Located, ops_for_act, split_instructions
from murtvi.export import build
from murtvi.parse.amending import WORDS_READ, AmendOp, _annex_list

READ = [
    {"instruction": "§ 27", "reason": "two rows", "words": [
        {"old": "01-30 | чл. 82, ал. 2 – 5", "new": "01-30 | чл. 82, ал. 2 – 6"},
        {"targets": ["pril-13"], "old": "Код „А", "new": "Код „Б", "heading": True}]},
    {"instruction": "§ 28", "reason": "the letters under it are read", "words": []},
]  # fmt: skip


def _located(lines: list[str]) -> list[Located]:
    located, _ = ops_for_act(split_instructions(lines), own=True, target_title="Правилник")
    return located


def test_one_instruction_read_as_several_changes(monkeypatch: pytest.MonkeyPatch) -> None:
    """ДВ бр. 25/2020, § 27 on приложение № 12: words that stand in other rows too."""
    monkeypatch.setattr(build, "_text_readings", lambda *_: {1: READ})
    src = SimpleNamespace(id_mat=1, url="", title="")
    lines = ["§ 27. В приложение № 12 в колона 2 думите „чл. 82, ал. 2 – 5“ се заменят с "
             "„чл. 82, ал. 2 – 6“.", "§ 28. В приложение № 15 в секция 1:"]  # fmt: skip
    got = [y.op for x in _located(lines) for y in build._override(x, src, None)]  # type: ignore[arg-type]
    assert [(o.kind, o.targets[0][0].n, o.old, o.new, o.heading) for o in got] == [
        ("replace-words", 12, READ[0]["words"][0]["old"], READ[0]["words"][0]["new"], False),  # type: ignore[index]
        ("replace-words", 13, "Код „А", "Код „Б", True),
    ]
    assert all(WORDS_READ in (o.note or "") for o in got)


def test_a_readers_words_keep_their_quotation_marks() -> None:
    op = AmendOp(kind="replace-words", unit="§ 1", raw="", old="а", new="секция „Код „ВОД“")
    assert _balance_quotes(op) == "секция „Код „ВОД““"
    op.note = WORDS_READ
    assert _balance_quotes(op) == "секция „Код „ВОД“"


def test_a_part_of_an_annex_without_a_heading(monkeypatch: pytest.MonkeyPatch) -> None:
    """ДВ бр. 1/2015, § 23: a column set into a table that only the PDF prints."""
    part = {"instruction": "§ 23", "unit": "pril-10/kol-8a", "text": ["Доставка"], "reason": "x"}
    monkeypatch.setattr(build, "_text_readings", lambda *_: {1: [part]})
    (op,) = [x.op for x in build.annex_parts_read(1, _located(
        ["§ 23. В приложение № 10 след колона 8 се създава колона 8а."]))]  # fmt: skip
    assert op.payload == ["", "Доставка"]


def test_annexes_listed_each_with_its_article() -> None:
    """ДВ бр. 101/2006, § 41."""
    got = _annex_list("Приложение № 10 към чл. 113, ал. 2, приложение № 11 към чл. 113, ал. 3 и "
                      "приложение № 12 към чл. 113, ал. 4")  # fmt: skip
    assert got is not None
    assert [s.n for s in got] == [10, 11, 12]
