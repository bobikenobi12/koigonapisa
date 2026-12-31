# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The Constitutional Court's voiding rulings, read from the court's own index (#38).

``fixtures/constcourt/rulings-voiding.jsonl``: every ruling of constcourt.bg's index
whose operative part says „Обявява за противоконституцион…“ (71), with the ops the
parser gives for each act it names, reviewed by hand against the ruling's text. Taken
from the index fetched 2026-12-10T11:39:15Z (sha256 bbcd5f89…c165a,
data/manifests/constcourt.jsonl); each row carries the ruling's URL. A ruling the parser
cannot read exactly must come out ``unparsed`` (flagged), never as a
guess; the cases below pin the readings that were wrong before.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest

from murtvi.amend.engine import ActState, Change, apply_group
from murtvi.legal.paths import path_slug
from murtvi.model import Segment
from murtvi.parse.ks import ks_ops
from murtvi.parse.structure import parse_structure

from .conftest import FIXTURES

RULINGS = [
    json.loads(line)
    for line in (FIXTURES / "constcourt/rulings-voiding.jsonl").read_text().splitlines()
]


def _ops(r: dict[str, Any], name: str) -> list[dict[str, Any]]:
    out = []
    for o in ks_ops(["РЕШИ:", r["dispositive"]], [name]):
        e: dict[str, Any] = {
            "act": name,
            "kind": o.kind,
            "targets": [path_slug(t) for t in o.targets],
        }
        if o.note:
            e["note"] = o.note
        if o.old:
            e["old"] = o.old
        out.append(e)
    return out


def test_the_set_is_large_enough() -> None:
    assert len(RULINGS) >= 30
    assert sum(1 for r in RULINGS if r["expected"]) >= 30


@pytest.mark.parametrize("r", RULINGS, ids=lambda r: f"act-{r['act_id']}")
def test_reviewed_reading(r: dict[str, Any]) -> None:
    got = [e for n in r["names"] for e in _ops(r, n)]
    assert got == r["expected"]


def _by(act_id: int) -> dict[str, Any]:
    return next(r for r in RULINGS if r["act_id"] == act_id)


def _one(act_id: int, name: str) -> list[dict[str, Any]]:
    return _ops(_by(act_id), name)


def test_words_after_the_act_name_are_struck_not_the_whole_provision() -> None:
    # Решение № 4/2025: чл. 189з ЗДвП „в частта „28 и““: the article stays in force
    [o] = _one(10095, "Закона за движението по пътищата")
    assert (o["kind"], o["targets"], o["old"]) == ("delete-words", ["chl-189z"], "28 и")
    st = ActState.from_parsed(
        parse_structure(
            [
                "ЗАКОН",
                "за проба",
                "Чл. 189з. За нарушенията по този закон не се прилагат "
                "чл. 28 и 58г от Закона за административните нарушения и наказания.",
            ]
        )[0],
        "base",
    )
    [op] = ks_ops(["РЕШИ:", _by(10095)["dispositive"]], ["Закона за движението по пътищата"])
    change = Change("ks-voided", "ks", (Segment(t="sec", n=1),), "т. 1")
    assert all(step.ok for step in apply_group(st, [(op, change)]))
    n = st.nodes["chl-189z"]
    assert n.status == "live"
    assert "не се прилагат чл. 58г от" in n.text


def test_voiding_an_amendment_of_our_act_is_flagged() -> None:
    # Решение № 2/2014: § 44 of the ЗИД на ЗДДС, „с които е изменена … чл. 169, ал. 4 и
    # отменена … чл. 179, ал. 1 от ДОПК“: the old text revives; never a repeal of ours
    ops = _one(1980, "Данъчно-осигурителния процесуален кодекс")
    assert [(o["kind"], o["note"]) for o in ops] == [("unparsed", "voids an amending provision")]


def test_a_sibling_before_a_partial_paragraph_is_voided_whole() -> None:
    # Решение № 5/2019: „чл. 217, ал. 2, ал. 3 в частта „…“ и ал. 4“ (АПК)
    ops = _one(6524, "Административнопроцесуалния кодекс")
    assert [(o["kind"], o["targets"]) for o in ops] == [
        ("repeal", ["chl-217/al-2", "chl-217/al-4"]),
        ("delete-words", ["chl-217/al-3"]),
    ]


