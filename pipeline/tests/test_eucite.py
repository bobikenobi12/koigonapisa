# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""EU citations: the cases shared with the site's reader (data/citation-cases/eu.json)."""

from __future__ import annotations

import json

import pytest

from murtvi.config import repo_root
from murtvi.legal.eucite import celex_of, find_eu_citations

CASES = json.loads((repo_root() / "data/citation-cases/eu.json").read_text(encoding="utf-8"))[
    "cases"
]


def test_the_cases_are_there():
    assert len(CASES) > 40


@pytest.mark.parametrize("case", CASES, ids=lambda c: f"{c['from']}: {c['text'][:40]}")
def test_shared_cases(case):
    found = [
        {"kind": c.kind, "year": c.year, "number": c.number, "celex": c.celex}
        | ({"alt": c.alt} if c.alt else {})
        for c in find_eu_citations(case["text"])
    ]
    assert found == case["acts"]


def test_label_and_place_of_each_act_of_a_list():
    text = "за изменение на директиви 97/7/ЕО, 98/27/ЕО и 2002/65/ЕО на Европейския парламент"
    found = find_eu_citations(text)
    assert [c.label for c in found] == [
        "Директива 97/7/ЕО",
        "Директива 98/27/ЕО",
        "Директива 2002/65/ЕО",
    ]
    assert [text[c.start : c.end] for c in found] == ["97/7/ЕО", "98/27/ЕО", "2002/65/ЕО"]


@pytest.mark.parametrize(
    ("text", "celex", "alt"),
    [
        ("Регламент (ЕС) № 2016/679", "32016R0679", None),
        ("Регламент (ЕС) 679/2016", "32016R0679", None),
        ("Решение № 87/95/ЕИО", "31995D0087", "31987D0095"),
        ("Решение 87/95/ЕИО", "31987D0095", "31995D0087"),
        ("Регламент (ЕС) 2016/2031", "32016R2031", None),
        ("Регламент (ЕС) № 2016/2031", "32016R2031", None),
        ("Регламент (ЕО) № 1999/2000", "32000R1999", None),
        ("Директива 95/96/ЕО", "31995L0096", None),
        ("РЕГЛАМЕНТ (EC) 2016/679", "32016R0679", None),
        ("Директива 95/12/EО", "31995L0012", None),
        ("за отмяна на Рамково решение 2008/977/ПВР на Съвета", "32008F0977", None),
        ("на директивата (ЕС) 2016/680", "32016L0680", None),
    ],
)
def test_forms(text, celex, alt):
    (c,) = find_eu_citations(text)
    assert (c.celex, c.alt) == (celex, alt)


@pytest.mark.parametrize(
    "text",
    [
        "Решение № 5/2010 на Министерския съвет",
        "Решение № 12 от 2010 г. на Конституционния съд",
        "Регламент 1/2003",
        "Директива 12/34",
        "регламент (ЕС) 0/2016",
        "Регламент (ЕС) № 123/456",
        "Регламент (ЕС) 2016/679/5",
        "с решение 2010/261 от протокол",
        "регламентирани в българското законодателство",
    ],
)
def test_not_an_eu_act(text):
    assert find_eu_citations(text) == []


def test_a_list_stops_at_what_is_not_an_eu_act():
    assert [c.celex for c in find_eu_citations("Директива 2004/18/ЕО и 5/2010")] == ["32004L0018"]
    assert [c.celex for c in find_eu_citations("Регламент (ЕС) 2016/679 използва")] == [
        "32016R0679"
    ]
    assert celex_of("L", 1995, 46) == "31995L0046"
