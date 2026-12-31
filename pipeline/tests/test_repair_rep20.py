# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What a text shows after a ruling (docs/METHODOLOGY.md, „After a ruling“): a ruling of the
Constitutional Court that strikes a wording a named law gave brings the wording before that law
back, a silent one does not, and an annulment by the ВАС brings nothing back."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from murtvi.amend.engine import ActState, Change
from murtvi.amend.instructions import Located, ops_for_act, split_instructions
from murtvi.export.build import _cause, _ks_amending, check_rulings, put_rulings, seed_ruling
from murtvi.model import DvIssue, Segment
from murtvi.parse.amending import AmendOp
from murtvi.parse.ks import ks_ops
from murtvi.sources.dv import parse_material
from murtvi.timeline import Source, VersionRec, ruling_note

ZSV = "Закона за съдебната власт"
KT = "Кодекса на труда"
PPZLOD = "Правилника за прилагане на Закона за лова и опазване на дивеча"
SEEN: dict[tuple[int, int], list[Located]] = {(103, 2018): [], (69, 2026): [], (41, 2003): []}
BUDGET = (
    "от преходните и заключителните разпоредби на Закона за държавния бюджет на Република "
    "България за 2026 г. (ДВ, бр. 69 от 2026 г.)."
)


def ops(name: str, *sentences: str) -> list[AmendOp]:
    lines = ["РЕШИ:", *sentences, "Председател: Павлина Панова"]
    return [_ks_amending(op, lines, SEEN) for op in ks_ops(lines, [name])]


def test_silent_ruling_brings_nothing_back() -> None:
    got = ops(
        ZSV,
        f"Обявява за противоконституционна разпоредбата на чл. 218, ал. 2 от {ZSV} (обн., ДВ, "
        "бр. 64 от 2007 г.; посл. доп., бр. 69 от 2026 г.).",
    )
    assert [o.kind for o in got] == ["repeal"]


def test_words_struck_as_a_law_amended_them() -> None:
    # КС Решение № 17/2026, ДВ бр. 99/2026: two sentences, each with its own § of one law
    got = ops(
        ZSV,
        f"Обявява за противоконституционни чл. 355, ал. 2 и ал. 4 от {KT} (обн., ДВ, бр. 26 от "
        f"1986 г.), както са изменени с § 11, т. 1 – 4 {BUDGET}",
        "Обявява за противоконституционна разпоредбата на чл. 218, ал. 2 в частта „60 на сто от "
        f"основното месечно възнаграждение на народен представител“ от {ZSV} (обн., ДВ, бр. 64 "
        f"от 2007 г.; посл. доп., бр. 92 от 2026 г.), изменена с § 21, т. 1 {BUDGET}",
    )
    assert [(o.kind, o.anchor) for o in got] == [("revive", "69/2026")]
    note = ruling_note(got[0], source("Решение № 17 от 20 октомври 2026 г."))
    assert note == (
        "Решение № 17 от 20 октомври 2026 г. (ДВ, бр. 99/2026) обявява за "
        "противоконституционно изменението с § 21, т. 1 от закона в ДВ, бр. 69/2026. Показан е "
        "текстът отпреди това изменение."
    )


def test_whole_units_struck_as_a_law_amended_them() -> None:
    got = ops(
        KT,
        f"Обявява за противоконституционни чл. 355, ал. 2 и ал. 4 от {KT} (обн., ДВ, бр. 26 от "
        f"1986 г.), както са изменени с § 11, т. 1 – 4 {BUDGET}",
    )
    assert {o.kind for o in got} == {"revive"}


def test_annulment_by_the_vas_brings_nothing_back() -> None:
    # ВАС, ДВ бр. 19/2017, ППЗЛОД чл. 73, ал. 3: the wording is named, the provision is void
    got = ops(
        PPZLOD,
        f"Отменя разпоредбата на чл. 73, ал. 3 от {PPZLOD} (обн., ДВ, бр. 58 от 2001 г.), "
        "изменена с § 48 от Постановление № 94 (ДВ, бр. 41 от 2003 г.).",
    )
    assert [(o.kind, o.note) for o in got] == [("repeal", "vas-annulled")]


