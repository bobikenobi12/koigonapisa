# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Rules added while repairing the правилници (acts of data/curation), each from its ДВ text."""

from __future__ import annotations

import pytest

from murtvi.amend.instructions import Located, ops_for_act, split_instructions
from murtvi.legal.paths import path_slug
from murtvi.parse.ks import ks_ops
from murtvi.sources.dv import parse_material
from tests.test_heldback_round1 import _live, _run

LOV = "Правилник за прилагане на Закона за лова и опазване на дивеча"


def _ops(text: str, *, own: bool = True, title: str = LOV) -> list[Located]:
    return ops_for_act(
        split_instructions(text.strip().split("\n")),
        own=own,
        target_title=title,
        aliases=[title.replace("Правилник ", "Правилника ")],
    )[0]


def _words(got: list[Located]) -> list[tuple[str | None, str | None]]:
    return [(x.op.old, x.op.new) for x in got]


def test_the_materials_own_number_is_not_text() -> None:
    page = (
        '<html><body><div style="width: 100%"><p>§ 1. Правилникът се приема на основание § 5.</p>'
        "<p>{}</p></div></body></html>"
    )
    assert parse_material(page.format("9720")).lines == [
        "§ 1. Правилникът се приема на основание § 5."
    ]
    # ППЗИНЗС, ДВ бр. 9/2010: the minister's signature goes with the number
    assert len(parse_material(page.format("Министър: М. Попова</p><p>681")).lines) == 1
    # words, or a number that is part of a line, stay
    assert parse_material(page.format("Министър: М. Дикме")).lines[-1] == "Министър: М. Дикме"
    assert parse_material(page.format("Общо: 120")).lines[-1] == "Общо: 120"


def test_a_section_with_no_chapter_is_replaced_whole() -> None:
    # ППЗОВСРБ, ДВ бр. 40/2015, § 1, т. 5
    got = _ops("""
§ 1. В правилника се правят следните изменения:
5. Раздел VII се изменя така:
„Раздел VII
Изпълнение на военна служба
Чл. 67. (1) Военнослужещите изпълняват военна служба.“
""")
    op = got[-1].op
    assert (op.kind, op.note) == ("replace", "whole heading")
    assert [path_slug(x) for x in op.targets] == ["razdel-7"]


def test_everywhere_in_the_regulation_leads_points() -> None:
    # ППЗЛОД, ДВ бр. 80/2010, § 45
    got = _ops("""
§ 45. Навсякъде в правилника:
4. Думите „лесничейство“ и „лесничейства“ се заменят съответно с „стопанство“ и „стопанства“.
""")
    assert _words(got) == [("лесничейство", "стопанство"), ("лесничейства", "стопанства")]
    assert all(x.op.everywhere for x in got)


def test_words_changed_in_every_act_of_the_council() -> None:
    # ПМС № 168/2007, ДВ бр. 62/2007, § 6
    text = """
§ 6. В нормативните актове на Министерския съвет:
1. Думите „министърът на горите“ и „министъра на горите“ се заменят съответно с „министърът на храните“ и „министъра на храните“.
§ 7. Министърът на финансите да извърши необходимите корекции.
"""  # noqa: E501
    want = [
        ("министърът на горите", "министърът на храните"),
        ("министъра на горите", "министъра на храните"),
    ]
    assert _words(_ops(text, own=False)) == want
    # a law is no act of the Council
    assert _ops(text, own=False, title="Закон за горите") == []


def test_words_and_an_abbreviation_are_one_list() -> None:
    # ППЗОЗЗ, ДВ бр. 9/2024, § 64
    got = _ops(
        "§ 64. В Правилника за прилагане на Закона за лова и опазване на дивеча (обн., ДВ, бр. 58 "
        "от 2001 г.), навсякъде думите „Министерството на горите“, „Министърът на горите“ и "
        "абревиатурата „МГ“ се заменят съответно с „Министерството на храните“, „Министърът на "
        "храните“ и „МХ“.",
        own=False,
    )
    assert _words(got) == [
        ("Министерството на горите", "Министерството на храните"),
        ("Министърът на горите", "Министърът на храните"),
        ("МГ", "МХ"),
    ]


def test_a_ruling_annuls_as_unlawful() -> None:
    """„Отменя като незаконосъобразна разпоредбата на § 4, ал. 2 от ПЗР на Правилника …“ (ВАС,
    ДВ бр. 73/2001, ППЗВВ)."""
    ops = ks_ops(
        [
            "РЕШЕНИЕ № 6288 от 31 юли 2001 г. по административно дело № 1062 от 2001 г.",
            "РЕШИ:",
            "Отменя като незаконосъобразна разпоредбата на § 4, ал. 2 от ПЗР на Правилника за "
            "прилагане на Закона за ветераните от войните, приет с ПМС № 168 от 1999 г.",
        ],
        ["Правилника за прилагане на Закона за ветераните от войните"],
    )
    assert [(o.kind, path_slug(o.targets[0])) for o in ops] == [("repeal", "pzr/par-4/al-2")]


def test_a_section_without_a_chapter_is_replaced_under_the_acts_context() -> None:
    """„В Правилника …, се правят следните изменения: 5. Раздел VII се изменя така: „Раздел VII …“"
    (ППЗОВСРБ, ДВ бр. 40/2015)."""
    act = "за прилагане на Закона за отбраната и въоръжените сили на Република България"
    ops = _ops(
        f"§ 1. В Правилника {act} (обн., ДВ, бр. 25 от 2010 г.) се правят следните изменения:\n"
        "5. Раздел VII се изменя така:\n„Раздел VII\nУчастие в операции\n"
        "Чл. 67. (1) Военнослужещите изпълняват военна служба.“",
        own=False,
        title=f"Правилник {act}",
    )
    (op,) = [x.op for x in ops]
    assert (op.kind, op.note, path_slug(op.targets[0])) == (
        "replace",
        "whole heading",
        "razdel-7",
    )


