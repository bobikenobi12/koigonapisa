# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""An act rebuilt from its amendments alone gets the words no ДВ issue prints from a consolidated
copy on a state site (ЗАНН, ``base.unknown.words``)."""

from __future__ import annotations

from typing import Any

import pytest
import yaml

from murtvi import config
from murtvi.amend.engine import ActState
from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.export import build
from murtvi.export.build import StateCopy, denomination, put_words
from murtvi.legal.paths import parse_slug
from murtvi.model import DvIssue
from murtvi.parse.seed import read_seed, sha256_text
from murtvi.timeline import Group, History, Source, build_groups, run

COPY = "\n".join(
    [
        "ЗАКОН ЗА ПРИМЕРА",
        "Обн. ДВ. бр.92 от 28 Ноември 1969г., изм. ДВ. бр.59 от 21 Юли 1992г.,"
        " изм. ДВ. бр.25 от 8 Март 2002г.",
        "Глава първа. ОБЩИ РАЗПОРЕДБИ",
        "Чл. 1. (Изм. - ДВ, бр. 59 от 1992 г.) Общинските съвети налагат глоба.",
        "Чл. 2. (1) Деянието е виновно.",
        "(2) (Изм. - ДВ, бр. 25 от 2002 г.) Глобата е 20 лева.",
        "Чл. 3. (Отм. - ДВ, бр. 59 от 1992 г.)",
        "ИЗМЕНЕНИЕ НА ДРУГИ ЗАКОНИ",
        "§ 1. Този закон отменя друг.",
    ]
)
BEFORE = [{"unit": "chl-1", "now": "Общинските", "was": "Народните", "dv": "59/1992"}]


def _source(sid: str, number: int, year: int, day: str, *, seed: bool = False) -> Source:
    dv = DvIssue(year=year, number=number, date=day)
    return Source(id=sid, title=sid, short=sid, dv=dv, url="", sha256="", id_mat=0, seed=seed)


def _groups() -> list[Group]:
    out: list[Group] = []
    for k, (src, day, lines) in enumerate([
        (_source("zid-92", 59, 1992, "1992-07-21"), "1992-07-25",
         ["§ 1. В чл. 1 думата „Народните“ се заменя с „Общинските“.", "§ 2. Член 3 се отменя."]),
        (_source("zid-02", 25, 2002, "2002-03-08"), "2002-03-12",
         ["§ 1. Член 2, ал. 2 се изменя така:", "„(2) Глобата е 20 лева.“"]),
    ]):  # fmt: skip
        located, _ = ops_for_act(split_instructions(lines), own=True,
                                       target_title="Закон за примера")  # fmt: skip
        for g in build_groups(src, located, [], order0=k * 1000):
            g.in_force = day
            out.append(g)
    return out


def _filled(before: list[dict[str, Any]], **spec: Any) -> History:
    start = _source("unknown-x", 94, 1990, "1990-11-23", seed=True)
    groups = _groups()
    state = build.assume_units(
        ActState(unknown_base=True, unknown_source=start.id), start, "1990-11-23", groups
    )
    copied = StateCopy(_source("seed-x", 25, 2002, "2002-03-08", seed=True),
                       read_seed(COPY, type_word="ЗАКОН"),
                       {"zone": "dr", "before": before, **spec})  # fmt: skip
    put_words("x", state, copied, (start, "1990-11-23"), groups)
    return run(state, start, "1990-11-23", groups)


def test_the_copy_gives_the_words_no_issue_prints() -> None:
    hist = _filled(BEFORE)
    assert hist.final is not None
    first = {s: v[0].node for s, v in hist.versions.items()}
    # the words of the first day: the change of 1992 taken back, and made again by its own step
    assert first["chl-1"].text == "Народните съвети налагат глоба."
    assert hist.final.nodes["chl-1"].text == "Общинските съвети налагат глоба."
    assert first["chl-2/al-1"].text == "Деянието е виновно."
    assert first["chl-2/al-1"].change.source == "seed-x"  # type: ignore[union-attr]
    assert first["dr/par-1"].text == "Този закон отменя друг."
    assert first["chl-2/al-1"].parent == "chl-2" and first["chl-2"].parent == "glava-1"
    # ДВ wrote ал. 2 whole in 2002 and repealed чл. 3 in 1992: their earlier words stay unknown
    assert first["chl-2/al-2"].unknown and first["chl-3"].unknown
    assert hist.final.nodes["chl-2/al-2"].text == "Глобата е 20 лева."
    assert hist.final.nodes["chl-2/al-2"].change.source == "zid-02"  # type: ignore[union-attr]
    assert all(s.ok for _, s in hist.steps)


@pytest.mark.parametrize(
    ("before", "spec", "said"),
    [
        ([{**BEFORE[0], "now": "Няма"}], {}, "does not stand there once"),
        ([*BEFORE, {"unit": "chl-2/al-2", "now": "20", "was": "5"}], {}, "no such unit to fill"),
        (BEFORE, {"differs": [{"unit": "chl-1", "dv": "59/1992"}]}, "said to differ and equal"),
    ],
)
def test_a_wrong_record_stops_the_build(
    before: list[dict[str, Any]], spec: dict[str, Any], said: str
) -> None:
    with pytest.raises(ValueError, match=said):
        _filled(before, **spec)


def test_a_change_not_taken_back_shows_as_a_failed_step() -> None:
    assert [s.ok for _, s in _filled([]).steps] == [False, True, True]


def test_the_denomination_is_a_change_of_its_own() -> None:
    g = denomination(
        _source("zdl", 20, 1999, "1999-03-05"),
        {"unit": "§ 4, ал. 1", "inForce": "1999-07-05", "rule": "§ 7",
         "amounts": [{"unit": "chl-31", "was": "от 2000 до 50 000", "now": "от 2 до 50"}]},
        7,
    )  # fmt: skip
    op = g.ops[0].op
    assert (g.in_force, op.kind, op.old, op.new) == (
        "1999-07-05", "replace-words", "от 2000 до 50 000", "от 2 до 50",
    )  # fmt: skip
    assert op.targets == [parse_slug("chl-31")]


def test_zann_names_its_copy() -> None:
    p = config.repo_root() / "data" / "registry" / "consolidation.yaml"
    u = yaml.safe_load(p.read_text("utf-8"))["acts"]["zann"]["base"]["unknown"]
    w = u["words"]
    text = (config.repo_root() / "data" / w["text"]).read_text("utf-8")
    assert sha256_text(text) == w["textSha256"]
    assert "database" in w["origin"] and w["publisher"] == "Районен съд – Гълъбово"
    assert not any(k in text for k in ("Ciela", "Сиела", "АПИС", "lex.bg"))
    assert all(x["dv"] for x in w["before"])
