# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What each provision in force rests on, for an act whose text starts from a consolidated copy.

``data/textbasis/<act>.yaml`` puts every provision in force in exactly one class:

``dv``         written or last changed by a ДВ issue we hold, and equal to what the issue says;
``supported``  not touched since before our ДВ issues begin, and equal to a second official text
               made independently of the copy (``sources``, each with the reason it is independent);
``copy``       resting on the consolidated copy alone, or different from what it was compared with
               (``differences`` holds both wordings).

A line carries the fingerprint of the text it was written for: a changed text makes it stale. A
provision in force whose words we do not have (``noText``) is counted apart. An act without a
file has no table.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal

import yaml

from murtvi import config
from murtvi.model import TextBasis

if TYPE_CHECKING:
    from collections.abc import Iterable

Class = Literal["dv", "supported", "copy"]
CLASSES = ("dv", "supported", "copy")
STRUCTURE = ("chast-", "dyal-", "glava-", "razdel-", "podrazdel-")
FIRST_YEAR = 1989

#: The spellings the reform of 1945–2002 left in two forms: old → new. Only for a comparison
#: with an older text, never for the fingerprint.
OLD_SPELLING = (
    # ползуване → ползване
    (re.compile(r"(полз|Полз)ув(?=[аеиуя])"), r"\1в"),
    # участвува → участва; „съществува“ is written so today too
    (re.compile(r"(действ|участв|присъств|отсъств|чувств|препятств)ув(?=[аеиуя])", re.I), r"\1"),
)


def normal(text: str) -> str:
    """The usual normalisation: dashes, quotes, spaces, ѝ."""
    t = text.replace("ѝ", "й").replace("\u00ad", "").replace("\u00a0", " ")
    t = re.sub(r"[„“”\"«»]", '"', t)
    t = re.sub(r"\s*[–—−-]\s*", "-", t)
    t = re.sub(r"\s+([,.;:)])", r"\1", t)
    return re.sub(r"\s+", " ", re.sub(r"\(\s+", "(", t)).strip()


def modern(text: str) -> str:
    """:func:`normal` with the listed old spellings brought to the new ones."""
    t = normal(text)
    for rx, to in OLD_SPELLING:
        t = rx.sub(to, t)
    return t


def mark(text: str) -> str:
    """The fingerprint a line keeps of the text it was written for."""
    return hashlib.sha256(normal(text).encode("utf-8")).hexdigest()[:10]


def basis_dir() -> Path:
    return config.repo_root() / "data" / "textbasis"


def load(slug: str, root: Path | None = None) -> dict[str, Any] | None:
    p = (root or basis_dir()) / f"{slug}.yaml"
    return yaml.safe_load(p.read_text("utf-8")) if p.exists() else None


def in_force(units: Iterable[dict[str, Any]], day: str) -> tuple[dict[str, str], list[str]]:
    """The provisions in force on ``day`` (units as the export writes them) with their texts, and
    those in force whose words we do not have."""
    us = list(units)
    parents = {u["slug"].rpartition("/")[0] for u in us}
    texts: dict[str, str] = {}
    without: list[str] = []
    for u in us:
        slug = u["slug"]
        v = next((v for v in u["versions"] if v["span"]["from"] <= day
                  and (v["span"].get("to") is None or day < v["span"]["to"])), None)  # fmt: skip
        if v is None or v["status"] != "live":
            continue
        if v.get("text"):
            texts[slug] = v["text"]
        elif slug.rpartition("/")[2].startswith(STRUCTURE):
            continue
        elif v.get("consolidation") == "partial" or slug not in parents:
            without.append(slug)
    return texts, without


def line(value: Any) -> tuple[str, str, str]:
    """„dv 12/1993 0a1b…“, „supported ns-1950 0a1b…“, „copy 0a1b…“ → class, source, fingerprint."""
    parts = str(value).split()
    if len(parts) == 2 and parts[0] == "copy":
        return "copy", "", parts[1]
    if len(parts) == 3 and parts[0] in ("dv", "supported"):
        return parts[0], parts[1], parts[2]
    raise ValueError(f"not a line of the table: {value!r}")


