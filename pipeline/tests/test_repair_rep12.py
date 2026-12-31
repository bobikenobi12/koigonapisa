# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""A later law's change of a provision that an earlier law has already written anew from a day
still to come. Each case with the ДВ wording that called for it."""

from __future__ import annotations

import importlib.util
from dataclasses import replace
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

from murtvi.export import build
from murtvi.export.build import Consolidated, consolidate_sources
from murtvi.legal.paths import parse_slug, path_slug
from murtvi.parse.amending import _Ctx, classify_text
from tests.test_failed_steps import ZID, src

BASE = ["ЗАКОН", "за примерните препратки",
        "Чл. 1. Решението се издава от комисията.",
        "Чл. 2. (1) Искането се подава до комисията.", "(2) Към него няма приложения.",
        "Чл. 3. Лицата уведомяват комисията.",
        "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА",
        "§ 1. Законът влиза в сила от деня на обнародването му."]  # fmt: skip


def _zid(body: list[str], day: str = "деня на обнародването") -> list[str]:
    return ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки",
            "(обн., ДВ, бр. 12 от 2019 г.)", *body, "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА",
            f"§ 9. Законът влиза в сила от {day}.",
            "Законът е приет от 51-вото Народно събрание на 1 март 2026 г."]  # fmt: skip


#: written anew by a law of March 2026, from 1.01.2027 (ДВ бр. 27/2026 on КСО)
EARLIER = _zid(["§ 1. Член 1 се изменя така:", "„Чл. 1. Разрешението се дава от комисията.“",
                "§ 2. Член 2 се изменя така:",
                "„Чл. 2. (1) Заявлението се подава до комисията.",
                "(2) Към него се прилагат:", "1. документи, определени от комисията;",
                "2. декларация.“"], "1 януари 2027 г.")  # fmt: skip


def _built(*laws: tuple[int, str, list[str]]) -> Consolidated:
    return consolidate_sources(
        slug="zpp", short="ЗПП", title="Закон за примерните препратки", kind="zakon",
        base=(src("zpp", 12, "2019-02-08"), BASE),
        amendments=[(src(f"zid-{n}", n, day, ZID), lines) for n, day, lines in laws],
    )  # fmt: skip


def _texts(c: Consolidated, slug: str) -> list[tuple[str, str | None, str, str]]:
    return [(v.start, v.stop, v.status, v.node.text) for v in c.history.versions[slug]]


def test_everywhere_reaches_the_wordings_already_published() -> None:
    """ДВ бр. 104/2026, § 24, т. 10 on КСО, from 21.11.2026: „В останалите текстове на кодекса
    думата „комисията“ се заменя с „Комисията““; ДВ бр. 27/2026 has the old word from 1.01.2027."""
    later = _zid(["§ 1. Навсякъде в закона думата „комисията“ се заменя с „Комисията“."])
    got = _built((27, "2026-03-17", EARLIER), (104, "2026-11-17", later))
    assert all(s.ok for _, s in got.history.steps)
    assert _texts(got, "chl-1")[-2:] == [
        ("2026-11-17", "2027-01-01", "live", "Решението се издава от Комисията."),
        ("2027-01-01", None, "live", "Разрешението се дава от Комисията."),
    ]
    # a new point waits from the day of the law that creates it, with that law's words
    assert _texts(got, "chl-2/al-2/t-1") == [
        ("2026-03-17", "2027-01-01", "pending", "документи, определени от комисията;"),
        ("2027-01-01", None, "live", "документи, определени от Комисията;"),
    ]


def test_everywhere_leaves_what_a_later_law_wrote() -> None:
    every = _zid(["§ 1. Навсякъде в закона думата „комисията“ се заменя с „Комисията“."])
    after = _zid(["§ 1. Член 3 се изменя така:", "„Чл. 3. Лицата уведомяват комисията по труда.“"])
    got = _built(
        (27, "2026-03-17", EARLIER), (104, "2026-11-17", every), (110, "2026-12-08", after)
    )
    assert _texts(got, "chl-3")[-1][3] == "Лицата уведомяват комисията по труда."
    # and a wording published after the replacement keeps its own words
    late = _zid(["§ 1. Член 3 се изменя така:", "„Чл. 3. Лицата сезират комисията.“"],
                "1 януари 2027 г.")  # fmt: skip
    got = _built((104, "2026-11-17", every), (110, "2026-12-08", late))
    assert _texts(got, "chl-3")[-1][3] == "Лицата сезират комисията."


CHANGE = ["§ 1. В чл. 1 думите „от комисията“ се заменят с „от агенцията“."]


@pytest.mark.parametrize("again", [True, False])
def test_a_change_carried_out_again(monkeypatch: pytest.MonkeyPatch, again: bool) -> None:
    """ДВ бр. 85/2006, § 16 (ЗСБТ чл. 18) changed words that ДВ бр. 34/2006, § 31, has too, from
    1.01.2008; ДВ бр. 42/2011, § 11, quotes the change as made."""
    row = {"was": ["chl-1"], "instruction": "§ 1", "again": "2027-01-01"}
    kept = build._text_readings
    monkeypatch.setattr(
        build, "_text_readings",
        lambda form="overrides": {1: [row]} if form == "again" and again else kept(form),
    )  # fmt: skip
    later = _zid(CHANGE)
    source = replace(src("zid-104", 104, "2026-11-17", ZID), id_mat=1)
    got = consolidate_sources(
        slug="zpp", short="ЗПП", title="Закон за примерните препратки", kind="zakon",
        base=(src("zpp", 12, "2019-02-08"), BASE),
        amendments=[(src("zid-27", 27, "2026-03-17", ZID), EARLIER), (source, later)],
    )  # fmt: skip
    who = "агенцията" if again else "комисията"
    assert _texts(got, "chl-1")[-2:] == [
        ("2026-11-17", "2027-01-01", "live", "Решението се издава от агенцията."),
        ("2027-01-01", None, "live", f"Разрешението се дава от {who}."),
    ]
    assert [r["units"] for r in _lost(got)] == ([] if again else [["chl-1"]])


def _audit() -> ModuleType:
    path = Path(__file__).parents[2] / "scripts" / "curation-audit.py"
    spec = importlib.util.spec_from_file_location("curation_audit", path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _lost(c: Consolidated) -> list[dict[str, Any]]:
    units = {u.slug: u.model_dump(mode="json", by_alias=True) for u in build.build_units(c)}
    rows: list[dict[str, Any]] = _audit().overwritten(c.step_log(), units)
    return rows


def test_an_overwritten_change_is_reported() -> None:
    got = _built((27, "2026-03-17", EARLIER), (104, "2026-11-17", _zid(CHANGE)))
    [row] = _lost(got)
    assert (row["by"], row["lost"], row["from"]) == ("27/2026 § 1", "104/2026 § 1", "2027-01-01")
    # words only the wording to come has: not applied, and gone without a word before
    [row] = _lost(_built((27, "2026-03-17", EARLIER), (104, "2026-11-17", _zid(
        ["§ 1. В чл. 1 думата „Разрешението“ се заменя с „Лицензът“."]))))  # fmt: skip
    assert row["applied"] is False
    # the new wording has the change already; a change by an earlier law is no loss
    assert not _lost(_built((27, "2026-03-17", EARLIER), (104, "2026-11-17", _zid(
        ["§ 1. В чл. 1 думата „Решението“ се заменя с „Разрешението“."]))))  # fmt: skip
    assert not _lost(_built((20, "2026-02-17", _zid(CHANGE)), (27, "2026-03-17", EARLIER)))


def test_everywhere_stops_where_a_later_law_quotes_the_old_words() -> None:
    """ДВ бр. 58/2019, § 7 (ЗБЛД), strikes „и удостоверение за квалифициран електронен подпис“
    from a wording to come, two years after ДВ бр. 85/2017 replaced the words everywhere."""
    every = _zid(["§ 1. Навсякъде в закона думата „комисията“ се заменя с „агенцията“."])
    strike = _zid(["§ 1. В чл. 1 думите „от комисията“ се заличават."], "1 януари 2027 г.")
    got = _built(
        (27, "2026-03-17", EARLIER), (104, "2026-11-17", every), (110, "2026-12-08", strike)
    )
    assert all(s.ok for _, s in got.history.steps)
    assert _texts(got, "chl-1")[-1][3] == "Разрешението се дава."


def test_the_pending_wording_is_the_last_one_published() -> None:
    """ДВ бр. 62/2006 wrote the articles of a chapter (ЗВО, глава дванадесета) anew that ДВ бр.
    77/2005 had published for 1.01.2007; ДВ бр. 30/2006 replaced words everywhere in between."""
    every = _zid(["§ 1. Навсякъде в закона думата „комисията“ се заменя с „агенцията“."])
    anew = _zid(["§ 1. В чл. 2, ал. 2 точка 1 се изменя така:", "„1. скица;“"], "1 януари 2027 г.")
    got = _built((27, "2026-03-17", EARLIER), (104, "2026-11-17", every), (110, "2026-12-08", anew))
    assert _texts(got, "chl-2/al-2/t-1") == [
        ("2026-12-08", "2027-01-01", "pending", "скица;"),
        ("2027-01-01", None, "live", "скица;"),
    ]


def test_a_change_only_the_wording_to_come_can_take(monkeypatch: pytest.MonkeyPatch) -> None:
    """ДВ бр. 98/2018, § 39 (ЗМДТ чл. 67, ал. 14), repeals a paragraph that ДВ бр. 88/2017
    creates from a later day: the paragraph waits from 2017 on and is repealed on its day."""
    row = {"was": ["chl-2/al-2/t-2"], "again": "2027-01-01", "instead": True}
    kept = build._text_readings
    monkeypatch.setattr(
        build, "_text_readings",
        lambda form="overrides": {1: [row]} if form == "again" else kept(form),
    )  # fmt: skip
    source = replace(src("zid-104", 104, "2026-11-17", ZID), id_mat=1)
    got = consolidate_sources(
        slug="zpp", short="ЗПП", title="Закон за примерните препратки", kind="zakon",
        base=(src("zpp", 12, "2019-02-08"), BASE),
        amendments=[(src("zid-27", 27, "2026-03-17", ZID), EARLIER),
                    (source, _zid(["§ 1. В чл. 2, ал. 2 точка 2 се отменя."]))],
    )  # fmt: skip
    assert all(s.ok for _, s in got.history.steps)
    rows = _texts(got, "chl-2/al-2/t-2")
    assert rows[0] == ("2026-03-17", "2027-01-01", "pending", "декларация.")
    assert rows[1][:3] == ("2027-01-01", None, "repealed")


@pytest.mark.parametrize(
    ("named", "meant"),
    [
        # „Член 81, ал. 1, т. 1 и ал. 3, чл. 82, ал. 1 и 4 и раздел II на глава шеста влизат в
        # сила от 1 юли 2004 г.“ (ЗООС, ДВ бр. 91/2002, § 10, ал. 2): not all of глава шеста
        (["chl-81/al-3", "chl-82/al-1", "razdel-2", "glava-6"],
         ["chl-81/al-3", "chl-82/al-1", "glava-6/razdel-2"]),
        # „чл. 22, … глава шеста, раздели I и II“ (ЗПУО, ДВ бр. 79/2015, § 60, т. 1)
        (["chl-22/al-3", "glava-6", "razdel-1", "razdel-2"],
         ["chl-22/al-3", "glava-6/razdel-1", "glava-6/razdel-2"]),
    ],
)  # fmt: skip
def test_a_section_waits_without_its_chapter(named: list[str], meant: list[str]) -> None:
    got = build._in_their_chapters([parse_slug(x) for x in named])
    assert [path_slug(x) for x in got] == meant


def test_several_sections_of_a_chapter_in_a_commencement_clause() -> None:
    """ЗПУО, ДВ бр. 79/2015, § 60, т. 1: раздели I, II and III of глава шеста come into force
    before the rest; its раздели IV – IX with the act."""
    text = ("член 22, ал. 3, глава шеста, раздели I, II и III и § 58, които влизат в сила един "
            "месец след обнародването на закона в „Държавен вестник“;")  # fmt: skip
    [op] = classify_text(text, _Ctx(), unit="par-60", in_supplementary=True)[0]
    assert [path_slug(x) for x in build._in_their_chapters(op.targets)] == [
        "glava-6/razdel-1", "glava-6/razdel-2", "glava-6/razdel-3", "chl-22/al-3", "par-58",
    ]  # fmt: skip
