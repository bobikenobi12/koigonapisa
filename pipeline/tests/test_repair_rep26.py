# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Articles under their own heading, headings in their own place (wave 13)."""

from __future__ import annotations

from dataclasses import replace
from types import SimpleNamespace
from typing import Any

from murtvi import config
from murtvi.amend.engine import ActState, Change, apply_group
from murtvi.amend.instructions import Located
from murtvi.export.build import _split_insert
from murtvi.export.structure import KINDS, misplaced, recorded
from murtvi.legal.paths import parse_slug
from murtvi.model import Segment
from murtvi.parse.amending import AmendOp, _Ctx, classify_text
from murtvi.parse.normalize import normalize_inline
from murtvi.parse.structure import parse_structure


def _state(*lines: str) -> ActState:
    return ActState.from_parsed(parse_structure(["ЗАКОН", "за проба", *lines])[0], "base")


def _ops(text: str, payload: list[str] | None = None) -> list[AmendOp]:
    return classify_text(normalize_inline(text), _Ctx(), unit="§ 1", payload=payload or [])[0]


def _apply(st: ActState, ops: list[AmendOp], source: str = "a", sec: int = 1) -> None:
    change = Change("amended", source, (Segment(t="sec", n=sec),), f"§ {sec}")
    for step in apply_group(st, [(o, change) for o in ops]):
        assert step.ok, (step.op.raw, step.reason)


def _do(st: ActState, text: str, payload: list[str] | None = None, source: str = "a") -> None:
    _apply(st, _ops(text, payload), source)


def _outline(st: ActState) -> dict[str, list[str]]:
    """Each heading's articles, by number, in the order of the act."""
    out: dict[str, list[str]] = {}
    for n in st.ordered():
        if len(n.path) == 1 and n.path[0].t == "art":
            out.setdefault(n.parent or "-", []).append(n.slug.removeprefix("chl-"))
    return out


def _arts(*numbers: str) -> list[str]:
    return [f"Чл. {n}. Текст." for n in numbers]


def test_an_article_of_a_new_section_put_in_force_later_stands_in_it() -> None:
    # ЗОИК чл. 51г (ДВ бр. 81/2025, § 40)
    st = _state("Глава четвърта", "МЕРКИ", "Раздел VI", "Докладване", *_arts("50", "51"),
                "Раздел VII", "Други", *_arts("52"))  # fmt: skip
    ops = _ops(
        "В глава четвърта се създава раздел VIа с чл. 51а – 51в:",
        ["„Раздел VIа", "Участници", "Чл. 51а. Едно.", "Чл. 51б. Две.", "Чл. 51в. Три.“"],
    )
    assert len(ops) == 1
    loc = Located(ops[0], None, None)  # type: ignore[arg-type]
    late = [(parse_slug("chl-51b"), ("2027-01-01", "later"))]
    parts = [x.op for x in _split_insert(loc, late)]
    assert len(parts) > 1
    late_first = sorted(parts, key=lambda o: o.targets != [parse_slug("chl-51b")])
    for order in (parts, late_first):
        st2 = _state("Глава четвърта", "МЕРКИ", "Раздел VI", "Докладване", *_arts("50", "51"),
                     "Раздел VII", "Други", *_arts("52"))  # fmt: skip
        for o in order:
            _apply(st2, [o])
        assert _outline(st2)["glava-4/razdel-6a"] == ["51a", "51b", "51v"]
    assert _outline(st)["glava-4/razdel-6"] == ["50", "51"]


def test_articles_added_to_a_chapter_stay_in_the_section_they_follow() -> None:
    # ППЗДДС чл. 95а и 95б (ДВ бр. 27/2021, § 22); ЗЕС чл. 230г (бр. 20/2021, § 251)
    st = _state("Глава шестнадесета", "СПЕЦИАЛНИ РЕДОВЕ", "Раздел III", "Внос", *_arts("95", "96"),
                "Раздел IV", "Износ", *_arts("97", "98"))  # fmt: skip
    _do(st, "В глава шестнадесета се създават чл. 95а и 95б:",
        ["„Чл. 95а. Едно.", "Чл. 95б. Две.“"])  # fmt: skip
    assert _outline(st) == {
        "glava-16/razdel-3": ["95", "95a", "95b", "96"], "glava-16/razdel-4": ["97", "98"]
    }  # fmt: skip
    _do(st, "В глава шестнадесета, раздел IV се създава чл. 96а:", ["„Чл. 96а. Три.“"])
    assert _outline(st)["glava-16/razdel-4"] == ["96a", "97", "98"]


