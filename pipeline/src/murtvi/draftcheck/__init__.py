# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Check of a draft amending law before it is introduced (docs/DRAFT-CHECK.md).

:func:`check_draft` is the whole check: the draft's text in, one JSON document out
(:mod:`murtvi.draftcheck.report`). It reads the act from the export and asks nobody: no
network, no model.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from murtvi.amend.engine import ActState
from murtvi.amend.instructions import act_genitive, split_instructions
from murtvi.blast import draft_lines
from murtvi.draftcheck.check import carry_out, read_ops
from murtvi.draftcheck.report import refusal, report
from murtvi.draftcheck.state import state_from_export, version_on
from murtvi.legal.paths import format_path, path_slug
from murtvi.refs.extract import UNRESOLVED, extract_refs
from murtvi.refs.registry import Registry


def _bg(day: str) -> str:
    return f"{day[8:10]}.{day[5:7]}.{day[:4]} г."


def citations(
    after: ActState,
    touched: list[str],
    *,
    slug: str,
    day: str,
    export: Path,
    registry: Registry,
) -> list[dict[str, Any]]:
    """Citations in the units the draft wrote or changed that name a unit which is not in
    force: of this act, as the draft leaves it; of another act of the export, on ``day``.
    A citation of a whole act, of an act outside the export, or one the extractor could not
    resolve is left out: nothing is said about it."""
    others: dict[str, dict[str, Any] | None] = {}

    def other(act: str) -> dict[str, Any] | None:
        if act not in others:
            p = export / "acts" / f"{act}.json"
            doc = json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None
            others[act] = {u["slug"]: u for u in doc["units"]} if doc else None
        return others[act]

    out: list[dict[str, Any]] = []
    for s in touched:
        node = after.nodes.get(s)
        if node is None or node.status != "live" or not node.text:
            continue
        for m in extract_refs(node.text, act=slug, src=node.path, registry=registry):
            if m.act == UNRESOLVED or not m.path:
                continue
            target = path_slug(m.path)
            if m.act == slug:
                hit = after.get(m.path)
                state = "missing" if hit is None else str(hit.status)
            else:
                units = other(m.act)
                if units is None:
                    continue
                v = version_on(units[target]["versions"], day) if target in units else None
                state = "missing" if v is None else str(v["status"])
            if state != "live":
                out.append(
                    {
                        "in": {"slug": s, "label": format_path(node.path)},
                        "quote": m.quote,
                        "target": {"act": m.act, "slug": target, "label": format_path(m.path)},
                        "state": state,
                    }
                )
    return out


def check_draft(
    text: str,
    *,
    slug: str,
    export: Path,
    registry: Registry,
    day: str | None = None,
    own: bool | None = None,
) -> dict[str, Any]:
    """The draft ``text`` against the act ``slug`` as it stands on ``day`` (default: the
    export's day). ``own``: the draft is a law amending this act (its §§ without an act's name
    are about it); by default read off the draft's title."""
    # build is heavy to import and only its name matching is needed
    from murtvi.export.build import act_forms, amends_by_title  # noqa: PLC0415

    act_p = export / "acts" / f"{slug}.json"
    cons_p = export / "consolidation" / f"{slug}.json"
    if slug not in registry or not act_p.is_file() or not cons_p.is_file():
        return refusal("act-not-covered", "Не проверяваме този акт.", act=slug)
    cons = json.loads(cons_p.read_text(encoding="utf-8"))
    data_day = str(cons["asOf"])
    day = day or data_day
    if cons.get("unknownBase"):
        return refusal(
            "act-partial",
            "Първоначалният текст на този акт не е наличен и проекти към него не се проверяват.",
            act=slug,
        )
    if day > data_day:
        return refusal(
            "after-data",
            f"Данните ни са към {_bg(data_day)}; за по-късен ден не проверяваме.",
            act=slug,
            asOf=day,
            dataDay=data_day,
        )
    first = str(cons.get("baseInForce") or "")
    if first and day < first:
        return refusal(
            "before-text",
            f"Текстът ни за този акт започва от {_bg(first)}.",
            act=slug,
            asOf=day,
        )
    ract = registry.get(slug)
    gen = ract.genitive or act_genitive(ract.title)
    names = sorted({gen, act_genitive(ract.title), *act_forms(ract)}, key=len, reverse=True)
    lines = draft_lines(text)
    if own is None:
        # the title: what stands before the first §
        k = next((i for i, x in enumerate(lines) if x.startswith("§")), len(lines))
        own = amends_by_title(" ".join(lines[:k])[:600], names)
    located = read_ops(lines, own=own, title=ract.title, genitive=gen, aliases=names)
    act = json.loads(act_p.read_text(encoding="utf-8"))
    state, notes = state_from_export(
        act,
        day,
        seeded=bool(cons.get("seed")),
        whole_annexes=cons.get("annexes") != "not-modelled",
        # a past day: the act as it was known then, without what later laws changed backwards
        as_known=day < data_day,
    )
    sections = sum(1 for t in split_instructions(lines) if t.label.startswith("§"))
    # on the export's own day a unit's heading is the day's; on an earlier day it is not known
    results, after, touched = carry_out(
        state, located, day, pending=notes.pending, headings_exact=day == data_day
    )
    return report(
        results,
        act=slug,
        title=ract.title,
        day=day,
        data_day=data_day,
        notes=notes,
        sections=sections,
        citations=citations(after, touched, slug=slug, day=day, export=export, registry=registry),
    )


__all__ = ["check_draft"]
