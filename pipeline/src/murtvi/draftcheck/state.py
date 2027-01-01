# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""An act's state on a day, read back from the export.

The export holds, for every unit, its versions by day: path, words, status, lineage, parent.
The engine's state (:class:`murtvi.amend.engine.ActState`) holds more than that, and what the
export does not carry is listed in :class:`StateNotes`, so a caller can say what the state
lacks instead of passing it for the rebuilt one:

* a unit's heading is the export's last one, not the day's;
* a repealed unit has no words (the export drops them);
* ``since`` (the day a unit got its number) is read from the versions' causes, which is the
  day of the version, not always the day of the law;
* ``enactment``, ``first_only``, the words a law's own „навсякъде“ replaced and the sentences
  it put in are the engine's memory of earlier steps and start empty;
* a second unit under one number (``parallel``) is counted and left out.
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field
from typing import Any, cast, get_args

from murtvi.amend.engine import ActState, Change, ChangeType, Node
from murtvi.model import Segment

_CHANGE_TYPES: frozenset[str] = frozenset(get_args(ChangeType))


@dataclass
class StateNotes:
    """What a state read from the export is made of, and what it lacks."""

    day: str
    units: int = 0
    repealed: int = 0
    #: units promulgated but not in force on the day: slug → the day they come into force
    pending: dict[str, str] = field(default_factory=dict)
    #: units with a second unit under the same number on the day
    parallel: list[str] = field(default_factory=list)
    #: live units whose words the export does not have
    wordless: int = 0
    #: units whose text of the day a law promulgated later has since replaced with effect
    #: from before the day (``as_known``): the state has the text as it was known on the day
    set_back: list[str] = field(default_factory=list)


def day_before(day: str) -> str:
    return (dt.date.fromisoformat(day) - dt.timedelta(days=1)).isoformat()


def version_on(versions: list[dict[str, Any]], day: str) -> dict[str, Any] | None:
    """The version whose span holds ``day`` (spans are half-open)."""
    for v in versions:
        span = v["span"]
        if span["from"] <= day and (not span.get("to") or day < span["to"]):
            return v
    return None


def version_known_on(versions: list[dict[str, Any]], day: str) -> dict[str, Any] | None:
    """The version in force on ``day`` as it was known that day: the latest one that had
    begun and whose law was already promulgated. A law promulgated later with effect from an
    earlier day (a retroactive §) is in the export from its day of effect; nobody reading the
    act on ``day`` had it."""
    known = [
        v
        for v in versions
        if v["span"]["from"] <= day and str(v.get("published") or v["span"]["from"]) <= day
    ]
    if not known:
        return None
    v = max(known, key=lambda x: x["span"]["from"])
    plain = version_on(versions, day)
    if plain is v or plain is None or plain in known:
        # nothing promulgated later reaches back to the day: the plain reading stands (and a
        # unit with no version on the day is not in force)
        return plain
    return v


def _source_of(cause: dict[str, Any]) -> str:
    dv = cause.get("dv")
    return f"dv-{dv['year']}-{dv['number']}" if dv else "export"


def _since(versions: list[dict[str, Any]], cur: dict[str, Any], day: str) -> str:
    """The first day the unit stood under its number by an amending law: the start of the
    earliest version of its lineage, in force by ``day``, that a law inserted or renumbered."""
    days = [
        v["span"]["from"]
        for v in versions
        if v["span"]["from"] <= day
        and v["status"] != "pending"
        and v.get("lineage") == cur.get("lineage")
        and v["cause"]["type"] in ("inserted", "renumbered")
    ]
    return min(days) if days else ""


def state_from_export(
    act: dict[str, Any],
    day: str,
    *,
    seeded: bool = False,
    whole_annexes: bool = True,
    as_known: bool = False,
) -> tuple[ActState, StateNotes]:
    """The act as it stood on ``day``, from its export document (``acts/<slug>.json``).
    ``as_known``: as a reader had it that day, without what later laws changed backwards
    (:func:`version_known_on`)."""
    st = ActState(seeded=seeded, whole_annexes=whole_annexes)
    notes = StateNotes(day=day)
    top = 0
    for u in act["units"]:
        v = version_on(u["versions"], day)
        if as_known and (k := version_known_on(u["versions"], day)) is not v:
            notes.set_back.append(u["slug"])
            v = k
        if v is None:
            continue
        if v["status"] == "pending":
            notes.pending[u["slug"]] = str(v["span"].get("to") or "")
            continue
        if version_on(u.get("parallel") or [], day) is not None:
            notes.parallel.append(u["slug"])
        cause = v["cause"]
        typ = cast(ChangeType, cause["type"] if cause["type"] in _CHANGE_TYPES else "repealed")
        lineage = int(v.get("lineage") or 0)
        top = max(top, lineage)
        text = str(v.get("text") or "")
        node = Node(
            path=tuple(Segment.model_validate(s) for s in u["path"]),
            text=text,
            heading=u.get("heading"),
            lineage=lineage,
            status=v["status"],
            consolidation=v.get("consolidation") or "verbatim",
            change=Change(typ, _source_of(cause), day=v["span"]["from"]),
            parent=u.get("parent"),
            since=_since(u["versions"], v, day),
        )
        st.nodes[u["slug"]] = node
        notes.units += 1
        if v["status"] != "live":
            notes.repealed += 1
        elif not text and not u.get("heading") and node.path and node.path[-1].t == "para":
            notes.wordless += 1
    st.next_lineage = top + 1
    st.today = day
    return st, notes
