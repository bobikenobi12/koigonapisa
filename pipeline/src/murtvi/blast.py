# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Blast radius of a draft bill (#86): which references across the corpus would it break?

A bill on parliament.bg is an RTF file: the cover letter, the draft law ("Проект /
ЗАКОН / ЗА изменение … на <act>"), and the motives. The draft's § instructions are read
with the same parser that reads promulgated laws. Against the act as it stands today
(the export), a reference in force now breaks when the bill

* repeals the unit it points to, or a unit above it;
* renumbers it (the citation would then name a different unit, or none);
* sets a unit's text anew without one of its current parts ("т. 10 се изменя така: …"
  with only б. „а“ and „б“, while something cites т. 10, б. „в“).

The report never says a reference is fine because the bill reads it fine: an instruction
the parser cannot read is listed, so a reader knows what was not checked.
"""

from __future__ import annotations

import html
import io
import re
import subprocess
import tempfile
import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.legal.alphabet import index_letter
from murtvi.legal.paths import format_path, path_slug
from murtvi.parse.normalize import normalize_inline
from murtvi.parse.rtf import rtf_text


#: the most a document.xml may unpack to (a law of 500 pages is some 5 MB)
_DOCX_MAX = 60_000_000
_DOCX_PARA_RE = re.compile(r"<w:p[ >].*?</w:p>", re.DOTALL)
_DOCX_RUN_RE = re.compile(r"<w:t(?: [^>]*)?>([^<]*)</w:t>|<w:(tab|br|cr)(?: [^>]*)?/>")


def docx_text(raw: bytes) -> str:
    """Plain text of a Word document: a line per paragraph of ``word/document.xml``. The
    file is a ZIP of XML, read with the standard library: nothing of it is run."""
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        if z.getinfo("word/document.xml").file_size > _DOCX_MAX:
            raise ValueError("the document is too large to read")
        xml = z.read("word/document.xml").decode("utf-8")
    lines = []
    for para in _DOCX_PARA_RE.findall(xml):
        parts = [
            html.unescape(t) if kind == "" else ("\t" if kind == "tab" else "\n")
            for t, kind in _DOCX_RUN_RE.findall(para)
        ]
        lines.append("".join(parts))
    return "\n".join(lines)


def bill_text(raw: bytes, filename: str) -> str:
    """Plain text of a bill file: RTF (Council of Ministers), PDF (MPs), a Word document or
    plain text (a drafter's own file)."""
    name = filename.lower()
    if name.endswith(".rtf"):
        return rtf_text(raw)
    if name.endswith(".docx"):
        return docx_text(raw)
    if name.endswith(".txt"):
        return raw.decode("utf-8-sig", errors="replace")
    with tempfile.TemporaryDirectory() as d:
        pdf = Path(d) / "bill.pdf"
        pdf.write_bytes(raw)
        out = subprocess.run(
            ["pdftotext", "-layout", "-enc", "UTF-8", str(pdf), "-"],
            capture_output=True,
            check=True,
        )
    # -layout keeps indentation; a line per printed line is what the parser expects
    return out.stdout.decode("utf-8", errors="replace")


#: fewer Cyrillic letters than this in a PDF's text layer: pictures of pages, not text
_SCAN_LETTERS = 400


def is_scan(text: str) -> bool:
    """A PDF whose pages are pictures (most bills of MPs) gives no text to read."""
    return sum(1 for c in text if "а" <= c.lower() <= "я") < _SCAN_LETTERS


def draft_lines(text: str) -> list[str]:
    """The lines of the draft law inside a bill: from "З А К О Н" to the motives."""
    lines = [normalize_inline(x) for x in text.splitlines()]
    lines = [x for x in lines if x]
    start = next(
        (
            i
            for i, x in enumerate(lines)
            if re.fullmatch(r"З\s*А\s*К\s*О\s*Н|ЗАКОН|КОДЕКС|К\s*О\s*Д\s*Е\s*К\s*С", x)
        ),
        0,
    )
    end = next(
        (i for i, x in enumerate(lines) if i > start and re.match(r"^М\s*О\s*Т\s*И\s*В\s*И\b", x)),
        len(lines),
    )
    return points_under_points(join_broken_quotes(lines[start:end]))


#: a line that begins a unit or an instruction: never the rest of a sentence broken in two
_BEGINS_RE = re.compile(
    r"^(?:[„“\"]|\(\d+[а-я]?\)|\d+[а-я]?\.(?:\s|$)|[а-я]{1,3}\)|§"
    r"|[Чч]л\.\s*\d+[0-9а-я¹²³⁴-⁹⁰]*\.(?:\s|$))"
)
#: … and the rest of a sentence begins with a small letter („чл. 110, подписват …“); a heading
#: under a heading („Раздел IIIб“ / „Автоматичен обмен …“ / „Предмет и обхват“) does not
_CONTINUES_RE = re.compile(r"^[a-zа-я]")
_ENDS_RE = re.compile(r"[.;:!?“”\"]$")


def _open_quotes(depth: int, line: str) -> int:
    return max(0, depth + line.count("„") - line.count("“") - line.count("”"))


def join_broken_quotes(lines: list[str]) -> list[str]:
    """A quoted sentence a bill's file breaks in two („… има споразумение по“ / „чл. 110,
    подписват …“, bill 802-01-40, § 14, т. 3: a paragraph break inside the sentence) is one
    line, as ДВ prints it. Joined only inside an open quote, when the line before does not end
    a sentence, and the line begins with a small letter and is not a unit's own line."""
    out: list[str] = []
    depth = 0
    for line in lines:
        if line.startswith("§"):
            depth = 0  # a quote the bill never closed ends with its §
        if (
            out
            and depth > 0
            and not _ENDS_RE.search(out[-1])
            and _CONTINUES_RE.match(line)
            and not _BEGINS_RE.match(line)
        ):
            out[-1] = f"{out[-1]} {line}"
        else:
            out.append(line)
        depth = _open_quotes(depth, line)
    return out


_POINT_RE = re.compile(r"^(\d+)\.\s+(?=\S)")
_FOLLOWING_RE = re.compile(r"се правят следните (?:изменения|допълнения)[^:]*:$")
_LETTERS = "абвгдежзийклмнопрстуфхцчшщъьюя"


def points_under_points(lines: list[str]) -> list[str]:
    """„10. В чл. 242 се правят следните изменения и допълнения: 1. Досегашният текст става
    ал. 1 … 2. Създава се ал. 2:“ (bill 354-01-78, § 26): a bill that numbers the parts of a
    point with digits again. ДВ prints them as letters, and so they are read here: „а)“, „б)“.
    Only outside quoted text, only under a point numbered 2 or more that announces changes, and
    only while the digits run on from 1; the next number of the outer list ends it."""
    out: list[str] = []
    depth = 0
    outer = 0  # the number of the point the lines are under
    inner = 0  # the last digit read as a letter under it; 0: not under such a point
    announces = False
    for raw in lines:
        line = raw
        if line.startswith("§"):
            depth = 0
        m = _POINT_RE.match(line) if depth == 0 else None
        if line.startswith("§"):
            outer = inner = 0
            announces = False
        elif m is not None:
            n = int(m.group(1))
            if (inner or announces) and outer >= 2 and n == inner + 1 and n != outer + 1:
                inner = n
                line = f"{_LETTERS[n - 1]}) {line[m.end() :]}" if n <= len(_LETTERS) else line
            else:
                outer, inner = n, 0
            announces = inner == 0 and _FOLLOWING_RE.search(line) is not None
        out.append(line)
        depth = _open_quotes(depth, line)
    return out


@dataclass
class Break:
    source: str  # "zop/chl-12/al-3"
    target: str  # "zdvp/chl-150a/al-2/t-10/b-v"
    why: str  # "repealed by § 3", …
    by: str  # the bill's §
    #: The bill also changes the citing provision (it may fix the reference itself).
    source_changed: bool = False


@dataclass
class BlastReport:
    act: str
    as_of: str
    changed: list[tuple[str, str, str]] = field(default_factory=list)  # (§, kind, unit)
    breaks: list[Break] = field(default_factory=list)
    unread: list[str] = field(default_factory=list)


_DESIGNATOR = {
    "para": lambda n: rf"\({n}\)",
    "item": lambda n: rf"{n}\.",
    "letter": lambda n: rf"{n}\)",
}


def _payload_has(payload: list[str], seg: dict[str, Any]) -> bool:
    """Whether a unit's new text still has the part ``seg`` (an ал., т. or буква)."""
    t, n = seg["t"], seg["n"]
    if t == "letter":
        n = index_letter(n) + (index_letter(seg["s"]) if seg.get("s") else "")  # подбуква „гг“
    elif seg.get("s"):
        n = f"{n}{index_letter(seg['s'])}"
    pat = _DESIGNATOR.get(t)
    if pat is None:
        return True
    rx = re.compile(r"^[„\"]?\s*" + pat(re.escape(str(n))) + r"(?:\s|$)")
    return any(rx.match(line) for line in payload)


def _at(versions: list[dict[str, Any]], day: str) -> dict[str, Any] | None:
    return next(
        (
            v
            for v in versions
            if v["span"]["from"] <= day and (not v["span"].get("to") or day < v["span"]["to"])
        ),
        None,
    )


def blast_radius(
    bill_text: str,
    act: dict[str, Any],
    references: list[dict[str, Any]],
    *,
    title: str,
    genitive: str,
    as_of: str,
) -> BlastReport:
    """The bill against the act as it stands on ``as_of`` and the references in force that
    day (``references``: those of every act in the corpus, which cite this one or not)."""
    slug = act["summary"]["slug"]
    rep = BlastReport(slug, as_of)
    lines = draft_lines(bill_text)
    located, _ = ops_for_act(
        split_instructions(lines), own=True, target_title=title, target_genitive=genitive
    )
    units = {u["slug"]: u for u in act["units"]}
    live_now = {
        s for s, u in units.items() if (v := _at(u["versions"], as_of)) and v["status"] == "live"
    }
    touched: set[str] = set()
    gone: dict[str, tuple[str, str]] = {}  # unit slug → (why, §)
    for loc in located:
        op, sec = loc.op, loc.top.label
        for t in op.targets:
            rep.changed.append((sec, op.kind, format_path(t)))
            touched.add(path_slug(t))
        if op.kind == "unparsed":
            rep.unread.append(f"{sec}: {op.raw[:160]}")
        elif op.kind == "repeal":
            for t in op.targets:
                gone[path_slug(t)] = (f"отменена с {sec}", sec)
        elif op.kind == "renumber":
            for t, to in zip(op.targets, op.to, strict=False):
                gone[path_slug(t)] = (f"преномерирана на {format_path(to)} с {sec}", sec)
        elif op.kind == "replace" and op.payload:
            for t in op.targets:
                base = path_slug(t)
                for s, u in units.items():
                    if not s.startswith(base + "/") or s.count("/") != base.count("/") + 1:
                        continue
                    if s in live_now and not _payload_has(op.payload, u["path"][-1]):
                        gone[s] = (f"липсва в новия текст на {format_path(t)} ({sec})", sec)
    for r in references:
        if r["tgt"]["act"] != slug or not r["tgt"].get("slug"):
            continue
        live = r.get("live") or {}
        if not (live.get("from", "") <= as_of and (not live.get("to") or as_of < live["to"])):
            continue
        unit = r["tgt"]["slug"]
        if unit not in live_now:
            continue  # already broken that day: not this bill's doing
        hit = next((g for g in gone if unit == g or unit.startswith(g + "/")), None)
        if hit is None:
            continue
        why, sec = gone[hit]
        src_act, src_unit = r["src"]["act"], r["src"]["slug"]
        own = src_act == slug and any(
            src_unit == t or src_unit.startswith(t + "/") for t in touched
        )
        rep.breaks.append(Break(f"{src_act}/{src_unit}", f"{slug}/{unit}", why, sec, own))
    return rep


def report_markdown(rep: BlastReport, *, bill: str, title: str) -> str:
    out = [f"# {bill}: {title}", ""]
    if not rep.changed:
        # a scanned bill (MPs' bills are often image-only PDFs) or a text the parser does not
        # know: saying "nothing breaks" would be a false all-clear
        out.append(
            "No amending instruction could be read from the bill (a scanned PDF has no "
            "text): nothing was checked."
        )
        return "\n".join(out)
    out.append(f"Instructions read: {len(rep.changed)} changes to {rep.act} (as of {rep.as_of}).")
    if rep.unread:
        out.append(f"Not read ({len(rep.unread)}), so not checked:")
        out += [f"- {u}" for u in rep.unread]
    out.append("")
    if not rep.breaks:
        out.append("No reference in force on that day would break.")
    else:
        open_ = [b for b in rep.breaks if not b.source_changed]
        own = [b for b in rep.breaks if b.source_changed]
        out.append(f"References that would break and the bill does not touch: {len(open_)}")
        out += [f"- {b.source} → {b.target}: {b.why}" for b in open_]
        if own:
            out.append("")
            out.append(f"Would break, but the bill rewrites the citing unit (check it): {len(own)}")
            out += [f"- {b.source} → {b.target}: {b.why}" for b in own]
    return "\n".join(out)
