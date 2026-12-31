# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Amendments before 2003 that no history note names (repair round 9): ЗАВОИ lacked ДВ бр. 9/2000,
§ 13 and бр. 34/2000, ЗВСОИ бр. 96/1999, § 45, because nothing amended them since."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from typing import Any

import yaml

from murtvi.bulk import early

DATA = Path(__file__).resolve().parents[2] / "data"
ZVSOI = (
    "Закон за възстановяване собствеността върху някои отчуждени имоти по Закона за териториално "
    "и селищно устройство, Закона за плановото изграждане на населените места, Закона за "
    "благоустройство на населените места, Закона за държавните имоти и Закона за собствеността"
)
ACTS = {
    "zavoi": early.act_name(["Закон за амнистия и връщане на отнети имущества"]),
    "zs1951": early.act_name(["Закон за собствеността"]),
    "zvsoi": early.act_name([ZVSOI]),
    "zlz": early.act_name(["Закон за лечебните заведения"]),
    "ppzsp": early.act_name(["Правилник за прилагане на Закона за социално подпомагане"]),
}
END = "\nПредседател на Народното събрание: Йордан Соколов\n"


def _read(text: str, issue: tuple[int, int] = (1, 2000)) -> set[tuple[str, str]]:
    return {(r.act, r.where) for r in early.read_issue(text, *issue, ACTS)}


def test_an_amending_law_names_its_act_in_the_title() -> None:
    t = (
        "ЗАКОН\nза изменение и допълнение на Закона за амнистия и връщане на отнети иму-\nщества "
        "(обн., ДВ, бр. 1 от 1991 г.)\n§ 1. В чл. 1 се правят следните изменения:" + END
    )
    assert _read(t) == {("zavoi", "title")}


def test_a_closing_paragraph_of_another_law_amends_the_act() -> None:
    t = (
        "ЗАКОН\nза изменение на Закона за общинската собственост\n§ 1. Член 2 се отменя.\n"
        "§ 45. В чл. 5 от " + ZVSOI.replace("Закон ", "Закона ", 1) + " (обн., ДВ, бр. 15 от "
        "1992 г.) се правят следните изменения:\n1. В ал. 1 думата „държавна“ се заменя с "
        "„общинска“." + END
    )
    # the ЗС stands only inside the longer title
    assert _read(t) == {("zvsoi", "§ 45")}


def test_a_citation_and_words_in_quotes_amend_nothing() -> None:
    t = (
        "ЗАКОН\nза общинския дълг\n§ 1. Имотите по чл. 5 от Закона за собствеността се записват.\n"
        "§ 2. В чл. 3 от Закона за нотариусите думите „по чл. 7 от Закона за собствеността (обн.)“ "
        "се заличават." + END
    )
    assert _read(t) == set()


def test_a_ruling_that_voids_and_one_that_rejects() -> None:
    t = (
        "РЕШЕНИЕ № 11 от 2001 г. по конституционно дело № 18 от 2000 г.\nРЕШИ:\n{} чл. 101, ал. 5 "
        "от Закона за лечебните заведения (обн., ДВ, бр. 62 от 1999 г.).\nПредседател: Х. Данаилов"
    )
    assert _read(t.format("Обявява за противоконституционна разпоредбата на")) == {
        ("zlz", "Решение № 11")
    }
    assert _read(t.format("Отхвърля искането за противоконституционност на")) == set()


def test_a_correction_of_the_amending_decree() -> None:
    t = (
        "Поправка. Министерският съвет прави поправка в § 1 от Постановление № 250 от 2000 г. за "
        "изменение на Правилника за прилагане на Закона за социално подпомагане (ДВ, бр. 98 от "
        "2000 г.): в ал. 8 на чл. 15 думата “комисия” да се чете “агенция”."
    )
    assert _read(t) == {("ppzsp", "Поправка")}


def _have(entry: dict[str, Any]) -> set[tuple[int, int]]:
    return {(m["pdf"]["number"], m["pdf"]["year"]) for m in entry["amendments"]}


def test_the_missing_issues_are_in_the_recipes() -> None:
    acts = json.loads((DATA / "bulk/pre2003.json").read_text("utf-8"))["acts"]
    by = {k.split(":", 1)[0] + ":" + k.split(":", 1)[1][:30]: v for k, v in acts.items()}
    assert {(9, 2000), (34, 2000)} <= _have(
        next(v for k, v in by.items() if k.startswith("1991-1:закон за амнистия"))
    )
    assert (96, 1999) in _have(next(v for k, v in acts.items() if k.endswith(ZVSOI.lower())))
    assert (55, 1991) in _have(
        next(v for k, v in acts.items() if k.startswith("1951-104:закон за държавните такси"))
    )


