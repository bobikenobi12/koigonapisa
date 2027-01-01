# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs of the acts that failed the checklist for one item: an annex set out by fields of
science with its tables row by row, a ruling that annuls cells of such a table, a heading moved
after an article."""

from __future__ import annotations

from murtvi.amend.engine import ActState, Change, apply_group
from murtvi.export.build import ruling_ops_read
from murtvi.legal.paths import parse_slug, path_slug
from murtvi.model import Segment
from murtvi.parse.amending import (
    ANNEX_PART,
    HEADING_MOVED,
    ROWS_RENUMBERED,
    AmendOp,
    _Ctx,
    classify_text,
)
from murtvi.parse.normalize import normalize_inline
from murtvi.parse.structure import parse_structure
from murtvi.sources.dv import parse_material

_ACT = [
    "ПРАВИЛНИК", "за проба", "Глава първа", "ОБУЧЕНИЕ", "Раздел I", "Ограмотяване",
    "Чл. 1. Първи.", "Раздел II", "Квалификация", "Чл. 2. Втори.", "Чл. 3. Трети.",
    "Чл. 4. Четвърти.",
]  # fmt: skip

_ANNEX = [
    "ПРАВИЛНИК", "за проба", "Чл. 1. Изискванията са в приложението.",
    "Приложение към чл. 1", "Минимални изисквания по области",
    "Област 1. Педагогически науки",
    "А | 1. Дисертационен труд | 50",
    "Област 2. Природни науки",
    "Професионално направление 2.1. Физически науки, 2.2. Химически науки",
    "Таблица 1",
    "А | 1. Дисертационен труд | 50",
    "Забележки:",
    "1. Първа бележка.",
    "2. Втора бележка.",
]  # fmt: skip


def _state(lines: list[str]) -> ActState:
    return ActState.from_parsed(parse_structure(lines)[0], "base")


def _apply(st: ActState, ops: list[AmendOp], source: str = "a") -> None:
    change = Change("amended", source, (Segment(t="sec", n=1),), "§ 1")
    for step in apply_group(st, [(o, change) for o in ops]):
        assert step.ok, step.reason


def test_a_heading_moved_after_an_article() -> None:
    # ДВ бр. 95/2005, § 22, ППЗНЗ: раздел II of глава единадесета begins after чл. 58
    st = _state(_ACT)
    text = "Наименованието на глава първа, раздел II „Квалификация“ се поставя след чл. 3."
    ops, _ = classify_text(normalize_inline(text), _Ctx(), unit="§ 22")
    (op,) = ops
    assert (op.kind, op.note, path_slug(op.targets[0]), path_slug(op.to[0])) == (
        "provision", HEADING_MOVED, "glava-1/razdel-2", "chl-3")  # fmt: skip
    _apply(st, ops)
    assert [st.nodes[f"chl-{n}"].parent for n in (1, 2, 3, 4)] == [
        *["glava-1/razdel-1"] * 3, "glava-1/razdel-2"]  # fmt: skip
    assert [st.nodes[f"chl-{n}"].text for n in (2, 3)] == ["Втори.", "Трети."]


def test_an_annex_by_fields_of_science() -> None:
    # ДВ бр. 56/2018, ППЗРАСРБ, приложение към чл. 1а, ал. 1
    st = _state(_ANNEX)
    rows = {s: (n.heading, n.text) for s, n in st.nodes.items() if s.startswith("pril/")}
    assert rows == {
        "pril/red-1": ("Област 1. Педагогически науки", "А | 1. Дисертационен труд | 50"),
        "pril/red-2": (
            "Област 2. Природни науки",
            "Професионално направление 2.1. Физически науки, 2.2. Химически науки Таблица 1\n"
            "А | 1. Дисертационен труд | 50",
        ),
        "pril/red-3": (None, "Забележки:"),
        "pril/red-3/t-1": (None, "Първа бележка."),
        "pril/red-3/t-2": (None, "Втора бележка."),
    }


def test_a_field_written_anew_in_two_parts() -> None:
    # ДВ бр. 15/2019, § 3, т. 1: област 4 gets tables of its own for направление 4.4
    st = _state(_ANNEX)
    row = st.nodes["pril/red-2"].path
    new = ["„Област 2. Природни науки", "Професионално направление 2.1. Физически науки",
           "А | 1. Труд | 50", "Професионално направление 2.2. Химически науки",
           "А | 1. Труд | 60“"]  # fmt: skip
    _apply(st, [AmendOp(kind="replace", unit="§ 3", raw="", targets=[row], payload=new)])
    assert st.nodes["pril/red-2"].text == ""
    assert st.nodes["pril/red-2/red-1"].text == "А | 1. Труд | 50"
    second = st.nodes["pril/red-2/red-2"]
    assert second.heading == "Професионално направление 2.2. Химически науки"
    assert (second.text, second.parent) == ("А | 1. Труд | 60", "pril/red-2")


def test_a_ruling_that_annuls_cells_and_a_repeal() -> None:
    cells = ruling_ops_read(199238)  # ВАС, ДВ бр. 76/2023, ППЗРАСРБ, направление 4.4
    assert {path_slug(t) for o in cells for t in o.targets} == {"pril/red-4/red-2"}
    assert all(o.kind == "replace-words" and o.old and o.new is not None for o in cells)
    (back,) = ruling_ops_read(21995)  # ВАС, ДВ бр. 10/2004, ППЗЛОД
    assert (back.kind, path_slug(back.targets[0])) == ("insert", "chl-12/al-3/t-4")
    assert ruling_ops_read(None) == []


def test_a_table_read_row_by_row() -> None:
    def td(x: str) -> str:
        return f"<td><p>{x}</p></td>"

    rows = "".join(f"<tr>{td(a)}{td(b)}{td(c)}</tr>" for a, b, c in [
        ("Група", "Показател", "Точки"), ("А", "1. Труд за<br>присъждане на степен", "50"),
        ("", "2. Монография", "100")])  # fmt: skip
    page = (
        '<html><body><span class="tdHead1">Правилник</span><div>'
        f"<p>Приложение към чл. 1</p><table>{rows}</table></div></body></html>"
    )
    whole = [x.strip() for x in parse_material(page, rows_whole=True).lines]
    assert "А | 1. Труд за присъждане на степен | 50" in whole
    assert not any("|" in x for x in parse_material(page).lines)
    under = frozenset({"Приложение № 1"})
    assert not any("|" in x for x in parse_material(page, rows_whole=under).lines)
    named = page.replace("Приложение към чл. 1", "Приложение № 1 към чл. 1")
    assert any("|" in x for x in parse_material(named, rows_whole=under).lines)
    assert not any("|" in x for x in parse_material(
        named.replace("№ 1 ", "№ 1а "), rows_whole=under).lines)  # fmt: skip


def test_an_annex_with_two_letters_in_its_number() -> None:
    # ДВ бр. 13/2017, § 37, and бр. 65/2022, § 37, ППЗАДС
    for no, slug in (("17аб", "pril-17ab"), ("5ба", "pril-5ba")):
        for text, kind in ((f"Създава се приложение № {no} към чл. 85в, ал. 2:", "insert"),
                           (f"Приложение № {no} се изменя така:", "replace")):  # fmt: skip
            ops, _ = classify_text(
                text, _Ctx(), payload=[f"„Приложение № {no} към чл. 85в, ал. 2", "Таблица“"]
            )
            assert [(o.kind, path_slug(o.targets[0])) for o in ops] == [(kind, slug)]


def test_rows_of_an_annex_renumbered() -> None:
    # ДВ бр. 59/2024, § 48, т. 3 and 4, ППЗАДС, приложение № 17аа
    st = _state(["ПРАВИЛНИК", "за проба", "Чл. 1. Кодовете са в приложение № 1.",
                 "Приложение № 1 към чл. 1", "1. | 2203 | В000", "2. | 9999 | S500",
                 "2. | 2204 | W300", "3. | 2205 | W200", "4. | 2206 | W200"])  # fmt: skip
    st.nodes[
        "pril-1"
    ].text = (
        "1. | 2203 | В000\n2. | 9999 | S500\n2. | 2204 | W300\n3. | 2205 | W200\n4. | 2206 | W200"
    )
    ctx = _Ctx(path=parse_slug("pril-1"))
    ops, _ = classify_text("Поредни № 2 – 4 стават съответно 3 – 5.", ctx, unit="§ 1")
    assert [(o.kind, o.note, o.old, o.new) for o in ops] == [
        ("provision", ROWS_RENUMBERED, "2-4", "3-5")
    ]
    _apply(st, ops)
    assert [x[:9] for x in st.nodes["pril-1"].text.split("\n")] == [
        "1. | 2203", "2. | 9999", "3. | 2204", "4. | 2205", "5. | 2206"]  # fmt: skip


def test_a_list_of_an_annex_from_the_issue_pdf() -> None:
    # ДВ бр. 101/2006, § 43, ППЗДДС, приложение № 15: т. 6 on are of later laws
    st = _state(["ПРАВИЛНИК", "за проба", "Чл. 1. Файлът е по приложение № 15.",
                 "Приложение № 15 към чл. 1", "Информацията съдържа файл."])  # fmt: skip
    _apply(st, [AmendOp(kind="insert", unit="§ 43", raw="", note=ANNEX_PART,
                        targets=[parse_slug("pril-15/red-1")],
                        payload=["Основания за отказ", "Файлът не се приема, когато:",
                                 "1. Не може да се прочете.", "2. Е непълен."])])  # fmt: skip
    assert st.nodes["pril-15/red-1"].heading == "Основания за отказ"
    assert st.nodes["pril-15/red-1"].text == "Файлът не се приема, когато:"
    assert st.nodes["pril-15/red-1/t-2"].text == "Е непълен."
    _apply(st, [AmendOp(kind="insert", unit="§ 39", raw="", targets=[
        parse_slug("pril-15/red-1/t-3")], payload=["„3. Друго.“"])], "b")  # fmt: skip
    assert st.nodes["pril-15/red-1/t-3"].text == "Друго."


def test_the_last_of_a_list_of_signs_is_no_heading() -> None:
    """ДВ бр. 25/1996, ППЗДвП чл. 54, ал. 5: „Д24 „Автобусна спирка““ over „Чл. 55.“."""
    body = [f"Чл. {n}. Водачите са длъжни да спират." for n in range(1, 10)]
    act = parse_structure(
        ["ПРАВИЛНИК", "за движението", *body,
         "Чл. 10. Знаците имат следните наименования:", "Д22 „Трамвайна спирка“",
         "Д23 „Тролейбусна спирка“", "Д24 „Автобусна спирка“",
         "Чл. 11. Пътен знак Д1 се поставя на път с две ленти."]
    )[0]  # fmt: skip
    units = {u.slug: u for u in act.units}
    assert units["chl-11"].heading is None
    assert units["chl-10"].text_lines[-1] == "Д24 „Автобусна спирка“"


def test_the_first_lettered_heading_is_no_part_of_the_title() -> None:
    """ЗЗД, раздел 2: „А) СКЛЮЧВАНЕ НА ДОГОВОРИТЕ“ over чл. 8, as „Б)“ over чл. 20а."""
    body = [f"Чл. {n}. Страните са свободни." for n in range(4, 20)]
    act = parse_structure(
        ["ЗАКОН", "за договорите", "Раздел I", "ДОГОВОРИ", "А) СКЛЮЧВАНЕ НА ДОГОВОРИТЕ",
         "Чл. 1. Договорът е съглашение.", "Чл. 2. Страните са две.",
         "Б) ДЕЙСТВИЕ НА ДОГОВОРИТЕ", "Чл. 3. Договорът има сила на закон.", *body]
    )[0]  # fmt: skip
    got = {u.slug: u.heading for u in act.units if u.heading}
    assert got == {
        "razdel-1": "ДОГОВОРИ",
        "chl-1": "А) СКЛЮЧВАНЕ НА ДОГОВОРИТЕ",
        "chl-3": "Б) ДЕЙСТВИЕ НА ДОГОВОРИТЕ",
    }


def test_the_dash_before_a_struck_abbreviation() -> None:
    """ДВ бр. 60/2014, § 8, ППЗЧРБ чл. 74, ал. 1: „дирекция „Миграция“ – МВР го снабдяват“."""
    st = _state(["ПРАВИЛНИК", "за проба", "Чл. 1. (1) Органите на дирекция „Миграция“ – МВР го "
                 "снабдяват с документ.", "(2) Службите дават становище."])  # fmt: skip
    ops, _ = classify_text(
        normalize_inline("В чл. 1, ал. 1 абревиатурата „МВР“ се заличава."), _Ctx(), unit="§ 8"
    )
    _apply(st, ops)
    text = st.nodes["chl-1/al-1"].text
    assert text == "Органите на дирекция „Миграция“ го снабдяват с документ."


def test_a_part_without_a_number_ends_the_last_chapter() -> None:
    """ДВ бр. 101/1993, ЗТТСТИ: „АДМИНИСТРАТИВНОНАКАЗАТЕЛНИ РАЗПОРЕДБИ“ after глава девета."""
    act = parse_structure(
        ["ЗАКОН", "за проба", "Глава първа", "ТЪРГОВИЯ", "Чл. 1. Търговията е свободна.",
         "АДМИНИСТРАТИВНОНАКАЗАТЕЛНИ РАЗПОРЕДБИ", "Чл. 2. Който купи, се наказва.",
         "Чл. 3. Който продаде, се наказва."]
    )[0]  # fmt: skip
    got = {u.slug: u.parent for u in act.units}
    assert got == {"glava-1": None, "chl-1": "glava-1", "chl-2": None, "chl-3": None}


def test_the_words_as_they_stood_before_the_renaming_of_the_same_act() -> None:
    """ДВ бр. 100/1997, ППЗОЗЗ: § 55 renames МЗХП everywhere, § 57 quotes „… към МЗХП“."""
    st = _state(["ПРАВИЛНИК", "за проба", "Чл. 1. Представител на регионална служба „Земя и "
                 "собственост“ към МЗХП в града.", "Чл. 2. Органите на МЗХП."])  # fmt: skip
    ops: list[AmendOp] = []
    for unit, text in (
        ("§ 55", "Навсякъде в правилника думите „МЗХП“ се заменят с „МЗГАР“."),
        ("§ 57", "В чл. 1 думите „„Земя и собственост“ към МЗХП“ се заменят с „„Собственост“ "
                 "към МЗГАР“."),
    ):  # fmt: skip
        ops += classify_text(normalize_inline(text), _Ctx(), unit=unit)[0]
    _apply(st, ops)
    assert st.nodes["chl-1"].text == (
        "Представител на регионална служба „Собственост“ към МЗГАР в града."
    )
    assert st.nodes["chl-2"].text == "Органите на МЗГАР."


def test_a_number_typed_together_with_what_it_counts() -> None:
    assert normalize_inline("от 26март 2013 г., до 10броя и 33на сто") == (
        "от 26 март 2013 г., до 10 броя и 33 на сто"
    )
    assert normalize_inline("имоти с площ над 5ха по чл. 76и и чл. 7жа") == (
        "имоти с площ над 5 ха по чл. 76и и чл. 7жа"
    )
