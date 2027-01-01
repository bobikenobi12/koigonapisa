# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""``materials/<id>.json``: each amending text once, with the §§ that are its own (docs/
DATA-CONTRACT.md). The acts name the texts they were changed by (``materials``), and a version
the one that made it (``cause.material``).

A law amends many acts, and its own §§ are the same for all of them: kept per act they would be
ten times as long. Nothing here chooses a text for a case; the §§ are quoted, every one of them.

Each number of a text is accounted for: it amends, says when the text takes effect, or is given
here. A number missing between two others stops the export (:func:`check`), unless a person read
the place and wrote why (``data/bulk/own-gaps.yaml``)."""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

import yaml

from murtvi import config
from murtvi.export.own_provisions import AMENDS, PENDING, gaps, provisions
from murtvi.model import Act, ActMaterial, DvIssue, Material, OwnSection

GAPS_FILE = "bulk/own-gaps.yaml"
PDF = "pdf:"


@dataclass(frozen=True)
class Read:
    """An amending text as one act's recipe gives it."""

    #: its idMat, or of a PDF the hash of the lines cut from it
    key: str
    #: the source's id in the act's causes
    source: str
    dv: DvIssue
    title: str
    url: str
    #: how many §§ we hold
    sections: int
    #: and whether the text may have more: cut from an issue's PDF, or with a § the page lacks
    part: bool
    own: tuple[OwnSection, ...]
    gaps: tuple[str, ...]


def _hash(lines: Sequence[str]) -> str:
    return hashlib.sha256("\n".join(lines).encode()).hexdigest()[:12]


def read(
    source: str, dv: DvIssue, lines: Sequence[str], *, title: str, url: str, id_mat: int = 0
) -> Read:
    found = provisions(list(lines))
    cut = not id_mat
    missing = gaps(found)
    if cut and found and found[0].number[0] != 1:
        # of an issue's PDF only the §§ on our act may be cut („§ 10“ of a law on something else)
        missing = missing[1:]
    return Read(
        key=str(id_mat) if id_mat else PDF + _hash(lines),
        source=source,
        dv=dv,
        title=title,
        url=url,
        sections=len(found),
        part=cut or bool(missing),
        own=tuple(
            OwnSection(
                label=p.label,
                zone=p.zone,
                text=p.text,
                kind="own" if p.fate == "own" else "in-force",
                tags=p.tags or None,
            )
            for p in found
            if p.fate != AMENDS
        ),
        gaps=tuple(missing),
    )


def known_gaps() -> dict[str, dict[str, str]]:
    path = config.data_dir() / GAPS_FILE
    if not path.exists():
        raise FileNotFoundError(f"{path}: the work copy of data/ lacks it (scale.yml copies it)")
    return {str(k): v for k, v in yaml.safe_load(path.read_text(encoding="utf-8")).items()}


def check(reads: Iterable[Read], known: Mapping[str, Mapping[str, str]] | None = None) -> None:
    """Stop the export on a § that is in none of the three lots."""
    known = known_gaps() if known is None else known
    bad = {
        f"{r.key} (ДВ, бр. {r.dv.number}/{r.dv.year}): {g}"
        for r in reads
        for g in r.gaps
        if g not in known.get(r.key, {})
    }
    if bad:
        raise ValueError(f"§§ of amending texts not accounted for: {sorted(bad)}")


def ids(reads: Iterable[Read]) -> dict[str, str]:
    """key -> the id of its file, for the texts that have §§ of their own. A text from a PDF has
    no idMat: it is the n-th of its issue, by the acts' order."""
    out: dict[str, str] = {}
    n: Counter[tuple[int, int]] = Counter()
    for r in reads:
        if r.key in out or not r.own:
            continue
        if not r.key.startswith(PDF):
            out[r.key] = r.key
        else:
            at = (r.dv.number, r.dv.year)
            n[at] += 1
            out[r.key] = f"pdf-{r.dv.number}-{r.dv.year}-{n[at]}"
    return out


def put(a: Act, reads: Sequence[Read], named: Mapping[str, str]) -> None:
    """The act's list, in date order, and the text behind each version."""
    mine = [r for r in reads if r.key in named]
    rows = {
        named[r.key]: (r.dv.date, ActMaterial(
            id=named[r.key],
            dv=f"{r.dv.number}/{r.dv.year}",
            own=len(r.own),
            pending=sum(PENDING in (s.tags or []) for s in r.own),
        ))
        for r in mine
    }  # fmt: skip
    a.materials = [m for _, m in sorted(rows.values(), key=lambda x: (x[0], x[1].id))] or None
    # two laws of one issue may have one name among the act's sources: then no version says which
    times = Counter(s for s, _ in {(r.source, r.key) for r in reads})
    of = {r.source: named[r.key] for r in mine if times[r.source] == 1}
    for u in a.units:
        for v in u.versions:
            if v.cause is not None and v.cause.by is not None and v.cause.by.act in of:
                v.cause.material = of[v.cause.by.act]


def files(reads: Iterable[Read], named: Mapping[str, str]) -> dict[str, Material]:
    out: dict[str, Material] = {}
    for r in reads:
        if (i := named.get(r.key)) is None or i in out:
            continue
        out[i] = Material(
            id=i,
            dv=f"{r.dv.number}/{r.dv.year}",
            date=r.dv.date,
            title=r.title,
            url=r.url,
            sections=r.sections,
            part=True if r.part else None,
            own=list(r.own),
        )
    return out
