# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""ЗДТ and ЗАНН from their first issue in the archive: words known only from a step on, no issue
named for words of a copy, §§ of a title of their own."""

from __future__ import annotations

import json
from typing import Any

import pytest
import yaml

from murtvi import config
from murtvi.amend.ai import provenance
from murtvi.amend.engine import ActState, Node
from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.export import build
from murtvi.export.build import StateCopy, put_words
from murtvi.legal.paths import parse_slug
from murtvi.model import DvIssue
from murtvi.parse.seed import read_seed
from murtvi.timeline import Group, History, Source, build_groups, run

COPY = "\n".join(
    [
        "ЗАКОН ЗА ПРИМЕРА",
        "Обн. ДВ. бр.92 от 28 Ноември 1969г., изм. ДВ. бр.59 от 21 Юли 1992г.,"
        " изм. ДВ. бр.25 от 8 Март 2002г.",
        "Глава първа. ОБЩИ РАЗПОРЕДБИ",
        "Чл. 1. (Изм. - ДВ, бр. 59 от 1992 г.) Таксата се внася от общината.",
        "Чл. 2. Деянието е виновно.",
    ]
)
LATER = {"unit": "chl-1", "dv": "59/1992", "by": "§ 2"}
BEFORE = {"unit": "chl-1", "now": "общината", "was": "съвета", "dv": "25/2002"}


def _source(sid: str, number: int, year: int, day: str, *, seed: bool = False) -> Source:
    dv = DvIssue(year=year, number=number, date=day)
    return Source(id=sid, title=sid, short=sid, dv=dv, url="", sha256="", id_mat=0, seed=seed)


def _history(**spec: Any) -> tuple[ActState, History]:
    groups: list[Group] = []
    for k, (src, day, lines) in enumerate([
        (_source("zid-92", 59, 1992, "1992-07-21"), "1992-07-25",
         ["§ 1. В чл. 1 думата „веднага“ се заличава.",
          "§ 2. В чл. 1 изречение второ се заличава."]),
        (_source("zid-02", 25, 2002, "2002-03-08"), "2002-03-12",
         ["§ 1. В чл. 1 думата „съвета“ се заменя с „общината“."]),
    ]):  # fmt: skip
        located, _ = ops_for_act(split_instructions(lines), own=True,
                                 target_title="Закон за примера")  # fmt: skip
        for g in build_groups(src, located, [], order0=k * 1000):
            g.in_force = day
            groups.append(g)
    start = _source("unknown-x", 94, 1990, "1990-11-23", seed=True)
    state = build.assume_units(
        ActState(unknown_base=True, unknown_source=start.id), start, "1990-11-23", groups
    )
    copied = StateCopy(_source("seed-x", 25, 2002, "2002-03-08", seed=True),
                       read_seed(COPY, type_word="ЗАКОН"), spec)  # fmt: skip
    put_words("x", state, copied, (start, "1990-11-23"), groups)
    return state, run(state, start, "1990-11-23", groups)


def test_words_known_from_the_step_that_takes_the_unknown_ones_out() -> None:
    _, hist = _history(later=[LATER], before=[BEFORE])
    texts = [(v.start, v.node.text, v.node.unknown) for v in hist.versions["chl-1"]]
    assert texts[0][1:] == ("", True)
    assert [t for t in texts if not t[2]] == [
        ("1992-07-25", "Таксата се внася от съвета.", False),
        ("2002-03-12", "Таксата се внася от общината.", False),
    ]
    # the step on words no source prints fails, and the later one answers for it
    failed = [k for k, (_, s) in enumerate(hist.steps) if not s.ok]
    assert len(failed) == 1 and set(provenance.superseded(hist.steps)) == set(failed)


def test_a_later_entry_must_name_a_step_and_a_unit() -> None:
    with pytest.raises(ValueError, match="no step § 9"):
        _history(later=[{**LATER, "by": "§ 9"}], before=[BEFORE])
    with pytest.raises(ValueError, match="no such unit"):
        _history(later=[LATER, {**LATER, "unit": "chl-7"}], before=[BEFORE])


def test_words_of_the_copy_name_no_issue() -> None:
    _, hist = _history(later=[LATER], before=[BEFORE])
    assert build._cause(hist.versions["chl-2"][0], {}).dv is None
    # without words it is what the first issue held leaves open; a later change names its own
    dv = [build._cause(v, {}).dv for v in hist.versions["chl-1"]]
    assert all(dv) and dv[-1] is not None and (dv[-1].number, dv[-1].year) == (25, 2002)


def test_the_sections_of_a_new_title_are_not_of_the_chapter_before() -> None:
    st = ActState()
    for slug in ("glava-5", "chl-87"):
        st.nodes[slug] = Node(parse_slug(slug), "", parent="glava-5" if "chl" in slug else None)
    assert st._parent_for(parse_slug("dr/par-1")) is None
    assert st._parent_for(parse_slug("chl-88")) == "glava-5"


def test_the_committed_start_of_zdt() -> None:
    data = config.repo_root() / "data"
    key = "1951-104:закон за държавните такси"
    seed = yaml.safe_load((data / "bulk" / "seeds.yaml").read_text("utf-8"))[key]
    row = json.loads((data / "bulk" / "pre2003.json").read_text("utf-8"))["acts"][key]
    issues = [f"{a['pdf']['number']}/{a['pdf']['year']}" for a in row["amendments"]]
    assert seed["for"] == "words" and issues[:3] == ["21/1990", "55/1991", "100/1992"]
    assert row["unresolved"] == []
    assert {x["unit"] for x in seed["later"]} == {"chl-2/al-2", "chl-4/b-a", "chl-7/al-1"}
