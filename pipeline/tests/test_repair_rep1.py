# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs of acts already read that did not pass (31.12.2026)."""

from __future__ import annotations

from typing import Any

from murtvi.bulk import census, recipes
from murtvi.bulk.recipes import _noted_rulings


def test_the_rulings_a_history_note_names() -> None:
    note = (
        "(обн., ДВ, бр. 77 от 1991 г.; изм., бр. 9 от 2011 г.; Решение № 4 на Конституционния "
        "съд от 2011 г. – бр. 36 от 2011 г.; изм., бр. 45 от 2005 г. - Решение № 5 на "
        "Конституционния съд от 2005 г., бр. 38 от 2012 г.)"
    )
    assert _noted_rulings(note) == {(4, 36, 2011), (5, 45, 2005)}


def test_a_ruling_the_note_names_by_number_that_writes_the_act_short() -> None:
    """КС Решение № 4/2011 (idMat 49568) on § 19 of the Изборен кодекс, which changed ЗМСМА."""
    r: dict[str, Any] = {
        "id_mat": 49568,
        "id_obj": 1,
        "date": "2011-05-10",
        "number": 36,
        "year": 2011,
        "kind": "ks",
        "title": "Решение № 4 от 4 май 2011 г. по конституционно дело № 4 от 2011 г.",
        "dispositive": ["Обявява за противоконституционен § 19 от преходните разпоредби."],
    }

    def got(note: str) -> list[int]:
        a = census.Act(key="закон за местното самоуправление", base=(77, 1991), kind="zakon")
        a.names.add("Закона за местното самоуправление и местната администрация")
        a.last_note = ("2012-01-01", note)
        g = recipes.generate(a, {49568: r}, [r], through="2026-12-28")
        return [e["idMat"] for e in g.amendments]

    named = "Решение № {} на Конституционния съд от 2011 г. – бр. 36 от 2011 г.; изм., бр. 38"
    assert got(named.format(4)) == [49568]
    assert got(named.format(5)) == []  # another ruling of the issue
    assert got("изм., бр. 36 от 2011 г.") == []
    r["dispositive"] = ["Отхвърля искането за противоконституционност на § 19."]
    assert got(named.format(4)) == []


def test_a_text_whose_later_paragraphs_wait_keeps_its_own_last_quote() -> None:
    """ДВ бр. 106/2023, § 3 (ЗКПО чл. 5): ал. 6 ends in „… част пета „а“.“, ал. 7 – 10 wait."""
    from murtvi.amend.engine import strip_outer_quotes
    from murtvi.amend.instructions import Instruction, Located
    from murtvi.export.build import _split_insert
    from murtvi.legal.paths import parse_slug
    from murtvi.parse.amending import AmendOp

    six = "„(6) Печалбите се облагат в случаите по част пета „а“."
    paras = [parse_slug("chl-5/al-6"), parse_slug("chl-5/al-7")]
    op = AmendOp(
        kind="insert", unit="§ 3", raw="", targets=paras,
        payload=[six, "(7) Дейността се облага.“"],
    )  # fmt: skip
    order = Instruction(path=(), text="", line=1)
    loc = Located(op, order, order)
    first, later = _split_insert(loc, [(paras[1], ("2027-01-01", "от 2027-01-01"))])
    assert strip_outer_quotes(first.op.payload) == [six[1:]]
    assert strip_outer_quotes(later.op.payload) == ["(7) Дейността се облага."]
