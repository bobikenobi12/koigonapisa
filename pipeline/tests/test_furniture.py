# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""A database's name or page footer never stands in a provision (ЗА of 1988, КТ чл. 160)."""

from __future__ import annotations

from pathlib import Path

import pytest

from murtvi import config
from murtvi.export.build import consolidate_sources, judge_all, prepare_act
from murtvi.export.furniture import DATABASE_RE, FurnitureError
from murtvi.parse.seed import apis_html_text, ciela_pdf_layout_text, read_seed
from murtvi.refs.registry import Registry
from tests.test_timeline_export import TITLE, src

FOOTER = 'Източник: Правно-информационни системи "Сиела"    18/11/2025 г.'


def test_a_print_footer_between_two_pages_goes() -> None:
    pages = (
        "      Чл. 6в. (4) Заявлението се подава в 7-\n" + FOOTER + "\n\f"
        "дневен срок от настъпването им.\n\n      (5) Друго.\n" + FOOTER + "\n"
    )
    assert ciela_pdf_layout_text(pages).splitlines() == [
        "Чл. 6в. (4) Заявлението се подава в 7-дневен срок от настъпването им.",
        "(5) Друго.",
    ]


def test_an_editors_mark_after_the_notes_goes_and_the_laws_own_stays() -> None:
    html = (
        '<html><body><div class="Article"><div>Чл. 160. (3) (Предишна ал. 2 - ДВ, бр. 43 от '
        "2008 г.) (*) Неплатеният отпуск.</div><div>(4) (Нова - ДВ, бр. 33 от 2011 г.) Вид, "
        "означен със знак (*), се пази.</div></div></body></html>"
    )
    assert apis_html_text(html.encode()).splitlines() == [
        "Чл. 160. (3) (Предишна ал. 2 - ДВ, бр. 43 от 2008 г.) Неплатеният отпуск.",
        "(4) (Нова - ДВ, бр. 33 от 2011 г.) Вид, означен със знак (*), се пази.",
    ]


def test_no_starting_text_reads_with_a_databases_name() -> None:
    paths = sorted((config.repo_root() / "data" / "seeds").glob("*.txt"))
    assert paths
    for p in paths:
        layout = {"zzd": "1950", "zls": "1949"}.get(p.stem)
        doc = read_seed(p.read_text("utf-8"), type_word="ЗАКОН", layout=layout)
        assert not [x for x in doc.lines if DATABASE_RE.search(x)], p.name


def test_the_words_of_the_law_are_no_databases_name() -> None:
    assert not DATABASE_RE.search("ЗАПИС НА ЗАПОВЕД, записът и източник на средствата")
    for bad in ("Източник: х", "система „Сиела“", "АПИС", "виж lex.bg"):
        assert DATABASE_RE.search(bad)


def test_the_export_stops_on_a_footer_in_a_provision(registry: Registry, tmp_path: Path) -> None:
    def run(text: str) -> None:
        base = ["ЗАКОН", "за примерните препратки", f"Чл. 1. {text}", "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА",
                "§ 1. Законът влиза в сила."]  # fmt: skip
        c = consolidate_sources(
            slug="zpp", short="ЗПП", title=TITLE, kind="zakon",
            base=(src("zpp", 12, "2019-02-08"), base), amendments=[],
        )  # fmt: skip
        judge_all([prepare_act(c, registry, "2026-12-15")], out=tmp_path, as_of="2026-12-15")

    run("Записът на заповед е ценна книга.")
    with pytest.raises(FurnitureError, match="zpp chl-1"):
        run(f"Срокът е {FOOTER} седем дни.")
