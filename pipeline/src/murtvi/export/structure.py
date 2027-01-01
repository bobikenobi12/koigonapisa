# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Does every unit in force stand where ДВ puts it: under its own heading, in its own order.

The site shows an act's units in the order of ``units`` and each under its ``parent``. A раздел
put before an article its law has yet to create, or a глава put in force in parts, left articles
under the heading before, and the text of a law reads the same with them there: nothing else
says so. What is looked at is the act as it stands at the end, with the units still to come:

``parent``   the parent is no unit of the act, or stands after what is under it;
``prefix``   an алинея, т. or буква under another unit than the one its number is of;
``dead``     a unit in force under a heading that is repealed;
``split``    articles of a heading stand in two places, with another's between them;
``direct``   an article right under a глава, after the articles of its раздели;
``none``     an article under no heading, after a heading;
``order``    numbers that go back among the units of one parent;
``empty``    a heading in force that no article, in force or repealed, stands under (the headings
             of an annex kept as one text have none).

ДВ itself makes some of them: an article that stays last in раздел I when раздел Iа comes with
articles of its own before it (ДВ бр. 87/2026, § 12, ЗЗП). Those are recorded in the act's
``data/curation/<act>.yaml`` under ``structure``, by the unit, with the kind and the ДВ issue.

    python -m murtvi.export.structure <export>/acts [act …]    what an export holds of them
"""

from __future__ import annotations

import sys
from collections import defaultdict
from pathlib import Path
from typing import TYPE_CHECKING, Any, NamedTuple

import yaml

from murtvi import config
from murtvi.amend.engine import order_key
from murtvi.legal.paths import RANK, path_slug
from murtvi.model import Act

if TYPE_CHECKING:
    from collections.abc import Sequence

    from murtvi.model import Unit

KINDS = ("parent", "prefix", "dead", "split", "direct", "none", "order", "empty")


class Misplaced(NamedTuple):
    kind: str
    slug: str
    why: str


def _heading(u: Unit) -> bool:
    return RANK[u.path[-1].t] < 0 and u.path[-1].t != "annex"


def _in_force(u: Unit) -> bool:
    v = u.versions[-1] if u.versions else None
    return v is not None and v.span.to is None and v.status in ("live", "pending")


def misplaced(units: Sequence[Unit]) -> list[Misplaced]:
    """The units of an act that do not stand where their numbers and headings put them."""
    at = {u.slug: k for k, u in enumerate(units)}
    by = {u.slug: u for u in units}
    live = [u for u in units if _in_force(u)]
    out: list[Misplaced] = []

    def above(u: Unit) -> list[str]:
        """The headings over a unit, nearest first."""
        got: list[str] = []
        p = u.parent
        while p is not None and p in by and p not in got:
            got.append(p)
            p = by[p].parent
        return got

    content: set[str] = set()
    for u in units:
        if not _heading(u):
            content.update(above(u))
    for u in live:
        if u.parent is not None:
            p = by.get(u.parent)
            if p is None or at[p.slug] > at[u.slug]:
                out.append(Misplaced("parent", u.slug, u.parent))
                continue
            if not _in_force(p):
                out.append(Misplaced("dead", u.slug, u.parent))
        own = path_slug(u.path[:-1]) if len(u.path) > 1 else None
        if own in by and u.parent != own:
            # the members of an annex under its headings and the rows that head a table's parts,
            # and the глави of a part in its дялове, stand under those
            over = above(u)
            between = over[: over.index(own)] if own in over else None
            if between is None or not (
                u.path[0].t == "annex" or all(_heading(by[x]) for x in between)
            ):
                out.append(Misplaced("prefix", u.slug, str(u.parent)))
        if _heading(u) and u.slug not in content and u.path[0].t != "annex":
            out.append(Misplaced("empty", u.slug, u.heading or ""))

    arts = [u for u in live if len(u.path) == 1 and u.path[0].t == "art"]
    closed: set[str] = set()  # headings whose articles have ended
    begun: set[str] = set()  # headings with a раздел (глава) of theirs already read
    last: list[str] | None = None
    headless = False  # in a run of articles under no heading: said once, at its first
    for u in arts:
        over = above(u)
        if last is not None and over != last:
            closed |= set(last) - set(over)
            if not over and not headless:
                out.append(Misplaced("none", u.slug, f"after {last[0]}"))
            elif over and (again := [h for h in over if h in closed]):
                out.append(Misplaced("split", u.slug, again[-1]))
                closed -= set(again)
            elif over and over[0] in begun:
                out.append(Misplaced("direct", u.slug, over[0]))
        begun |= set(over[1:])
        headless = not over
        last = over or last

    rows: dict[tuple[Any, ...], Unit] = {}
    for u in live:
        row = (u.parent, path_slug(u.path[:-1]) if len(u.path) > 1 else "", u.path[-1].t)
        before = rows.get(row)
        if before is not None and order_key(tuple(u.path)) < order_key(tuple(before.path)):
            out.append(Misplaced("order", u.slug, f"after {before.slug}"))
        rows[row] = u
    return out


def recorded(act: str) -> dict[str, dict[str, str]]:
    """The places a reader found to be ДВ's own: unit → kind and why."""
    d = config.repo_root() / "data" / "curation"
    if not d.is_dir():  # a checkout without the records would call every recorded place wrong
        raise FileNotFoundError(f"{d}: the recorded places are not in this checkout")
    p = d / f"{act}.yaml"
    if not p.exists():
        return {}
    return (yaml.safe_load(p.read_text("utf-8")) or {}).get("structure") or {}


def open_places(slug: str, units: Sequence[Unit]) -> tuple[list[Misplaced], list[str]]:
    """What no record answers, and the records that answer nothing any more."""
    said = recorded(slug)
    found = misplaced(units)
    known = {(x.slug, x.kind) for x in found}
    left = [x for x in found if said.get(x.slug, {}).get("kind") != x.kind]
    return left, sorted(s for s, r in said.items() if (s, r.get("kind")) not in known)


def check(act: Act) -> None:
    """The export stops at a unit that stands under the wrong heading or out of its order."""
    slug = act.summary.slug
    left, stale = open_places(slug, act.units)
    for s in stale:
        print(f"export: {slug}: structure: {s} is recorded and stands right; drop the record")
    if left:
        counts: dict[str, list[str]] = defaultdict(list)
        for x in left:
            counts[x.kind].append(f"{x.slug} ({x.why})")
        raise ValueError(
            f"{slug}: units out of place (data/curation/{slug}.yaml, structure): "
            + "; ".join(f"{k}: {len(v)}: {', '.join(v[:5])}" for k, v in counts.items())
        )


def main(argv: list[str]) -> int:
    only = set(argv[1:])
    bad = 0
    for p in sorted(Path(argv[0]).glob("*.json")):
        if only and p.stem not in only:
            continue
        act = Act.model_validate_json(p.read_text("utf-8"))
        left, stale = open_places(p.stem, act.units)
        for x in left:
            print(f"{p.stem}: {x.kind}: {x.slug} ({x.why})")
        for s in stale:
            print(f"{p.stem}: recorded and stands right: {s}")
        bad += bool(left or stale)
    print(f"{bad} acts with units out of place")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
