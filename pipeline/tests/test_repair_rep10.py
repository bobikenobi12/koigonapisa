# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs of wave 11 after the sample readers' faults (rep10)."""

from __future__ import annotations

import pytest

from murtvi import config
from murtvi.parse.amending import _Ctx, classify_text, extract_in_force, unread_in_force
from murtvi.parse.dvpdf import repair_words
from murtvi.parse.structure import parse_structure
from murtvi.timeline import in_force_date


def test_the_letter_three_is_point_3() -> None:
    act = parse_structure([
        "ЗАКОН", "за ордените", "Чл. 7. (1) Орденът има степени.", "(2) Знаците са:",
        "1. първа степен - златен кръст;", "2. втора степен - сребърен кръст;",
        "З.трета степен - бронзов кръст.", "Чл. 8. З. Иванов е автор на знака.",
    ])[0]  # fmt: skip
    by = {u.slug: " ".join(u.text_lines) for u in act.units}
    assert by["chl-7/al-2/t-3"] == "трета степен - бронзов кръст."
    assert by["chl-7/al-2/t-2"].endswith("сребърен кръст;")
    assert by["chl-8"].startswith("З. Иванов")


@pytest.mark.parametrize(
    ("text", "anchor"),
    [
        ("В чл. 2, ал. 4 запетаята след думата „кметове“ и текстът до края се заличават.",
         "кметове"),
        ("В чл. 71, ал. 5 запетаята след думите „учене време“ и текстът докрая се заличават.",
         "учене време"),
    ],
)  # fmt: skip
def test_the_comma_and_the_text_to_the_end(text: str, anchor: str) -> None:
    ops, _ = classify_text(text, _Ctx())
    assert [(o.kind, o.anchor, o.note) for o in ops] == [("delete-words", anchor, "to end")]


def test_words_replaced_and_the_text_to_the_end() -> None:
    ops, _ = classify_text(
        "В чл. 5, ал. 1 думата „общностна“ се заменя с „съюзна“, думите „индивидуализиращи "
        "данни“ се "
        "заменят с „индивидуални данни“ и текстът докрая се заличава.", _Ctx())  # fmt: skip
    assert [(o.kind, o.old or o.anchor, o.new) for o in ops] == [
        ("replace-words", "общностна", "съюзна"),
        ("delete-words", "индивидуализиращи данни", None),
        ("replace-words", "индивидуализиращи данни", "индивидуални данни"),
    ]


def _law(*secs: str) -> list[str]:
    return ["ЗАКОН", "за изменение на Закона за водите", "§ 1. В чл. 1 думата „а“ се заличава.",
            "Заключителни разпоредби", *secs]  # fmt: skip


@pytest.mark.parametrize(
    ("clause", "issue", "day"),
    [
        ("от обнародването му в „Държавен вестник“", "1991-12-19", "1991-12-19"),
        ("в деня на обнародването му в „Държавен вестник“", "2016-07-05", "2016-07-05"),
        ("три месеца след деня на обнародването му", "2007-07-06", "2007-10-07"),
        ("два месеца след датата на обнародването му", "2020-11-27", "2021-01-28"),
        ("в едногодишен срок от обнародването му", "2018-12-11", "2019-12-12"),
        ("от 1-во число на месеца, следващ месеца на обнародването му", "2024-01-30", "2024-02-01"),
        ("от датата на присъединяването на Република България към Европейския съюз", "2005-12-29",
         "2007-01-01"),
        ("от 1 януари от 2005 г.", "2004-10-08", "2005-01-01"),
    ],
)  # fmt: skip
def test_commencement_forms(clause: str, issue: str, day: str) -> None:
    act = parse_structure(_law(f"§ 2. Законът влиза в сила {clause}."))[0]
    (o,) = extract_in_force(act)
    assert not o.targets
    assert in_force_date(issue, o.in_force_rule, o.in_force)[0] == day
    assert unread_in_force(act) == []


@pytest.mark.parametrize(
    "clause",
    ["6 месеца след влизането му в сила", "в 6-месечен срок след влизането в сила на този закон",
     "в срок 6 месеца от влизането в сила на закона"],
)  # fmt: skip
def test_a_term_from_the_laws_own_day(clause: str) -> None:
    act = parse_structure(_law(f"§ 2. Параграф 1 влиза в сила {clause}."))[0]
    (o,) = extract_in_force(act)
    assert o.in_force_rule == "promulgation+3d+6m"


def test_a_clause_no_rule_reads_is_named() -> None:
    act = parse_structure(_law(
        "§ 2. Законът влиза в сила от деня на обнародването му, с изключение на § 1, който влиза в "
        "сила след постановяване на положително решение от Европейската комисия.",
    ))[0]  # fmt: skip
    (o,) = unread_in_force(act)
    assert [(t[0].t, t[0].n) for t in o.targets] == [("sec", 1)]
    other = parse_structure(
        _law("§ 2. Дружеството уведомява за датата, от която влиза в сила договорът.")
    )
    assert unread_in_force(other[0]) == []


def test_a_hyphen_of_the_word_lost_at_a_lines_end() -> None:
    line = "определя заместникпредседател и жилищноспестовни влогове"
    fixed = repair_words(line, config.data_dir() / "dvpdf/repairs.json")
    # ДВ itself prints „жилищноспестовни“ as one word: that stays
    assert fixed == "определя заместник-председател и жилищноспестовни влогове"
