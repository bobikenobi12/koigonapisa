# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Repairs of the acts of one reading round (rep2)."""

from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from murtvi import config
from murtvi.export import build
from murtvi.export.build import consolidate_sources
from murtvi.parse.seed import sha256_text
from tests.test_sample_round5 import _src


def test_a_source_reads_its_cut_for_one_act(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    # ДВ бр. 45/1998, § 4 (ЗОСОИ): a change of the § that amended чл. 2 ЗВСОНИ
    text = (
        "ЗАКОН\n§ 4. В § 1, т. 1 от преходните и заключителните разпоредби: „1962“ става „1989“.\n"
    )
    (tmp_path / "dvpdf").mkdir()
    (tmp_path / "dvpdf/repairs.json").write_text(
        '{"words": {"щт": "от"}, "phrases": []}', encoding="utf-8"
    )
    (tmp_path / "dvpdf/x.txt").write_text(text, encoding="utf-8")
    monkeypatch.setattr(config, "data_dir", lambda: tmp_path)
    spec: dict[str, Any] = {"text": "dvpdf/x.txt", "textSha256": sha256_text(text)}
    assert "В § 1, т. 1" in "\n".join(build.load_pdf_lines(spec))
    spec["reads"] = [{"was": "В § 1, т. 1 от", "read": "В чл. 2 и в", "reason": "…"}]
    assert "§ 4. В чл. 2 и в преходните" in "\n".join(build.load_pdf_lines(spec))
    spec["reads"] = [{"was": "няма го", "read": "", "reason": "…"}]
    with pytest.raises(ValueError, match="stands 0 times"):
        build.load_pdf_lines(spec)


def test_one_ruling_voids_two_amending_laws_the_later_first() -> None:
    # КС Решение № 9/1995 (ДВ бр. 66/1995) on бр. 20 and 40/1995, ЗВСОНИ, чл. 6: the wording of
    # the law as promulgated stands again
    title = "Закон за примерните препратки"
    zid = f"Закон за изменение и допълнение на Закона{title[5:]}"
    head = ["ЗАКОН", zid[6:]]
    end = "Законът е приет от 37-о Народно събрание."
    void = "Обявява за противоконституционен Закона за изменение и допълнение на Закона за"
    ruling = [
        "Р Е Ш Е Н И Е № 9",
        "Конституционният съд РЕШИ:",
        f"{void} примерните препратки (ДВ, бр. 20 от 1995 г.). "
        f"{void} примерните препратки (ДВ, бр. 40 от 1995 г.).",
        "Председател: Асен Манов",
    ]
    c = consolidate_sources(
        slug="zpp",
        short="ЗПП",
        title=title,
        kind="zakon",
        base=(
            _src("zpp", 15, "1992-02-21", title),
            ["ЗАКОН", "за примерните препратки", "Чл. 6. (1) Срокът е 3 години."],
        ),
        amendments=[
            (
                _src("zid20", 20, "1995-02-24", zid),
                [*head, "§ 1. В чл. 6, ал. 1 числото „3“ се заменя с „6“.", end],
            ),
            (
                _src("zid40", 40, "1995-05-02", zid),
                [*head, "§ 1. В чл. 6, ал. 1 думата „години“ се заменя с „лета“.", end],
            ),
            (replace(_src("ks66", 66, "1995-07-25", "Решение № 9 от 1995 г."), ks=True), ruling),
        ],
    )
    assert c.failed == []
    last = c.history.versions["chl-6/al-1"][-1]
    assert last.status == "live" and last.node.text == "Срокът е 3 години."