@pytest.mark.parametrize(
    ("anchor", "said"),
    [
        ("13/2010 § 1", "изменението с § 1 от закона в ДВ, бр. 13/2010"),
        ("103/2009", "закона в ДВ, бр. 103/2009, който измени тази разпоредба"),
    ],
)
def test_note_of_a_struck_law(anchor: str, said: str) -> None:
    op = AmendOp(kind="revive", unit="т. 1", raw="Обявява …", anchor=anchor)
    assert said in ruling_note(op, source("Решение № 15"))


def source(title: str) -> Source:
    issue = DvIssue(year=2026, number=99, date="2026-10-30")
    return Source(id="seed-kt", title=title, short="seed", url="", sha256="", dv=issue,
                  id_mat=0, seed=True)  # fmt: skip


def seeded(raw: str) -> ActState:
    st = ActState(unknown_base=True, unknown_source="seed-kt")
    st.put_unknown((Segment(t="art", n=355), Segment(t="para", n=2)))
    n = st.nodes["chl-355/al-2"]
    n.text, n.status = "struck wording", "voided"
    n.change = Change("ks-voided", "seed-kt", raw=raw)
    return st


def test_seed_after_a_ruling_shows_the_wording_before_the_struck_one() -> None:
    st = seeded("(изм. - ДВ, бр. 69 от 2026 г., обявена … с РКС № 17 от 2026 г.)")
    put_rulings("kt", st, {"chl-355/al-2": {"ruling": "Решение № 17", "text": "earlier"}})
    n = st.nodes["chl-355/al-2"]
    rec = VersionRec(start="2026-11-03", stop=None, status=n.status, node=n,
                     source=source("Консолидиран текст"), published="2026-10-30")  # fmt: skip
    assert (n.text, n.status, _cause(rec, {}).type) == ("earlier", "live", "seed")
    assert _cause(rec, {}).ruling == "Решение № 17"


@pytest.mark.parametrize("unit", ["chl-999", "chl-355/al-2"])
def test_only_a_unit_the_seed_says_a_ruling_struck(unit: str) -> None:
    st = seeded("(изм. - ДВ, бр. 69 от 2026 г.)")
    st.nodes["chl-355/al-2"].status = "live"
    with pytest.raises(ValueError, match="no such unit struck"):
        put_rulings("kt", st, {unit: {"ruling": "Решение", "text": "x"}})


def test_void_unit_of_a_seed_names_its_ruling_and_stays_void() -> None:
    st = seeded("")
    put_rulings("nk", st, {"chl-355/al-2": "Решение № 14/2000"})
    n = st.nodes["chl-355/al-2"]
    assert (n.status, n.text, n.change and n.change.ruling) == (
        "voided", "struck wording", "Решение № 14/2000",
    )  # fmt: skip


def test_note_of_a_unit_that_was_not_in_force_before_the_struck_change() -> None:
    op = AmendOp(kind="revive", unit="т. 1", raw="Обявява …", anchor="106/2023 § 14")
    note = ruling_note(op, source("Решение № 13"), live=False)
    assert note.endswith("И преди това изменение разпоредбата не е действала.")


def test_ruling_named_by_a_seed_note() -> None:
    note = "изм. - ДВ, бр. 28 от 1982 г., обявена за противоконституционна с РКС № 13 от 2022 г."
    assert seed_ruling(note) == "Решение № 13 от 2022 г. на Конституционния съд"
    assert seed_ruling("обявена за противоконституционна") == ""


def test_a_struck_seed_unit_without_a_recorded_ruling_names_none() -> None:
    n = seeded("").nodes["chl-355/al-2"]
    issue = DvIssue(year=2026, number=99, date="2026-10-30")
    title = "Консолидиран текст (Министерство на правосъдието), към ДВ бр. 99/2026"
    src = Source(id="seed-kt", title=title, short="seed", url="", sha256="",
                 dv=issue, id_mat=0, seed=True)  # fmt: skip
    rec = VersionRec(start="2026-11-03", stop=None, status=n.status, node=n, source=src,
                     published="2026-10-30")  # fmt: skip
    cause = _cause(rec, {})
    assert cause.type == "ks-voided" and cause.ruling is None


