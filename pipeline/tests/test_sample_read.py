# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Classes found by reading 40 automatic acts by eye against ДВ (28.12.2026)."""

import re
from dataclasses import replace
from pathlib import Path

import pytest

from murtvi.amend.engine import ActState, Change, Step, apply_group
from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.config import repo_root
from murtvi.export.build import consolidate_sources
from murtvi.legal.paths import parse_slug, path_slug
from murtvi.model import DvIssue
from murtvi.parse.amending import _Ctx, classify_text
from murtvi.parse.structure import parse_structure
from murtvi.refs.extract import _UNKNOWN_ACT_RE
from murtvi.timeline import Group, Source, _everywhere_again


def _ops(text: str) -> list[tuple[str, list[str], bool]]:
    ops, _ = classify_text(text, _Ctx(), unit="§ 1")
    return [(o.kind, [path_slug(t) for t in o.targets], o.heading) for o in ops]


def _amended(lines: list[str], instruction: str) -> dict[str, tuple[str | None, str]]:
    st = ActState.from_parsed(parse_structure(["ЗАКОН", "за проба", *lines])[0], "base")
    ops, _ = classify_text(instruction, _Ctx(), unit="§ 1")
    change = Change("amended", "zid", (), "§ 1")
    steps = apply_group(st, [(o, change) for o in ops])
    assert all(s.ok for s in steps), [s.reason for s in steps]
    return {k: (n.heading, n.text) for k, n in st.nodes.items()}


@pytest.mark.parametrize(
    ("text", "targets"),
    [
        # ДВ бр. 49/1996, § 1 (ЗЧАВ)
        ("В чл. 24, т. 1 и в чл. 28, ал. 1", ["chl-24/t-1", "chl-28/al-1"]),
        # ДВ бр. 15/2013, § 45 (ЗЗРН)
        ("В ал. 3, т. 1 и в ал. 4", ["al-3/t-1", "al-4"]),
        # ДВ бр. 16/2022, § 39 (ЗКФН)
        (
            "В чл. 18, ал. 1, т. 1 и 6 и в ал. 3",
            ["chl-18/al-1/t-1", "chl-18/al-1/t-6", "chl-18/al-3"],
        ),
        # ДВ бр. 7/2018, § 65: a unit inside a unit, not a list
        ("В чл. 194, в ал. 1", ["chl-194/al-1"]),
        # ДВ бр. 99/2025, § 27 (ЗПФИ); бр. 98/2010, § 41 (ЗЗ)
        ("В ал. 2 и навсякъде в ал. 3", ["al-2", "al-3"]),
        ("В ал. 3 навсякъде и в ал. 4 и 5", ["al-3", "al-4", "al-5"]),
    ],
)
def test_every_unit_an_instruction_opens_with(text: str, targets: list[str]) -> None:
    assert _ops(f"{text} думите „а“ се заменят с „б“.") == [("replace-words", targets, False)]


def test_units_with_a_sentence_of_their_own() -> None:
    # ДВ бр. 104/2026, § 11 (ЗППЦК)
    ops, _ = classify_text(
        "В чл. 155 в ал. 1, изречение четвърто и в ал. 5, изречение първо думите „а“ се заменят "
        "с „б“, а в ал. 6 думите „в“ се заличават.",
        _Ctx(),
        unit="§ 1",
    )
    assert [(o.kind, path_slug(o.targets[0]), o.sentence) for o in ops] == [
        ("replace-words", "chl-155/al-1", "четвърто"),
        ("replace-words", "chl-155/al-5", "първо"),
        ("delete-words", "chl-155/al-6", None),
    ]


def test_the_lead_in_and_named_points_after_whole_paragraphs() -> None:
    # ДВ бр. 60/2017, § 12 (ППЗРВСРБ чл. 12)
    ops, _ = classify_text(
        "В ал. 4 и 5 и в ал. 6 в основния текст и в т. 1 и 3 след думите „по чл. 10, ал. 1“ се "
        "добавя „и 4“.",
        _Ctx(),
        unit="§ 1",
    )
    assert [([path_slug(t) for t in o.targets], "lead text" in (o.note or "")) for o in ops] == [
        (["al-4", "al-5"], False),
        (["al-6/t-1"], True),
        (["al-6/t-1", "al-6/t-3"], False),
    ]


def test_the_heading_and_the_text() -> None:
    # ДВ бр. 16/2018, § 4, т. 2 (ЗПИПИАОИ чл. 2)
    got = _amended(
        ["Доказване или доказателства", "Чл. 2. Страните представят факти или доказателства."],
        "В чл. 2 в заглавието и в текста думите „или доказателства“ се заличават.",
    )
    assert got["chl-2"] == ("Доказване", "Страните представят факти.")
    # ДВ бр. 12/2015, § 75 (ЗКПО)
    assert _ops(
        "В чл. 182, ал. 5 и в чл. 189б в заглавието и в ал. 1 думата „производители“ се заменя "
        "със „стопани“."
    ) == [
        ("replace-words", ["chl-189b"], True),
        ("replace-words", ["chl-182/al-5", "chl-189b/al-1"], False),
    ]


