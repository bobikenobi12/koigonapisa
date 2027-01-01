# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What each provision in force rests on, for an act whose text starts from a consolidated copy.

``data/textbasis/<act>.yaml`` puts every provision in force in exactly one class:

``dv``         written or last changed by a ДВ issue we hold, and equal to what the issue says;
``supported``  equal word for word to a second official text made independently of the copy, as a
               ДВ issue we hold changed it since, if one did („ns-1950+12/1993“), or as an issue
               before 1989 that is stated among the sources did („dv-275-1950+iz-2-1950“);
``copy``       resting on the consolidated copy alone, or different in a word from what it was
               compared with (``differences`` holds both wordings).

„Word for word“ allows :func:`normal`, the listed old spellings (:func:`modern`), and a letter
that OCR misread, or the printer misset into no word at all, settled on the page's image
(``settled``). The second texts are stated in the act's
curation file (``data/curation/<act>.yaml``, ``start.sources``): what each is, where, when it was
read, why it is independent and what was compared to see it. A bill as adopted in plenary
(``kind: adopted``) is not the promulgated text: an act that needs one passes with a stated
limitation. A line carries the fingerprint of the text it was written for: a changed text makes
it stale. A provision in force whose words we do not have (``noText``) is counted apart. An act
without a file has no table.
"""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal

import yaml

from murtvi import config
from murtvi.model import SecondText, TextBasis, TextCopy, VersionBasis

if TYPE_CHECKING:
    from collections.abc import Iterable

    from murtvi.model import Act

Class = Literal["dv", "supported", "copy"]
CLASSES = ("dv", "supported", "copy")
#: a second text: printed in ДВ; the bill as adopted in plenary, which is not the promulgated
#: text; a text a state body publishes
KINDS = ("promulgated", "adopted", "published")
#: what a difference touches: only how it is said, or also what it means
ABOUT = ("wording", "sense")
#: a word settled on the image: the printer's slip that makes no word, or OCR's
SETTLED = ("misprint", "ocr")
STRUCTURE = ("chast-", "dyal-", "glava-", "razdel-", "podrazdel-")
FIRST_YEAR = 1989

#: The spellings the reform of 1945–2002 left in two forms: old → new. Only for a comparison
#: with an older text, never for the fingerprint.
OLD_SPELLING = (
    # ползуване → ползване
    (re.compile(r"(полз|Полз)ув(?=[аеиуя])"), r"\1в"),
    # участвува → участва; „съществува“ is written so today too
    (re.compile(r"(действ|участв|присъств|отсъств|чувств|препятств)ув(?=[аеиуя])", re.I), r"\1"),
    # знаял → знаел
    (re.compile(r"(зна|Зна)ял"), r"\1ел"),
    # договорящ → договарящ
    (re.compile(r"(договор|Договор)ящ"), lambda m: m[1][:-2] + "арящ"),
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
    """The act's table with the second texts its curation file states."""
    where = root or basis_dir()
    if not where.is_dir():  # a checkout without the tables would say that no act starts from a copy
        raise FileNotFoundError(f"{where}: the tables of the text's basis are not in this checkout")
    p = where / f"{slug}.yaml"
    if not p.exists():
        return None
    d: dict[str, Any] = yaml.safe_load(p.read_text("utf-8"))
    c = p.parent.parent / "curation" / f"{slug}.yaml"
    start = (yaml.safe_load(c.read_text("utf-8")) or {}).get("start") if c.exists() else None
    return {**d, "sources": (start or {}).get("sources") or {}}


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
    """„dv 12/1993 0a1b…“, „supported ns-1950+12/1993 0a1b…“, „copy 0a1b…“ → class, source,
    fingerprint."""
    parts = str(value).split()
    if len(parts) == 2 and parts[0] == "copy":
        return "copy", "", parts[1]
    if len(parts) == 3 and parts[0] in ("dv", "supported"):
        return parts[0], parts[1], parts[2]
    raise ValueError(f"not a line of the table: {value!r}")


def _held(issue: str) -> bool:
    """„12/1993“: a ДВ issue of the years dv.parliament.bg has."""
    m = re.fullmatch(r"\d+/(\d{4})", issue)
    return m is not None and int(m[1]) >= FIRST_YEAR