def test_the_export_refuses_a_ruling_that_names_no_decision() -> None:
    def act(ruling: str | None) -> Any:
        v = SimpleNamespace(cause=SimpleNamespace(ruling=ruling))
        u = SimpleNamespace(slug="chl-1", versions=[v], parallel=None)
        return SimpleNamespace(units=[u], summary=SimpleNamespace(slug="kt"))

    check_rulings(act(None))
    check_rulings(act("Текстът е след Решение № 17/2026 на Конституционния съд"))
    check_rulings(act("Решение № 5095 от 21 май 2025 г. по административно дело № 1/2025 г."))
    with pytest.raises(ValueError, match="kt: chl-1: not a ruling"):
        check_rulings(act("Консолидиран текст (Министерство на правосъдието), към ДВ бр. 99/2026"))


def test_words_after_a_nested_paragraph_keep_their_place() -> None:
    # ДВ бр. 58/2024, § 26 (ППЗСПЗЗ чл. 104а): a span of the lead line holds ал. 1, and ал. 2
    # stands after it; in ДВ бр. 48/2006, § 44, т. 2 stood before the text of т. 1, б. „б“
    page = parse_material(
        "<div style='width:100%'><p>§ 26.<span> Създава се чл. 104а:"
        "<p>„Чл. 104а. (1) Пасищата …</p></span><span>(2) Директорите …</span></p>"
        "<p>(3) Общинският съвет …“</p><div><p>а) първо<p></p></p></div></div>"
    )
    assert page.lines == [
        "§ 26. Създава се чл. 104а:",
        "„Чл. 104а. (1) Пасищата …",
        "(2) Директорите …",
        "(3) Общинският съвет …“",
        "а) първо",
    ]


def renamed(lines: list[str], about: str, *, own: bool = False) -> list[tuple[str | None, ...]]:
    located, _ = ops_for_act(
        split_instructions(lines), own=own, target_title=f"Правилник за прилагане на {about}",
        target_genitive=f"Правилника за прилагане на {about}",
    )  # fmt: skip
    return [(x.op.old, x.op.new) for x in located if x.op.everywhere]


def test_a_renaming_in_every_other_act_of_the_council() -> None:
    # ПМС № 86/2003, ДВ бр. 31/2003, § 47, ал. 2: a decree on ППЗСПЗЗ
    lines = [
        "§ 47. (1) В чл. 25, ал. 5 думата „комисията“ се заменя с „службата“.",
        "(2) Навсякъде в правилника и в другите подзаконови нормативни актове, приети от "
        "Министерския съвет, думите „поземлена комисия“ и „поземлената комисия“ се заменят "
        "съответно с „общинска служба“ и „общинската служба“.",
    ]
    assert renamed(lines, "Закона за опазване на земеделските земи") == [
        ("поземлена комисия", "общинска служба"),
        ("поземлената комисия", "общинската служба"),
    ]


def test_a_renaming_in_the_acts_of_one_decree_only() -> None:
    # ПМС № 188/2009, ДВ бр. 62/2009, § 34: „по това постановление“
    lines = [
        "§ 28. В чл. 48 от Правилника за прилагане на Закона за опазване на земеделските земи "
        "(обн., ДВ, бр. 84 от 1996 г.) ал. 2 се отменя.",
        "§ 34. Навсякъде в правилника и в другите нормативни актове на Министерския съвет по "
        "това постановление:",
        "1. Думите „служба по земеделие и гори“ се заменят със „служба по земеделие“.",
    ]
    new = [("служба по земеделие и гори", "служба по земеделие")]
    assert renamed(lines, "Закона за опазване на земеделските земи") == new
    assert renamed(lines, "Закона за насърчаване на заетостта") == []
    assert renamed(lines, "Закона за собствеността", own=True) == new
