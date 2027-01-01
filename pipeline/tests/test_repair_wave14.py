# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""A provision whose every word an amendment strikes out is in force no longer
(ДВ бр. 13/2017, § 39, ППЗАДС)."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from murtvi.config import repo_root
from murtvi.export import lawyerreview, textbasis
from murtvi.export.build import Consolidated, consolidate_sources
from murtvi.legal.paths import parse_slug, path_slug
from murtvi.model import DvIssue
from murtvi.refs.extract import extract_refs
from murtvi.refs.registry import load_registry
from murtvi.timeline import Source

ACT = ["ПРАВИЛНИК", "за проба", "Чл. 1. (1) Към искането се прилагат:",
       "1. препис от решението;", "2. удостоверение за липса на задължения;",
       "3. декларация и удостоверение за липса на задължения.",
       "(2) Искането се подава в срок 14 дни."]  # fmt: skip


def _source(number: int, year: int, id_mat: int) -> Source:
    return Source(id=f"s-{number}-{year}", title="Правилник за проба", short="П",
                  dv=DvIssue(number=number, year=year, date=f"{year}-02-07"),
                  url=f"https://dv.parliament.bg/DVWeb/showMaterialDV.jsp?idMat={id_mat}",
                  sha256="0" * 64, id_mat=id_mat)  # fmt: skip


def _built(order: str) -> Consolidated:
    law = ["ПОСТАНОВЛЕНИЕ", "за изменение на Правилника за проба (обн., ДВ, бр. 10 от 2010 г.)",
           f"§ 1. {order}"]  # fmt: skip
    return consolidate_sources(
        slug="pp", short="ПП", title="Правилник за проба", kind="pravilnik",
        base=(_source(10, 2010, 1), ACT), amendments=[(_source(13, 2017, 2), law)],
    )  # fmt: skip


def test_a_point_left_without_a_word_is_out() -> None:
    c = _built("Навсякъде в правилника думите „удостоверение за липса на задължения“ се заличават.")
    last = c.history.versions["chl-1/al-1/t-2"][-1]
    assert last.node.change is not None
    assert (last.status, last.node.change.type, last.node.text) == ("repealed", "repealed", "")
    kept = c.history.versions["chl-1/al-1/t-3"][-1]
    assert kept.status == "live" and kept.node.text.startswith("декларация")
    assert c.history.versions["chl-1/al-1"][-1].status == "live"


def test_a_clause_of_the_point_after_one_of_the_text_before_it() -> None:
    """КСО чл. 246, ал. 9 (ДВ бр. 92/2017, § 105, т. 7)."""
    c = _built("В чл. 1, ал. 1 в текста преди т. 1 думата „искането“ се заменя с „молбата“, "
               "а в т. 1 думата „решението“ се заменя с „акта“.")  # fmt: skip
    now = {k: c.history.versions[k][-1].node.text for k in ("chl-1/al-1", "chl-1/al-1/t-1")}
    assert now == {"chl-1/al-1": "Към молбата се прилагат:", "chl-1/al-1/t-1": "препис от акта;"}
    assert not c.failed


def test_a_form_cites_its_own_points() -> None:
    """ППЗАДС, приложение № 19а, т. 10: the lead-in of the form names чл. 114, ал. 1."""
    have = {"pril-19a", "pril-19a/t-6", "pril-19a/t-7", "chl-114/al-1", "chl-114/al-1/t-6",
            "chl-114/al-1/t-7", "chl-114/al-1/t-9"}  # fmt: skip

    def got(text: str) -> list[str]:
        return [path_slug(r.path) for r in extract_refs(
            text, act="ppzads", src=parse_slug("pril-19a/t-10"), registry=load_registry(),
            exists=lambda p: path_slug(p) in have, bases=(parse_slug("chl-114/al-1"),),
        )]  # fmt: skip

    assert got("документите по т. 6 и 7 се подават поотделно.") == ["pril-19a/t-6", "pril-19a/t-7"]
    assert got("документите по т. 9 се подават поотделно.") == ["chl-114/al-1/t-9"]


def _checked_out(workflow: str, job: str) -> set[str]:
    text = (repo_root() / ".github" / "workflows" / workflow).read_text("utf-8")
    body = re.split(r"\n  (?=\S)", text.split(f"\n  {job}:\n")[1])[0]
    paths = re.search(r"sparse-checkout: \|\n((?: {12}\S+\n)+)", body)
    assert paths is not None
    return set(paths[1].split())


def test_the_jobs_check_out_what_they_read() -> None:
    """The trial of wave 14 judged without the records, and every batch and the checklist's facts
    without the text's basis."""
    judge = _checked_out("scale.yml", "export-judge-shard")
    assert {"data/curation", "data/review", "data/reviews", "data/textbasis"} <= judge
    assert {"data/review", "data/reviews"} <= _checked_out("scale.yml", "export-judge")
    assert {"data/curation", "data/textbasis"} <= _checked_out("curation.yml", "audit")


def test_a_missing_folder_is_an_error_not_an_empty_answer(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        textbasis.load("zann", tmp_path / "textbasis")
    with pytest.raises(FileNotFoundError):
        lawyerreview.load(tmp_path / "reviews")