def test_letters_renumbered_after_one_is_repealed() -> None:
    # ДВ бр. 24/2004, § 6 (ППЗЗДет ДР § 1, т. 11)
    assert _ops(
        "В т. 11 буква „в“ се отменя, а букви „г“ - „е“ стават съответно букви „в“ - „д“."
    ) == [
        ("repeal", ["t-11/b-v"], False),
        ("renumber", ["t-11/b-g", "t-11/b-d", "t-11/b-e"], False),
    ]


def test_two_annexes_with_their_titles() -> None:
    # ДВ бр. 91/2008, § 19 (ППЗЗКИ)
    assert _ops(
        "В приложение № 11 към чл. 145, ал. 2 „Отнемане“ и в приложение № 12 към чл. 145, ал. 2 "
        "„Прекратяване“ думите „от единица“ се заличават."
    ) == [("delete-words", ["pril-11"], False), ("delete-words", ["pril-12"], False)]


def test_another_ministry_is_left_alone() -> None:
    # ДВ бр. 41/2024, § 44 (ЗНС)
    got = _amended(
        [
            "Чл. 1. Наредбата се приема от министъра на икономиката.",
            "Чл. 2. Наредбата на министъра на икономиката и енергетиката се отменя.",
        ],
        "Навсякъде в закона думите „министъра на икономиката“ се заменят с „министъра на растежа“.",
    )
    assert got["chl-1"][1] == "Наредбата се приема от министъра на растежа."
    assert got["chl-2"][1] == "Наредбата на министъра на икономиката и енергетиката се отменя."


def test_the_conjunction_after_a_year() -> None:
    # ДВ бр. 30/2026, § 10 (ЗББР чл. 16, ал. 3)
    got = _amended(
        ["Чл. 16. Гаранции за периода 2007 – 2013 г. и по Оперативната програма."],
        "В чл. 16 след думите „за периода 2007 – 2013“ съюзът „и“ се заменя със запетая.",
    )
    assert got["chl-16"][1] == "Гаранции за периода 2007 – 2013 г., по Оперативната програма."


def test_the_comma_before_words_with_a_quotation() -> None:
    # ДВ бр. 54/2023, § 14, т. 20 (ЗЗНН чл. 35, ал. 12)
    got = _amended(
        ["Чл. 35. Съхранителят, съответно предприятието „Петролна компания“ са длъжни."],
        "В чл. 35 думите „съответно предприятието „Петролна компания“ са длъжни“ и запетаята "
        "пред тях се заменят със „е длъжен“.",
    )
    assert got["chl-35"][1] == "Съхранителят е длъжен."


def test_the_name_of_an_act_ends_before_the_verb() -> None:
    # ЗПДСК ПЗР § 1, ал. 2 (ДВ бр. 48/1998)
    text = "Закона за Държавната спестовна каса запазва действието си за срок 24 месеца"
    m = _UNKNOWN_ACT_RE.match(text)
    assert m is not None and m.group(0) == "Закона за Държавната спестовна каса"


def test_the_last_sentence_alone_is_replaced() -> None:
    # ДВ бр. 59/1998, § 11 (ЗСПЗЗ чл. 14, ал. 3); бр. 26/2025, § 27 (ЗКПО чл. 260ш, ал. 3)
    st = ActState.from_parsed(
        parse_structure(["ЗАКОН", "за проба", "Чл. 1. (1) Първо. Второ. Трето."])[0], "base"
    )
    ops, _ = classify_text(
        "В чл. 1, ал. 1 последното изречение се изменя така:", _Ctx(), unit="§ 1",
        payload=["„Ново.“"],
    )  # fmt: skip
    steps = apply_group(st, [(o, Change("amended", "zid", (), "§ 1")) for o in ops])
    assert steps[0].ok, steps[0].reason
    assert st.nodes["chl-1/al-1"].text == "Първо. Второ. Ново."


def test_comma_added_at_the_end_with_words() -> None:
    # ДВ бр. 39/2005, § 110 (ЗППЦК)
    got = _amended(
        ["Чл. 1. Първо."], "В чл. 1 накрая се добавя запетая и се добавя „както и второ“."
    )
    assert got["chl-1"][1] == "Първо, както и второ."


def test_first_quote_of_a_replacement_not_closed() -> None:
    # ДВ бр. 16/2026, § 95 (ЗОНПИ чл. 108, ал. 6)
    got = _amended(["Чл. 1. По чл. 5 от Закона."], "В чл. 1 думите „чл. 5 се заменят с „чл. 7“.")
    assert got["chl-1"][1] == "По чл. 7 от Закона."


def _steps(lines: list[str], instruction: str) -> tuple[ActState, list[Step]]:
    st = ActState.from_parsed(parse_structure(["ЗАКОН", "за проба", *lines])[0], "base")
    ops, _ = classify_text(instruction, _Ctx(), unit="§ 1")
    return st, apply_group(st, [(o, Change("amended", "zid", (), "§ 1")) for o in ops])


