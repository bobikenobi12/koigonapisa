# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs after the last reader round of wave 13: sentences moved behind new ones, a § written
anew without алинеи, rulings that void a part named late in the sentence."""

from __future__ import annotations

from murtvi.amend.engine import ActState, Change, apply_group
from murtvi.legal.paths import path_slug
from murtvi.model import Segment
from murtvi.parse.amending import _Ctx, classify_text
from murtvi.parse.ks import ks_ops
from murtvi.parse.normalize import normalize_inline
from murtvi.parse.structure import annex_units, parse_structure


def _state(*lines: str) -> ActState:
    return ActState.from_parsed(parse_structure(["ЗАКОН", "за проба", *lines])[0], "base")


def _do(st: ActState, source: str, text: str, payload: list[str] | None = None) -> None:
    ops, _ = classify_text(normalize_inline(text), _Ctx(), unit="§ 1", payload=payload or [])
    change = Change("amended", source, (Segment(t="sec", n=1),), "§ 1")
    for step in apply_group(st, [(o, change) for o in ops]):
        assert step.ok, (text, step.reason)


def test_new_sentences_before_the_one_after_a_semicolon() -> None:
    # ДВ бр. 33/2016, § 5, т. 1, б. „а“, ЗБН чл. 31, ал. 1, т. 17
    st = _state("Чл. 31. (1) Синдикът:", "17. възлага на лица да проследяват; синдикът може да "
                "възложи действията и на друго лице;", "18. други.")  # fmt: skip
    _do(st, "a", "В чл. 31, ал. 1, т. 17 се създават ново изречение второ и изречения трето и "
        "четвърто: „Договорът не е таен. Той се обявява. Докладът се публикува.“, а досегашното "
        "изречение второ става изречение пето.")  # fmt: skip
    assert st.nodes["chl-31/al-1/t-17"].text == (
        "възлага на лица да проследяват; Договорът не е таен. Той се обявява. Докладът се "
        "публикува. Синдикът може да възложи действията и на друго лице;"
    )


def test_a_new_article_of_one_text_becomes_para_one() -> None:
    # ДВ бр. 28/1992, § 32 and бр. 45/1995, § 21, ЗСПЗЗ ПЗР § 3
    st = _state("Чл. 3. (1) Стар текст.", "(2) Стар втори.", "(3) Стар трети.")
    _do(st, "28/1992", "Член 3 се отменя.")
    _do(st, "28/1992", "Създава се нов чл. 3:", ["„Чл. 3. Споровете се решават от съда.“"])
    _do(st, "45/1995", "В чл. 3 се създават ал. 2 и 3:", ["„(2) Втора.", "(3) Трета.“"])
    live = {s: n.text for s, n in st.nodes.items() if n.status == "live"}
    assert live["chl-3/al-1"] == "Споровете се решават от съда."
    assert (live["chl-3"], live["chl-3/al-2"], live["chl-3/al-3"]) == ("", "Втора.", "Трета.")


_PPZMIP = "Правилника за прилагане на Закона за мерките срещу изпирането на пари"


def _ruling(sentence: str, name: str = _PPZMIP) -> list[tuple[str, list[str]]]:
    return [
        (o.kind, [path_slug(t) for t in o.targets]) for o in ks_ops(["РЕШИ:", sentence], [name])
    ]


def test_a_part_named_after_the_description_never_voids_the_whole() -> None:
    # ВАС, ДВ бр. 61/2025 (idMat 236189), as printed
    got = _ruling(
        f"Отменя чл. 64, ал. 3 от {_PPZMIP}, приета с § 28 от Постановление № 42 от 10.03.2020 г. "
        "на Министерския съвет на Република България, обн. в ДВ, бр. 21 от 13.03.2020 г., в "
        "частта относно думите: „(…) членовете на адвокатските колегии (…), декларация съгласно "
        "образец, утвърден от директора на Дирекция „Финансово разузнаване“ на Държавна агенция."
    )
    assert got == [("unparsed", ["chl-64/al-3"])]


def test_a_part_of_another_acts_provision_does_not_hold_ours_back() -> None:
    got = _ruling(f"Отменя чл. 64, ал. 3 от {_PPZMIP} (обн., ДВ, бр. 3 от 2019 г.) и чл. 5 от "
                  "Наредба № 1 в частта относно думите „и други“.")  # fmt: skip
    assert got == [("repeal", ["chl-64/al-3"])]
    whole = _ruling(f"Отменя чл. 64, ал. 3 от {_PPZMIP}, приета с § 28 от Постановление № 42.")
    assert whole == [("repeal", ["chl-64/al-3"])]


def test_a_line_that_leads_boxes_is_text_of_the_part() -> None:
    # ДВ бр. 21/2020, § 34, ППЗМИП, приложение № 1
    act = parse_structure(["ЗАКОН", "за проба", "Чл. 1. Текст.", "Приложение № 1 към чл. 1",
                           "І. Попадам в следната категория (посочва се):", "□ държавни глави;",
                           "□ кметове.", "ІІ. Съпрузи", "□ съпрузите."])[0]  # fmt: skip
    units = {u.slug: (u.heading, " ".join(u.text_lines)) for u in annex_units(act.annexes[0])}
    assert units["pril-1/razdel-1"] == (
        None, "Попадам в следната категория (посочва се): □ държавни глави; □ кметове."
    )  # fmt: skip
    assert units["pril-1/razdel-2"] == ("Съпрузи", "□ съпрузите.")
