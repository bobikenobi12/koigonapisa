# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The spaces ДВ's page lost between words (``lost_spaces``), put back in the text that is shown."""

from __future__ import annotations

from types import SimpleNamespace as Space
from typing import Any

import pytest

from murtvi.export.build import space_texts
from murtvi.parse.normalize import lost_spaces


@pytest.mark.parametrize(
    ("said", "read"),
    [
        ("по чл.137, ал.1 и т.2", "по чл. 137, ал. 1 и т. 2"),  # ДОПК чл. 140, ИК чл. 137
        ("(т.2.2 на Бюджета)", "(т. 2.2 на Бюджета)"),
        ("изм., бр.105 от 2006 г.", "изм., бр. 105 от 2006 г."),
        ("по смисъла на§ 1, ал. 1", "по смисъла на § 1, ал. 1"),  # ЗДКИСДПКИ ДР § 1, т. 47
        ("по §4а и Регламент (ЕС) №651/2014", "по § 4а и Регламент (ЕС) № 651/2014"),
        ("лице,което", "лице, което"),  # ТЗ чл. 57
        ("по чл. 7б,ал. 1,включително", "по чл. 7б, ал. 1, включително"),
        ("(обн.,ДВ, бр. 29 от 1969 г.;изм.и доп.)", "(обн., ДВ, бр. 29 от 1969 г.; изм. и доп.)"),
        ("на чл. 5,6, чл. 7", "на чл. 5, 6, чл. 7"),  # ЗОАРАКСД чл. 30, ал. 3
        ("по ал. 1, т.3,4 и 5", "по ал. 1, т. 3, 4 и 5"),
        ("ниво на риск –не са", "ниво на риск – не са"),  # ППЗЗДН, приложение № 5
        ("лица—за своя сметка", "лица — за своя сметка"),
        ("служители— по закона", "служители — по закона"),
        ("т. 1– 3", "т. 1 – 3"),
        ("сигурност–за председателя", "сигурност – за председателя"),
        ("по ал. 3 -лишаване; чл. 163 -167а", "по ал. 3 - лишаване; чл. 163 - 167а"),
        ("„Наето лице“е всяко лице", "„Наето лице“ е всяко лице"),
        ("не по-късно от14 дни, ал. 1 и2", "не по-късно от 14 дни, ал. 1 и 2"),
        ("31 декември 2015г., 12 май 2005 г.относно",
         "31 декември 2015 г., 12 май 2005 г. относно"),
        ("войниците(матросите) по Регламент(ЕО)1013/2006",
         "войниците (матросите) по Регламент (ЕО) 1013/2006"),
        ("инциденти.На територията", "инциденти. На територията"),
    ],
)  # fmt: skip
def test_a_lost_space_is_put_back(said: str, read: str) -> None:
    assert lost_spaces(said) == read
    assert lost_spaces(read) == read
    assert said.replace(" ", "") == read.replace(" ", "")


@pytest.mark.parametrize(
    "text",
    [
        "2,5 на сто; 0,05 mg/l; 1 500,50 лв.; от 2,0 до 3,5; -5 °C; 10,5–12,5 м",
        "1.2.3 и 4.6.1.; т. 2.2; 12.05.2026 г.; 10.30 ч.",
        "по чл. 2,5 % и по ал. 2,5 на сто; т. 10; т. 2,5; 5 т. 2,5",
        "на адрес info@чл.5.bg, www.т.1.bg и https://dv.parliament.bg/чл.5,ал.2",
        "e-justice.europa.eu, portal.egov.bg/стр.5",
        "чл. 796га; приложение № 5ба; чл. 169г. и чл. 2015г",
        "т.нар., т.е., и т.н., и др., ул., гр.София, 2007/46/ЕО",
        "най–малко; справка–декларация; заместник–председател; Финансово–счетоводно",
        "14 -дневен срок; контролно -пропускателни; с наставка -ов или -ев; дву- и тристранен",
        "учредителя(ите), (ре)финансирана, бис(хлорметил) етер; предприятието1. Определение",
        "129-с; 131 – н,о,п,р; 269 – а,б,в,г; О,О-диетил; N,N-диметил",
        "„бакалавър“/“магистър“; КАТ – “Пътна полиция“; ред „Х“-а",
        "ЧЧ:СС; 1–4; 33–40; 2710 19 61 | -2710 20 31",
    ],
)
def test_what_is_written_together_stays(text: str) -> None:
    assert lost_spaces(text) == text


def test_every_version_and_heading_is_spaced_and_nothing_else() -> None:
    def rec(text: str, heading: str | None = None) -> Any:
        return Space(node=Space(text=text, heading=heading, status="live"))

    a, b, c = rec("по чл.5"), rec("", "Части,които"), rec("ал.1")
    hist: Any = Space(versions={"x": [a, b]}, parallel={"y": [c]},
                      final=Space(nodes={"x": b.node}))  # fmt: skip
    space_texts(hist)
    assert [r.node.text for r in (a, b, c)] == ["по чл. 5", "", "ал. 1"]
    assert b.node.heading == "Части, които" and {r.node.status for r in (a, b, c)} == {"live"}
