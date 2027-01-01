# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The §§ of an amending law that are its own: none may be lost, none of them be taken for an
amendment."""

from __future__ import annotations

from murtvi.export.own_provisions import AMENDS, IN_FORCE, OWN, gaps, provisions, tags

LAW = [
    "ЗАКОН за изменение и допълнение на Закона за опазване на околната среда",
    "§ 1. В чл. 93 се правят следните изменения:",
    "1. Алинея 1 се отменя.",
    "2. Създава се ал. 9:",
    "„(9) Заварените процедури се прекратяват.“",
    "Преходни и заключителни разпоредби",
    "§ 2. Текущите процедури, по които е внесено искане до влизането в сила на този закон, се "
    "довършват по досегашния ред.",
    "§ 3. (1) Министърът създава съвет.",
    "(2) Съветът приема правила в срок до 6 месеца от влизането в сила на закона.",
    "§ 4. Законът влиза в сила от 1 януари 2018 г.",
    "Законът е приет от 43-то Народно събрание.",
]


def _fates(lines: list[str]) -> list[tuple[str, str]]:
    return [(p.label, p.fate) for p in provisions(lines)]


def test_each_paragraph_has_one_fate_and_dv_s_words() -> None:
    got = provisions(LAW)
    assert [(p.label, p.fate) for p in got] == [
        ("§ 1", AMENDS), ("§ 2", OWN), ("§ 3", OWN), ("§ 4", IN_FORCE),
    ]  # fmt: skip
    assert got[0].text == ""  # its words are in the act
    assert got[1].text == LAW[6]
    assert got[1].tags == ["pending-cases"]
    assert got[2].text == "\n".join(LAW[7:9])  # the closing formula is not of § 4, nor of § 3
    assert got[3].text == LAW[9]
    assert got[1].zone == "pzr"
    assert gaps(got) == []


def test_inner_quotes_that_do_not_close() -> None:
    # ДВ бр. 39/2003: „думите „Фонд „Х“ се заменят“ closes one quote of two
    line = "§ 1. В чл. 30, ал. 1 думите „Фонд „Пътна инфраструктура“ се заменят с „Агенцията“."
    assert _fates([line]) == [("§ 1", AMENDS)]


def test_a_repeal_with_a_rule_of_its_own_is_shown() -> None:
    # idMat 171269
    lines = [
        "§ 1. (1) Законът за ипотечните облигации (обн., ДВ, бр. 83 от 2000 г.) се отменя.",
        "(2) За издадените до влизането в сила на този закон ипотечни облигации се прилага "
        "досегашният ред.",
    ]
    (one,) = provisions(lines)
    assert one.fate == OWN
    assert "(2) За издадените" in one.text


def test_a_paragraph_run_on_after_the_new_text() -> None:
    # ДВ бр. 67/2003, § 76 and § 77 on one line
    lines = [
        "§ 76. Член 169 се изменя така:",
        "„Чл. 169. Размерът се определя с процент, одобрен от комисията.“ § 77. Създава се чл. 169а:",
        "„Чл. 169а. Договорът се сключва писмено.“",
        "§ 78. Заварените договори запазват действието си.",
    ]
    got = provisions(lines)
    assert [(p.label, p.fate) for p in got] == [("§ 76", AMENDS), ("§ 77", AMENDS), ("§ 78", OWN)]


def test_a_lost_paragraph_is_named() -> None:
    lines = ["§ 1. Член 5 се отменя.", "§ 3. Заварените договори запазват действието си."]
    assert gaps(provisions(lines)) == ["§ 3 after § 1"]


def test_a_tag_only_orders() -> None:
    assert tags("Министърът на финансите дава указания.") == []
    assert tags("Законът се прилага за договори, възникнали след 1 януари 2020 г.") == [
        "applies-from"
    ]
