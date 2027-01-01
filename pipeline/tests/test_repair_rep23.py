# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs after the last reader round of wave 13: sentences moved behind new ones, a § written
anew without алинеи, rulings that void a part named late in the sentence."""

from __future__ import annotations

from murtvi.amend.engine import PARENT_ANEW, ActState, Change, apply_group
from murtvi.amend.instructions import Instruction, Located
from murtvi.export.build import written_anew_meanwhile
from murtvi.legal.paths import path_slug
from murtvi.model import DvIssue, Segment
from murtvi.parse.amending import _Ctx, classify_text
from murtvi.parse.ks import ks_ops
from murtvi.parse.normalize import normalize_inline
from murtvi.parse.structure import annex_units, parse_structure
from murtvi.timeline import Group, Source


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


def test_what_follows_the_rulings_sentence_does_not_hold_ours_back() -> None:
    # КС, ДВ бр. 32/2016 (ЗА) and бр. 98/2019 (ЗДС): the separate opinions speak of "частта"
    got = _ruling(f"Отменя чл. 64, ал. 3 от {_PPZMIP} (обн., ДВ, бр. 3 от 2019 г.). Съдията Х "
                  "е със становище по мотивите в частта, относима към чл. 64, ал. 3.")  # fmt: skip
    assert got == [("repeal", ["chl-64/al-3"])]


def test_a_sentence_quoted_whole_is_voided() -> None:
    # ВАС, ДВ бр. 107/2023 (ППЗДвП, чл. 96, ал. 3)
    lead = f"Отменя чл. 64, ал. 3, изречение второ от {_PPZMIP}, приет с Постановление № 36, "
    got = _ruling(lead + "в частта, с която: „Допуска се спиране до 2,5 т върху тротоарите.“")
    assert got == [("delete-words", ["chl-64/al-3"])]
    some = _ruling(lead + "в частта относно думите „до 2,5 т“.")
    assert some == [("unparsed", ["chl-64/al-3"])]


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


def _later_and_anew(later: str, anew: list[str]) -> list[str | None]:
    """The notes of a law of 2013 in force in 2018 when one of 2016 wrote ``anew`` at once."""
    groups = []
    for k, (lines, dv, day) in enumerate(
        ((anew, DvIssue(year=2016, number=97, date="2016-12-06"), "2016-12-10"),
         ([later], DvIssue(year=2013, number=23, date="2013-03-08"), "2018-07-10"))
    ):  # fmt: skip
        ctx = _Ctx()
        ops = [o for line in lines[:1] for o in classify_text(line, ctx, unit="par-4")[0]]
        if len(lines) > 1:
            ops[0].payload = lines[1:]
        src = Source(f"law-{k}", "", "", dv, "", "", k)
        where = Instruction((), lines[0], 0)
        groups.append(Group(src, (), "§ 4", [Located(o, where, where) for o in ops], day, "", k))
    written_anew_meanwhile(groups)
    return [x.op.note for x in groups[1].ops]


def test_renumbering_waits_for_a_text_that_is_gone() -> None:
    """ЗЧРБ чл. 9г: ДВ бр. 23/2013, § 4, т. 4 waits for 2018; бр. 97/2016, § 10 wrote чл. 9г
    anew. Its ал. 5 is not the one that was to become ал. 6."""
    later = "В чл. 9г досегашната ал. 5 става ал. 6 и в нея думите „ал. 3“ се заменят с „ал. 4“."
    notes = _later_and_anew(later, ["Член 9г се изменя така:", "„Чл. 9г. (1) Едно.", "(2) Две.“"])
    assert notes == [f"{PARENT_ANEW}бр. 97/2016"] * 2


def test_words_of_a_unit_written_anew_without_them() -> None:
    """ЗЧРБ чл. 42з, ал. 1 (ДВ бр. 23/2013, § 24, т. 1 and бр. 70/2013, § 21, т. 9)."""
    later = "В чл. 42з, ал. 1 думите „в Република България“ се заменят с „на територията“."
    head = "В чл. 42з алинея 1 се изменя така:"
    gone = _later_and_anew(later, [head, "„(1) Забрана за влизане на територията се налага.“"])
    assert gone == [f"{PARENT_ANEW}бр. 97/2016"]
    kept = _later_and_anew(later, [head, "„(1) Забрана за влизане в Република България.“"])
    assert kept == [None]
