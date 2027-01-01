# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The day of a repeal older than an act's starting text, from the repealing law itself.

A starting text says „Отм. – ДВ, бр. 18 от 2003 г.“ of a provision (КТ чл. 288) and rarely the day.
For issues of the law index (from 2003 on) the repealing law is read as every amending law is: the
§ that repeals the provision, and the law's commencement clause applied to that § (a clause that
names single §§, a day a later law moved, the readings of ``moved-commencements.yaml``). A law
without a clause is in force three days after ДВ (ЗНА чл. 40, ал. 1). Nothing is written where the
law is not in the index, its § is not found, two of its §§ give different days, or a clause bears
on it that no rule reads.

The result is ``data/registry/repeal-days.yaml``, read by ``export.build.put_repeal_days``.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable
from typing import Any

from murtvi.amend.instructions import Located, act_genitive, ops_for_act, split_instructions
from murtvi.bulk.scan import name_key
from murtvi.export import build
from murtvi.legal.paths import parse_slug
from murtvi.parse.structure import parse_structure
from murtvi.refs.registry import RegistryAct
from murtvi.timeline import Source, _covers, build_groups

#: a material's source and lines, by its index record
Load = Callable[[dict[str, Any]], tuple[Source, list[str]]]


def seed_repeals(
    slug: str, kind: str, seed: dict[str, Any]
) -> dict[tuple[int, int], dict[str, str]]:
    """The provisions repealed in a starting text by an older issue: (year, number) -> unit ->
    the day the text's own note states, "" when it states none."""
    src, doc = build.load_seed({**seed, "slug": slug}, kind)
    act = next(a for a in parse_structure(doc.lines) if not a.amending)
    out: dict[tuple[int, int], dict[str, str]] = {}
    for unit, n in build.seed_state(act, doc, src).nodes.items():
        ch = n.change
        if n.status != "repealed" or ch is None or ch.dv is None:
            continue
        if ch.dv.date < str(seed["inForce"]):
            out.setdefault((ch.dv.year, ch.dv.number), {})[unit] = ch.struck
    return out


def law_days(
    src: Source,
    lines: list[str],
    ract: RegistryAct,
    later: Iterable[tuple[Source, list[str]]],
    units: Iterable[str],
) -> dict[str, tuple[str, str, str]]:
    """Unit -> (§, day, how it was found) for the ``units`` the law ``src`` repeals in ``ract``.
    ``later``: the laws after it that could move its days (``export.build.postponements``)."""
    gen = ract.genitive or act_genitive(ract.title)
    names = sorted({gen, *build.act_forms(ract)}, key=len, reverse=True)
    located, clauses = ops_for_act(
        split_instructions(lines),
        own=build.amends_by_title(src.title, names),
        target_title=ract.title,
        target_genitive=gen,
        aliases=names,
    )
    ops = build.moved_ops(src, [c.op for c in clauses], build.postponements(list(later), names))
    ops = build.move_commencement(src, ops)
    located = [
        x
        for loc in located
        for y in build._override(loc, src, None)
        for x in build._again_on(y, loc, src)
    ]
    located, ops = build.split_partial(build.rest_excludes(located), ops, src.promulgated)
    located = build.split_by_clauses(located, ops, src.promulgated)
    acts = parse_structure(lines)

    found: dict[str, set[tuple[str, str, str]]] = {}
    for g in build_groups(src, located, ops, 0):
        for loc in g.ops:
            if loc.op.kind != "repeal" or _unread(src, lines, acts, loc):
                continue
            for unit in units:
                if any(_covers(t, parse_slug(unit)) for t in loc.op.targets):
                    row = (loc.instruction.label, g.in_force, g.rule)
                    found.setdefault(unit, set()).add(row)
    return {u: min(rows) for u, rows in found.items() if len({day for _, day, _ in rows}) == 1}


def _unread(src: Source, lines: list[str], acts: list[Any], loc: Located) -> bool:
    return bool(build.unread_clauses(src, lines, acts, [loc]))


def act_days(
    ract: RegistryAct,
    repeals: dict[tuple[int, int], dict[str, str]],
    index: list[dict[str, Any]],
    load: Load,
) -> dict[str, dict[str, Any]]:
    """The entries of one act: „18/2003“ -> the law and the days of its §§ on the act."""
    gen = ract.genitive or act_genitive(ract.title)
    names = [gen, *build.act_forms(ract)]
    key = name_key(ract.title)
    laws = [r for r in index if r["kind"] != "ks"]

    def amends(r: dict[str, Any], keys: set[str]) -> bool:
        return any(m["key"] in keys for m in r["mentions"])

    out: dict[str, dict[str, Any]] = {}
    for (year, number), units in sorted(repeals.items()):
        rows: list[tuple[dict[str, Any], dict[str, tuple[str, str, str]]]] = []
        for r in laws:
            if (r["year"], r["number"]) != (year, number) or not (
                amends(r, {key}) or build.amends_by_title(r["title"], names)
            ):
                continue
            src, lines = load(r)
            heads = {m["key"] for m in r["mentions"] if m["role"] == "heading"} | {key}
            # the law that moves a day names the act, or the law the repealing one amends
            later = [load(x) for x in laws if x["date"] >= r["date"] and amends(x, heads)]
            if days := law_days(src, lines, ract, later, units):
                rows.append((r, days))
        if len(rows) != 1:
            continue  # no law found, or two of one issue that both repeal units of the act
        r, days = rows[0]
        by: dict[tuple[str, str, str, str], list[str]] = {}
        for unit, (sec, day, rule) in days.items():
            says = units[unit] if units[unit] not in ("", day) else ""
            by.setdefault((sec, day, rule, says), []).append(unit)
        out[f"{number}/{year}"] = {
            "idMat": r["id_mat"],
            "days": [
                {"by": sec, "day": day, "rule": rule, "units": us}
                | ({"noteSays": says} if says else {})
                for (sec, day, rule, says), us in by.items()
            ],
        }
    return out


HEADER = """\
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
#
# The day of repeals older than an act's starting text, read from the repealing law in Държавен
# вестник: act, repealing issue, the law (idMat), its § and what it repeals in the act. Made by
#   python -m murtvi.bulk repeal-days --index <laws.jsonl> --data <data>
# (murtvi.bulk.repeals); not edited by hand, but for `why`: where the starting text's own note
# states another day (`noteSays`), what ДВ prints. Without `why` the command stops.
"""


def keep_reasons(new: dict[str, Any], old: dict[str, Any]) -> list[str]:
    """Puts the ``why`` of ``old`` at the same issue of ``new``; the issues that need one and have
    none."""
    missing = []
    for slug, issues in new.items():
        for issue, law in issues.items():
            if not any("noteSays" in d for d in law["days"]):
                continue
            if why := ((old.get(slug) or {}).get(issue) or {}).get("why"):
                law["why"] = why
            else:
                missing.append(f"{slug} {issue}")
    return missing


def law_index(records: Iterable[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted((r for r in records if re.match(r"\d{4}-", r.get("date") or "")),
                  key=lambda r: (r["date"], r["id_mat"]))  # fmt: skip
