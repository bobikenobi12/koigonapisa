# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""``materials/<id>.json``: an amending text once, whatever number of acts it amends, and no § of
it lost in silence."""

from __future__ import annotations

import pytest

from murtvi.export import build, materials
from murtvi.model import DvIssue

DV = DvIssue(year=2017, number=12, date="2017-02-03")
LINES = [
    "§ 1. Член 5 се отменя.",
    "Преходни и заключителни разпоредби",
    "§ 2. Заварените процедури се довършват по досегашния ред.",
    "§ 3. Законът влиза в сила от 1 януари 2018 г.",
]


def _read(source: str, id_mat: int, lines: list[str] = LINES) -> materials.Read:
    return materials.read(
        source, DV, lines, title="ЗИД на ЗООС", url="https://dv.parliament.bg/x", id_mat=id_mat
    )


def test_one_file_for_a_text_that_amends_two_acts() -> None:
    reads = [_read("zid-a", 111), _read("zid-b", 111)]
    named = materials.ids(reads)
    (one,) = materials.files(reads, named).values()
    assert one.id == "111"
    assert one.dv == "12/2017"
    assert one.sections == 3
    assert [(s.label, s.kind, s.tags) for s in one.own] == [
        ("§ 2", "own", ["pending-cases"]),
        ("§ 3", "in-force", None),
    ]


def test_texts_from_a_pdf_are_counted_in_their_issue() -> None:
    other = ["§ 4. Заварените договори запазват действието си."]
    named = materials.ids([_read("a", 0), _read("b", 0, other), _read("c", 0)])
    assert sorted(named.values()) == ["pdf-12-2017-1", "pdf-12-2017-2"]


def test_a_text_with_no_section_of_its_own_has_no_file() -> None:
    assert materials.ids([_read("a", 5, ["§ 1. Член 5 се отменя."])]) == {}


def test_a_lost_section_stops_the_export() -> None:
    lost = _read("a", 7, [LINES[0], LINES[3]])
    with pytest.raises(ValueError, match="§ 3 after § 1"):
        materials.check([lost], {})
    materials.check([lost], {"7": {"§ 3 after § 1": "ДВ has no § 2"}})
    # an issue's PDF: only the §§ on our act are cut, so the first number may be any
    assert _read("a", 0, LINES[2:]).gaps == ()


def test_a_text_we_hold_in_part_says_so() -> None:
    def part(r: materials.Read) -> tuple[int, bool | None]:
        (m,) = materials.files([r], materials.ids([r])).values()
        return m.sections, m.part

    assert part(_read("a", 7)) == (3, None)
    # cut from an issue's PDF: what we hold is counted, and the law may have more
    assert part(_read("a", 0, LINES[2:])) == (2, True)
    # ДВ's page lacks a §
    assert part(_read("a", 7, [LINES[0], LINES[3]])) == (2, True)


def test_a_reading_that_takes_a_section_away_is_not_of_the_print() -> None:
    text = "§ 34. Член 55 се измнея така.\n§ 35. Раздел V става раздел VI."
    reads = [
        {"was": "измнея", "read": "изменя"},
        {"was": "\n§ 35. Раздел V става раздел VI.", "read": ""},
        {"was": "what the one before made", "read": ""},
    ]
    assert build._read_printed(text, reads) == text.replace("измнея", "изменя")
