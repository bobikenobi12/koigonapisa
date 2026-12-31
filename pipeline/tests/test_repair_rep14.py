# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Commencement clauses read in part, table rows, the words of the ВАС (repair rep14, wave 12)."""

from murtvi.amend.engine import _tidy
from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.export.build import consolidate_sources, split_by_clauses, unread_clauses
from murtvi.legal.paths import path_slug
from murtvi.model import DvIssue
from murtvi.parse.amending import (
    AmendOp,
    _Ctx,
    about_spans,
    classify_text,
    unread_in_force_text,
)
from murtvi.parse.ks import ks_ops
from murtvi.parse.normalize import row_cells, text_tables
from murtvi.timeline import Source
from tests.test_failed_steps import ZID, src


def _clauses(text: str) -> list[tuple[str | None, str | None, list[str]]]:
    ops, _ = classify_text(text, _Ctx(), unit="§ 1", in_supplementary=True)
    return [
        (o.in_force, o.in_force_rule, [path_slug(t) for t in o.targets])
        for o in ops
        if o.kind == "set-in-force"
    ]


def test_a_roman_month_in_cyrillic_letters() -> None:
    # ДВ бр. 105/2008, § 2 (ППЗДДС)
    for month in ("ХII", "XII", "ХІІ"):
        assert _clauses(f"§ 2. Правилникът влиза в сила от 1.{month}.2008 г.") == [
            ("2008-12-01", "date", [])
        ]
    assert _clauses("§ 2. Законът влиза в сила от 1.IХ.1999 г.") == [("1999-09-01", "date", [])]


def test_from_the_promulgation_of_the_regulation() -> None:
    # ДВ бр. 6/2010, § 57 (ППЗДДС)
    text = (
        "§ 57. Правилникът влиза в сила от 1 януари 2010 г., с изключение на § 18, който влиза в "
        "сила от датата на обнародване на този правилник в „Държавен вестник“."
    )
    assert _clauses(text) == [("2010-01-01", "date", []), (None, "promulgation", ["par-18"])]
    # ДВ бр. 84/2011, § 15 (ППЗДДС)
    text = (
        "§ 15. Правилникът влиза в сила от 1 януари 2012 г. с изключение на: § 3, 4, § 5, т. 1, "
        "§ 6, 8, 12, 13 и 14, които влизат в сила от деня на обнародване на правилника в "
        "„Държавен вестник“."
    )
    assert _clauses(text)[1] == (
        None,
        "promulgation",
        ["par-3", "par-4", "par-5/t-1", "par-6", "par-8", "par-12", "par-13", "par-14"],
    )


def test_the_promulgation_of_another_act_is_not_the_acts_own() -> None:
    text = (
        "§ 5. Параграф 2 влиза в сила от деня на обнародване на правилника за прилагане на Закона "
        "за горите."
    )
    assert _clauses(text) == []
    assert [path_slug(t) for o in unread_in_force_text(text, "§ 5") for t in o.targets] == ["par-2"]


def test_the_act_issued_under_a_paragraph_of_its_law() -> None:
    # ППЗИНЗС, ДВ бр. 9/2010, § 6: the day of the whole regulation, not of „§ 12“
    text = (
        "§ 6. Правилникът се издава на основание § 12 от преходните и заключителните разпоредби "
        "на Закона за изпълнение на наказанията и задържането под стража и влиза в сила от 1 "
        "февруари 2010 г. с изключение на разпоредбата на чл. 20, която влиза в сила три години "
        "след приемането на програмата по §11 от преходните и заключителните разпоредби."
    )
    assert _clauses(text) == [("2010-02-01", "date", [])]
    assert [path_slug(t) for o in unread_in_force_text(text, "§ 6") for t in o.targets] == [
        "chl-20"
    ]


def test_a_list_goes_on_after_words_added() -> None:
    # ДВ бр. 46/2007, § 77, т. 2: § 63 was lost
    text = (
        "Параграф 2, т. 2, § 6, 7, 60, 61 (относно добавянето на думите „и 309б“) и 63, които "
        "влизат в сила 6 месеца след обнародването му в „Държавен вестник“."
    )
    assert _clauses(text)[0][2] == ["par-2/t-2", "par-6", "par-7", "par-60", "par-61", "par-63"]


def test_the_last_cell_of_a_row_struck_leaves_the_rows_apart() -> None:
    # ДВ бр. 9/2023 (ППЗДвП чл. 73, ал. 1)
    text = "Категория В | 50 | 90 | \nКатегории С, D | 50 | 80 | 100"
    assert _tidy(text) == "Категория В | 50 | 90 |\nКатегории С, D | 50 | 80 | 100"
    assert row_cells("Категория В | 50 | 90 |") == ["Категория В", "50", "90", ""]
    assert text_tables(_tidy(text))[0]["columns"] == 4


