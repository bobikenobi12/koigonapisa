# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs of the acts held back by one item (wave 12, rep17)."""

from __future__ import annotations

from pathlib import Path

import pytest

from murtvi.amend.engine import ActState, Change, Node, apply_group
from murtvi.export import build
from murtvi.model import Segment
from murtvi.parse.amending import NAMED_ROW, AmendOp, _Ctx, classify_text
from tests.test_engine_round3 import _apply, _state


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


def test_an_annex_of_the_pdf_takes_the_place_of_a_line_met_twice() -> None:
    """ДВ бр. 21/2020, ППЗМИП: „ВИЖ приложението“ stands under two declarations; each form goes
    in place of the line under its own title."""
    one, two = (
        "по чл. 42, ал. 2, т. 2 от ЗМИП",
        "по чл. 59, ал. 1, т. 3 от Закона за мерките срещу изпирането на пари",
    )
    lines = ["ДЕКЛАРАЦИЯ", one, "ВИЖ приложението", "Д Е К Л А Р А Ц И Я", two]
    lines += ["ВИЖ приложението", "Указания:"]
    got = build.with_pdf_annexes(146798, lines)
    assert "ВИЖ приложението" not in got and got[-1] == "Указания:"
    assert got[2].startswith("Долуподписаният/долуподписаната:")
    assert got[got.index(two) + 1] == "Долуподписаният/долуподписаната:"
    with pytest.raises(ValueError, match="found 0"):
        build.with_pdf_annexes(146798, lines[:4])


def test_words_changed_everywhere_reach_the_second_unit_under_a_number() -> None:
    """ППЗЛОД чл. 108: ДВ бр. 101/2003, § 129 left two ал. 5; „Навсякъде в правилника“ (бр.
    80/2010, § 45) changes the words in both, and in the second alone when only it has them."""
    st = _state(["Чл. 11. (1) Има бюджет."])
    _apply(st, ["§ 1. В чл. 11 се създава ал. 2:", "„(2) Първа станция.“"], "2019-01-01")
    _apply(st, ["§ 2. В чл. 11 се създава нова ал. 2:", "„(2) Друга станция и лесничейство.“"])
    steps = _apply(
        st,
        [
            "§ 3. Навсякъде в закона думата „станция“ се заменя със „стопанство“.",
            "§ 4. Навсякъде в закона думата „лесничейство“ се заменя с „поделение“.",
        ],
        "2021-01-01",
    )
    assert all(s.ok for s in steps)
    assert st.nodes["chl-11/al-2"].text == "Първа стопанство."
    assert [n.text for h in st.held for n in h.nodes] == ["Друга стопанство и поделение."]


def test_a_reading_puts_a_second_unit_under_a_number_an_older_law_gave() -> None:
    """ЗСВ чл. 37: „Създава се ал. 9“ (ДВ бр. 11/2020, § 8) four years after бр. 28/2016 gave
    ал. 9; nothing renumbers it, so with the reading's „second“ both stand."""
    from dataclasses import replace

    from murtvi.amend.engine import SECOND_NOTE, Change, apply_group
    from murtvi.amend.instructions import ops_for_act, split_instructions
    from tests.test_heldback_round1 import TITLE

    st = _state(["Чл. 11. (1) Първа.", "(2) Стара."])
    st.today = "2020-02-11"
    tops = split_instructions(
        [
            "ЗАКОН",
            "за изменение на Закона за примерните препратки",
            "§ 8. В чл. 11 се създава ал. 2:",
            "„(2) Нова.“",
        ]
    )
    (loc,) = ops_for_act(tops, own=True, target_title=TITLE)[0]
    ch = Change("amended", "zid", (), "§ 8")
    (step,) = apply_group(st, [(loc.op, ch)])
    assert not step.ok and not st.held
    (step,) = apply_group(st, [(replace(loc.op, note=SECOND_NOTE), ch)])
    assert st.nodes["chl-11/al-2"].text == "Стара."
    assert [n.text for h in st.held for n in h.nodes] == ["Нова."]


def test_the_forms_of_ppzni_are_whole_and_end_with_the_signature() -> None:
    """ППЗНИ, приложение № 1: „ВИЖ приложението“ on the pages of ДВ бр. 95/2020 and 80/2025;
    the form from its address to „Имена и длъжност“, its five секции in their order."""
    root = Path(__file__).resolve().parents[2] / "data" / "dvpdf" / "annex"
    for name in ("ppzni-pril-1-2020-95.txt", "ppzni-pril-1-2025-80.txt"):
        lines = (root / name).read_text("utf-8").splitlines()
        assert lines[0].startswith("ДО ИЗПЪЛНИТЕЛНИЯ ДИРЕКТОР")
        assert lines[-1].endswith("Имена и длъжност:")
        heads = [x.split(".")[0] for x in lines if x.startswith("Секция ")]
        assert [h.replace("І", "I") for h in heads] == [
            f"Секция {n}" for n in ("I", "II", "III", "IV", "V")
        ]


def test_a_new_point_and_the_old_one_moved_in_a_list_of_a_form() -> None:
    """ДВ бр. 53/2020, § 32 on ППЗАДС, приложение № 7е: „в подразделението „Прилагам следните
    документи:“ … 1. Създава се нова т. 12 … 2. Досегашната т. 12 става т. 13.“: both in the
    list the § names by its line, the old point moved before the new one takes its number."""
    annex = Segment(t="annex", n=7, s=6)
    st = ActState()
    for path, text in (
        ((annex,), "УВЕДОМЛЕНИЕ"),
        ((annex, Segment(t="row", n=1)), "Уведомявам за промени, както следва:"),
        ((annex, Segment(t="row", n=2)), "Прилагам следните документи:"),
        ((annex, Segment(t="row", n=2), Segment(t="item", n=12)), "други документи"),
    ):
        node = Node(path=path, text=text, lineage=st._fresh(), change=Change("enacted", "a"))
        st.nodes[node.slug] = node
    row = "Прилагам следните документи:"
    at = (annex, NAMED_ROW, Segment(t="item", n=12))
    ops = [
        AmendOp(kind="insert", unit="§ 32, т. 1", raw="Създава се нова т. 12:", targets=[at],
                payload=["„12. декларации от собствениците.“"], row=row),
        AmendOp(kind="renumber", unit="§ 32, т. 2", raw="Досегашната т. 12 става т. 13.",
                targets=[at], to=[(annex, NAMED_ROW, Segment(t="item", n=13))], row=row),
    ]  # fmt: skip
    steps = apply_group(st, [(op, Change("amended", "b")) for op in ops])
    assert all(s.ok for s in steps), [s.reason for s in steps]
    got = {n.slug: n.text for n in st.nodes.values() if n.path[-1].t == "item"}
    assert got == {"pril-7e/red-2/t-12": "декларации от собствениците.",
                   "pril-7e/red-2/t-13": "други документи"}  # fmt: skip


def test_words_after_a_point_keep_the_list_the_paragraph_names() -> None:
    """ДВ бр. 25/2019, § 38, т. 3 on ППЗАДС, приложение № 7а: „След т. 10 се добавя: „…““ is
    in the подразделение the § names, as т. 1 and 2 are."""
    ctx = _Ctx(path=(Segment(t="annex", n=7, s=1), NAMED_ROW), row="Прилагам документи:")
    (op,), _ = classify_text("3. След т. 10 се добавя:", ctx, unit="1",
                             payload=["„Предоставям следната информация:“."])  # fmt: skip
    assert op.note == "after the point" and op.row == "Прилагам документи:"
