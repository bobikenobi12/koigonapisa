# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Readings after the reader rounds of waves 12 and 13: the headings of ЗБН, the days of ЗАП
чл. 2, and that no word broken at the end of a line is left where a reading mends it."""

import re

import yaml

from murtvi import config
from murtvi.export import build
from murtvi.legal.paths import path_slug
from murtvi.parse.amending import _Ctx, classify_text


def _recipe(slug: str) -> dict:  # type: ignore[type-arg]
    path = config.data_dir() / "registry/consolidation.yaml"
    return yaml.safe_load(path.read_text("utf-8"))["acts"][slug]  # type: ignore[no-any-return]


def test_zbn_section_names_and_headings_apart() -> None:
    # ДВ бр. 92/2002: the раздел in bold, the heading of its first article in italics
    lines = build.load_pdf_lines(_recipe("zbn")["base"]["pdf"])
    at = [i for i, x in enumerate(lines) if re.fullmatch(r"Раздел [IV]+", x)]
    assert len(at) == 14
    assert all(re.match(r"Чл\. \d+\.", lines[i + 3]) for i in at)
    k = next(i for i, x in enumerate(lines) if x.startswith("Чл. 49."))
    assert lines[k - 2 : k] == ["Запазване на масата на несъстоятелността", "Запечатване"]


def test_zap_second_day_of_the_commencement() -> None:
    # ДВ бр. 82/1999, § 6: „… а разпоредбите на чл. 2, ал. 2, 3, 4 и 5 – от 1 януари 2000 г.“
    (clause,) = build._clause_readings()[-197859]
    days = [
        (o.in_force, [path_slug(t) for t in o.targets])
        for text in clause["reads"]
        for o in classify_text(text, _Ctx(), unit="par-6", in_supplementary=True)[0]
    ]
    assert days == [
        (None, []),
        ("2000-01-01", ["chl-2/al-2", "chl-2/al-3", "chl-2/al-4", "chl-2/al-5"]),
    ]


def test_seed_words_whole() -> None:
    spec = _recipe("kt")["seed"]
    text = (config.data_dir() / spec["text"]).read_text("utf-8")
    assert "заместник- председател" not in build._read_as("kt", text, spec["reads"])
