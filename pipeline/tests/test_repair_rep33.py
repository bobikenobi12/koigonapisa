# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs rep33: units of one step with days of their own, and the heading of the export's day."""

from __future__ import annotations

import importlib.util
from dataclasses import replace
from pathlib import Path
from typing import Any

from murtvi.amend.instructions import Located, ops_for_act, split_instructions
from murtvi.export.build import build_units, consolidate_sources, days_missed, split_by_clauses
from murtvi.legal.paths import path_slug
from murtvi.model import DvIssue
from murtvi.parse.amending import AmendOp, about_in_brackets, inside_spans
from murtvi.timeline import Source

TITLE = "Закон за примерните препратки"


def _located(lines: list[str]) -> tuple[list[Located], list[AmendOp]]:
    located, clauses = ops_for_act(
        split_instructions(["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки",
                            *lines]),
        own=True, target_title=TITLE, target_genitive="Закона за примерните препратки",
    )  # fmt: skip
    return located, [c.op for c in clauses]


def _days(lines: list[str], promulgated: str) -> dict[tuple[str, ...], str]:
    located, clauses = _located(lines)
    got = split_by_clauses(located, clauses, promulgated)
    assert days_missed(got, clauses, promulgated) == []
    return {tuple(path_slug(t) for t in x.op.targets): x.in_force[0] for x in got if x.in_force}


def _source(n: int, date: str, title: str) -> Source:
    return Source(id=f"s{n}", title=title, short="ЗИД", url=f"https://example.org/{n}", sha256="",
                  id_mat=n, dv=DvIssue(year=int(date[:4]), number=n, date=date))  # fmt: skip