def _vas(lines: list[str], name: str) -> list[AmendOp]:
    return ks_ops(lines, [name])


def test_a_ruling_of_the_supreme_administrative_court_annuls() -> None:
    # ДВ бр. 107/2023 (ППЗДвП чл. 96, ал. 3)
    name = "Правилника за прилагане на Закона за движението по пътищата"
    [op] = _vas(["РЕШИ:", f"Отменя чл. 96, ал. 3, изречение второ от {name}."], name)
    assert op.raw.startswith("Отменя чл. 96, ал. 3")
    assert op.note == "ks-voided-words"
    # the whole provision: annulled, not declared unconstitutional (ДВ бр. 57/2020)
    [op] = _vas(["РЕШИ:", f"Отменя разпоредбата на чл. 87а от {name}."], name)
    assert (op.kind, op.note) == ("repeal", "vas-annulled")
    # a ruling of the Constitutional Court keeps its own words
    law = "Закона за движението по пътищата"
    [op] = _vas(["РЕШИ:", f"Обявява за противоконституционна разпоредбата на чл. 5 от {law}."], law)
    assert op.raw.startswith("Обявява за противоконституционни")
    assert op.note == "ks-voided"


def _split(lines: list[str], title: str, genitive: str) -> list[tuple[str, list[str], list[str]]]:
    located, clauses = ops_for_act(
        split_instructions(lines), own=True, target_title=title, target_genitive=genitive
    )
    out = split_by_clauses(located, [c.op for c in clauses], "2020-01-01")
    return [
        ((x.in_force or ("rest", ""))[0], [path_slug(t) for t in x.op.targets], x.op.payload)
        for x in out
    ]


def test_a_point_of_a_new_text_waits_for_its_own_day() -> None:
    # ДВ бр. 99/2019, § 3, т. 2, буква „а“ and § 11, т. 1 (КСО чл. 5, ал. 7, т. 4)
    lines = [
        "ЗАКОН",
        "за изменение и допълнение на Кодекса за социално осигуряване",
        "§ 3. В Кодекса за социално осигуряване се правят следните изменения:",
        "2. В чл. 5:",
        "а) алинея 7 се изменя така:",
        "„(7) Осигурителят е длъжен:",
        "1. да съхранява ведомости;",
        "2. да представи документ.“",
        "б) алинея 8 се изменя така:",
        "„(8) Редът се определя с инструкция.“",
        "в) алинея 9 се отменя.",
        "§ 11. Законът влиза в сила от 1 януари 2020 г., с изключение на § 3, т. 2, буква „а“ "
        "относно чл. 5, ал. 7, т. 2 и буква „б“, и т. 6, буква „а“, които влизат в сила от "
        "1 януари 2022 г.",
    ]
    got = _split(lines, "Кодекс за социално осигуряване", "Кодекса за социално осигуряване")
    assert got == [
        (
            "2020-01-01",
            ["chl-5/al-7"],
            ["„(7) Осигурителят е длъжен:", "1. да съхранява ведомости;“"],
        ),
        ("2022-01-01", ["chl-5/al-7/t-2"], ["2. да представи документ."]),
        ("rest", ["chl-5/al-8"], ["„(8) Редът се определя с инструкция.“"]),
        ("rest", ["chl-5/al-9"], []),
    ]


def test_the_first_paragraph_of_a_new_article_waits_for_its_own_day() -> None:
    # ДВ бр. 16/2024, § 13 and § 27, т. 2 (ЗЗРН чл. 29, ал. 1)
    lines = [
        "ЗАКОН",
        "за изменение и допълнение на Закона за закрила и развитие на културата",
        "§ 13. Член 29 се изменя така:",
        "„Чл. 29. (1) Директорът се назначава след конкурс.",
        "(2) Редът за конкурса се определя с правилник.“",
        "§ 27. Законът влиза в сила от 1 март 2024 г. с изключение на § 13 относно чл. 29, ал. 1, "
        "която влиза в сила от 1 септември 2024 г.",
    ]
    name = "за закрила и развитие на културата"
    got = _split(lines, f"Закон {name}", f"Закона {name}")
    assert [(d, t) for d, t, _ in got] == [
        ("2024-03-01", ["chl-29"]),
        ("2024-09-01", ["chl-29/al-1"]),
    ]


