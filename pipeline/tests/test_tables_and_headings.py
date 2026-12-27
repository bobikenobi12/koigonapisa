# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Tables inside an article (чл. 21, ал. 1 ЗДвП), new chapters beside one another, „ЗА“ in
headings set in capitals."""

from __future__ import annotations

import yaml
from lxml import html as lhtml

from murtvi import config
from murtvi.bulk.scan import name_key
from murtvi.config import data_dir
from murtvi.export.build import apply_reads
from murtvi.legal.paths import format_path, parse_path
from murtvi.parse.normalize import is_table_row, normalize_text, row_cells, text_tables
from murtvi.parse.structure import Annex, annex_units, join_lines
from murtvi.refs.extract import UNRESOLVED, extract_refs
from murtvi.refs.registry import Registry, RegistryAct
from murtvi.sources.dv import _grid_rows, parse_material

from .test_engine_round3 import _apply, _state
from .test_heldback_round1 import _live, _ok

PAGE = """<html><body><div style="width: 100%"><p>{lead}</p><table>{rows}</table><p>“</p>
</div></body></html>"""


def _page(lead: str, rows: list[list[str]]) -> list[str]:
    tr = "".join("<tr>" + "".join(f"<td><p>{c}</p></td>" for c in r) + "</tr>" for r in rows)
    return parse_material(PAGE.format(lead=lead, rows=tr)).lines


def test_a_table_of_values_is_read_a_row_a_line_and_one_of_text_is_not() -> None:
    rows = [["Превозно средство", "Населено място"], ["Категория А", "50"], ["Мотокари", "–"]]
    assert _page("1. В ал. 1 таблицата се изменя така:", rows) == [
        "1. В ал. 1 таблицата се изменя така:",
        "Превозно средство | Населено място", "Категория А | 50", "Мотокари | –", "“",
    ]  # fmt: skip
    # an annex keeps its own reading, and so does text set out in columns
    assert "Категория А" in _page("§ 3. Приложение № 1 се изменя така:", rows)
    words = [["Орган", "Акт"], ["Министърът", "Наредба"], ["Съветът", "Решение"]]
    assert "Министърът" in _page("Чл. 5. Органите са:", words)


def test_the_speed_table_of_the_road_traffic_act_through_its_amendments() -> None:
    raw = yaml.safe_load((data_dir() / "registry/consolidation.yaml").read_text("utf-8"))
    recipe = raw["acts"]["zdvp"] if "acts" in raw else raw["zdvp"]
    base = recipe["base"]
    lines = (data_dir() / base["pdf"]["text"]).read_text("utf-8").splitlines()
    art = next(x for x in apply_reads(lines, base) if x.startswith("Чл. 21. (1)"))
    k = apply_reads(lines, base).index(art)
    zids = []
    for am in recipe["amendments"]:
        for r in am.get("reads") or []:
            if "таблицата" in str(r["as"]):
                zids.append(["§ 6. " + r["as"][0].split(". ", 1)[1], *r["as"][1:]])
    assert len(zids) == 2
    new = ["§ 6. В чл. 21 се правят следните изменения:", "1. В ал. 1 таблицата се изменя така:",
           "„", "Превозно средство | Населено място", "Категория А, А2 | 50", "“",
           "2. Създава се ал. 3:", "„(3) Забраната.“"]  # fmt: skip
    st = _state([*apply_reads(lines, base)[k : k + 8], "(2) Знак."])
    for zid in zids:
        _ok(_apply(st, zid))
    got = _live(st)["chl-21/al-1"].split("\n")
    assert got[0].endswith("км/ч:") and got[3] == "Категория В | 50 | 90 | 140 | 120"
    assert got[-1] == "Самоходни машини | 40 | 40 | – | –"
    _ok(_apply(st, new))
    got = _live(st)["chl-21/al-1"].split("\n")
    assert got[0].endswith("стойности на скоростта в км/ч:")
    assert got[1:] == ["Превозно средство | Населено място", "Категория А, А2 | 50"]


def test_new_chapters_stand_beside_one_another_in_their_part() -> None:
    """ДВ бр. 106/2023 on ЗКПО: част пета „а“ with глави 34а – 34л; бр. 110/2026: глава 34м."""
    st = _state(
        ["Част пета", "АЛТЕРНАТИВЕН ДАНЪК", "Глава тридесет и четвърта", "КОРАБИ", "Чл. 260. Едно.",
         "Част шеста", "НАКАЗАНИЯ", "Глава тридесет и пета", "НАРУШЕНИЯ", "Чл. 261. Две."]
    )  # fmt: skip
    for zid in (
        ["§ 5. Създава се част пета „а“ с чл. 260а – 260г:", "„Част пета „а“", "ДОПЪЛНИТЕЛЕН ДАНЪК",
         "Глава тридесет и четвърта „а“", "ОБЩИ", "Чл. 260а. А.",
         "Глава тридесет и четвърта „б“", "ОБЛАГАНЕ", "Раздел I", "Първично", "Чл. 260б. Б.",
         "Раздел II", "Вторично", "Чл. 260в. В.",
         "Глава тридесет и четвърта „в“", "ПЕЧАЛБА", "Чл. 260г. Г.“"],
        ["§ 6. Създава се глава тридесет и четвърта „г“ с чл. 260д:",
         "„Глава тридесет и четвърта „г“", "ПРЕХОД", "Чл. 260д. Д.“"],
    ):  # fmt: skip
        _ok(_apply(st, zid))
    up = {s: n.parent for s, n in st.nodes.items()}
    assert up["glava-34a"] == up["glava-34b"] == up["glava-34v"] == up["glava-34g"] == "chast-5a"
    assert up["glava-34b/razdel-2"] == "glava-34b" and up["chl-260v"] == "glava-34b/razdel-2"
    assert up["chl-260d"] == "glava-34g" and up["glava-35"] == "chast-6"


def test_za_in_a_heading_in_capitals_is_a_preposition() -> None:
    reg = Registry(
        [RegistryAct(slug="za", kind="zakon", title="Закон за администрацията", short="ЗА")]
    )
    for text in ("ТАКСИ ЗА ДОСТЪП", "ЗА ФИРМАТА", "ДАННИ ЗА ФИРМАТА", "ЗАЯВЛЕНИЕ ЗА участие"):
        assert not [m for m in reg.find_all(text) if m.slug == "za"], text
    for text in ("по чл. 5 от ЗА", "съгласно ЗА и АПК", "(ЗА)"):
        assert [m.slug for m in reg.find_all(text)][:1] == ["za"], text


def test_an_annex_run_into_its_title_has_its_words_as_text() -> None:
    body = "Забранени уреди: " + "– Капани, които са неизбирателни; " * 10
    act = [
        Annex(title=f"Приложение № 5 към чл. 44, ал.1 {body}", lines=["– Лодки."]),
        Annex(title="Приложение № 2 към чл. 6, ал. 1, т. 2 и 3 Видове", lines=["Вид."]),
    ]
    long, short = (annex_units(a)[0] for a in act)
    assert long.heading == "към чл. 44, ал.1"
    assert long.text_lines == [body.strip(), "– Лодки."]
    assert short.heading == "към чл. 6, ал. 1, т. 2 и 3 Видове"


def test_a_list_run_into_the_heading_of_an_annexs_section_is_its_text() -> None:
    body = "1. Силкосия с. Кости 389,6 " + "2. Парангалица Благоевград 1509,0 " * 10
    a = Annex(title="Приложение № 2 към чл. 8, ал. 1", lines=[f"I. РЕЗЕРВАТИ {body}".strip()])
    sec = annex_units(a)[1]
    assert sec.heading == "РЕЗЕРВАТИ" and sec.text_lines == [body.strip()]


def test_names_and_amounts_the_new_acts_brought_out() -> None:
    zs = RegistryAct(slug="zs1951", kind="zakon", title="Закон за собствеността", short="ЗС")
    zspzz = RegistryAct(
        slug="zspzz",
        kind="zakon",
        short="ЗСПЗЗ",
        title="Закон за собствеността и ползването на земеделските земи",
    )
    reg = Registry([zs, zspzz])
    old = "по чл. 36, ал. 1 от Закона за собствеността и ползуването на земеделски земи"
    assert [m.slug for m in reg.find_all(old)] == ["zspzz"]
    assert [m.slug for m in reg.find_all("чл. 16 от Закона за собствеността.")] == ["zs1951"]
    text = "от сумата по т. 1 и 420 специални права на тираж за всеки бруто тон"
    src = parse_path("чл. 346в, ал. 1, т. 2")
    got = extract_refs(text, registry=reg, src=src, act="ktk")
    assert [format_path(r.path) for r in got] == ["чл. 346в, ал. 1, т. 1"]


def test_an_act_without_forms_is_amended_by_its_genitive() -> None:
    """ЗВСБГТП: named by no title of the index, so without forms; ДВ бр. 44/1996, § 16."""
    act = RegistryAct(slug="x", kind="zakon", title="Закон за общинските гори", short="X")
    assert act.genitive == "Закона за общинските гори"
    assert name_key("Закон за срока май - юни") == name_key("Закона за срока май – юни")


def test_words_added_from_the_line_below() -> None:
    """ДВ бр. 107/1997, § 3 on ЗВСОИ: „… се добавя текстът:“ and the words on their own line."""
    st = _state(["Чл. 1. (1) Имоти, отчуждени по Закона за пътя, се връщат.", "(2) Друго."])
    zid = ["§ 3. В чл. 1, ал. 1 след думите „по Закона за пътя“ се добавя текстът:",
           "„и по Указа (обн., ДВ, бр. 1 от 1950 г.)“."]  # fmt: skip
    _ok(_apply(st, zid))
    want = "Имоти, отчуждени по Закона за пътя и по Указа (обн., ДВ, бр. 1 от 1950 г.), се връщат."
    assert _live(st)["chl-1/al-1"] == want


def test_articles_after_an_act_named_before_a_colon_are_its_own() -> None:
    """ЗАВОИ (ДВ бр. 1/1991), чл. 1, т. 2: the crimes of a criminal law no longer in force."""
    reg = Registry([RegistryAct(slug="nk", kind="kodeks", title="Наказателен кодекс", short="НК")])
    text = "по Наказателния закон в сила до 13 март 1951 г.: чл. 98, ал. 3, чл. 99, 102, ал. 1;"
    got = extract_refs(text, registry=reg, src=parse_path("чл. 1, т. 2"), act="zavoi")
    assert got and {r.act for r in got} == {UNRESOLVED}
    text = "по реда на Закона за пътя: чл. 5"
    got = extract_refs(text, registry=reg, src=parse_path("чл. 1, т. 2"), act="zavoi")
    assert [r.act for r in got] == ["zavoi"]


def test_an_empty_cell_and_two_tables_one_after_another() -> None:
    """docs/DATA-CONTRACT.md: „А | | 90“, bars at the edge of a line, an empty line between two
    tables; the same after the text is normalized again."""

    def tr(*cells: str) -> str:
        return "<tr>" + "".join(f"<td>{c}</td>" for c in cells) + "</tr>"

    one = tr("", "Град", "Път") + tr("А", "", "90") + tr("Б", "50", "") + tr("В", "40", "80")
    one += tr("Е", "40", "80") + tr("Ж", "40", "80") + tr("З", "40", "80") + tr("И", "40", "80")
    two = tr("Вид", "Лято", "Зима") + tr("Г", "1", "2") + tr("Д", "3", "4")
    page = PAGE.format(lead="Чл. 1. Скоростта е:", rows=f"{one}</table><table>{two}")
    rows = parse_material(page).lines[1:-1]
    assert rows == ["| Град | Път", "А | | 90", "Б | 50 |", "В | 40 | 80",
                    "Е | 40 | 80", "Ж | 40 | 80", "З | 40 | 80", "И | 40 | 80",
                    "\nВид | Лято | Зима", "Г | 1 | 2", "Д | 3 | 4"]  # fmt: skip
    assert all(normalize_text(r) == r.strip() and is_table_row(r) for r in rows)
    text = join_lines(["Скоростта е:", *rows, "Край."])
    assert text == "Скоростта е:\n" + "\n".join(rows) + "\nКрай."
    st = _state(["Чл. 1. (1) Скоростта е:", *rows, "(2) Знак."])
    assert _live(st)["chl-1/al-1"] == "Скоростта е:\n" + "\n".join(rows)
    # two columns with an empty cell
    assert is_table_row("| 50") and is_table_row("А |") and not is_table_row("а|б и „|“")


def _table(html: str) -> list[str] | None:
    return _grid_rows(lhtml.fromstring(f"<table>{html}</table>"))


def test_a_merged_cell_leaves_empty_cells_beside_and_below() -> None:
    rows = _table(
        "<tr><td rowspan=2>Категория</td><td colspan=2>Скорост</td><td rowspan=2>Точки</td></tr>"
        "<tr><td>в града</td><td>извън града</td></tr>"
        "<tr><td>А</td><td>50</td><td>80</td><td>2</td></tr>"
        "<tr><td>Б</td><td colspan=2>40</td><td>3</td></tr>"
        "<tr><td>В</td><td>50</td><td>90</td><td>4</td></tr>"
        "<tr><td>Г</td><td>50</td><td>90</td><td>4</td></tr>"
    )
    assert rows == [
        "Категория | Скорост | | Точки",
        "| в града | извън града |",
        "А | 50 | 80 | 2",
        "Б | 40 | | 3",
        "В | 50 | 90 | 4",
        "Г | 50 | 90 | 4",
    ]
    assert text_tables("\n".join(["Скоростите са:", *rows])) == [
        {"line": 1, "rows": 6, "columns": 4, "header": 2}
    ]


def test_a_table_says_whether_its_first_row_names_the_columns() -> None:
    def header(*rows: str) -> list[int]:
        return [t["header"] for t in text_tables("\n".join(rows))]

    # ЗКПО чл. 260я17; ППЗЛОД приложение 2, т. 1
    assert header("2023 | 10,0 на сто", "2024 | 9,8 на сто") == [0]
    assert header("– мъжки | – от 1 септември до 31 януари", "– женски | – целогодишно") == [0]
    assert header("Категория | Скорост", "А | 50") == [1]
    assert header("| Максимум три оси | Минимум четири оси", "ЕВРО 0 | 1 407 | 2 359") == [1]
    assert header("Резултати | Извършил", "........ | ........") == [1]
    # ППЗЗКИ приложение 20: a heading over two columns, then the columns' numbers
    assert header("№ | Ниво | | Вид", "1 | 2 | 3 | 4", "1. | тайно | само за … |") == [1]
    # two tables, and a bar by itself
    assert header("А | Б", "1 | 2", "", "3 | 4", "5 | 6") == [1, 0]
    assert text_tables("в сила от | януари 2002 г.") == []


def test_a_number_alone_in_its_cell_is_a_row_not_a_point() -> None:
    rows = ["№ по ред | Име | Подпис", "1 | 2 | 3", "1. | Иван Петров |"]
    a = Annex(title="Приложение № 20 към чл. 159, ал. 6", lines=["РЕГИСТЪР", *rows])
    units = annex_units(a)
    assert [u.slug for u in units] == ["pril-20"]
    assert join_lines(units[0].text_lines).endswith("\n".join(rows))


def test_the_tables_of_the_texts_read_by_hand_are_even() -> None:
    root = config.data_dir() / "dvpdf"
    for f in sorted([*(root / "hand").glob("*.txt"), *(root / "regs").glob("*.txt")]):
        lines = f.read_text(encoding="utf-8").splitlines()
        tables = text_tables("\n".join(lines))
        rows = {t["line"] + k for t in tables for k in range(t["rows"])}
        assert [x for i, x in enumerate(lines) if is_table_row(x) and i not in rows] == [], f.name
        for t in tables:
            widths = {len(row_cells(x)) for x in lines[t["line"] : t["line"] + t["rows"]]}
            assert widths == {t["columns"]}, (f.name, lines[t["line"]])