def test_a_new_heading_takes_what_follows_it() -> None:
    # ЗДОИ глава пета (ДВ бр. 49/2007): чл. 42 had a heading of its own before; ЗЛР чл. 65
    st = _state("Глава трета", "ПРОЦЕДУРА", "Раздел I", "Ред", *_arts("40", "41"),
                "Глава четвърта", "СПОРОВЕ", *_arts("42", "43"))  # fmt: skip
    _do(st, "В глава трета след чл. 40 се създава раздел II с наименование „Отказ“.")
    assert _outline(st)["glava-3/razdel-2"] == ["41"]
    assert _outline(st)["glava-4"] == ["42", "43"]


def test_the_first_section_opens_its_chapter() -> None:
    # ЗЛПХМ глава осма (ДВ бр. 102/2012, § 48 and 50)
    st = _state("Глава осма", "РЕКЛАМА", *_arts("244", "245", "246"), "Глава девета", "ДРУГО",
                *_arts("250"))  # fmt: skip
    _do(st, "В глава осма се създава раздел I с наименование „Общи положения“.")
    _do(st, "След чл. 245 се създава раздел II с наименование „Разрешаване“.")
    assert _outline(st) == {
        "glava-8/razdel-1": ["244", "245"], "glava-8/razdel-2": ["246"], "glava-9": ["250"]
    }  # fmt: skip


def test_a_division_put_between_chapters_takes_the_chapters() -> None:
    # КСО (ДВ бр. 67/2003, § 32 and 43)
    st = _state(
        "Дял втори",
        "ДОПЪЛНИТЕЛНО ОСИГУРЯВАНЕ",
        "Глава девета",
        "ДРУЖЕСТВА",
        *_arts("121", "123", "124"),
        "Глава десета",
        "ФОНДОВЕ",
        *_arts("125"),
    )
    _apply(st, [replace(_ops("Досегашният дял втори става част втора.")[0],
                        targets=[parse_slug("dyal-2")], to=[parse_slug("chast-2")])])  # fmt: skip
    _do(st, "В част втора след чл. 120 се създава дял първи с наименование „Дружества“.")
    assert st.nodes["glava-9"].parent == st.nodes["glava-10"].parent == "chast-2/dyal-1"
    _do(st, "В част втора след чл. 123 се създава дял втори с наименование „Осигуряване“.")
    _do(st, "След чл. 123 се създава глава девета „а“ с наименование „Общи положения“.")
    assert _outline(st) == {"glava-9": ["121", "123"], "glava-9a": ["124"], "glava-10": ["125"]}
    assert st.nodes["glava-9"].parent == "chast-2/dyal-1"
    assert st.nodes["glava-9a"].parent == st.nodes["glava-10"].parent == "chast-2/dyal-2"


def test_an_article_goes_under_an_empty_heading_only_at_its_end() -> None:
    # ЗПРПМ чл. 4а (ДВ бр. 92/2020, § 3) went under глава шеста „б“, which waited for its articles
    st = _state("Глава първа", "ОБЩИ ПОЛОЖЕНИЯ", *_arts("4", "5"), "Глава втора", "УСЛОВИЯ",
                "Глава трета", "РЕД", *_arts("7"))  # fmt: skip
    _do(st, "Създава се чл. 4а:", ["„Чл. 4а. Ново.“"])
    assert _outline(st)["glava-1"] == ["4", "4a", "5"]
    _do(st, "Създава се чл. 6:", ["„Чл. 6. Ново.“"])
    assert _outline(st)["glava-2"] == ["6"]


def test_a_heading_with_no_article_stands_by_its_number() -> None:
    # КЗ част четвърта, ЗНИ глава трета, раздел I: at the end of the act before
    st = _state("Глава първа", "ОБЩИ ПОЛОЖЕНИЯ", *_arts("1"), "Глава втора", "УСЛОВИЯ",
                "Глава трета", "РЕД", *_arts("2"))  # fmt: skip
    heads = [n.slug for n in st.ordered() if n.slug.startswith("glava")]
    assert heads == ["glava-1", "glava-2", "glava-3"]


