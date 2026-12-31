# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Old leva in the laws adopted before 5 July 1999 and printed after it (wave 13, rep19)."""

from __future__ import annotations

from typing import Any

import yaml

from murtvi import config
from murtvi.bulk.pre2003 import in_old_leva
from murtvi.export.build import load_pdf_lines

ADOPTED = "Законът е приет от ХХХVIII Народно събрание на {} 1999 г."


def test_a_law_first_adopted_before_the_denomination_is_in_old_leva() -> None:
    """ДВ бр. 67/1999: ЗГР (23 юни, again on 21 юли) and ЗВ (13 юли)."""
    again = ADOPTED.format("23 юни") + ", повторно приет на 21 юли 1999 г."
    assert in_old_leva("1999-07-27", again)
    assert not in_old_leva("1999-07-27", ADOPTED.format("13 юли"))
    assert not in_old_leva("1999-07-27", "Чл. 1. Глоба от 50 до 300 лв.")
    assert not in_old_leva("1999-07-27", again + ADOPTED.format("13 юли"))
    assert in_old_leva("1999-06-01", "Чл. 1.") and not in_old_leva("2000-02-01", again)


def _base(act: str) -> dict[str, Any]:
    path = config.repo_root() / "data" / "registry" / "consolidation.yaml"
    spec: dict[str, Any] = yaml.safe_load(path.read_text("utf-8"))["acts"][act]["base"]["pdf"]
    return spec


def test_the_small_amounts_a_law_of_1999_quotes_are_in_old_leva_too() -> None:
    """ЗЛЗ § 9, т. 35 (ДВ бр. 62/1999) and ЗДСл § 15, т. 2 (бр. 67/1999): both ends of a range."""
    zlz = "\n".join(load_pdf_lines(_base("zlz")))
    assert "думите „200 до 1000 лв.“" not in zlz and "„200 до 1 лв.“" not in zlz
    assert "думите „0,2 до 1 лв.“ се заменят с „2 до 10 лв.“" in zlz
    assert "думите „0,5 до 15 лв.“ се заменят с „5 до 150 лв.“" in zlz
    zdsl = "\n".join(load_pdf_lines(_base("zdsl")))
    assert "думите „от 0,02 до 0,1 лв.“ се заменят с „от 20 до 40 лв.“" in zdsl
    assert "се наказва с глоба от 40 до 300 лв." in zdsl