def test_every_unit_named_gets_the_words() -> None:
    # ДВ бр. 30/2006, § 68 (ЗКФН чл. 15, 16 и 17): чл. 15 has "Глава", чл. 16 "глава"
    st, steps = _steps(
        ["Чл. 1. При прилагане на Глава трета от закона.", "Чл. 2. По реда на глава трета."],
        "В чл. 1 и чл. 2 думите „глава трета“ се заменят с „кодекса“.",
    )
    assert all(s.ok for s in steps)
    assert "ава трета" not in st.nodes["chl-1"].text + st.nodes["chl-2"].text


def test_a_unit_named_without_the_words_is_a_failed_step() -> None:
    # ДВ бр. 26/2011, § 10 (ЗБИЯЕ чл. 124, т. 4): passed over in silence before
    st, steps = _steps(
        ["Чл. 1. Законът за оръжията.", "Чл. 2. Нищо такова."],
        "В чл. 1 и чл. 2 думите „за оръжията“ се заменят с „за барута“.",
    )
    assert [(s.ok, [path_slug(t) for t in s.op.targets]) for s in steps] == [
        (True, ["chl-1", "chl-2"]),
        (False, ["chl-2"]),
    ]
    assert st.nodes["chl-2"].consolidation == "partial"


def test_forms_of_one_word_listed_together_are_no_failure() -> None:
    # ДВ бр. 30/2006, § 128 (ЗУБ чл. 85, ал. 1 и 4)
    _, steps = _steps(
        ["Чл. 1. Решава окръжният съд.", "Чл. 2. Пред окръжния съд."],
        "В чл. 1 и чл. 2 думите „окръжният“ и „окръжния“ се заменят съответно с "
        "„административният“ и „административния“.",
    )
    assert all(s.ok for s in steps)


def _located(lines: list[str]) -> list[tuple[str | None, str | None, bool]]:
    mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
    return [(x.op.old, x.op.new, x.op.everywhere) for x in mine]


def test_everywhere_in_the_act_in_the_points_of_a_transitional_section() -> None:
    # ДВ бр. 65/2006, § 120 (ЗВ): no point says „навсякъде“, the line above them does
    lines = [
        "§ 1. В чл. 1 думите „а“ се заменят с „б“.",
        "Преходни и заключителни разпоредби",
        "§ 2. Навсякъде в закона:",
        "1. Думите „русло“ и „русла“ се заменят съответно с „легло“ и „легла“.",
        "2. Думите „качествата“ се заменят с „качеството“.",
    ]
    assert _located(lines) == [
        ("а", "б", False),
        ("русло", "легло", True),
        ("русла", "легла", True),
        ("качествата", "качеството", True),
    ]


def test_everywhere_in_the_act_in_the_paragraphs_of_a_section() -> None:
    # ДВ бр. 81/2025, § 8 (ЗЖТ)
    lines = [
        "§ 1. В чл. 1 думите „а“ се заменят с „б“.",
        "Допълнителна разпоредба",
        "§ 2. (1) Навсякъде в закона думата „орган“ се заменя със „съвет“.",
        "(2) Навсякъде в закона думата „молба“ се заменя със „заявление“.",
    ]
    assert _located(lines) == [
        ("а", "б", False),
        ("орган", "съвет", True),
        ("молба", "заявление", True),
    ]


def test_words_of_another_act_named_without_a_unit() -> None:
    # ДВ бр. 99/2002, § 39 (ЗВСГЗГФ)
    lines = [
        "§ 1. В Закона за водите (обн., ДВ, бр. 67 от 1999 г.) думите „поземлена/та комисия“ се "
        "заменят с „общинска/та служба“."
    ]
    mine, _ = ops_for_act(split_instructions(lines), own=False, target_title="Закон за водите")
    assert [(x.op.old, x.op.everywhere) for x in mine] == [("поземлена/та комисия", True)]


def test_both_forms_of_a_word_written_out() -> None:
    # ДВ бр. 76/2005, § 49, ал. 1 and 3 (ЗКНВП)
    got = _amended(
        [
            "Чл. 1. (1) Прекурсори са вещества от приложение № 4.",
            "(2) Веществата от приложение № 4 се вписват.",
        ],
        "Навсякъде в закона думите „вещества/веществата от приложение № 4“ се заменят съответно "
        "с „прекурсори/прекурсорите“.",
    )
    assert got["chl-1/al-1"][1] == "Прекурсори са прекурсори."
    assert got["chl-1/al-2"][1] == "Прекурсорите се вписват."


def test_two_words_with_a_slash_are_two_words() -> None:
    # ДВ бр. 39/2024 (ЗООС)
    got = _amended(
        ["Чл. 1. (1) Предприятие/съоръжение с нисък потенциал.", "(2) Предприятие с план."],
        "В чл. 1, ал. 1 думите „Предприятие/съоръжение“ се заменят с „Обект/площадка“.",
    )
    assert got["chl-1/al-1"][1] == "Обект/площадка с нисък потенциал."


