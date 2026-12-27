# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Amendments of pre-2003 issues that were lost: the reader refused or misread the issue."""

from pathlib import Path

from murtvi.bulk import pre2003 as pre
from murtvi.export.build import _named_short
from murtvi.model import DvIssue
from murtvi.parse.ks import ks_ops

# ДВ бр. 38/2001, КС Решение № 7/2001
RULING = [
    "Р Е Ш И :",
    "Обявява за противоконституционна разпоредбата на § 6 ПЗР на ЗДС (обн., ДВ, бр. 44 от "
    "1996 г.; изм., бр. 104 от 1996 г., бр. 55, 61, 117 от 1997 г.).",
    "Председател: Христо Данов",
]


def test_a_ruling_that_names_the_law_by_its_abbreviation() -> None:
    ours = DvIssue(year=1996, number=44, date="1996-05-21")
    other = DvIssue(year=2007, number=78, date="2007-09-28")
    assert _named_short(RULING, "Закон за държавната собственост", ours) == "ЗДС"
    # the Закон за дипломатическата служба is ЗДС too: another promulgation
    assert _named_short(RULING, "Закон за дипломатическата служба", other) is None
    (op,) = ks_ops(RULING, ["Закона за държавната собственост", "ЗДС"])
    assert op.kind == "repeal" and op.note == "ks-voided"
    assert (op.targets[0][0].n, op.targets[0][0].zone) == (6, "pzr")
    b = pre.Block(0, 0, 2, "Решение № 7 от 10 април 2001 г.", True, kind="ks")
    assert pre.amends(b, RULING, {"здс (обн., дв, бр. 44 от 1996"})
    assert not pre.amends(b, RULING, {"здс (обн., дв, бр. 78 от 2007"})


def test_the_issue_number_before_the_word() -> None:
    assert pre.names_issue("ДЪРЖАВЕН ВЕСТНИК 111\n\nБРОЙ\n\nСофия\n", 111)
    assert not pre.names_issue("ДЪРЖАВЕН ВЕСТНИК 111\n\nБРОЙ\n\nСофия\n", 11)


def test_an_issue_with_a_hand_text_keeps_its_column_reading() -> None:
    """ДВ бр. 93/1998: ЗБДС is read by hand; the Закон за далекосъобщенията, whose §§ amend
    ЗДС and ЗОС, only passes its checks in column order."""
    hand = [pre.HandText("x.txt", "Законът за X", "УКАЗ № 1\n§ 1. Текст.", "")]
    rd = pre.Reader(None, [], text_of=lambda p: "", text_columns=lambda p: "Чл. 7. Колони.")  # type: ignore[arg-type]
    ip = pre.IssuePdf(93, 1998, "1998-08-11", 5389, text_layer=True, hand=True)
    key = (93, 1998)
    rd._path[key], rd._hand[key] = Path("x.pdf"), hand
    rd._variants[key] = [pre.hand_variant(hand, rd._variant("Чл. 1. Ред."))]
    assert rd.variants(ip) == 2
    raw, _, bs = rd._get(ip, 1)
    assert "Чл. 7. Колони." in raw and [b.hand for b in bs] == [True]
