# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""A provision whose every word an amendment strikes out is in force no longer
(ДВ бр. 13/2017, § 39, ППЗАДС)."""

from __future__ import annotations

from murtvi.export.build import Consolidated, consolidate_sources
from murtvi.model import DvIssue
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
