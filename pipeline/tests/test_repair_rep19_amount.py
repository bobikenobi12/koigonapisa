# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""ЗАНН чл. 32, ал. 3: a fine printed in old leva by a law adopted before 5 July 1999."""

from __future__ import annotations

import yaml

from murtvi import config
from murtvi.parse.dvpdf import denominate_leva


def test_the_civil_servants_law_of_1999_fines_in_old_leva() -> None:
    """ДВ бр. 67/1999, ЗДСл § 16: adopted on 16.06.1999 and, after a veto, on 21.07.1999. The
    denomination law (§ 4, ал. 1, as бр. 65/1999 changed it) divides the amounts of every law
    adopted before 5.07.1999, also of one that takes effect after it."""
    root = config.repo_root() / "data"
    recipes = yaml.safe_load((root / "registry" / "consolidation.yaml").read_text("utf-8"))
    pdfs = [
        s["pdf"]
        for s in recipes["acts"]["zann"]["amendments"]
        if (s.get("pdf") or {}).get("text") == "dvpdf/zdsl-1999-67.txt"
    ]
    assert len(pdfs) == 1 and pdfs[0]["denominate"] is True
    text = (root / pdfs[0]["text"]).read_text("utf-8")
    fine = next(x for x in text.splitlines() if x.startswith("„(3) Когато държавен служител"))
    assert fine.endswith("се наказва с глоба от 40 000 до 300 000 лв.“")
    assert denominate_leva(fine).endswith("се наказва с глоба от 40 до 300 лв.“")
