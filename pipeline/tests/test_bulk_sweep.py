# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The sweep of the issue PDFs of 1989 – 2002 (bulk.sweep): what it reads of an issue."""

from murtvi.bulk.sweep import paragraphs, read_text

ISSUE = """УКАЗ № 142
На основание чл. 98, т. 4 от Конституцията на Република България
ПОСТАНОВЯВАМ:
Да се обнародва в „Държавен вестник“ Законът
за обявяване на комуни-
стическия режим в България за престъпен, приет от ХХХVІІІ Народно събрание
на 26 април 2000 г.

§ 5. Този закон отменя:
1. Закона за наемните отношения (обн., ДВ, бр. 53 от 1969 г.; изм., бр. 6 от 1992 г.);
"""


def test_acts_mentions_repeals() -> None:
    got = read_text(ISSUE)
    assert got["acts"] == ["Закон за обявяване на комунистическия режим в България за престъпен"]
    (m,) = got["mentions"]
    assert (m["key"], m["role"]) == ("закон за наемните отношения", "repeal")
    assert "Закона за наемните отношения" in got["repeals"][0]


def test_paragraphs_join_broken_words() -> None:
    assert paragraphs(["за обявяване на комуни-", "стическия режим", "", "§ 1. А"]) == [
        "за обявяване на комунистическия режим",
        "§ 1. А",
    ]
