# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The table of what each provision in force rests on (data/textbasis) and the „start“ item."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from typing import Any

import pytest
import yaml

from murtvi.bulk import decrees as dc
from murtvi.bulk.pre2003 import HandText
from murtvi.config import repo_root
from murtvi.export import textbasis as tb
from murtvi.legal.paths import format_path
from murtvi.parse.amending import _Ctx, classify_text

DAY = "2026-12-28"
_spec = importlib.util.spec_from_file_location("curation", repo_root() / "scripts" / "curation.py")
assert _spec
assert _spec.loader
curation = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(curation)


def unit(slug: str, text: str | None, **v: Any) -> dict[str, Any]:
    ver = {"span": {"from": "2021-06-02"}, "status": "live", "consolidation": "derived", **v}
    return {"slug": slug, "versions": [{**ver, **({"text": text} if text else {})}]}


UNITS = [
    unit("glava-1", None),
    unit(
        "chl-1",
        "Първи – „текст“ .",
    ),
    unit("chl-2", None),
    unit("chl-2/al-1", "Втори"),
    unit("chl-2/al-2", "Трети"),
    unit("chl-3", None, status="repealed"),
    unit("chl-4", "Стар", span={"from": "2021-06-02", "to": "2025-01-01"}),
]


ADOPTED = {
    "kind": "adopted",
    "what": "стенографски дневник",
    "date": "1950-11-03",
    "url": "https://www.parliament.bg/x",
    "sha256": "0" * 64,
    "read": "2026-12-31",
    "independent": "печатан през 1950 г., преди копието",
    "compared": "бележки, печатни грешки и долни редове: общи няма",
}
PRINTED = {**ADOPTED, "kind": "promulgated", "what": "препечатан в ДВ"}
FIRST = 'Първи - "текст".'


def table(**over: Any) -> dict[str, Any]:
    d: dict[str, Any] = {
        "act": "a",
        "read": "2026-12-31",
        "export": "e",
        "start": {"day": "2021-06-02", "why": "w"},
        "latest": {"matches": True},
        "sources": {"ns-1950": dict(ADOPTED)},
        "units": {
            "chl-1": f"dv 12/1993 {tb.mark(FIRST)}",
            "chl-2/al-1": f"supported ns-1950 {tb.mark('Втори')}",
            "chl-2/al-2": f"supported ns-1950+12/1993 {tb.mark('Трети')}",
        },
    }
    return {**d, **over}


def facts(
    d: dict[str, Any] | None, units: list[dict[str, Any]] = UNITS, **over: Any
) -> dict[str, Any]:
    f: dict[str, Any] = {
        "missingIssues": [],
        "silentIssues": [],
        "missingMaterials": [],
        "inCensus": True,
        "openKeys": [],
        "base": "seed",
        "start": "2021-06-02",
        "promulgated": {"date": "1950-11-22"},
        "provisions": 3,
        "lastAmended": {},
        "byTitle": [],
        "findings": [],
        "partialTops": [],
        "openAnnex": 0,
        "annexesModelled": None,
        "annexes": [],
    }
    if d is not None:
        f["textBasis"] = tb.judge(d, units, DAY)
    return {**f, **over}


def start(f: dict[str, Any]) -> str:
    return str(curation.judge(f, {})["start"])


def test_every_provision_in_force_in_one_class() -> None:
    assert tb.problems("a", table()) == []
    j = tb.judge(table(), UNITS, DAY)
    assert (j["dv"], j["supported"], j["copy"], j["stale"], j["unlisted"]) == (1, 2, 0, [], [])
    assert start(facts(table(sources={"ns-1950": PRINTED}))) == "pass"


def test_no_table_judged_as_before() -> None:
    assert start(facts(None)) == "fail"
    assert start(facts(None, start="1989-01-03")) == "pass"
    assert start(facts(None, base="html")) == "pass"


@pytest.mark.parametrize("at", ["chl-1", "chl-2/al-1"])
def test_changed_text_makes_its_line_stale(at: str) -> None:
    us = [unit(u["slug"], "Друго") if u["slug"] == at else u for u in UNITS]
    f = facts(table(), us)
    assert f["textBasis"]["stale"] == [at]
    assert start(f) == "fail"


def test_unlisted_copy_or_wordless_provision_fails() -> None:
    f = facts(table(), [*UNITS, unit("chl-5", "Нов")])
    assert f["textBasis"]["unlisted"] == ["chl-5"]
    assert start(f) == "fail"
    f = facts(table(), [*UNITS, unit("chl-5", None, consolidation="partial")])
    assert f["textBasis"]["noText"] == ["chl-5"]
    assert start(f) == "fail"
    one = table()
    one["units"]["chl-1"] = f"copy {tb.mark('Първи - "текст".')}"
    assert start(facts(one)) == "fail"


def test_other_conditions_of_a_later_start() -> None:
    assert start(facts(table(latest={}))) == "fail"
    assert start(facts(table(), openKeys=["x"])) == "fail"
    assert start(facts(table(), missingIssues=["5/1999"])) == "fail"
    assert start(facts(table(), promulgated={"date": "1996-03-22"})) == "fail"