def _built(base: list[str], *laws: tuple[int, str, list[str]]) -> Any:
    return consolidate_sources(
        slug="proba", short="ЗПП", title=TITLE, kind="law",
        base=(_source(1, "2000-01-01", TITLE), ["ЗАКОН", "за примерните препратки", *base]),
        amendments=[
            (_source(n, day, "Закон за изменение и допълнение на Закона за примерните препратки"),
             ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки", *lines])
            for n, day, lines in laws
        ],
        genitive="Закона за примерните препратки",
    )  # fmt: skip


LAW_61 = [
    "§ 3. В чл. 4, ал. 3 се създават т. 6 и 7:", "„6. шеста;", "7. седма.“",
    "§ 60. Законът влиза в сила от 1 януари 2016 г. с изключение на параграф 3 относно чл. 4, "
    "ал. 3, т. 6, който влиза в сила три дни след обнародването му в „Държавен вестник“.",
]  # fmt: skip


def test_one_of_two_new_points_comes_first() -> None:
    """ДВ бр. 61/2015, §§ 3 and 60 on КСО чл. 4а, ал. 3: т. 6 waited for the day of т. 7."""
    assert _days(LAW_61, "2015-08-11") == {
        ("chl-4/al-3/t-7",): "2016-01-01",
        ("chl-4/al-3/t-6",): "2015-08-15",
    }
    c = _built(["Чл. 4. (1) Едно.", "(2) Две.", "(3) Три:", "1. първа;", "2. втора."],
               (61, "2015-08-11", LAW_61))  # fmt: skip
    units = {u.slug: u for u in build_units(c)}
    six, seven = units["chl-4/al-3/t-6"], units["chl-4/al-3/t-7"]
    assert [(v.status, v.span.from_) for v in six.versions] == [
        ("pending", "2015-08-11"), ("live", "2015-08-15"),
    ]  # fmt: skip
    assert [(v.status, v.span.from_) for v in seven.versions] == [
        ("pending", "2015-08-11"), ("live", "2016-01-01"),
    ]  # fmt: skip
    assert six.versions[-1].text == "шеста;" and seven.versions[-1].text == "седма."


def test_every_new_point_named_and_new_letters() -> None:
    """All the points of a step named: the day of the clause, not that of the law."""
    tail = "които влизат в сила от 1 юли 2016 г."
    law = "§ 9. Законът влиза в сила от 1 януари 2016 г. с изключение на параграф 3 относно чл. 4, "
    points = ["§ 3. В чл. 4, ал. 3 се създават т. 6 и 7:", "„6. шеста;", "7. седма.“"]
    assert _days([*points, f"{law}ал. 3, т. 6 и 7, {tail}"], "2015-08-11") == {
        ("chl-4/al-3/t-6", "chl-4/al-3/t-7"): "2016-07-01"}  # fmt: skip
    letters = ["§ 3. В чл. 4, ал. 3, т. 1 се създават букви „в“ и „г“:", "„в) трета;",
               "г) четвърта.“"]  # fmt: skip
    got = _days([*letters, f"{law}ал. 3, т. 1, буква „г“, която влиза в сила от 1 юли 2015 г."],
                "2015-08-11")  # fmt: skip
    assert got == {("chl-4/al-3/t-1/b-v",): "2016-01-01", ("chl-4/al-3/t-1/b-g",): "2015-07-01"}


def test_words_changed_in_two_units_on_two_days() -> None:
    """One op on two provisions: the day of the one named was given to both."""
    got = _days([
        "§ 3. В чл. 4 и 5 думите „едно“ се заменят с „две“.",
        "§ 9. Законът влиза в сила от 1 януари 2016 г. с изключение на параграф 3 относно чл. 5, "
        "който влиза в сила от 1 юли 2016 г.",
    ], "2015-08-11")  # fmt: skip
    assert got == {("chl-4",): "2016-01-01", ("chl-5",): "2016-07-01"}


def test_paragraphs_written_anew_on_two_days() -> None:
    """ДВ бр. 27/2014, §§ 50 and 85 on ЗКИ чл. 87б: ал. 6 waited with ал. 4 and 5."""
    law = [
        "§ 50. В чл. 4 ал. 1, 2 и 3 се изменят така:", "„(1) Първа:", "1. точка;", "2. точка.",
        "(2) Втора.", "(3) Трета.“",
        "§ 85. Параграф 50 относно чл. 4, ал. 1 и 2 влиза в сила от 1 октомври 2015 г.",
    ]  # fmt: skip
    assert _days(law, "2014-03-25") == {
        ("chl-4/al-3",): "2014-03-29",
        ("chl-4/al-1",): "2015-10-01",
        ("chl-4/al-2",): "2015-10-01",
    }
    c = _built(["Чл. 4. (1) Едно.", "(2) Две.", "(3) Три."], (27, "2014-03-25", law))
    units = {
        u.slug: [(v.span.from_, v.text) for v in u.versions if v.status == "live"]
        for u in build_units(c)
    }
    assert units["chl-4/al-1"] == [("2000-01-05", "Едно."), ("2015-10-01", "Първа:")]
    assert units["chl-4/al-3"] == [("2000-01-05", "Три."), ("2014-03-29", "Трета.")]


def test_new_paragraphs_of_an_article_a_clause_names() -> None:
    """ДВ бр. 79/2015, §§ 17 and 31 on КСО чл. 69, ал. 5 and 5а: they took the day of the law."""
    got = _days([
        "§ 17. В чл. 69 се създават ал. 5 и 6:", "„(5) Пета.", "(6) Шеста.“",
        "§ 31. Законът влиза в сила от 1 ноември 2015 г., с изключение на § 17 относно чл. 69, "
        "който влиза в сила от 1 януари 2016 г.",
    ], "2015-10-13")  # fmt: skip
    assert got == {("chl-69/al-5", "chl-69/al-6"): "2016-01-01"}


def test_a_new_article_stands_from_the_day_of_its_first_paragraphs() -> None:
    """ДВ бр. 27/2026, §§ 30 and 197 on КСО чл. 123и3: ал. 1 and 2 in force, ал. 3 later."""
    law = [
        "§ 30. Създава се чл. 2а:", "„Извършване на плащанията", "Чл. 2а. (1) Първа:", "1. точка.",
        "(2) Втора.", "(3) Трета.“",
        "§ 197. Законът влиза в сила от 1 януари 2027 г., с изключение на § 30 в частта относно "
        "чл. 2а, ал. 1 и 2, които влизат в сила три дни след обнародването му в „Държавен "
        "вестник“.",
    ]  # fmt: skip
    assert _days(law, "2026-03-17") == {
        ("chl-2a",): "2026-03-21", ("chl-2a/al-3",): "2027-01-01"}  # fmt: skip
    c = _built(["Чл. 1. Едно.", "Чл. 2. Две."], (27, "2026-03-17", law))
    units = {u.slug: u for u in build_units(c, "2026-12-28")}
    assert units["chl-2a"].heading == "Извършване на плащанията"
    assert {k: u.versions[-1].span.from_ for k, u in units.items() if k.startswith("chl-2a")} == {
        "chl-2a": "2026-03-21", "chl-2a/al-1": "2026-03-21", "chl-2a/al-1/t-1": "2026-03-21",
        "chl-2a/al-2": "2026-03-21", "chl-2a/al-3": "2027-01-01",
    }  # fmt: skip


def test_a_day_the_split_does_not_give_is_told() -> None:
    """The check reads the steps anew: the step of ДВ бр. 61/2015, § 3 left whole is named."""
    located, clauses = _located(LAW_61)
    day = ("2016-01-01", "")
    whole = [replace(x, in_force=day) for x in located if x.op.kind == "insert"]
    assert [(path_slug(t), at, want, has)
            for t, at, want, has in days_missed(whole, clauses, "2015-08-11")] == [
        ("chl-4/al-3/t-6", "§ 3", "2015-08-15", "2016-01-01")]  # fmt: skip


LAW_27 = [
    "§ 79. Член 2 се изменя така:", "„Ново заглавие", "Чл. 2. Ново.“",
    "§ 197. Законът влиза в сила от 1 януари 2027 г.",
]  # fmt: skip


def test_the_heading_is_that_of_the_day() -> None:
    """ДВ бр. 27/2026, § 79 on КСО чл. 178: the heading of 1.01.2027 was shown before it."""
    c = _built(["Чл. 1. Едно.", "Старо заглавие", "Чл. 2. Старо."], (27, "2026-03-17", LAW_27))

    def heading(day: str | None) -> str | None:
        return next(u.heading for u in build_units(c, day) if u.slug == "chl-2")

    assert heading("2026-12-28") == "Старо заглавие"
    assert heading("2027-01-01") == heading(None) == "Ново заглавие"


def _audit() -> Any:
    path = Path(__file__).resolve().parents[2] / "scripts" / "curation-audit.py"
    spec = importlib.util.spec_from_file_location("curation_audit_rep33", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_the_audit_finds_a_heading_of_a_later_day() -> None:
    base = ["Чл. 1. Едно.", "Старо заглавие", "Чл. 2. Старо.", "Общо заглавие", "Чл. 3. Три.",
            "Средства на фонд", "Чл. 4. Четири."]  # fmt: skip
    law = [
        *LAW_27[:3], "§ 80. Член 3 се изменя така:", "„Общо заглавие", "Чл. 3. Ново три.“",
        "§ 81. В заглавието на чл. 4 думата „фонд“ се заменя с „подфонд“.", LAW_27[3],
    ]  # fmt: skip
    c = _built(base, (27, "2026-03-17", law))
    ahead, log = _audit().headings_ahead, c.step_log()
    for day, built_on, want in (
        ("2026-12-28", "2026-12-28", []),
        ("2027-01-01", "2027-01-01", []),
        ("2026-12-28", None, ["chl-2", "chl-4"]),
    ):
        units = [u.model_dump(mode="json", by_alias=True) for u in build_units(c, built_on)]
        assert sorted(x["unit"] for x in ahead(units, log, day, lambda: base)) == want


LAW_9 = (
    "§ 9. Законът влиза в сила от деня на обнародването му в „Държавен вестник“ с изключение на "
)


def test_units_named_without_their_article() -> None:
    """ДВ бр. 9/2017, § 28 on ЗДвП: "§ 21, т. 3 относно ал. 7, т. 5"; бр. 20/2018 on ЗКИ: "§ 16, т.
    2, буква „в“ … относно ал. 8": the whole step had the day of the one unit."""
    got = _days([
        "§ 3. В чл. 4 се правят следните изменения и допълнения:",
        "1. Алинея 1 се изменя така:", "„(1) Първа.“",
        "2. Създават се ал. 5, 6 и 7:", "„(5) Пета.", "(6) Шеста.", "(7) Седма.“",
        f"{LAW_9}§ 3, т. 2 относно ал. 5 и 6, които влизат в сила от 1 януари 2019 г.",
    ], "2018-03-06")  # fmt: skip
    assert got == {
        ("chl-4/al-7",): "2018-03-06",
        ("chl-4/al-5",): "2019-01-01",
        ("chl-4/al-6",): "2019-01-01",
    }


def test_points_named_without_their_article() -> None:
    """ДВ бр. 54/2012, § 70 on ЗАДС чл. 4: "§ 1, т. 9 относно т. 49 и 50"."""
    got = _days([
        "§ 1. В чл. 4, ал. 1 се правят следните допълнения:",
        "1. Създават се т. 3, 4 и 5:", "„3. трета;", "4. четвърта;", "5. пета.“",
        f"{LAW_9}§ 1, т. 1 относно т. 3 и 4, които влизат в сила от 1 април 2013 г.",
    ], "2012-07-17")  # fmt: skip
    days = {t: d for ts, d in got.items() for t in ts}
    assert days["chl-4/al-1/t-3"] == days["chl-4/al-1/t-4"] == "2013-04-01"
    assert days.get("chl-4/al-1/t-5", "2012-07-17") == "2012-07-17"


def test_points_of_the_section_itself_are_not_units_of_the_act() -> None:
    """ДВ бр. 41/2019, § 42 on ЗЕ: "§ 7 относно т. 1" is § 7, т. 1."""
    text = "Параграфи 2, 6, § 7 относно т. 1, § 13, които влизат в сила от 1 юли 2019 г.;"
    assert inside_spans(text) == []
    # a list that may go on with points of the § is left to a reading (бр. 2/2018, § 26, ЗДвП)
    text = ("§ 7, т. 3 – относно ал. 3, т. 1 – 4, т. 5, буква „а“ и т. 6, и т. 4 – 8, § 8, които "
            "влизат в сила от 20 май 2018 г.")  # fmt: skip
    assert inside_spans(text) == []


def test_with_regard_to_and_repeal_of() -> None:
    """ "§ 24 – по отношение на чл. 118, ал. 2 и 3" (ДВ бр. 14/2016, ЗВД); "§ 24 относно отмяна на
    чл. 40 и 41" (бр. 86/2018, ЗОП)."""
    assert about_in_brackets("§ 24 – по отношение на чл. 118, ал. 2 и 3, които") == (
        "§ 24 относно чл. 118, ал. 2 и 3, които")  # fmt: skip
    assert about_in_brackets("§ 24 относно отмяна на чл. 40 и 41, § 42") == (
        "§ 24 относно чл. 40 и 41, § 42")  # fmt: skip
    assert about_in_brackets("§ 7, т. 3 – относно създаването на нова т. 18, и") == (
        "§ 7, т. 3 относно т. 18, и")  # fmt: skip


def test_words_that_narrow_a_step_and_are_not_read_are_told() -> None:
    law = [
        "§ 3. В чл. 4 се създават ал. 5 и 6:", "„(5) Пета.", "(6) Шеста.“",
        f"{LAW_9}§ 3 относно изречение първо, който влиза в сила от 1 януари 2019 г.",
    ]  # fmt: skip
    located, clauses = _located(law)
    got = split_by_clauses(located, clauses, "2018-03-06")
    assert [w for _, _, w, _ in days_missed(got, clauses, "2018-03-06")] == [
        "„относно изречение първо, който влиза в сила от 1 януари 2019 г.“"]  # fmt: skip


def _both(lines: list[str], promulgated: str) -> list[Located]:
    located, clauses = _located(lines)
    return split_by_clauses(located, clauses, promulgated)


def _each(lines: list[str], promulgated: str) -> dict[str, str]:
    return {t: d for ts, d in _days(lines, promulgated).items() for t in ts}


def test_a_repealed_range_on_three_days() -> None:
    """ДВ бр. 86/2018, §§ 24 and 141 on ЗОП: чл. 40 – 43 had all one day."""
    law = [
        "§ 24. Членове 40 – 43 се отменят.",
        "§ 41. Законът влиза в сила от 1 март 2019 г., с изключение на:",
        "1. параграф 24 относно отмяна на чл. 40 и 41, който влиза в сила от 18 октомври 2018 г.;",
        "2. параграф 24 относно отмяна на чл. 43, който влиза в сила от 1 ноември 2019 г.",
    ]
    assert _days(law, "2018-10-16") == {
        ("chl-40", "chl-41"): "2018-10-18",
        ("chl-42",): "2019-03-01",
        ("chl-43",): "2019-11-01",
    }


def test_a_new_section_of_the_act_on_two_days() -> None:
    """ДВ бр. 52/2022, § 44 on ЗДДС, § 15д of its ПЗР: "§ 25, т. 9 относно § 15д, ал. 1, т. 2"."""
    got = _each([
        "§ 3. В преходните и заключителните разпоредби се създава § 15д:",
        "„§ 15д. (1) Ставката се прилага за:", "1. хляб;", "2. услуги.", "(2) Втора.",
        "(3) Трета.“",
        "§ 9. Законът влиза в сила от 1 юли 2022 г. с изключение на § 3 относно § 15д, ал. 1, т. 2 "
        "и ал. 3, които влизат в сила от 9 юли 2022 г.",
    ], "2022-06-30")  # fmt: skip
    assert got == {
        "pzr/par-15d": "2022-07-01",
        "pzr/par-15d/al-1/t-2": "2022-07-09",
        "pzr/par-15d/al-3": "2022-07-09",
    }


def test_sentences_and_the_points_after_them() -> None:
    """ДВ бр. 97/2017, § 56 on ЗДвП: "§ 51, т. 2 относно изречение второ, т. 7, буква „б“": т. 7
    was cut off from its §, and both sentences had one day."""
    law = [
        "§ 5. В Закона за примерните препратки се правят следните изменения:",
        "1. В чл. 4, ал. 2 в изречение първо думите „едно“ се заменят с „две“, а в изречение второ "
        "думите „три“ се заменят с „четири“.",
        "2. Член 7 се отменя.",
        f"{LAW_9.replace('§ 9', '§ 6')}§ 5, т. 1 относно изречение второ и т. 2, които влизат в "
        "сила от 1 юни 2018 г.",
    ]  # fmt: skip
    located, clauses = _located(law)
    got = split_by_clauses(located, clauses, "2017-12-05")
    assert days_missed(got, clauses, "2017-12-05") == []
    assert [x.in_force and x.in_force[0] for x in got if x.op.sentence == "второ"] == ["2018-06-01"]
    assert all(x.in_force is None for x in got if x.op.sentence == "първо")
    assert ("sec", 5) in {(t[0].t, t[0].n) for c in clauses for t in c.targets if len(t) == 2}


def test_points_after_quoted_words() -> None:
    """ДВ бр. 110/2026, § 106 on ЗДДС: "§ 46, … т. 3 относно думите „…“ се заличават“ и т. 4": т. 4
    had the day of the law, a year and a half early."""
    _, clauses = _located([
        "§ 46. В чл. 4 се правят следните изменения:", "1. Алинея 1 се отменя.",
        "2. В ал. 2 думите „едно“ се заличават.", "3. Алинея 3 се отменя.",
        "§ 106. Законът влиза в сила от 1 януари 2027 г. с изключение на § 46, т. 2 относно думите "
        "„едно“ и т. 3, които влизат в сила от 1 юли 2028 г.",
    ])  # fmt: skip
    late = [c for c in clauses if c.in_force == "2028-07-01"]
    assert [path_slug(t) for c in late for t in c.targets] == ["par-46/t-2", "par-46/t-3"]


def test_a_paragraph_of_the_clause_for_each_day() -> None:
    """ДВ бр. 97/2017, § 56, ал. 1 and 4 on ЗДвП, чл. 140, ал. 2: both sentences had the day of
    the last paragraph."""
    located, clauses = _located([
        "§ 5. В Закона за примерните препратки се правят следните изменения:",
        "1. В чл. 4, ал. 2 в изречение първо думите „едно“ се заменят с „две“, а в изречение второ "
        "думите „три“ се заменят с „четири“.",
        "2. Член 7 се отменя.",
        "§ 6. (1) Параграф 5, т. 1 относно изречение второ влиза в сила от 1 януари 2018 г.",
        "(2) Параграф 5, т. 1 относно изречение първо влиза в сила от 1 юни 2018 г.",
    ])  # fmt: skip
    got = split_by_clauses(located, clauses, "2017-12-05")
    days = {x.op.sentence: x.in_force and x.in_force[0] for x in got if x.op.sentence}
    assert days == {"първо": "2018-06-01", "второ": "2018-01-01"}


def test_the_words_that_close_an_alinea_go_to_its_last_point() -> None:
    """ДВ бр. 9/2017, § 21, т. 3 on ЗДвП чл. 178г, ал. 7, т. 5 from a later day: „на физическо
    лице се налага глоба …“ under т. 5 stayed with т. 4."""
    law = [
        "§ 3. В чл. 4 ал. 2 се изменя така:", "„(2) За нарушенията по:", "1. чл. 1;", "2. чл. 2;",
        "3. чл. 3,", "на физическо лице се налага глоба.“",
        "§ 9. Законът влиза в сила от 1 януари 2017 г. с изключение на § 3 относно чл. 4, ал. 2, "
        "т. 3, която влиза в сила от 31 март 2018 г.",
    ]  # fmt: skip
    got = _both(law, "2016-12-30")
    assert days_missed(got, _located(law)[1], "2016-12-30") == []
    last = {path_slug(x.op.targets[0]): (x.in_force, x.op.payload) for x in got}
    assert last["chl-4/al-2/t-3"][1] == ["3. чл. 3,", "на физическо лице се налага глоба."]
    assert last["chl-4/al-2/t-2"] == (("2018-03-31", "от 2018-03-31"), ["2. чл. 2;"])
    assert last["chl-4/al-2"][1][-1] == "на физическо лице се налага глоба.“"
