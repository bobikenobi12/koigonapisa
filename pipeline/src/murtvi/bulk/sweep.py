# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Every law promulgated from 1989 to 2002, read off the issue PDFs of dv.parliament.bg.

The census (:mod:`murtvi.bulk.census`) knows a law of before 2003 only when a law published
since names it with its history note. A law nothing has amended or cited since 2003 is
invisible to it: the Закон за обявяване на комунистическия режим в България за престъпен (ДВ бр.
37/2000) is one. ДВ has no issue contents in HTML for those years, only the PDF of each whole
issue; this module reads all of them once and keeps, per issue:

* ``acts``: the titles of the acts of the Народно събрание, as the promulgating decrees name
  them (:func:`murtvi.bulk.pre2003.blocks`), and ``heads``, the law titles seen anywhere in a
  looser reading (the contents on the first page, a decree set out of order);
* ``mentions``: every act named with its history note, with the sentence's role
  (:func:`murtvi.bulk.scan.mentions`): the laws of before 1989 still amended or cited, and
  the repeals;
* ``repeals``: the passages about a repeal, for a person to read.

A scan (1989 – 1993) has no text layer: its first pages, where the contents and the laws are,
are read by OCR. A sweep only gives candidates; what enters the census is read in ДВ first and
written in ``data/bulk/census-facts.yaml`` with its evidence.
"""

from __future__ import annotations

import gzip
import json
import re
import subprocess
import tempfile
import time
from collections.abc import Callable, Iterable
from dataclasses import asdict
from pathlib import Path
from typing import Any

from murtvi.bulk.issues import Issue
from murtvi.bulk.pre2003 import FIRST_YEAR, Reader, blocks, designators, has_text_layer, nominative
from murtvi.bulk.scan import mentions
from murtvi.parse.dvpdf import raw_lines
from murtvi.parse.normalize import normalize_inline
from murtvi.sources import dv

#: how many of a scan's first pages OCR reads
OCR_PAGES = 4

#: a law's title in running text, the nominative of a contents list or of a decree
_HEAD_RE = re.compile(
    r"(?<![\w-])(?:Законът|Закон|ЗАКОН|Кодексът|КОДЕКС)\s+(?:за|ЗА|на|НА)\s+[^.;:„“]{4,240}"
)
_REPEAL_RE = re.compile(r"[Оо]тменят?\s*(?:се)?\b|се\s+отменят?\b")


def paragraphs(raw: list[str]) -> list[str]:
    """The lines of an issue joined into paragraphs: a new one at an empty line, a provision
    or a numbered item; a word broken at the line's end is put together."""
    out: list[str] = []
    new = True
    for x in raw:
        s = x.strip()
        if not s:
            new = True
            continue
        if new or re.match(r"^(?:§\s*\d|Чл\.|\(\d+\)|\d+\.\s|[а-я]\)\s|УКАЗ|ЗАКОН|РЕШЕНИЕ)", s):
            out.append(s)
        elif out[-1].endswith("-") and re.match(r"[а-я]", s):
            out[-1] = out[-1][:-1] + s
        else:
            out[-1] = f"{out[-1]} {s}"
        new = False
    return [normalize_inline(x) for x in out]


def read_text(text: str) -> dict[str, Any]:
    """What the sweep keeps of one issue's text."""
    raw = [designators(x) for x in raw_lines(text)]
    paras = paragraphs(raw)
    one = " ".join(paras)
    heads: dict[str, int] = {}
    for m in _HEAD_RE.finditer(one):
        t = " ".join(m.group(0).split())
        heads[t] = heads.get(t, 0) + 1
    repeals = []
    for k, p in enumerate(paras):
        if _REPEAL_RE.search(p) and re.search(
            r"[Зз]акон|[Кк]одекс|[Уу]каз", p + " ".join(paras[k + 1 : k + 3])
        ):
            tail = paras[k + 1 : k + 25] if p.rstrip().endswith(":") else []
            repeals.append(" | ".join([p[:900], *(x[:300] for x in tail)]))
    return {
        "acts": [nominative(b.title) for b in blocks(raw)],
        "heads": sorted(heads),
        "mentions": [{k: v for k, v in asdict(m).items() if k != "line"} for m in mentions(paras)],
        "repeals": repeals,
    }