def test_a_ministers_amending_regulation_reports_the_clause_it_does_not_read() -> None:
    lines = [
        "Правилник",
        "за изменение и допълнение на Правилника за прилагане на Закона за данък върху "
        "добавената стойност",
        "§ 14. В чл. 5 думата „а“ се заменя с „б“.",
        "§ 30. Правилникът влиза в сила от деня на обнародването му в „Държавен вестник“ с "
        "изключение на § 14, който влиза в сила след решение на Европейската комисия.",
    ]
    located, _ = ops_for_act(
        split_instructions(lines),
        own=True,
        target_title="Правилник за прилагане на Закона за данък върху добавената стойност",
    )
    dv = DvIssue(year=2018, number=58, date="2018-07-13")
    src = Source(id="x", title="x", short="x", dv=dv, url="u", sha256="", id_mat=1)
    assert [x["unit"] for x in unread_clauses(src, lines, [], located)] == ["§ 30"]


def test_points_of_a_new_article_with_a_later_day() -> None:
    # ДВ бр. 86/2018, § 23 and § 141, т. 4 (ЗОП чл. 39а, ал. 2, т. 5 – 7 и 9)
    lines = [
        "ЗАКОН",
        "за изменение и допълнение на Закона за обществените поръчки",
        "§ 23. Създава се чл. 39а:",
        "„Чл. 39а. (1) Агенцията поддържа платформа.",
        "(2) Чрез платформата се извършват:",
        "1. публикуване;",
        "2. оценяване:",
        "а) на оферти;",
        "б) на заявления;",
        "3. други действия.",
        "(3) Платформата е безплатна.“",
        "§ 141. Законът влиза в сила от 1 март 2019 г., с изключение на § 23 относно чл. 39а, ал. "
        "2, т. 2, който влиза в сила от 1 януари 2021 г.",
    ]
    got = _split(lines, "Закон за обществените поръчки", "Закона за обществените поръчки")
    assert got == [
        (
            "2019-03-01",
            ["chl-39a"],
            [
                "„Чл. 39а. (1) Агенцията поддържа платформа.",
                "(2) Чрез платформата се извършват:",
                "1. публикуване;",
                "3. други действия.",
                "(3) Платформата е безплатна.“",
            ],
        ),
        (
            "2021-01-01",
            ["chl-39a/al-2/t-2"],
            ["2. оценяване:", "а) на оферти;", "б) на заявления;"],
        ),
    ]


def test_a_letter_of_a_new_paragraph_with_a_later_day() -> None:
    # ДВ бр. 102/2018, § 37 (ЗОП чл. 14, ал. 8, т. 2, буква „б“)
    lines = [
        "ЗАКОН",
        "за изменение и допълнение на Закона за обществените поръчки",
        "§ 37. В чл. 14 ал. 8 се изменя така:",
        "„(8) Законът не се прилага за:",
        "1. договори за помощ;",
        "2. договори за заплащане на:",
        "а) лекарствени продукти;",
        "б) помощни средства.“",
        "§ 42. Законът влиза в сила от 1 януари 2019 г. с изключение на § 37 относно чл. 14, ал. "
        "8, т. 2, буква „б“, който влиза в сила от 1 януари 2020 г.",
    ]
    got = _split(lines, "Закон за обществените поръчки", "Закона за обществените поръчки")
    assert [(d, t) for d, t, _ in got] == [
        ("2019-01-01", ["chl-14/al-8"]),
        ("2020-01-01", ["chl-14/al-8/t-2/b-b"]),
    ]
    assert got[0][2][-1] == "а) лекарствени продукти;“"


def test_a_point_right_after_a_paragraph_is_of_that_paragraph() -> None:
    # ДВ бр. 98/2018, § 70, т. 9 (ЗАДС чл. 47, ал. 4, т. 2); бр. 66/2023, § 46 (ДОПК)
    text = "параграф 43, т. 11 – относно чл. 47, ал. 4, т. 2, която влиза в сила от 28 юли 2020 г."
    assert [text[a:b].strip() for a, b in about_spans(text)] == ["относно чл. 47, ал. 4, т. 2"]
    text = "параграф 14, т. 10 относно чл. 182д, т. 11, 12 и 13, които влизат в сила от 1 май"
    assert [text[a:b].strip() for a, b in about_spans(text)] == ["относно чл. 182д"]