def test_wrong_tables_are_named() -> None:
    def bad(**over: Any) -> str:
        return " ".join(tb.problems("a", table(**over)))

    fp = "0123456789"
    assert "can hold" in bad(units={"chl-1": f"dv 12/1973 {fp}"})
    assert "no source" in bad(units={"chl-1": f"supported x {fp}"})
    assert "not a line" in bad(units={"chl-1": f"copy ns-1950 {fp}"})
    assert "class is copy" in bad(
        differences={"chl-1": {"with": "ns-1950", "ours": "а", "theirs": "б", "about": "wording"}}
    )
    assert "no source" in bad(units={"chl-1": f"supported ns-1950+12/1973 {fp}"})
    assert bad(units={"chl-1": f"supported ns-1950+12/1993 {fp}"}) == ""


@pytest.mark.parametrize("field", ["url", "read", "independent", "compared", "kind", "sha256"])
def test_a_second_text_is_stated_in_full(field: str) -> None:
    x = {k: v for k, v in ADOPTED.items() if k != field}
    assert tb.source_problems("s", ADOPTED) == []
    assert tb.source_problems("s", x)
    start = {"from": "f", "why": "w", "needs": "n", "sources": {"s": x}}
    rec = {"act": "a", "read": "d", "export": "e", "start": start}
    assert any(field in e for e in curation.problems_of("a", rec))


def test_an_adopted_bill_is_a_pass_with_a_limitation() -> None:
    f = facts(table())
    assert start(f) == curation.LIMITED
    read = {"round": 1, "export": "2026-12-31", "read": ["chl-1", "chl-2", "chl-3"]}
    got = curation.judge(f, {"sample": [read]})
    assert got["curated"] is False
    assert got["limited"] is True
    assert got["open"] == {"start": {"adopted": 2}}
    assert curation.said(got) == "passes, with a stated limitation"
    plain = curation.judge(facts(table(sources={"ns-1950": PRINTED})), {"sample": [read]})
    assert plain["curated"] is True
    assert "limited" not in plain


def test_summary_counts_a_stale_line_as_the_copy(tmp_path: Path) -> None:
    root = tmp_path / "textbasis"
    assert tb.summary("a", UNITS, DAY, root) is None
    (tmp_path / "curation").mkdir()
    root.mkdir()
    d = table()
    rec = {"start": {"sources": d.pop("sources")}}
    (root / "a.yaml").write_text(yaml.safe_dump(d, allow_unicode=True), "utf-8")
    (tmp_path / "curation" / "a.yaml").write_text(yaml.safe_dump(rec), "utf-8")
    us = [unit("chl-1", "Друго") if u["slug"] == "chl-1" else u for u in UNITS]
    got = tb.summary("a", us, DAY, root)
    assert got is not None
    assert got.model_dump(exclude_none=True) == {
        "start": "2021-06-02",
        "dv": 0,
        "supported": 2,
        "copyOnly": 1,
        "secondTexts": [
            {"kind": "adopted", "date": "1950-11-03", "url": "https://www.parliament.bg/x"}
        ],
    }


def test_old_spelling_only_by_the_list() -> None:
    assert tb.modern("ползуването и участвуват") == tb.normal("ползването и участват")
    assert tb.modern("съществува") == "съществува"


def test_the_tables_kept() -> None:
    for p in sorted(tb.basis_dir().glob("*.yaml")):
        d = tb.load(p.stem)
        assert d is not None
        assert tb.problems(p.stem, d) == [], p.name


def test_more_old_spellings() -> None:
    assert tb.modern("ако е знаял") == tb.normal("ако е знаел")
    assert tb.modern("съдоговорящ и Договорящите") == tb.normal("съдоговарящ и Договарящите")
    assert tb.modern("договор за наем") == "договор за наем"


def test_a_settled_word_names_a_provision_of_the_table() -> None:
    d = tb.load("zzd")
    assert d is not None
    assert tb.problems("zzd", d) == []
    assert "settled chl-9999: not in the table" in tb.problems(
        "zzd", {**d, "settled": {"chl-9999": {"ours": "а", "theirs": "б", "why": "ocr"}}}
    )
    u = next(iter(d["differences"]))
    x = {k: v for k, v in d["differences"][u].items() if k != "about"}
    assert f"differences {u}: about is wording or sense" in tb.problems(
        "zzd", {**d, "differences": {u: x}}
    )


def test_every_table_is_sound() -> None:
    for p in sorted(tb.basis_dir().glob("*.yaml")):
        d = tb.load(p.stem)
        assert d is not None and tb.problems(p.stem, d) == [], p.stem


def test_a_clause_nobody_read_and_an_old_title_fail_the_act() -> None:
    """A commencement clause no rule reads leaves our day a default; an act renamed since keeps
    its old title. The first is settled by a record of the issue, the second only by the title."""
    unread = [{"dv": "бр. 45/2016", "unit": "§ 72", "text": "…", "url": "…"}]
    f = facts(table(), unreadInForce=unread)
    assert curation.judge(f, {})["issues"] == "unread"
    said = {"issues": {"45/2016": {"kind": "commencement", "why": "…"}}}
    assert curation.judge(f, said)["issues"] == "pass"
    assert curation.judge(facts(table(), titleSteps=["бр. 97/2016 § 55"]), said)["issues"] == "fail"