def first_pages(pdf: Path, n: int = OCR_PAGES) -> str:
    """The OCR text of the first ``n`` pages of a scan."""
    from murtvi.bulk.ocr import ocr_texts  # noqa: PLC0415

    with tempfile.TemporaryDirectory() as d:
        cut = Path(d) / "first.pdf"
        got = subprocess.run(
            ["qpdf", str(pdf), "--pages", ".", f"1-{n}", "--", str(cut)],
            capture_output=True,
            check=False,
        )
        if not cut.exists():  # fewer pages than n, or a PDF qpdf cannot cut
            got = subprocess.run(
                ["qpdf", str(pdf), "--pages", ".", "1-z", "--", str(cut)],
                capture_output=True,
                check=False,
            )
        return "\n".join(ocr_texts(cut if cut.exists() and got.returncode in (0, 3) else pdf))


def sweep(
    rd: Reader,
    issues: Iterable[Issue],
    out: Path,
    texts: Path,
    *,
    text_of: Callable[[Path], str],
    ocr: Callable[[Path], str] | None = first_pages,
    budget_s: float | None = None,
    log: Callable[[str], None] = print,
) -> dict[str, int]:
    """Append one JSON line per issue PDF of 1989 – 2002 to ``out``, skipping the issues it
    has, and each issue's text (gzip) under ``texts``. The PDF's bytes are dropped after they
    are read."""
    done = set()
    if out.exists():
        for ln in out.read_text("utf-8").splitlines():
            if ln and not (d := json.loads(ln)).get("error"):
                done.add(d["id_obj"])
    texts.mkdir(parents=True, exist_ok=True)
    out.parent.mkdir(parents=True, exist_ok=True)
    stats = {"issues": 0, "acts": 0, "scans": 0, "errors": 0}
    t0 = time.monotonic()
    with out.open("a", encoding="utf-8") as fh:
        for i in issues:
            if not FIRST_YEAR <= i.year <= 2002 or i.id_obj in done:
                continue
            if budget_s is not None and time.monotonic() - t0 > budget_s:
                stats["stopped"] = 1
                break
            rec: dict[str, Any] = {"number": i.number, "year": i.year, "date": i.date,
                                   "id_obj": i.id_obj}  # fmt: skip
            path: Path | None = None
            try:
                atts = rd.files_of(i.id_obj, i.number)
                if not atts:
                    raise ValueError("the issue list gives no PDF for it")
                att = atts[0]
                f = rd.fx.get(dv.issue_pdf_url(att))
                if not f.content.startswith(b"%PDF"):
                    raise ValueError(f"idFileAtt={att} is not a PDF")
                path = rd.fx.store.path_for(f.sha256)
                rec |= {"id_file_att": att, "sha256": f.sha256}
                text = text_of(path)
                rec["text_layer"] = has_text_layer(text)
                if not rec["text_layer"]:
                    stats["scans"] += 1
                    text = ocr(path) if ocr is not None else ""
                    rec["ocr"] = True
                rec |= read_text(text)
                with gzip.open(texts / f"{i.year}-{i.number:03}-{i.id_obj}.txt.gz", "wt") as g:
                    g.write(text)
                stats["acts"] += len(rec["acts"])
            except Exception as exc:  # one issue that cannot be read is reported, not fatal
                rec["error"] = f"{type(exc).__name__}: {exc}"[:300]
                stats["errors"] += 1
                log(f"бр. {i.number}/{i.year}: {rec['error']}")
            finally:
                if path is not None:
                    path.unlink(missing_ok=True)
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
            fh.flush()
            stats["issues"] += 1
            if stats["issues"] % 25 == 0:
                log(f"{stats} at бр. {i.number}/{i.year}, {time.monotonic() - t0:.0f} s")
    return stats


__all__ = ["first_pages", "paragraphs", "read_text", "sweep"]
