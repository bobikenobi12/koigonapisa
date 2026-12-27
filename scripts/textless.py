#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The articles, §§ and annexes in force that an export has no words for, per act.

    python3 scripts/textless.py data/export

An article counts when it is in force on the export's day and neither it nor any unit under it
has a text or a heading. One whose алинеи are all repealed or voided is listed apart: its words
are gone by law, not missing."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any


def live(act: dict[str, Any], day: str) -> dict[str, dict[str, Any]]:
    return {
        u["slug"]: v
        for u in act["units"]
        for v in u["versions"]
        if v["span"]["from"] <= day and (not v["span"].get("to") or v["span"]["to"] > day)
    }


def textless(act: dict[str, Any], day: str) -> tuple[list[str], list[str]]:
    """The slugs without words, and those whose parts are all repealed or voided."""
    at = live(act, day)
    words: set[str] = set()
    gone: set[str] = set()
    for slug, v in at.items():
        here = slug.split("/")
        ups = {"/".join(here[:k]) for k in range(1, len(here) + 1)}
        if v["status"] == "live" and (v.get("text") or v.get("heading")):
            words |= ups
        elif v["status"] in ("repealed", "voided"):
            gone |= ups
    out: tuple[list[str], list[str]] = ([], [])
    for slug, v in at.items():
        last = slug.rsplit("/", 1)[-1]
        if v["status"] == "live" and last.startswith(("chl-", "par-", "pril")) and slug not in words:
            out[slug in gone].append(slug)
    return out


def main() -> None:
    root = Path(sys.argv[1])
    day = json.loads((root / "index.json").read_text("utf-8"))["asOf"]
    total = 0
    for p in sorted((root / "acts").glob("*.json")):
        act = json.loads(p.read_text("utf-8"))
        if "units" not in act:
            continue
        none, gone = textless(act, day)
        total += len(none)
        if none:
            print(f"{p.stem}: {len(none)} without words: {' '.join(none[:60])}")
        if gone:
            print(f"{p.stem}: every part repealed: {' '.join(gone)}")
    print(f"{total} articles, §§ and annexes in force without words on {day}")


if __name__ == "__main__":
    main()