def test_the_title_of_a_chapter_may_read_general_part() -> None:
    # КЗ глава тридесет и шеста „Обща част“ (ДВ бр. 102/2015), ЗЗК дял първи (бр. 102/2008)
    act = parse_structure(["ЗАКОН", "за проба", "ЧАСТ ЧЕТВЪРТА", "ДОГОВОР", "Дял първи",
                           "ОБЩА ЧАСТ", "Глава тридесет и шеста", "ОБЩА ЧАСТ", "Раздел I", "Ред",
                           "Чл. 343. Текст."])[0]  # fmt: skip
    got = {u.slug: (u.parent, u.heading) for u in act.units}
    assert "chast-1" not in got
    assert got["chast-4/dyal-1"] == ("chast-4", "ОБЩА ЧАСТ")
    assert got["glava-36"] == ("chast-4/dyal-1", "ОБЩА ЧАСТ")
    assert got["chl-343"][0] == "glava-36/razdel-1"


def test_a_heading_named_only_in_the_instruction() -> None:
    # ЗВ глава десета, раздел VII (ДВ бр. 65/2006, § 82)
    st = _state("Глава десета", "УПРАВЛЕНИЕ", "Раздел VI", "Планове", *_arts("168"),
                "Глава единадесета", "КОНТРОЛ", *_arts("169"))  # fmt: skip
    _do(st, "В глава десета се създава нов раздел VII „Информиране на обществеността“ с чл. 168а "
        "и 168б:", ["„Чл. 168а. Едно.", "Чл. 168б. Две.“"])  # fmt: skip
    assert st.nodes["glava-10/razdel-7"].heading == "Информиране на обществеността"
    assert _outline(st)["glava-10/razdel-7"] == ["168a", "168b"]


def test_a_paragraph_that_becomes_one_of_a_new_article_brings_the_article() -> None:
    # ЗТТИ чл. 19а (ДВ бр. 33/2000, § 17)
    st = _state("Глава седма", "ФОНД", "Чл. 19. (1) Едно.", "(2) Две.", "Чл. 20. Три.")
    op = replace(
        _ops("Досегашната ал. 2 става чл. 19а, ал. 1.")[0],
        targets=[parse_slug("chl-19/al-2")],
        to=[parse_slug("chl-19a/al-1")],
    )
    _apply(st, [op])
    assert st.nodes["chl-19a/al-1"].parent == "chl-19a"
    assert _outline(st)["glava-7"] == ["19", "19a", "20"]


def _unit(slug: str, parent: str | None = None, status: str = "live") -> Any:
    v = SimpleNamespace(status=status, span=SimpleNamespace(to=None))
    return SimpleNamespace(
        slug=slug, parent=parent, path=list(parse_slug(slug)), heading=None, versions=[v]
    )


def test_what_the_structure_check_sees() -> None:
    def kinds(*units: Any) -> list[tuple[str, str]]:
        return [(x.kind, x.slug) for x in misplaced(units)]

    g, r1, r2 = _unit("glava-1"), _unit("glava-1/razdel-1", "glava-1"), _unit(
        "glava-1/razdel-2", "glava-1")  # fmt: skip
    c = [_unit("chl-1", "glava-1"), _unit("chl-2", r1.slug), _unit("chl-3", r2.slug)]
    assert kinds(g, c[0], r1, c[1], r2, c[2]) == []
    assert kinds(g, c[0], r1, c[1], r2, c[2], _unit("chl-4", r1.slug)) == [("split", "chl-4")]
    assert kinds(g, c[0], r1, c[1], r2, c[2], _unit("chl-4", "glava-1")) == [("direct", "chl-4")]
    assert kinds(g, c[0], r1, c[1], r2, c[2], _unit("chl-4"), _unit("chl-5")) == [("none", "chl-4")]
    assert kinds(g, c[0], r1, c[1], r2) == [("empty", r2.slug)]
    assert kinds(g, c[0], r2, c[2], r1, _unit("chl-4", r1.slug)) == [("order", r1.slug)]
    assert kinds(g, _unit("chl-1/al-1", "chl-1"), c[0]) == [("parent", "chl-1/al-1")]
    assert kinds(g, *c[:1], _unit("chl-4", "glava-1"), _unit("chl-4/al-1", "chl-1")) == [
        ("prefix", "chl-4/al-1")
    ]
    gone = _unit("glava-2", status="repealed")
    assert kinds(gone, _unit("chl-5", "glava-2")) == [("dead", "chl-5")]


def test_the_recorded_places_name_a_kind_the_check_knows() -> None:
    acts = [p.stem for p in (config.repo_root() / "data" / "curation").glob("*.yaml")]
    said = {a: r for a in acts if (r := recorded(a))}
    assert said["zads"]["chl-58"]["kind"] == "split"
    assert {x["kind"] for r in said.values() for x in r.values()} <= set(KINDS)


