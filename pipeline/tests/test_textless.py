# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""scripts/textless.py: an article in force without words, and one whose parts are repealed."""

import importlib.util
from pathlib import Path
from typing import Any

SPEC = importlib.util.spec_from_file_location(
    "textless", Path(__file__).resolve().parents[2] / "scripts" / "textless.py"
)
assert SPEC is not None and SPEC.loader is not None
mod = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(mod)


def unit(slug: str, status: str = "live", text: str | None = None) -> dict[str, Any]:
    return {"slug": slug, "versions": [{"span": {"from": "2000-01-01"}, "status": status,
                                        "text": text}]}  # fmt: skip


def test_missing_words_are_told_from_repealed_parts() -> None:
    act = {"units": [
        unit("chl-1"), unit("chl-1/al-1", text="Думи."),
        unit("chl-2"),
        unit("chl-361"), unit("chl-361/al-1", "repealed"), unit("chl-361/al-2", "repealed"),
        unit("glava-1"),
    ]}  # fmt: skip
    assert mod.textless(act, "2026-12-19") == (["chl-2"], ["chl-361"])