def test_the_names_of_some_chapters_and_the_text_of_others() -> None:
    # ДВ бр. 101/2010, § 45 (ЗЗВВХВС)
    ops, _ = classify_text(
        "В наименованията на глави втора и седма и навсякъде в глави първа, втора и осма думата "
        "„препарат“ се заменя със „смес“.",
        _Ctx(),
    )
    assert [([path_slug(t) for t in o.targets], o.heading, o.everywhere) for o in ops] == [
        (["glava-2"], True, False),
        (["glava-7"], True, False),
        (["glava-1", "glava-2", "glava-8"], False, True),
    ]


def test_the_conjunction_before_words() -> None:
    # ДВ бр. 52/2025, § 21 (ЗЧРБ чл. 26, ал. 10)
    got = _amended(
        ["Чл. 1. (1) По чл. 24б, 24в и 24п, с изключение на чл. 24."],
        "В чл. 1, ал. 1 съюзът „и“ преди думите „24п“ се заменя със запетая и след думите "
        "„24п“ се добавя „и 24с“.",
    )
    assert got["chl-1/al-1"][1] == "По чл. 24б, 24в, 24п и 24с, с изключение на чл. 24."


def test_an_article_in_a_list_with_a_missing_comma() -> None:
    # ДВ бр. 24/2018, § 47 (ЗЧРБ чл. 40, ал. 1, т. 1)
    got = _amended(
        ["Чл. 1. (1) По чл. 24, 24е 24з, 24к, 24м, чл. 25, ал. 1."],
        "В чл. 1, ал. 1 след думите „чл. 24м“ се добавя „чл. 24н, 24о“.",
    )
    assert got["chl-1/al-1"][1] == "По чл. 24, 24е 24з, 24к, 24м, 24н, 24о, чл. 25, ал. 1."


def test_two_places_of_struck_words_and_two_paragraphs_of_a_section() -> None:
    # ДВ бр. 20/2000, § 3 (ЗСБТ)
    lines = [
        "§ 1. (1) В чл. 6, ал. 1, изречение първо и ал. 3 думите „заместник“ и в чл. 66 думите "
        "„или него“ се заличават. (2) В чл. 6, ал. 1, изречение първо думата „трима“ се заменя "
        "с „четирима“."
    ]
    mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
    assert [([path_slug(t) for t in x.op.targets], x.op.old) for x in mine] == [
        (["chl-6/al-1"], "заместник"),
        (["chl-6/al-3"], "заместник"),
        (["chl-66"], "или него"),
        (["chl-6/al-1"], "трима"),
    ]


def test_the_currency_written_out_and_a_line_break_hyphen() -> None:
    # ДВ бр. 93/2002, § 49 (ЗТИП чл. 55), бр. 20/2003, § 1 (ЗПСК чл. 3)
    got = _amended(
        ["Чл. 1. (1) Глоба от 100 до 500 лв. по списъка-приложение към закона."],
        "В чл. 1, ал. 1 думите „от 100 до 500 лева“ се заменят с „от 50 до 250 евро“, а думите "
        "„списъка-приложе-ние“ се заменят с „списъка“.",
    )
    assert got["chl-1/al-1"][1] == "Глоба от 50 до 250 евро по списъка към закона."


def test_everywhere_holds_for_the_texts_the_same_law_puts_in_force_later() -> None:
    # ДВ бр. 93/2002, § 52 (ЗТИП): in force before the articles the law creates
    src = Source(id="zid", title="", short="", dv=DvIssue(year=2002, number=93, date="2002-10-01"),
                 url="", sha256="", id_mat=1)  # fmt: skip
    lines = [
        "§ 1. Създава се чл. 2:",
        "„Чл. 2. Държавната агенция издава наредба.“",
        "§ 2. Навсякъде в закона думите „Държавната агенция“ се заменят с „агенцията“.",
    ]
    mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
    new = [x for x in mine if x.op.kind == "insert"]
    every = [x for x in mine if x.op.everywhere]
    path = parse_slug("chl-2")
    groups = [
        Group(src, path, "§ 1", new, "2002-12-02", "", 0),
        Group(src, path, "§ 2", every, "2002-11-09", "", 1),
    ]
    got = _everywhere_again(groups)
    assert [(g.in_force, g.top_label) for g in got] == [
        ("2002-12-02", "§ 1"),
        ("2002-11-09", "§ 2"),
        ("2002-12-02", "§ 2"),
    ]
    assert got[2].ops[0].op is not every[0].op


def test_words_named_without_the_word_for_them() -> None:
    # ДВ бр. 39/2024, § 24 (ЗЗО чл. 76, ал. 4)
    assert _ops("В чл. 76, ал. 4 „или на сестрите“ се заменят с „на сестрите“.") == _ops(
        "В чл. 76, ал. 4 думите „или на сестрите“ се заменят с „на сестрите“."
    )