def test_one_of_the_points_a_change_adds_with_a_later_day() -> None:
    # ДВ бр. 71/2008, § 9, т. 6 and § 13 (ЗМПВВППРБ чл. 115м, ал. 1, т. 14)
    lines = [
        "ЗАКОН",
        "за изменение и допълнение на Закона за обществените поръчки",
        "§ 9. В чл. 115м, ал. 1 се създават т. 12 – 14:",
        "„12. управление на трафика;",
        "13. предоставяне на информация;",
        "14. отговорност за плановете.“",
        "§ 13. Разпоредбата на § 9 относно чл. 115м, ал. 1, т. 14 влиза в сила от 1 януари 2021 г.",
    ]
    got = _split(lines, "Закон за обществените поръчки", "Закона за обществените поръчки")
    assert [t for _, t, _ in got] == [
        ["chl-115m/al-1/t-12", "chl-115m/al-1/t-13"],
        ["chl-115m/al-1/t-14"],
    ]
    assert got[1][0] == "2021-01-01"


def test_a_unit_in_force_early_and_rewritten_on_the_day_of_the_law() -> None:
    # ДВ бр. 62/2018, § 9, т. 1 and бр. 13/2019, §§ 9 and 12 (ЗАРИДСНПНП § 8)
    base = [
        "ЗАКОН",
        "за примерните препратки",
        "Чл. 1. Министърът води регистър.",
        "Преходни и заключителни разпоредби",
        "§ 8. В едномесечен срок министърът издава наредбата.",
        "§ 9. Законът влиза в сила в 6-месечен срок от обнародването му в „Държавен вестник“, с "
        "изключение на § 8, който влиза в сила от деня на обнародването му в „Държавен вестник“.",
    ]
    zid = [
        "ЗАКОН",
        "за изменение и допълнение на Закона за примерните препратки",
        "§ 1. Параграф 8 от преходните и заключителните разпоредби се изменя така:",
        "„§ 8. Министърът издава наредбата в срок до 6 месеца.“",
        "§ 2. Законът влиза в сила от 28 януари 2019 г.",
    ]
    c = consolidate_sources(
        slug="zpp",
        short="ЗПП",
        title="Закон за примерните препратки",
        kind="zakon",
        base=(src("zpp", 62, "2018-07-27"), base),
        amendments=[(src("zid-2019-13", 13, "2019-02-12", ZID), zid)],
    )
    assert [(v.start, v.stop, v.status) for v in c.history.versions["pzr/par-8"]] == [
        ("2018-07-27", "2019-01-28", "live"),
        ("2019-01-28", None, "live"),
    ]


def test_a_point_of_one_of_several_new_paragraphs_with_a_later_day() -> None:
    # ДВ бр. 14/2022, § 43, т. 3 and § 51, т. 2 (ЗДДС чл. 173, ал. 15, т. 2)
    lines = [
        "ЗАКОН",
        "за изменение и допълнение на Закона за данък върху добавената стойност",
        "§ 43. В чл. 173 се създават ал. 14 и 15:",
        "„(14) Облагаема е доставката.",
        "(15) Освободени са придобиванията, чийто внос се освобождава по:",
        "1. член 172, ал. 2, или",
        "2. член 172, ал. 3.“",
        "§ 51. Законът влиза в сила от 1 януари 2022 г. с изключение на § 43 относно чл. 173, "
        "ал. 15, т. 2, която влиза в сила от 1 юли 2022 г.",
    ]
    name = "за данък върху добавената стойност"
    got = _split(lines, f"Закон {name}", f"Закона {name}")
    assert [(d, t) for d, t, _ in got] == [
        ("2022-01-01", ["chl-173/al-14", "chl-173/al-15"]),
        ("2022-07-01", ["chl-173/al-15/t-2"]),
    ]


def test_the_points_after_a_day_are_of_the_same_paragraph() -> None:
    # ДВ бр. 105/2014, § 34 and § 46, т. 3 (ЗАДС чл. 84, ал. 6, т. 9)
    lines = [
        "ЗАКОН",
        "за изменение и допълнение на Закона за акцизите и данъчните складове",
        "§ 34. В Закона за акцизите и данъчните складове се правят следните изменения:",
        "7. В чл. 39 думата „А“ се заменя с „Б“.",
        "21. В чл. 84:",
        "а) в ал. 6, т. 9 думата „В“ се заменя с „Г“;",
        "б) в ал. 18 думата „Д“ се заменя с „Е“.",
        "§ 46. Законът влиза в сила от 1 януари 2015 г., с изключение на параграф 34, т. 7, която "
        "влиза в сила от 1 януари 2016 г., т. 21, буква „а“ (относно чл. 84, ал. 6, т. 9), която "
        "влиза в сила от 1 юли 2015 г.",
    ]
    name = "за акцизите и данъчните складове"
    got = _split(lines, f"Закон {name}", f"Закона {name}")
    assert [(d, t) for d, t, _ in got] == [
        ("rest", ["chl-39"]),
        ("2015-07-01", ["chl-84/al-6/t-9"]),
        ("rest", ["chl-84/al-18"]),
    ]
