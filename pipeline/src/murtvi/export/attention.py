# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Problems of an export that need another look before it is published (docs/REVIEW-AI.md).

* :func:`withheld`: the ids ``data/review/withheld.jsonl`` hides from the site. Each is either gone
  from the new export, and its line can go, or still there for the reason given: the same problem
  (its fingerprint), and not one the readings carry to „Вероятно“.
* :func:`coming`: the cited provision is repealed or missing, and one of the same number, or the
  one above it, has a version that begins later. The citation may mean the new one (ЗЕВИ чл. 68,
  „чл. 59 – 67а“: чл. 67а of ДВ бр. 104/2026).
* :func:`skipped`: the cited point is missing where the citation puts it, and exactly one provision
  in force below the same article ends in it: the citation leaves out a level, and it is clear
  which is meant (ЗЧРБ чл. 33к, ал. 23).

The last two are questions for a reader, not verdicts."""

from __future__ import annotations

from collections.abc import Iterator, Mapping
from typing import Any

Units = Mapping[str, Mapping[str, dict[str, Any]]]
ALIVE = ("live", "pending")


def withheld(
    lines: list[dict[str, Any]],
    found: Mapping[str, tuple[str, str]],
) -> tuple[list[str], list[str]]:
    """(errors, ids gone). ``found``: each problem of the export → (fingerprint, tier)."""
    errors, gone = [], []
    for v in lines:
        if (got := found.get(v["id"])) is None:
            gone.append(v["id"])
            continue
        fp, tier = got
        if v.get("fingerprint") != fp:
            errors.append(f"{v['id']}: withheld as {v.get('fingerprint')}, in the export as {fp}")
        elif tier in ("probable", "proven"):
            errors.append(f"{v['id']}: withheld, and its readings carry it ({tier})")
    return errors, gone


def _on(u: dict[str, Any], day: str) -> bool:
    return any(
        v["status"] == "live" and v["span"]["from"] <= day < (v["span"].get("to") or "9999")
        for v in u["versions"]
    )


def _targets(findings: list[dict[str, Any]], units: Units) -> Iterator[tuple[Any, ...]]:
    for f in findings:
        us, slug = units.get(f["tgt"]["act"]), f["tgt"]["slug"]
        if us and not (slug in us and _on(us[slug], f["asOf"])):
            yield f, us, slug


def coming(findings: list[dict[str, Any]], units: Units) -> list[tuple[str, str, str]]:
    """(problem, the provision, the day its version to come begins)."""
    out = []
    for f, us, slug in _targets(findings, units):
        at = slug
        while at and at not in us:
            at = at.rpartition("/")[0]
        later = [v for v in us[at]["versions"] if v["span"]["from"] > f["asOf"]] if at else []
        days = [v["span"]["from"] for v in later if v["status"] in ALIVE]
        if days:
            out.append((f["id"], at, min(days)))
    return out


def skipped(findings: list[dict[str, Any]], units: Units) -> list[tuple[str, str, str]]:
    """(problem, the provision cited, the one it can only mean)."""
    out = []
    for f, us, slug in _targets(findings, units):
        above, _, last = slug.rpartition("/")
        if above not in us:
            continue
        fit = [k for k, u in us.items() if k != slug and k.startswith(above + "/")
               and k.rpartition("/")[2] == last and _on(u, f["asOf"])]  # fmt: skip
        if len(fit) == 1:
            out.append((f["id"], slug, fit[0]))
    return out