def test_a_note_without_the_name_of_the_gazette_is_no_text() -> None:
    from murtvi.parse.seed import strip_notes

    out, notes = strip_notes("Чл. 84. (Нов - бр. 100 от 1992 г.) (1) Кандидатурите се поставят.")
    assert out == "Чл. 84. (1) Кандидатурите се поставят."
    assert notes[0].issue == (1992, 100)
    out, notes = strip_notes(
        "(4) (В сила от датата на влизане в сила на Договора за присъединяване на Република "
        "България към Европейския съюз; изм., бр. 99 от 2011 г., в сила от 01.01.2012 г.) При "
        "функционална необходимост"
    )
    assert out == "(4) При функционална необходимост"
    assert notes[0].issue == (2011, 99)
    # an act's own words in brackets, not right after the designator, stay
    line = "(2) Законът (изм., бр. 5 от 1999 г.) се прилага."
    assert strip_notes(line) == (line, [])


def test_an_in_force_note_before_the_words_is_no_text() -> None:
    from murtvi.parse.seed import _LEAD_IN_FORCE_RE

    for unit in ("(4)", "Чл. 5.", "Чл. 5. (2)", "3.", "а)"):
        line = f"{unit} (В сила от 01.01.2016 г.) Средствата се утвърждават."
        assert _LEAD_IN_FORCE_RE.sub(r"\1", line) == f"{unit} Средствата се утвърждават."


def test_a_correction_of_a_decrees_act_is_cut_by_its_title() -> None:
    """„Поправка. Министерският съвет прави следните поправки в Правилника …“ (ДВ бр.
    72/1996) amends the act its title names, has no decree number and no signature."""
    name = "Правилника за прилагане на Закона за движението по пътищата"
    e = {"title": "Правилник за прилагане на Закона за движението по пътищата",
         "adoptedBy": "ПМС № 36/1996", "base": {"number": 25, "year": 1996}}  # fmt: skip
    text = f"Поправка. Министерският съвет прави следните поправки в {name}: 1. В чл. 5 …"
    (m,) = dc.hand_materials([HandText("x.txt", f"Поправка в {name}", text, "correction")])
    assert m.act == f"Поправка в {name}" and dc.amends(m, m.lines, e)
    assert not dc.adopts(m, e)
    assert dc.check(m.lines, amending=True, signed=m.signed, kind=m.kind) == []
    assert dc.check(["1. В чл. 5 …"], amending=True, signed=True, kind="correction")
    other = {**e, "title": "Правилник за прилагане на Закона за водите"}
    assert not dc.amends(m, m.lines, other)


def test_a_paragraph_changed_as_follows_holds_its_changes_below() -> None:
    """„1. Параграф 5 се изменя и допълва, както следва:“ (ДВ бр. 61/1994, § 16, ППЗУПГМЖСВ) names
    where the changes below it belong; „Параграфи 16 и 17 стават съответно § 18 и 19.“ (§ 17)
    renumbers without „досегашните“."""
    ops, ctx = classify_text("Параграф 5 се изменя и допълва, както следва:", _Ctx(), unit="x")
    assert not [o for o in ops if o.kind == "unparsed"]
    ops, _ = classify_text("Създава се нова ал. 2:", ctx, unit="x", payload=["„(2) Нов текст.“"])
    assert [(o.kind, [format_path(p) for p in o.targets]) for o in ops] == [
        ("insert", ["§ 5, ал. 2"])
    ]
    (o,) = classify_text("Параграфи 16 и 17 стават съответно § 18 и 19.", _Ctx(), unit="x")[0]
    assert o.kind == "renumber"
    assert [format_path(p) for p in o.targets] == ["§ 16", "§ 17"]
    assert [format_path(p) for p in o.to] == ["§ 18", "§ 19"]


def test_a_decree_of_1991_is_signed_by_the_chairman_of_the_council() -> None:
    """„Председател на Министерския съвет: Димитър Попов“ (ПМС № 74, 140 and 184/1991) signs a
    decree as „Министър-председател: …“ does after the Constitution of July 1991."""
    name = "Правилника за прилагане на Закона за собствеността"
    title = f"Постановление № 140 от 19 юли 1991 г. за изменение на {name}"
    text = (
        f"ПОСТАНОВЛЕНИЕ № 140\nОТ 19 ЮЛИ 1991 Г.\nза изменение на {name}\nМИНИСТЕРСКИЯТ СЪВЕТ\n"
        "ПОСТАНОВИ:\n§ 1. В чл. 5 ал. 2 се отменя.\nПредседател на Министерския съвет: Д. Попов"
    )
    (m,) = dc.hand_materials([HandText("x.txt", title, text)])
    assert m.signed
    assert dc._SIGN_SPLIT_RE.split("се отменя. Председател на Министерския съвет: Д. Попов") == [
        "се отменя.", "Председател на Министерския съвет: Д. Попов"
    ]  # fmt: skip
