# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Carry out a draft's instructions on an act's state and say, one by one, what happened.

The instructions are read by the parser that reads promulgated laws and carried out by the
engine that rebuilds the acts, with the AI step applier off: every answer is mechanical. The
§§ run through :func:`murtvi.timeline.run` as one law in force on one day, so a cascade of
renumberings spread over several §§ is ordered as it is for a promulgated law.

Four states, and no fifth:

``applied``         the engine carried it out as written;
``applied-note``    carried out, but only after reading it otherwise than written (another
                    spelling, without a mark, …): the note says how;
``not-applied``     a precondition failed: the reason, and the words that stand at the place;
``not-read``        the parser does not know the instruction: it was not checked.
"""

from __future__ import annotations

import copy
import re
from dataclasses import asdict, dataclass, field
from typing import Any

from murtvi.amend.engine import ActState
from murtvi.amend.instructions import Located, ops_for_act, split_instructions
from murtvi.legal.paths import format_path, path_slug
from murtvi.model import DvIssue
from murtvi.parse.amending import AmendOp
from murtvi.timeline import Group, Source, build_groups, run

#: kinds the engine carries out (``engine._HANDLERS``)
APPLICABLE = frozenset(
    {
        "replace-words",
        "delete-words",
        "insert-words",
        "append-words",
        "prepend-words",
        "replace",
        "insert",
        "renumber",
        "repeal",
    }
)


@dataclass
class Result:
    """One instruction of the draft and what became of it."""

    section: str  # "§ 3"
    unit: str  # "§ 3, т. 1, б. „а“"
    kind: str
    targets: list[str]  # "чл. 5, ал. 2"
    target_slugs: list[str]
    state: str  # applied | applied-note | not-applied | not-read
    reason: str | None = None
    #: the reason without the words and numbers of the case (:func:`reason_class`)
    reason_class: str | None = None
    notes: list[str] = field(default_factory=list)
    #: the words the instruction looks for, and puts in
    old: str | None = None
    new: str | None = None
    #: the words that stand at the first target in the state the draft was read against
    found: str | None = None
    raw: str = ""

    def to_json(self) -> dict[str, Any]:
        return {k: v for k, v in asdict(self).items() if v not in (None, [], "")}


_QUOTED_RE = re.compile(r"„[^“]*“|'[^']*'|\"[^\"]*\"")
#: a unit's slug in a reason: "chl-142u/al-2/t-4", "pzr/par-3"
_SLUG_RE = re.compile(r"\b(?:[a-z]+/)?[a-z]+-\d[0-9a-z-]*(?:/[a-z]+(?:-[0-9a-z-]+)?)*")
_NUM_RE = re.compile(r"\d+")


def reason_class(reason: str) -> str:
    """The engine's reason with the case's own words, units and numbers taken out, so that
    equal kinds of failure count together: „text not found: „…“ in X“."""
    r = reason.split(" | ", maxsplit=1)[0]
    r = _QUOTED_RE.sub("„…“", r)
    r = _SLUG_RE.sub("X", r)
    r = _NUM_RE.sub("N", r)
    r = re.sub(r"(?:X(?:, | and | or )?)+", "X", r)
    r = re.sub(r"„…“(?:, „…“)+", "„…“", r)
    head, sep, _ = r.partition(": „…“")
    return " ".join((head + sep).split())[:120]


def draft_source(day: str, *, sid: str = "draft", title: str = "") -> Source:
    d = DvIssue(year=int(day[:4]), number=0, date=day)
    return Source(id=sid, title=title, short=sid, dv=d, url="", sha256="", id_mat=0)


def read_ops(
    lines: list[str],
    *,
    own: bool,
    title: str,
    genitive: str | None,
    aliases: list[str],
) -> list[Located]:
    """The instructions of a draft (or a law) that change the act."""
    located, _ = ops_for_act(
        split_instructions(lines),
        own=own,
        target_title=title,
        target_genitive=genitive,
        aliases=aliases,
    )
    return located


def _found(state: ActState, op: AmendOp) -> str | None:
    for t in op.targets:
        n = state.get(t)
        if n is not None:
            words = n.text if n.status == "live" else f"[{n.status}]"
            head = f"{n.heading} | " if n.heading and op.heading else ""
            return (head + words)[:600]
    return None


def check_ops(state: ActState, located: list[Located], day: str) -> list[Result]:
    """``located`` carried out on a copy of ``state`` as one law in force on ``day``; one
    :class:`Result` per instruction, in the draft's order. ``state`` is left as it was."""
    work = copy.deepcopy(state)
    work.ai = None
    work.today = day
    src = draft_source(day)
    doable = [x for x in located if x.op.kind in APPLICABLE]
    groups: list[Group] = build_groups(src, doable, [], order0=0)
    for g in groups:
        g.in_force, g.rule = day, "draft: read as in force on one day"
    base = Source(id="state", title="", short="", dv=src.dv, url="", sha256="", id_mat=0, seed=True)
    hist = run(work, base, day, groups)
    done: dict[int, list[Any]] = {}
    for _, step in hist.steps:
        done.setdefault(id(step.part_of or step.op), []).append(step)
    out: list[Result] = []
    for loc in located:
        op = loc.op
        res = Result(
            section=loc.top.label,
            unit=op.unit,
            kind=op.kind,
            targets=[format_path(t) for t in op.targets],
            target_slugs=[path_slug(t) for t in op.targets],
            state="not-read",
            old=op.old,
            new=op.new,
            raw=op.raw[:400],
        )
        steps = done.get(id(op), [])
        if op.kind not in APPLICABLE or not steps:
            res.reason = (
                "the instruction was not understood"
                if op.kind == "unparsed"
                else (f"an instruction of kind '{op.kind}' is not carried out")
            )
            out.append(res)
            continue
        failed = [s for s in steps if not s.ok]
        res.notes = [w for s in steps for w in s.warnings]
        if failed:
            res.state = "not-applied"
            res.reason = " | ".join(dict.fromkeys(str(s.reason) for s in failed))
            res.reason_class = reason_class(res.reason)
            res.found = _found(state, op)
        else:
            res.state = "applied-note" if res.notes else "applied"
        out.append(res)
    return out


def content_key(op: AmendOp) -> tuple[str, tuple[str, ...], tuple[str, ...], str, str, str]:
    """What an instruction does, whatever § of the law it stands in: for finding a draft's
    instruction in the law as adopted."""

    def norm(s: str | None) -> str:
        return " ".join((s or "").replace("“", "").replace("„", "").split()).lower()

    return (
        op.kind,
        tuple(path_slug(t) for t in op.targets),
        # „стават съответно 3, 4 и 5“ (no „ал.“) is not „стават съответно ал. 3, 4 и 5“
        tuple(path_slug(t) for t in op.to),
        norm(op.old),
        norm(op.new),
        norm(" ".join(op.payload)),
    )