def test_a_new_part_s_title_in_capitals_over_two_lines() -> None:
    # КСО, част трета (ДВ бр. 67/2003, § 104)
    st = _state("ЧАСТ ПЪРВА", "ОБЩА", "Глава първа", "ПРАВИЛА", *_arts("1", "2"))
    _do(st, "Създава се част втора с чл. 3 и 4:", [
        "„ЧАСТ ВТОРА", "ПРИНУДИТЕЛНИ АДМИНИСТРАТИВНИ", "МЕРКИ И ОТГОВОРНОСТ",
        "Глава втора", "СЕРТИФИЦИРАНЕ НА ОПЕРАТОРИ.", "ПРАВИЛА ЗА ИНВЕСТИЦИИ.", "НЕЗАВИСИМОСТ",
        "Чл. 3. Три.", "Глава трета", "НАКАЗАНИЯ", "Размер на глобата", "Чл. 4. Четири.“",
    ])  # fmt: skip
    heads = {n.slug: (n.heading, n.text) for n in st.ordered() if n.slug in (
        "chast-2", "glava-2", "glava-3", "chl-4")}  # fmt: skip
    assert heads == {
        "chast-2": ("ПРИНУДИТЕЛНИ АДМИНИСТРАТИВНИ МЕРКИ И ОТГОВОРНОСТ", ""),
        "glava-2": ("СЕРТИФИЦИРАНЕ НА ОПЕРАТОРИ. ПРАВИЛА ЗА ИНВЕСТИЦИИ. НЕЗАВИСИМОСТ", ""),
        "glava-3": ("НАКАЗАНИЯ", ""),
        "chl-4": ("Размер на глобата", "Четири."),
    }


def test_a_chapter_that_becomes_a_section_takes_its_articles_along() -> None:
    # КСО, глава четвърта „а“ (ДВ бр. 106/2013, § 4, т. 10 and 14)
    st = _state("Глава четвърта", "ОБЕЗЩЕТЕНИЯ", "Раздел I", "Болест", *_arts("40"),
                "Раздел II", "Майчинство", *_arts("48"), "Глава пета", "ПОМОЩИ",
                *_arts("55"))  # fmt: skip
    _do(
        st,
        "Създава се глава четвърта „а“ с чл. 54а и 54б:",
        ["„Глава четвърта „а“", "БЕЗРАБОТИЦА", "Чл. 54а. Едно.", "Чл. 54б. Две.“"],
    )
    op = replace(
        _ops("Досегашната глава четвърта „а“ става раздел III.")[0],
        kind="renumber",
        targets=[parse_slug("glava-4a")],
        to=[parse_slug("glava-4/razdel-3")],
    )
    _apply(st, [op], "b")
    _do(
        st,
        "В глава четвърта се създава раздел IV с чл. 54к:",
        ["„Раздел IV", "Отпускане", "Чл. 54к. Три.“"],
        "b",
    )
    assert _outline(st) == {
        "glava-4/razdel-1": ["40"],
        "glava-4/razdel-2": ["48"],
        "glava-4/razdel-3": ["54a", "54b"],
        "glava-4/razdel-4": ["54k"],
        "glava-5": ["55"],
    }
    assert st.nodes["glava-4/razdel-3"].parent == "glava-4"


def test_a_sentence_of_a_heading_is_changed_in_the_heading() -> None:
    # ЗИНЗС, глава шеста (ДВ бр. 13/2017, § 3); ЗСВ, глава десета (ДВ бр. 62/2016, § 132)
    st = _state("Глава първа", "ЛАБОРАТОРИЯ", *_arts("1"), "Глава втора",
                "Младши съдии. Съдебни помощници", *_arts("2"))  # fmt: skip
    _do(st, "В наименованието на глава първа се създава изречение второ: „Изследване за годност“.")
    _do(st, "В наименованието на глава втора изречение първо се изменя така: "
            "„Младши съдии и младши следователи.“")  # fmt: skip
    one, two = st.nodes["glava-1"], st.nodes["glava-2"]
    assert ((one.heading or "").rstrip("."), one.text) == ("ЛАБОРАТОРИЯ. Изследване за годност", "")
    assert (two.heading, two.text) == ("Младши съдии и младши следователи. Съдебни помощници", "")