def source_problems(key: str, x: dict[str, Any]) -> list[str]:
    """A second text is stated in full: what it is, of what day, where, when read, why it does
    not descend from the copy, and what was compared to see that."""
    bad = [f"sources {key}: no {f}" for f in ("what", "url") if not x.get(f)]
    if x.get("kind") not in KINDS:
        bad.append(f"sources {key}: kind {x.get('kind')!r}")
    if not re.fullmatch(r"[0-9a-f]{64}", str(x.get("sha256"))):
        bad.append(f"sources {key}: sha256")
    bad += [f"sources {key}: {f} is not a day" for f in ("date", "read")
            if not re.fullmatch(r"\d{4}-\d\d-\d\d", str(x.get(f)))]  # fmt: skip
    if len(str(x.get("independent") or "")) < 15:
        bad.append(f"sources {key}: no reason why it is independent of the copy")
    if len(str(x.get("compared") or "")) < 15:
        bad.append(f"sources {key}: not said what was compared (marks, typos, footers)")
    return bad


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
        "settled",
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
    for k, x in sources.items():
        bad += source_problems(k, x)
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
        first, *since = src.split("+")
        if cls == "supported" and (
            first not in sources
            or not all(
                _held(x) or (sources.get(x) or {}).get("kind") == "promulgated" for x in since
            )
        ):
            bad.append(f"{u}: no source {src!r}")
        if u in diffs and cls != "copy":
            bad.append(f"{u}: a difference is listed, so its class is copy")
    for u in d.get("settled") or {}:
        if u not in (d.get("units") or {}):
            bad.append(f"settled {u}: not in the table")
        x = d["settled"][u] or {}
        if not (x.get("ours") and x.get("theirs") and x.get("why") in SETTLED):
            bad.append(f"settled {u}: ours, theirs, why ({' or '.join(SETTLED)})")
    for u, x in diffs.items():
        if u not in (d.get("units") or {}):
            bad.append(f"differences {u}: not in the table")
        if not (x.get("with") and x.get("ours") is not None and x.get("theirs") is not None):
            bad.append(f"differences {u}: with, ours, theirs")
        if x.get("about") not in ABOUT:
            bad.append(f"differences {u}: about is {' or '.join(ABOUT)}")
    return bad


def _kind(d: dict[str, Any], src: str) -> str:
    return str(((d.get("sources") or {}).get(src.split("+", maxsplit=1)[0]) or {}).get("kind"))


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
        "adopted": sum(1 for u in at["supported"] if _kind(d, lines[u][1]) == "adopted"),
        "noText": without,
        "stale": sorted(set(lines) - held),
        "unlisted": sorted(set(texts) - set(lines)),
    }


def _issue(part: str) -> str:
    """„12/1993“ as it is; the number and year of a printed issue that is a source of its own
    („iz-2-1950“ → „2/1950“)."""
    m = re.fullmatch(r"[a-z]+-(\d+)-(\d{4})", part)
    return f"{m[1]}/{m[2]}" if m else part


def bases(slug: str, units: Iterable[dict[str, Any]], day: str, copy: TextCopy,
          root: Path | None = None) -> dict[str, VersionBasis]:  # fmt: skip
    """What the words of each provision in force on ``day`` rest on (``Version.basis``), for an
    act with a table. A stale or missing line is ``copy``, as in :func:`summary`."""
    if (d := load(slug, root)) is None:
        return {}
    lines = {u: line(v) for u, v in (d.get("units") or {}).items()}
    out: dict[str, VersionBasis] = {}
    for u, text in in_force(units, day)[0].items():
        cls, src, fp = lines.get(u, ("copy", "", ""))
        if cls == "copy" or fp != mark(text):
            out[u] = VersionBasis(kind="copy", text=copy.id)
        elif cls == "dv":
            out[u] = VersionBasis(kind="dv", dv=[src])
        else:
            first, *since = src.split("+")
            out[u] = VersionBasis(kind="supported", text=first, dv=[*map(_issue, since)] or None)
    return out


def summary(slug: str, units: Iterable[dict[str, Any]], day: str,
            root: Path | None = None, copy: TextCopy | None = None) -> TextBasis | None:  # fmt: skip
    """The counts the export gives; a provision whose line is stale or missing counts as
    ``copy``: nothing vouches for its present text."""
    if (d := load(slug, root)) is None:
        return None
    us = list(units)
    j = judge(d, us, day)
    total = len(in_force(us, day)[0])
    used = {
        k for v in d["units"].values() if line(v)[0] == "supported" for k in line(v)[1].split("+")
    }
    seconds = [SecondText(id=k, kind=x["kind"], date=str(x["date"]), url=x["url"])
               for k, x in d["sources"].items() if k in used]  # fmt: skip
    return TextBasis(start=j["start"], dv=j["dv"], supported=j["supported"],
                     copyOnly=total - j["dv"] - j["supported"],
                     noText=len(j["noText"]) or None, secondTexts=seconds or None,
                     copies=[copy] if copy else None)  # fmt: skip


def check(a: Act) -> None:
    """Every ``basis`` names a text the act's summary states, or none for ``dv``, and the three
    kinds add up to the summary's counts. The pydantic model does not hold the first rule."""
    s = a.summary.textBasis
    at = a.summary.slug
    given = [(u.slug, v.basis) for u in a.units for v in u.versions if v.basis is not None]
    if s is None:
        if given:
            raise ValueError(f"{at}: {given[0][0]} has a basis, and the act has no table")
        return
    seconds = {x.id for x in s.secondTexts or []}
    copies = {x.id for x in s.copies or []}
    for slug, b in given:
        right = b.text is None if b.kind == "dv" else b.text is not None
        if not right or (b.text and b.text not in (seconds if b.kind == "supported" else copies)):
            raise ValueError(f"{at}/{slug}: basis {b.kind}, text {b.text!r}")
        if (b.kind == "dv" and not b.dv) or (b.kind == "copy" and b.dv):
            raise ValueError(f"{at}/{slug}: basis {b.kind}, issues {b.dv}")
    n = {k: sum(1 for _, b in given if b.kind == k) for k in CLASSES}
    if n != (want := {"dv": s.dv, "supported": s.supported, "copy": s.copyOnly}):
        raise ValueError(f"{at}: {n} provisions by their basis, {want} in the summary")