def test_every_reading_stands_once_in_its_cut() -> None:
    reads = yaml.safe_load((DATA / "dvpdf/readings.yaml").read_text("utf-8"))
    for name in ("auto/2000-009-0.txt", "regs/2000-098-pms250.txt"):
        text = (DATA / "dvpdf" / name).read_text("utf-8")
        for r in reads[name]:
            assert text.count(r["was"]) == 1, (name, r["was"])


def test_the_list_flags_what_no_recipe_has() -> None:
    rows = early.load(DATA / "bulk/pre2003-named.json")["zvsoi"]
    assert {(r["number"], r["year"]) for r in rows} == {(107, 1997), (96, 1999)}
    left = early.silent(rows, {(107, 1997)}, (1992, 15))
    assert [(r["number"], r["year"], r["where"]) for r in left] == [(96, 1999, "§ 45")]
    assert early.silent(rows, {(107, 1997), (96, 1999)}, (1992, 15)) == []


def test_every_act_of_before_2003_was_looked_for() -> None:
    """An act added later must be looked for too (``python -m murtvi.bulk early``)."""
    registry = yaml.safe_load((DATA / "registry/acts.yaml").read_text("utf-8"))["acts"]
    looked = early.load(DATA / "bulk/pre2003-named.json")
    assert [a for a in early.names_of(registry, []) if a not in looked] == []


def test_the_list_keeps_an_act_nothing_amends(tmp_path: Path) -> None:
    row = early.Named("zlz", 51, 2001, "Решение № 11", "Конституционен съд")
    early.write([row], ["zavoi", "zlz"], tmp_path / "n.json")
    got = early.load(tmp_path / "n.json")
    assert got["zavoi"] == []
    assert got["zlz"][0]["where"] == "Решение № 11"


def _curation() -> Any:
    path = DATA.parent / "scripts/curation.py"
    spec = importlib.util.spec_from_file_location("curation_rep9", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_an_act_not_looked_for_cannot_pass_the_issues_item() -> None:
    facts: dict[str, Any] = {
        "slug": "zavoi",
        "missingIssues": [],
        "silentIssues": [],
        "missingMaterials": [],
        "byTitle": [],
        "inCensus": True,
        "openKeys": [],
        "gaps": [],
        "base": "pdf",
        "promulgated": {"date": "1991-01-04"},
        "start": "1991-01-08",
        "provisions": 1,
        "findings": [],
        "partialTops": [],
        "openAnnex": 0,
        "annexesModelled": None,
        "annexes": [],
    }
    judge = _curation().judge
    fine, bad = judge(facts, {}), judge({**facts, "earlyUnread": True}, {})
    gap = judge({**facts, "missingIssues": ["34/2000"]}, {"act": "zavoi", "issues": {}})
    assert fine["issues"] == "pass"
    assert bad["issues"] == "fail"
    assert gap["issues"] == "fail"


def test_a_list_of_repeals_reaches_its_third_item() -> None:
    t = (
        "ЗАКОН\nза обществените поръчки\n§ 2. Отменят се:\n1. Законът за търговете (ДВ, бр. 3 от "
        "1997 г.).\n2. Член 70, т. 4 от Закона за собствеността (обн., ДВ, бр. 92 от 1951 г.)."
        + END
    )
    assert _read(t) == {("zs1951", "§ 2")}


def test_a_law_signed_by_a_deputy_chair_ends_there() -> None:
    law = (
        "Да се обнародва в „Държавен вестник“ Законът за {0}.\nЗАКОН\nза {0}\n"
        "§ 1. Член 1 се отменя.\n"
    )
    t = (
        law.format("изменение на Закона за митниците")
        + "Зам.-председател на Народното събрание: Иван Куртев\n"
        + law.format("изменение на Закона за лечебните заведения")
    )
    assert _read(t) == {("zlz", "title")}


def test_an_order_of_a_ministry_amends_no_law() -> None:
    t = "ЗАПОВЕД\n§ 1. Отменя се таксата по реда на чл. 5 от Закона за собствеността."
    assert _read(t) == set()


def test_the_supreme_administrative_court_annuls_part_of_a_regulation() -> None:
    t = (
        "РЕШЕНИЕ № 5 от 2002 г. по административно дело № 3 от 2002 г.\nР Е Ш И :\nОтменя "
        "чл. 5 от Правилника за прилагане на Закона за социално подпомагане (ДВ, бр. 133/1998)."
    )
    assert _read(t) == {("ppzsp", "решение")}