def test_everywhere_in_a_named_law_before_its_note() -> None:
    # ДВ бр. 43/2008, § 78 (ЗБР), бр. 28/2005, § 18 (ЗФИ), бр. 70/2004, § 10 (ЗГР)
    lines = [
        "§ 78. Навсякъде в Закона за водите (обн., ДВ, бр. 67 от 1999 г.; изм., бр. 81 от 2000 "
        "г.) думите „здравно заведение“ се заменят с „лечебно заведение“."
    ]
    mine, _ = ops_for_act(split_instructions(lines), own=False, target_title="Закон за водите")
    assert [(x.op.old, x.op.new, x.op.everywhere) for x in mine] == [
        ("здравно заведение", "лечебно заведение", True)
    ]


def test_new_words_at_the_end_that_open_a_list() -> None:
    # ДВ бр. 88/2023, § 104 (ЗЛПХМ чл. 266а, ал. 5): lost without a trace
    lines = [
        "§ 1. В чл. 26, ал. 5 накрая се добавя „които включват следните възможности:",
        "1. чрез процедура;",
        "2. чрез споразумения.“",
    ]
    mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
    assert [(x.op.kind, [path_slug(t) for t in x.op.targets]) for x in mine] == [
        ("append-words", ["chl-26/al-5"]),
        ("insert", ["chl-26/al-5/t-1", "chl-26/al-5/t-2"]),
    ]


def test_the_words_before_two_names_are_struck_not_the_names() -> None:
    # ДВ бр. 45/2005, § 66, т. 3 (ЗТИП, § 4 от ДР)
    got = _amended(
        [
            "Чл. 1. (1) Надзорът в системите на отбраната, системите на вътрешните работи и на "
            "транспорта се осъществява от органи."
        ],
        "В чл. 1, ал. 1 думите „системите на“ и думата „на“ съответно пред думите „вътрешните "
        "работи“ и „транспорта“ се заличават.",
    )
    assert got["chl-1/al-1"][1] == (
        "Надзорът в системите на отбраната, вътрешните работи и транспорта се осъществява от "
        "органи."
    )


def test_a_point_created_in_the_renumbered_paragraph() -> None:
    # ДВ бр. 54/2020, § 2, т. 8 (ЗТИП чл. 34а)
    lines = ["§ 2. В чл. 34а:", "1. Досегашната ал. 9 става ал. 10 и в нея се създава т. 6:",
             "„6. неподаване на заявление.“"]  # fmt: skip
    mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
    assert [path_slug(t) for t in mine[-1].op.targets] == ["chl-34a/al-10/t-6"]


def _laws(lines: list[str], *laws: list[str]) -> tuple[ActState, list[bool]]:
    st = ActState.from_parsed(parse_structure(["ЗАКОН", "за проба", *lines])[0], "base")
    oks: list[bool] = []
    for i, law in enumerate(laws):
        mine, _ = ops_for_act(split_instructions(law), own=True, target_title="Закон за водите")
        change = Change("amended", f"zid-{i}", (), "§ 1")
        oks += [s.ok for s in apply_group(st, [(x.op, change) for x in mine])]
    return st, oks


def test_points_repealed_beside_one_the_text_lacks() -> None:
    # ДВ бр. 65/2008, § 24 (ЗПСК, приложение № 1): т. 1 and 2 go all the same
    st, oks = _laws(
        ["Чл. 1. (1) Списък:", "1. едно;", "2. две;", "3. три."],
        ["§ 1. В чл. 1, ал. 1 т. 1, 2 и 7 се отменят."],
    )
    assert oks == [True, False]
    assert [st.nodes[f"chl-1/al-1/t-{k}"].status for k in (1, 2, 3)] == [
        "repealed", "repealed", "live",
    ]  # fmt: skip


def test_a_new_article_where_every_paragraph_was_repealed() -> None:
    # ДВ бр. 83/2019, § 26 (ЗТТСТИ чл. 45)
    st, oks = _laws(
        ["Чл. 1. (1) Едно.", "(2) Две.", "Чл. 2. Друго."],
        ["§ 1. В чл. 1 ал. 1 и 2 се отменят."],
        ["§ 1. Създава се чл. 1:", "„Чл. 1. Нов текст.“"],
    )
    assert all(oks)
    assert (st.nodes["chl-1"].status, st.nodes["chl-1"].text) == ("live", "Нов текст.")


def test_new_words_at_the_end_that_open_letters() -> None:
    # ДВ бр. 35/2025, § 9 (ЗГ чл. 54, ал. 1, т. 2)
    lines = ["§ 9. В чл. 54, ал. 1, т. 2 накрая се добавя „към тях, като:", "а) първо, и",
             "б) второ;“."]  # fmt: skip
    mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
    assert [(x.op.kind, [path_slug(t) for t in x.op.targets]) for x in mine] == [
        ("append-words", ["chl-54/al-1/t-2"]),
        ("insert", ["chl-54/al-1/t-2/b-a", "chl-54/al-1/t-2/b-b"]),
    ]