def test_inverted_order_and_lettered_ranges() -> None:
    # „ал. 3 на чл. 55“ (Решение № 3/2007) is чл. 55, ал. 3, not all of чл. 55
    assert _one(1967, "Закона за здравното осигуряване")[0]["targets"] == ["chl-55/al-3"]
    # „чл. 250а - чл. 250е“ (Решение № 2/2015): the letters between too
    [o] = _one(4467, "Закона за електронните съобщения")
    assert o["targets"][:6] == [f"chl-250{x}" for x in ("a", "b", "v", "g", "d", "e")]


def test_another_acts_list_does_not_bleed_into_ours() -> None:
    # Решение № 6/2013: „чл. 38, ал. 1 и ал. 2 от ЗДС (…), и чл. 27, ал. 1 от ЗОС“
    ops = _one(786, "Закона за общинската собственост")
    assert ops[0]["targets"] == ["chl-27/al-1"]


def test_several_provisions_under_one_quote_are_read_one_by_one() -> None:
    # Решение № 5/2021: „т. 1 и 2 в частите им „и 4““, „във всяка от трите разпоредби“
    zpp = _one(6968, "Закона за политическите партии")
    assert [(o["kind"], o["targets"]) for o in zpp] == [
        ("delete-words", ["chl-21"]),
        ("repeal", ["chl-23/al-1/t-4"]),
        ("delete-words", ["chl-24/al-1/t-2"]),
        ("delete-words", ["chl-29/al-2/t-1"]),
        ("delete-words", ["chl-29/al-2/t-2"]),
        ("delete-words", ["chl-34/al-4"]),
    ]
    ik = _one(6968, "Изборния кодекс")
    assert [(o["targets"][0], o["old"][:22]) for o in ik] == [
        ("chl-162/al-1/t-3", "юридически лица и едно"),
        ("chl-162/al-2/t-3", "юридически лица и едно"),
        ("chl-162/al-3/t-3", "юридически лица и едно"),
        ("chl-168/al-1/t-2", "които имат просрочени "),
        ("chl-169/al-1", "или юридическо"),
        ("chl-169/al-1", "или едноличен търговец"),
    ]


def _read(text: str, name: str) -> list[tuple[str, list[str], str | None, str | None]]:
    return [
        (o.kind, [path_slug(t) for t in o.targets], o.old, o.sentence)
        for o in ks_ops(["РЕШИ:", text], [name])
    ]


def test_what_the_court_declined_to_rule_on_is_not_voided() -> None:
    # Решение № 4/2025, ДВ бр. 37/2025 (ЗОЗЗ)
    got = _read(
        "Обявява за противоконституционни чл. 2, ал. 4 в частта „и за агрофотоволтаици“ от "
        "Закона за опазване на земеделските земи. Отклонява искането за установяване на "
        "противоконституционност на чл. 23, ал. 3 и чл. 24, ал. 7 в частта „или изграждане на "
        "обект“ от Закона за опазване на земеделските земи и Прекратява производството.",
        "Закона за опазване на земеделските земи",
    )
    assert got == [("delete-words", ["chl-2/al-4"], "и за агрофотоволтаици", None)]


def test_the_list_after_the_act_with_semicolons() -> None:
    # Решение № 11/2011, ДВ бр. 95/2011 (ЗДС)
    got = _read(
        "Обявява за противоконституционни и за несъответстващи на международните договори, по "
        "които България е страна, следните разпоредби от Закона за дипломатическата служба: чл. "
        "27, ал. 4 (създадена с § 19, т. 2 от Закона за изменение и допълнение на Закона за "
        "дипломатическата служба); чл. 31, ал. 3 (създадена с § 22, т. 2 от Закона за изменение "
        "и допълнение на Закона за дипломатическата служба) и § 52 от Закона за изменение и "
        "допълнение на Закона за дипломатическата служба (ДВ, бр. 69 от 2011 г.).",
        "Закона за дипломатическата служба",
    )
    assert [g[:2] for g in got] == [
        ("repeal", ["chl-27/al-4"]),
        ("repeal", ["chl-31/al-3"]),
        ("unparsed", []),
    ]


