# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What the corpus has of every law in force, act by act (data/bulk/coverage.jsonl): the
census (:mod:`murtvi.bulk.census`) against a batch and its export. „N от M закона в сила“ is
counted from it, and a law that is missing carries its reason and what it needs."""

from __future__ import annotations

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from murtvi.bulk.census import InForce
from murtvi.bulk.scan import name_key

#: What each text of the corpus rests on.
HTML = "dv-html"
PDF = "dv-pdf"
SEED = "official-text"
AMENDMENTS = "amendments-only"


@dataclass
class Row:
    id: str
    title: str
    short: str
    kind: str
    #: "curated", "automatic", "partial" (published without the text it was promulgated with,
    #: judged by nothing) or "missing"
    status: str
    slug: str | None = None
    #: what its text rests on: ДВ HTML, a ДВ issue PDF, its authority's consolidated text, or
    #: its amendments alone
    text: str | None = None
    #: the starting text's address and publisher, when it has one
    source: str | None = None
    #: why it is missing or partial
    reason: str | None = None


def rows(
    in_force: Iterable[InForce],
    batch: dict[str, Any],
    registry: Iterable[dict[str, Any]],
    seeds: dict[str, dict[str, Any]],
    index: dict[str, Any] | None = None,
) -> list[Row]:
    """A row per law of the census. ``batch``: ``bulk batch``'s output; ``registry``: the
    curated acts (data/registry/acts.yaml); ``index``: the export's index.json, which holds
    back acts the batch built (failed steps, a build error)."""
    added = {x["id"]: x for x in batch["added"]}
    passed = {x["id"]: x["reason"] for x in batch["notBuilt"]}
    curated = {
        name_key(t): a["slug"] for a in registry for t in [a["title"], *(a.get("forms") or [])]
    }
    published = {a["slug"] for a in index["acts"]} if index else None
    held = {h.get("slug"): h for h in (index or {}).get("heldBack") or [] if h.get("slug")}
    out: list[Row] = []
    for a in in_force:
        row = Row(a.id, a.title, a.short, a.kind, "missing")
        own = next((curated[k] for t in [a.title, *a.names] if (k := name_key(t)) in curated), None)
        if own is not None:
            row.status, row.slug = "curated", own
        elif (x := added.get(a.id)) is not None:
            row.slug, row.short = x["slug"], x["short"]
            seed = seeds.get(a.id) if not a.base.get("idMat") else None
            if x.get("partial"):
                row.status, row.text = "partial", AMENDMENTS
                row.reason = (
                    f"promulgated in ДВ бр. {a.base['number']}/{a.base['year']}, before the "
                    "oldest issue dv.parliament.bg offers (1989); no public authority "
                    "responsible for it publishes its text"
                )
            else:
                row.status = "automatic"
                row.text = SEED if seed else HTML if a.base.get("idMat") else PDF
                if seed:
                    row.source = f"{seed['publisher']}, {seed['url']}"
        else:
            row.reason = passed.get(a.id, "not built")
        if published is not None and row.slug and row.slug not in published:
            h = held.get(row.slug) or {}
            row.reason = h.get("detail") or h.get("reason") or "not in the export"
            row.status = "missing"
        out.append(row)
    return out


def summary(rs: list[Row]) -> str:
    n = Counter(r.status for r in rs)
    have = len(rs) - n["missing"]
    parts = ", ".join(f"{k} {n[k]}" for k in ("curated", "automatic", "partial", "missing"))
    return f"{have} of {len(rs)} laws in force ({parts})"


__all__ = ["Row", "rows", "summary"]