def test_a_zone_created_with_its_sections() -> None:
    # ДВ бр. 35/1999, § 27 (ЗАЗ): the zone's title on two lines; бр. 88/2005, § 40 (ЗПУ)
    st, oks = _laws(
        ["Чл. 1. Едно.", "Чл. 2. Друго."],
        [
            "§ 1. Създават се преходни и заключителни разпоредби:",
            "„ПРЕХОДНИ И ЗАКЛЮЧИТЕЛНИ", "РАЗПОРЕДБИ", "§ 3. Трети.", "§ 4. Четвърти.“",
        ],
        ["§ 1. Създава се допълнителна разпоредба:", "„Допълнителна разпоредба",
         "Параграф единствен. По смисъла на този закон „лице“ е всеки.“"],
    )  # fmt: skip
    assert all(oks)
    assert [st.nodes[k].text for k in ("pzr/par-3", "pzr/par-4", "dr/par-1")] == [
        "Трети.", "Четвърти.", "По смисъла на този закон „лице“ е всеки.",
    ]  # fmt: skip


def test_annexes_named_with_and_between_their_numbers() -> None:
    # ДВ бр. 94/2010, § 24 (ЗКПО), бр. 41/2003, § 82 (ППЗЛОД), бр. 108/2006, § 101 (ЗДДС)
    def annexes(lines: list[str]) -> list[str]:
        mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
        assert all(x.op.note == "whole annex" for x in mine)
        return [path_slug(t) for x in mine for t in x.op.targets]

    assert annexes(
        [
            "§ 1. Създават се приложения № 4, 5 и 6:",
            "„Приложение № 4",
            "Едно",
            "Приложение № 5",
            "Две",
            "Приложение № 6",
            "Три“",
        ]
    ) == ["pril-4", "pril-5", "pril-6"]
    assert annexes(
        [
            "§ 1. Създава се приложение № 2 към глава деветнадесета „а“:",
            "„Приложение № 2 към глава деветнадесета „а“",
            "1. Отпадъци.“",
        ]
    ) == ["pril-2"]


def test_an_article_replaced_by_a_text_numbered_without_its_word() -> None:
    # ДВ бр. 100/1996, § 1 (ЗДТ)
    st, oks = _laws(
        ["Чл. 1. Едно.", "Чл. 2. Друго."],
        ["§ 1. Член 1 се изменя така:", "„1. Държавните такси се събират от съдилищата.“"],
    )
    assert oks == [True]
    assert st.nodes["chl-1"].text == "Държавните такси се събират от съдилищата."


def test_a_unit_without_the_words_through_the_whole_history() -> None:
    # the failed step of a part of an op has its § in the history (scale run 52266895710)
    def src(n: int, date: str) -> Source:
        return Source(id=f"m{n}", title="Закон", short="З", dv=DvIssue(year=2020, number=n,
                      date=date), url="", sha256="", id_mat=n)  # fmt: skip

    c = consolidate_sources(
        slug="zv", short="ЗВ", title="Закон за водите", kind="zakon",
        base=(src(1, "2020-01-03"), ["ЗАКОН", "за водите", "Чл. 1. Реката е синя.",
                                     "Чл. 2. Морето е голямо."]),
        amendments=[(replace(src(20, "2020-03-06"), title="Закон за изменение на Закона за водите"),
                     ["ЗАКОН", "за изменение на Закона за водите",
                      "§ 1. В чл. 1 и чл. 2 думата „синя“ се заменя с „бяла“."])],
    )  # fmt: skip
    assert [(g.top_label, s.ok) for g, s in c.history.steps] == [("§ 1", True), ("§ 1", False)]


def test_a_section_after_an_article_in_a_list_with_a_sentence() -> None:
    # ДВ бр. 39/2005, § 135 (ЗППЦК): „§ 1, т. 22 от допълнителните разпоредби“ is no т. 22 of ал. 1
    text = (
        "В чл. 119, ал. 4, чл. 112а, ал. 3, изречение второ, чл. 222, ал. 1 и § 1, т. 22 от "
        "допълнителните разпоредби думите „лице“ се заменят с „дружество“."
    )
    assert [t for _, ts, _ in _ops(text) for t in ts] == [
        "chl-119/al-4", "chl-112a/al-3", "chl-222/al-1", "dr/par-1/t-22",
    ]  # fmt: skip


def test_the_instruction_is_kept_as_printed() -> None:
    text = (
        "Навсякъде в Закона за водите (обн., ДВ, бр. 67 от 1999 г.) думите „река“ се заменят с "
        "„поток“."
    )
    ops, _ = classify_text(text, _Ctx(), unit="§ 1")
    assert [(o.raw, o.everywhere) for o in ops] == [(text, True)]


