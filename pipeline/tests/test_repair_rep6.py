# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repair rep6: „Навсякъде в закона думите „X“ се заменят с „Y““ where the act has X in a form
the instruction does not list."""

from __future__ import annotations

import itertools
from typing import Any

from murtvi.amend.engine import Change, apply_group
from murtvi.amend.forms import quoted, same_words
from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.model import Segment
from tests.test_curation_wave10 import _script
from tests.test_heldback_round1 import TITLE, _live, _ok, _run


def test_everywhere_also_in_the_form_the_list_leaves_out() -> None:
    """ДВ бр. 9/2024, § 63 (ППЗСПЗЗ чл. 47, ал. 20): the list has „Министърът …“ and „министъра
    …“, the provision „министърът …“; ДВ бр. 79/2005, § 49 (ЗКВНВП чл. 78): „Министерство на
    икономиката“ and the provision „Министерството на икономиката“."""
    st, steps = _run(
        ["Чл. 1. При отказ министърът на земеделието, храните и горите издава заповед.",
         "Чл. 2. Заповедта на министъра на земеделието, храните и горите се обявява.",
         "Чл. 3. Министерството на икономиката води регистър.",
         "Чл. 4. Министерството на икономиката и енергетиката води друг."],
        ["§ 1. Навсякъде думите „Министърът на земеделието, храните и горите“ и „министъра на "
         "земеделието, храните и горите“ се заменят съответно с „Министърът на земеделието и "
         "храните“ и „министъра на земеделието и храните“.",
         "§ 2. Навсякъде в закона думите „Министерство на икономиката“ се заменят с "
         "„Министерство на икономиката и индустрията“."],
    )  # fmt: skip
    _ok(steps)
    live = _live(st)
    assert live["chl-1"] == "При отказ министърът на земеделието и храните издава заповед."
    assert live["chl-2"] == "Заповедта на министъра на земеделието и храните се обявява."
    assert live["chl-3"] == "Министерството на икономиката и индустрията води регистър."
    assert live["chl-4"] == "Министерството на икономиката и енергетиката води друг."


def test_a_capital_inside_the_words() -> None:
    """ДВ бр. 17/2003, § 99, т. 15 (ЗСРС): „секретар на министерството“, and чл. 17 „секретар на
    Министерството на вътрешните работи“; ДВ бр. 98/2018, § 66 (ЗВНАУА): the form's „ДО
    НАЧАЛНИКА НА МИТНИЦА“."""
    st, steps = _run(
        ["Чл. 1. Разрешава го упълномощеният секретар на Министерството на вътрешните работи.",
         "Чл. 2. ДО НАЧАЛНИКА НА МИТНИЦА"],
        ["§ 1. Навсякъде в закона думите „секретар на министерството“ се заменят със "
         "„заместник-министър“.",
         "§ 2. Навсякъде в закона думите „началника на митница“ се заменят с „директора на "
         "териториална дирекция“."],
    )  # fmt: skip
    _ok(steps)
    live = _live(st)
    assert live["chl-1"] == "Разрешава го упълномощеният заместник-министър на вътрешните работи."
    assert live["chl-2"] == "ДО ДИРЕКТОРА НА ТЕРИТОРИАЛНА ДИРЕКЦИЯ"


def test_another_form_without_a_sure_match_is_only_reported() -> None:
    """ДВ бр. 61/2010, § 132, т. 2 (ЗВ чл. 186): „органът по …“ and „органа по …“ named, the
    provision „органите по …“; a step that finds nothing says where the words stand."""
    st, steps = _run(
        ["Чл. 1. Контролът се провежда от органите по чл. 52, ал. 1, т. 2 и 3 всяка година."],
        ["§ 1. Навсякъде в закона думите „органът по чл. 52, ал. 1, т. 2 и 3“ се заменят с "
         "„органът по чл. 52, ал. 1“."],
    )  # fmt: skip
    _ok(steps)
    assert _live(st)["chl-1"].startswith("Контролът се провежда от органите по чл. 52, ал. 1, т. 2")
    assert any("chl-1 „органите по чл. 52" in w for w in steps[0].warnings)


def test_what_the_instruction_names_with_more_around_it_is_not_its_shorter_name() -> None:
    """ДВ бр. 40/2003, § 37 (ППЗСП): „Общинската служба за социално подпомагане“ and „ръководителя
    на общинската служба за социално подпомагане“ are two changes."""
    st, steps = _run(
        ["Чл. 1. Обжалва се пред ръководителя на общинската служба за помощи.",
         "Чл. 2. Помощта отпуска общинската служба за помощи."],
        ["§ 1. Навсякъде думите „Общинската служба за помощи“ се заменят с „Дирекция „Помощи“, а "
         "думите „ръководителя на общинската служба за помощи“ се заменят с „директора на "
         "дирекцията“."],
    )  # fmt: skip
    _ok(steps)
    live = _live(st)
    assert live["chl-1"] == "Обжалва се пред директора на дирекцията."
    assert live["chl-2"].startswith("Помощта отпуска дирекция „Помощи")


def test_a_quote_of_another_act_is_not_this_acts_words() -> None:
    """ПЗР на ЗГ, § 24 (ДВ бр. 19/2011) quotes the ЗПСК's „ІІІ. Министерство на земеделието и
    храните“; ДВ бр. 58/2017, § 15 renames the ministry in the ЗГ."""
    order = ("В Закона за приватизация (обн., ДВ, бр. 28 от 2002 г.) в приложение № 1 в „ІІІ. "
             "Министерство на земеделието и храните“ се създават т. 14 – 19:")  # fmt: skip
    st, steps = _run(
        [f"Чл. 1. {order}", "Чл. 2. Министерство на земеделието и храните води регистър."],
        ["§ 1. Навсякъде в закона думите „Министерството на земеделието и храните“ се заменят с "
         "„Министерството на земеделието, храните и горите“."],
    )  # fmt: skip
    _ok(steps)
    live = _live(st)
    assert live["chl-1"] == order
    assert live["chl-2"] == "Министерство на земеделието, храните и горите води регистър."


def test_same_words() -> None:
    assert same_words(
        "регистрирания търговец", "регистриран търговец", "регистриран получател"
    ) == {"регистрирания търговец": "регистрирания получател"}
    # the new words begin otherwise, or the word is one: no guess
    assert same_words("общинската поземлена комисия", "общинска поземлена комисия",
                      "поземлена комисия") == {}  # fmt: skip
    assert same_words("Комисията", "комисията", "агенцията") == {}
    assert quoted("думите „служба „Х“ и „У“ се") == ["Х", "У", "служба „Х"]


def test_everywhere_from_a_later_day_reaches_the_same_laws_earlier_text() -> None:
    """ДВ бр. 98/2018, § 43 (ЗАДС): чл. 57, ал. 4 with „началникът на митницата“ from 1.01.2019,
    „навсякъде“ of т. 36 from 7.01.2019; on one and the same day the new text stays as written."""
    zid = ["§ 1. В закона се правят следните изменения и допълнения:",
           "1. В чл. 1 се създава ал. 2:",
           "„(2) Отказва началникът на митницата.“",
           "2. В чл. 2 се създава изречение второ: „Той уведомява.“",
           "3. Навсякъде в закона думите „началникът на митницата“ се заменят с „директорът на "
           "дирекцията“."]  # fmt: skip
    for later, want in ((True, "директорът на дирекцията"), (False, "началникът на митницата")):
        st, _ = _run(["Чл. 1. (1) Разрешава началникът на митницата.",
                      "Чл. 2. Удостоверението издава началникът на митницата."], [])  # fmt: skip
        head = ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки"]
        located, _ = ops_for_act(
            split_instructions([*head, *zid, "Законът е приет от 99-ото Народно събрание."]),
            own=True, target_title=TITLE,
        )  # fmt: skip
        for i, loc in enumerate(located, start=1):
            st.today = "2019-01-07" if later and loc.op.everywhere else "2019-01-01"
            by = (Segment(t="sec", n=1), Segment(t="item", n=i))
            change = Change("amended", "zid", by, "§ 1", loc.op.raw, day=st.today)
            _ok(apply_group(st, [(loc.op, change)]))
        assert _live(st)["chl-1/al-2"] == f"Отказва {want}."
        assert _live(st)["chl-1/al-1"] == "Разрешава директорът на дирекцията."
        if later:  # a unit the same § only added a sentence to
            assert _live(st)["chl-2"] == (
                "Удостоверението издава директорът на дирекцията. Той уведомява."
            )


def test_an_everywhere_that_changed_nothing_while_the_words_stand_is_reported() -> None:
    """The audit's facts name the units, and the „steps“ item fails until a record says why."""
    audit, curation = _script("curation-audit"), _script("curation")

    def unit(slug: str, *texts: tuple[str, int, int, str]) -> dict[str, Any]:
        vs: list[dict[str, Any]] = [{"span": {"from": d}, "status": "live", "text": t,
               "cause": {"type": "amended", "dv": {"number": n, "year": y}}}
              for t, n, y, d in texts]  # fmt: skip
        for v, w in itertools.pairwise(vs):
            v["span"]["to"] = w["span"]["from"]
        return {"slug": slug, "versions": vs}

    old = "министъра на околната среда или упълномощени от него лица"
    step: dict[str, Any] = {
        "ok": True, "touched": [], "dv": "бр. 52/2008", "instruction": "§ 37",
        "inForce": "2008-06-10",
        "op": {"kind": "replace-words", "everywhere": True, "old": old,
               "new": "министъра на околната среда или оправомощени от него лица",
               "raw": f"Навсякъде думите „{old}“ се заменят …"},
    }  # fmt: skip
    stands = "Министърът на околната среда или упълномощени от него лица прилагат мерки."
    units = [
        unit("chl-158", (stands, 91, 2002, "2002-09-29")),
        # the same issue wrote it so; gone before that day; the words are others
        unit("chl-2", ("Нов текст.", 91, 2002, "2002-09-29"), (stands, 52, 2008, "2008-06-10"))
        | {"slug": "chl-2"},
        unit("chl-3", (stands, 91, 2002, "2002-09-29"), ("Друго.", 1, 2006, "2006-01-01")),
        unit("chl-4", ("Министърът на околната среда и водите.", 91, 2002, "2002-09-29")),
    ]
    left = audit.words_left(step, units)
    assert left == {"chl-158": "Министърът на околната среда или упълномощени от него лица"}
    assert audit.words_left({**step, "touched": ["chl-9"]}, units) == {}

    key = audit.step_key(step)
    facts: dict[str, Any] = {
        "missingIssues": [], "silentIssues": [], "missingMaterials": [], "inCensus": True,
        "openKeys": [], "wordsLeft": {key: left}, "promulgated": None, "base": "html",
        "provisions": 1, "lastAmended": {}, "findings": [], "partialTops": [], "openAnnex": 0,
        "annexesModelled": None, "annexes": [], "start": None,
    }  # fmt: skip
    got = curation.judge(facts, {})
    assert got["steps"] == "fail" and got["open"]["steps"]["wordsLeft"] == [key]
    why = "The words name another body (ДВ бр. 52/2008), nothing had to change."
    assert curation.judge(facts, {"steps": {key: {"kind": "no-op", "why": why}}})["steps"] == "pass"
    assert curation.judge({**facts, "wordsLeft": {}}, {})["steps"] == "pass"