def test_the_courts_other_spellings() -> None:
    # ДВ бр. 30/2012 (ЗМДТ): two алинеи before their article
    assert _read(
        "Обявява за противоконституционни ал. 4 и ал. 5 на чл. 61с от Закона за местните данъци "
        "и такси.", "Закона за местните данъци и такси"
    ) == [("repeal", ["chl-61s/al-4", "chl-61s/al-5"], None, None)]  # fmt: skip
    # ДВ бр. 24/2014 (ЗМПВВППРБ): the words quoted cite an article
    assert _read(
        "Обявява за противоконституционна разпоредбата на чл. 112к, ал. 1 от Закона за пробата в "
        "частта „без търг в полза на лице по чл. 112г, ал. 1, както и“, създадена с § 39 от "
        "Закона за изменение и допълнение на Закона за пробата.", "Закона за пробата"
    ) == [("delete-words", ["chl-112k/al-1"],
           "без търг в полза на лице по чл. 112г, ал. 1, както и", None)]  # fmt: skip
    # ДВ бр. 60/2026 (ЗЕС): an act named only in the words quoted is not the one voided
    assert _read(
        "Обявява за противоконституционни чл. 251г, ал. 2 в частта „или нарушения на чл. 15 от "
        "Закона за защита на конкуренцията“ от Закона за електронните съобщения.",
        "Закона за защита на конкуренцията",
    ) == []  # fmt: skip
    # ДВ бр. 70/2026 (ЗАРИДСНПНП): the first sentence in part, the second whole
    assert _read(
        "Обявява за противоконституционни чл. 27в, ал. 3 – 5 и ал. 10, изречение първо в частта "
        "„и на лицето“ и изречение второ от Закона за пробата.", "Закона за пробата"
    ) == [
        ("repeal", ["chl-27v/al-3", "chl-27v/al-4", "chl-27v/al-5"], None, None),
        ("delete-words", ["chl-27v/al-10"], "и на лицето", "първо"),
        ("delete-words", ["chl-27v/al-10"], None, "второ"),
    ]  # fmt: skip


def test_a_supreme_administrative_court_ruling_annuls_a_provision() -> None:
    # ДВ бр. 57/2020: Решение № 10037/2019 of the ВАС on ППЗДДС чл. 87а
    from murtvi.parse.ks import is_vas_ruling

    lines = [
        "Решение № 10037 от 1 юли 2019 г. по административно дело № 10108 от 2017 г.",
        "Върховният административен съд … РЕШИ:",
        "Отменя разпоредбата на чл. 87а (нов – ДВ, бр. 15 от 2012 г., в сила от 21.02.2012 г.;"
        " изм., бр. 24 от 2017 г., в сила от 21.03.2017 г.) от Правилника за прилагане на Закона"
        " за данък върху добавената стойност.",
        "Решението може да се обжалва в 14-дневен срок … Председател: Георги Чолаков",
    ]
    name = "Правилника за прилагане на Закона за данък върху добавената стойност"
    ops = ks_ops(lines, [name])
    assert is_vas_ruling(lines) and not is_vas_ruling(["Решение № 18 по конституционно дело № 11"])
    assert [(o.kind, [path_slug(t) for t in o.targets]) for o in ops] == [("repeal", ["chl-87a"])]


def test_a_dashed_list_after_the_act() -> None:
    """КС Решение № 2/1999 (ДВ бр. 8/1999) on the Закон за администрацията: the act first,
    its provisions in a dashed list, two of them voided in part."""
    from murtvi.legal.paths import format_path
    from murtvi.parse.ks import ks_ops

    lines = (Path(__file__).resolve().parents[2] / "data" / "dvpdf" / "hand"
             / "1999-008-ks-2.txt").read_text("utf-8").splitlines()  # fmt: skip
    ops = ks_ops(lines, ["Закона за администрацията"])
    assert [(o.kind, [format_path(t) for t in o.targets]) for o in ops] == [
        ("delete-words", ["чл. 20, ал. 6"]),
        ("delete-words", ["чл. 29, ал. 4"]),
        ("repeal", ["чл. 29, ал. 5"]),
        ("repeal", ["§ 1 от ПЗР"]),
    ]


def test_the_formula_with_the_unconstitutionality_of() -> None:
    """КС Решение № 10/2009 (ДВ бр. 97/2009): „Обявява противоконституционността на чл. …“."""
    from murtvi.legal.paths import format_path
    from murtvi.parse.ks import ks_ops

    law = "Закона за уреждане правата на граждани с многогодишни жилищно-спестовни влогове"
    lines = ["Конституционният съд РЕШИ:",
             f"2. Обявява противоконституционността на чл. 7, ал. 3 от {law}.",
             f"3. Отхвърля искането за противоконституционност на чл. 2, ал. 1 от {law}.",
             "Председател: Румен Янков"]  # fmt: skip
    ops = ks_ops(lines, [law])
    assert [(o.kind, [format_path(t) for t in o.targets]) for o in ops] == [
        ("repeal", ["чл. 7, ал. 3"])
    ]