def test_commas_around_words_that_end_with_a_name_in_quotes() -> None:
    """ДВ бр. 68/2012, § 29, ППЗЗДет чл. 50: one mark closes the name and the added words."""
    want = [("ал. 1", "които предоставя дирекция „Социално подпомагане“,")]
    for close in ("“", "““"):
        for verb in (", добавя се", " и се добавя"):
            got = _ops(
                f"§ 1. В чл. 50, ал. 3 след думите „ал. 1“ се поставя запетая{verb} „които "
                f"предоставя дирекция „Социално подпомагане{close} и се поставя запетая."
            )
            assert [(x.op.anchor, x.op.new) for x in got] == want


def test_a_unit_named_before_its_act() -> None:
    title = "Правилник за прилагане на Закона за пътищата"
    name = "Правилника за прилагане на Закона за пътищата"

    def ops(*lines: str) -> list[tuple[str, str]]:
        got, _ = ops_for_act(
            split_instructions(list(lines)), own=False, target_title=title, aliases=[name]
        )
        return [(x.op.kind, path_slug(x.op.targets[0])) for x in got]

    # ДВ бр. 54/2006, ПМС № 161/2006
    assert ops(
        f"§ 2. В глава трета от {name}, приет с Постановление № 245 на Министерския съвет от "
        "2000 г. (обн., ДВ, бр. 98 от 2000 г.), раздел III „Концесии“ се отменя."
    ) == [("repeal", "glava-3/razdel-3")]
    # ДВ бр. 83/2006, ПМС № 270/2006
    assert ops(
        f"§ 12. Член 52а от {name} (обн., ДВ, бр. 98 от 2000 г.), се изменя така:",
        "„Чл. 52а. Забранява се продажбата.“",
    ) == [("replace", "chl-52a")]
    # an amending act's own §, and a rule that only applies the act: nothing of ours changes
    assert (
        ops(
            "§ 3. В § 35 от заключителните разпоредби на Постановление № 5 за изменение на "
            f"{name} (ДВ, бр. 1 от 2003 г.) думите „А“ се заменят с „Б“.",
            f"§ 4. Член 12 от {name} се прилага и за заварените случаи.",
        )
        == []
    )


def test_a_word_that_falls_after_others() -> None:
    # ВАС Решение № 7268/2012, ДВ бр. 43/2012, ППЗИНЗС
    act = "Правилника за прилагане на Закона за изпълнение на наказанията"
    [op] = ks_ops(
        [
            "РЕШИ:",
            f"Отменя частично нормата на чл. 295, ал. 6 от {act} (обн., ДВ, бр. 9 от 2010 г.), "
            "която гласи „… а за адвокатите – и адвокатска карта.“, като след израза „а за "
            "адвокатите – “ отпада съюзът „и“.",
        ],
        [act],
    )
    assert (op.kind, op.old, op.new) == (
        "replace-words",
        "а за адвокатите – и",
        "а за адвокатите –",
    )
    assert path_slug(op.targets[0]) == "chl-295/al-6"


def test_a_form_left_unclosed_ends_at_the_next_section() -> None:
    # ППЗДАНС, ДВ бр. 40/2024, § 12 – 13
    tops = split_instructions(
        [
            "§ 12. Приложение № 4 към чл. 47, ал. 1 се изменя така:",
            "„Приложение № 4 към чл. 47, ал. 1",
            "ВИЖ приложението",
            "§ 13. Приложение № 5 към чл. 47, ал. 1 се изменя така:",
            "„Приложение № 5 към чл. 47, ал. 1",
            "ВИЖ приложението“",
        ]
    )
    assert [t.label for t in tops] == ["§ 12", "§ 13"]
    assert tops[0].payload == ["„Приложение № 4 към чл. 47, ал. 1", "ВИЖ приложението"]


def test_the_main_text_is_not_its_points() -> None:
    # ППЗМИП чл. 14, ДВ бр. 21/2020, § 11: т. 1 is changed only by its own instruction
    st, steps = _run(
        ["Чл. 14. За контрола на дирекцията звеното:", "1. отговаря на дирекцията;", "2. пази."],
        [
            "§ 1. В чл. 14 се правят следните изменения:",
            "1. В основния текст след думата „дирекцията“ се добавя „и банката“.",
            "2. В т. 1 след думата „дирекцията“ се добавя „и банката“.",
        ],
    )
    assert [s.ok for s in steps] == [True, True]
    live = _live(st)
    assert live["chl-14"] == "За контрола на дирекцията и банката звеното:"
    assert live["chl-14/t-1"] == "отговаря на дирекцията и банката;"


@pytest.mark.parametrize(
    ("text", "annex"),
    [
        ("Досегашното приложение № 11 към чл. 53, ал. 1, т. 2 се изменя така:", 11),
        ("Приложението към чл. 42 „Класификатор на длъжностите“ се изменя така:", 0),
        ("Приложение № 2 към чл. 6, ал. 1 се изменя така:", 2),
    ],
)
def test_an_annex_named_by_its_article_is_the_annex(text: str, annex: int) -> None:
    # ДВ бр. 67/2021, § 95 (ППЗФИ); ДВ бр. 69/2011, § 50 (ЗДС)
    from murtvi.parse.amending import _whole_annex

    got = _whole_annex(text)
    assert got is not None
    assert got[0] == "replace"
    assert (got[1].t, got[1].n) == ("annex", annex)