def test_a_form_of_the_word_the_units_lack_is_no_failure() -> None:
    # ДВ бр. 39/2005, § 135 (ЗППЦК), бр. 63/2010, § 45 (ЗЗВВХВС)
    st, steps = _steps(
        ["Чл. 1. С разрешение на председателя.", "Чл. 2. По искане на председателя."],
        "В чл. 1 и чл. 2 думите „председателят“ и „председателя“ се заменят съответно с "
        "„директорът“ и „директора“.",
    )
    assert all(s.ok for s in steps)
    assert st.nodes["chl-1"].consolidation == "derived"
    assert "директора" in st.nodes["chl-2"].text
    _, steps = _steps(
        ["Чл. 1. С разрешение на комисията."],
        "В чл. 1 думите „председателят“ и „председателя“ се заменят съответно с "
        "„директорът“ и „директора“.",
    )
    assert not any(s.ok for s in steps)  # neither form: the instruction failed


def _one(text: str, below: str | None = None) -> list[tuple[str, str | None, str | None]]:
    ops, _ = classify_text(text, _Ctx(), unit="§ 1", payload=[below] if below else None)
    return [(o.kind, o.old, o.new) for o in ops]


def test_words_added_from_the_line_below() -> None:
    # ДВ бр. 54/2002, § 11 (ЗЗО), бр. 61/2002, § 74 (ЗППЦК), бр. 45/1995, § 26 (ЗСПЗЗ)
    assert _one(
        "В чл. 33, т. 4 след думата „бежанец“ се поставя запетая и се добавя:",
        "„хуманитарен статут“.",
    ) == [("insert-words", None, "хуманитарен статут")]
    assert _one("В чл. 5, ал. 1 в началото се добавя:", "„Извън случая по чл. 1“.") == [
        ("prepend-words", None, "Извън случая по чл. 1")
    ]
    assert _one("В чл. 7, ал. 8 накрая се добавя:", "„Исковете са без такса.“") == [
        ("append-words", None, "Исковете са без такса.")
    ]
    ops, _ = classify_text(
        "В чл. 7, ал. 7 се добавя ново второ изречение:", _Ctx(), unit="§ 1",
        payload=["„Важи и за тях.“ Изречение второ става изречение трето."],
    )  # fmt: skip
    assert [(o.kind, o.note) for o in ops] == [("insert", "изречение второ")]


def test_slips_of_the_instruction_itself() -> None:
    # ДВ бр. 86/2018, § 112 (ЗОП чл. 236), бр. 44/2008, § 2 (ППЗЗКИ чл. 119)
    assert _one("В чл. 236, т. 3 думите по думите „чл. 4 и 5“ се заменят с „чл. 5“.") == [
        ("replace-words", "чл. 4 и 5", "чл. 5")
    ]
    assert _one(
        "В чл. 119 думите „Сигурност - военна полиция“ („Сигурност - ВП“)“ се заменят с "
        "„Военна полиция“."
    ) == [("replace-words", "„Сигурност - военна полиция“ („Сигурност - ВП“)", "„Военна полиция“")]


def test_a_title_with_a_relative_clause_is_read_again() -> None:
    from murtvi.bulk.scan import reread_title

    assert reread_title("Закона за някои права на лицата, които са били президенти на България")
    assert not reread_title("Закона за собствеността и Правилника за вписванията")


def test_a_data_directory_without_the_facts_is_an_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # batch 52276556174 moved no date and lost НК чл. 225, ал. 3: its work copy of data/ had
    # none of the files, and the rebuild took that for „no facts“
    from murtvi.export import build

    monkeypatch.setenv("MURTVI_DATA", str(tmp_path))
    with pytest.raises(FileNotFoundError):
        build._facts("moved-commencements.yaml")
    workflow = (repo_root() / ".github" / "workflows" / "scale.yml").read_text("utf-8")
    copied = re.search(r"cp data/bulk/\{([\w,-]+)\}\.yaml", workflow)
    source = Path(build.__file__).read_text("utf-8")
    assert copied is not None
    assert set(copied[1].split(",")) == set(re.findall(r'_facts\("([\w-]+)\.yaml"\)', source))


def test_an_annex_attached_to_another_article() -> None:
    # ДВ бр. 100/2013 and бр. 105/2014, § 39, т. 20 (ЗКПО, приложение № 5)
    lines = [
        "Чл. 1. Нещо.",
        "Приложение № 5 към чл. 200а, ал. 4, т. 1, буква „а“",
        "Списък на лицата по чл. 200а, ал. 4, т. 1, буква „а“",
    ]
    got = _amended(lines, "В приложение № 5 навсякъде думите „ал. 4“ се заменят с „ал. 6“.")
    assert "чл. 200а, ал. 6, т. 1" in (got["pril-5"][0] or "")
    assert "чл. 200а, ал. 6, т. 1" in got["pril-5"][1]
    got = _amended(
        lines,
        "Досегашното приложение № 5 към чл. 200а, ал. 4, т. 1, буква „а“ става приложение № 5 към "
        "чл. 195, ал. 12, т. 1, буква „а“ и в наименованието думите „чл. 200а, ал. 4, т. 1, буква "
        "„а“ се заменят с „чл. 195, ал. 12, т. 1, буква „а“.",
    )
    assert got["pril-5"][0] == "към чл. 195, ал. 12, т. 1, буква „а“"
    assert got["pril-5"][1].endswith("по чл. 195, ал. 12, т. 1, буква „а“")