def problems(slug: str, d: dict[str, Any]) -> list[str]:
    """What is wrong with the file itself."""
    bad: list[str] = []
    fields = {
        "act",
        "read",
        "export",
        "start",
        "latest",
        "sources",
        "units",
        "differences",
        "notes",
    }
    if extra := set(d) - fields:
        bad.append(f"unknown fields {sorted(extra)}")
    if d.get("act") != slug:
        bad.append(f"act is {d.get('act')!r}")
    bad += [f"no {f}" for f in ("read", "export", "units") if not d.get(f)]
    start = d.get("start") or {}
    if not (re.fullmatch(r"\d{4}-\d\d-\d\d", str(start.get("day"))) and start.get("why")):
        bad.append("start: day, why")
    sources = d.get("sources") or {}
    for k, s in sources.items():
        if not (
            s.get("what") and s.get("url") and re.fullmatch(r"[0-9a-f]{64}", str(s.get("sha256")))
        ):
            bad.append(f"sources {k}: what, url, sha256")
        if len(str(s.get("independent") or "")) < 15:
            bad.append(f"sources {k}: no reason why it is independent of the copy")
    diffs = d.get("differences") or {}
    for u, value in (d.get("units") or {}).items():
        try:
            cls, src, fp = line(value)
        except ValueError as e:
            bad.append(f"{u}: {e}")
            continue
        if not re.fullmatch(r"[0-9a-f]{10}", fp):
            bad.append(f"{u}: fingerprint {fp!r}")
        if cls == "dv" and not (
            (m := re.fullmatch(r"\d+/(\d{4})", src)) and int(m[1]) >= FIRST_YEAR
        ):
            bad.append(f"{u}: {src!r} is not a ДВ issue we can hold")
        if cls == "supported" and src not in sources:
            bad.append(f"{u}: no source {src!r}")
        if u in diffs and cls != "copy":
            bad.append(f"{u}: a difference is listed, so its class is copy")
    for u, x in diffs.items():
        if u not in (d.get("units") or {}):
            bad.append(f"differences {u}: not in the table")
        if not (x.get("with") and x.get("ours") is not None and x.get("theirs") is not None):
            bad.append(f"differences {u}: with, ours, theirs")
    return bad


def judge(d: dict[str, Any], units: Iterable[dict[str, Any]], day: str) -> dict[str, Any]:
    """The table against the text of ``day``: the counts, the provisions of ``copy``, and what no
    longer holds: a line for another text or for a provision not in force (``stale``), a
    provision in force with no line (``unlisted``)."""
    texts, without = in_force(units, day)
    lines = {u: line(v) for u, v in (d.get("units") or {}).items()}
    at: dict[str, list[str]] = {c: [] for c in CLASSES}
    for u, (cls, _, fp) in lines.items():
        if u in texts and fp == mark(texts[u]):
            at[cls].append(u)
    held = {u for us in at.values() for u in us}
    return {
        "start": str((d.get("start") or {}).get("day") or ""),
        "latest": bool((d.get("latest") or {}).get("matches")),
        **{c: len(at[c]) for c in CLASSES},
        "copyUnits": at["copy"],
        "noText": without,
        "stale": sorted(set(lines) - held),
        "unlisted": sorted(set(texts) - set(lines)),
    }


def summary(slug: str, units: Iterable[dict[str, Any]], day: str,
            root: Path | None = None) -> TextBasis | None:  # fmt: skip
    """The counts the export gives; a provision whose line is stale or missing counts as
    ``copy``: nothing vouches for its present text."""
    if (d := load(slug, root)) is None:
        return None
    us = list(units)
    j = judge(d, us, day)
    total = len(in_force(us, day)[0])
    return TextBasis(start=j["start"], dv=j["dv"], supported=j["supported"],
                     copyOnly=total - j["dv"] - j["supported"],
                     noText=len(j["noText"]) or None)  # fmt: skip