@pytest.mark.parametrize(
    ("item", "got"),
    [
        # ДВ бр. 50/2010, § 24 (ППЗСП, приложение № 1), бр. 79/2017, § 4 (ППЗЗДет, № 8)
        ("Точка ХІV се отменя.", ("repeal", ["pril-8/razdel-14"])),
        ("Раздел IV се отменя.", ("repeal", ["pril-8/razdel-4"])),
        ("В т. IV думите „а“ се заменят с „б“.", ("replace-words", ["pril-8/razdel-4"])),
        # бр. 55/2023 (ППЗДДС), бр. 15/2019 (ППЗРАСРБ), бр. 20/2022 (ЗЗП), бр. 8/2016
        ("Първият ред се отменя.", ("unparsed", ["pril-8"])),
        ("Таблица 3 се отменя.", ("unparsed", ["pril-8"])),
        ("Област 4. Природни науки се изменя така: „Ново“.", ("unparsed", ["pril-8"])),
        ("В Секция I текстът след раздел 7 се изменя така: „Ново“.", ("unparsed", ["pril-8"])),
        ("Точка ХІV след таблицата се изменя така: „Ново“.", ("unparsed", ["pril-8"])),
        ("Наименованието на клетка 23 се изменя така: „Ново“.", ("unparsed", ["pril-8"])),
        ("Наименованието се изменя така: „Ново“.", ("replace", ["pril-8"])),
        ("Изречение първо се изменя така: „Ново“.", ("replace", ["pril-8"])),
    ],
)
def test_a_part_of_an_annex_is_never_the_whole_annex(item: str, got: tuple[str, list[str]]) -> None:
    lines = [
        "§ 1. В приложение № 8 към чл. 52 се правят следните изменения:",
        f"1. {item}",
        "2. В т. 9 думите „в“ се заменят с „г“.",
    ]
    mine, _ = ops_for_act(split_instructions(lines), own=True, target_title="Закон за водите")
    assert (mine[0].op.kind, [path_slug(t) for t in mine[0].op.targets]) == got


def test_a_whole_annex_is_still_replaced() -> None:
    for line in (
        "§ 1. Приложение № 8 към чл. 52, т. 1 се отменя.",
        "§ 1. Приложението се отменя.",
        "§ 1. Приложения № 8 и 9 се отменят.",
    ):
        mine, _ = ops_for_act(split_instructions([line]), own=True, target_title="Закон за водите")
        assert mine[0].op.kind == "repeal", line


def test_a_new_formula_does_not_replace_the_words_around_it() -> None:
    # ДВ бр. 110/2013 (ППЗАДС чл. 58), бр. 98/2018 (ЗМДТ, приложение № 2, чл. 8)
    for line in (
        "§ 1. В чл. 58, ал. 1 формулата се изменя така: „О = 20 x А“.",
        "§ 1. В чл. 8, ал. 1 формулата в текста преди т. 1 се изменя така: „К = 1“.",
    ):
        mine, _ = ops_for_act(split_instructions([line]), own=True, target_title="Закон за водите")
        assert [x.op.kind for x in mine] == ["unparsed"], line


def test_a_roman_point_of_an_annex_and_its_neighbours() -> None:
    # ДВ бр. 20/2022, § 37 (ЗЗП, приложение № 7)
    st, oks = _laws(
        [
            "Чл. 1. Нещо.",
            "Приложение № 7 към чл. 47, ал. 4",
            "Стандартни указания за отказ:",
            "I. Право на отказ.",
            "II. Имате право да се откажете.",
            "III. Срокът за отказ е 7 дни.",
            "За да упражните правото си, уведомете ни.",
            "IV. Действие на отказа.",
            "Указания за попълване:",
            "1. Попълнете датата.",
            "2. Попълнете името.",
        ],
        [
            "§ 37. В приложение № 7 към чл. 47, ал. 4 се правят следните изменения:",
            "1. В Стандартните указания за отказ т. III се изменя така:",
            "„III. Срокът за отказ е 14 дни.",
            "Уведомете ни с писмо.“",
            "2. В Указанията за попълване т. 2 се изменя така:",
            "„2. Попълнете името и адреса.“",
        ],
    )
    assert oks == [True, True]
    assert st.nodes["pril-7/razdel-2"].status == "live"
    third = st.nodes["pril-7/razdel-3"]
    assert "14 дни" in (third.heading or "") + third.text
    assert "писмо" in third.text
    assert st.nodes["pril-7/t-2"].text == "Попълнете името и адреса."
