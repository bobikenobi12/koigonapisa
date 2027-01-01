# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""How good is the draft check? Measured on laws that were adopted (docs/DRAFT-CHECK.md).

Every amendment in ``data/registry/consolidation.yaml`` that carries a parliament.bg id was a
bill once. For each one:

1. the act's state the day before the law came into force, read back from the export
   (:func:`murtvi.draftcheck.state.state_from_export`);
2. the law as promulgated (its ДВ material), carried out on that state, and each instruction's
   outcome compared with the outcome the export's own rebuild recorded for it
   (``consolidation/<act>.json``): this says what a state read from the export loses;
3. the bill as introduced (parliament.bg), carried out on the same state, AI off: each
   instruction applied or not, and why not;
4. each instruction of the bill looked up in the law as adopted. An instruction adopted as
   written that the rebuild carried out was applicable: if the check says it is not, that is
   a false alarm.

Runs on GitHub Actions (``.github/workflows/draft-harness.yml``), never on a laptop. Bills
are fetched one request at a time and kept in a cache directory; a scanned PDF is counted,
not read (no OCR). A refusal by the server stops the fetching: nothing is worked around.

    python -m murtvi.draftcheck.harness --out <dir> --cache <dir> [--limit N] [--acts a,b]
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import subprocess
import sys
import traceback
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from murtvi import config
from murtvi.amend.instructions import Located, act_genitive
from murtvi.blast import bill_text, draft_lines
from murtvi.draftcheck.check import Result, check_ops, content_key, read_ops, reason_class
from murtvi.draftcheck.state import day_before, state_from_export, version_on
from murtvi.export.build import _rows_whole, act_forms, amends_by_title, load_recipes
from murtvi.legal.paths import path_slug
from murtvi.refs.registry import Registry, load_registry
from murtvi.sources import parliament
from murtvi.sources.dv import fetch_material
from murtvi.sources.fetcher import Fetcher
from murtvi.sources.http import FetchError, PoliteClient
from murtvi.store import RawStore

#: fewer Cyrillic letters than this in a PDF's text layer: a scan
MIN_LETTERS = 400


class NotFetchedError(RuntimeError):
    """Not in the cache, and fetching is off (``--no-fetch``, or after a refusal)."""


class RefusedError(RuntimeError):
    """The server did not give the file (a block, a bot check, an error page): stop fetching."""


# --------------------------------------------------------------------------- bills


def _letters(text: str) -> int:
    return sum(1 for c in text if "а" <= c.lower() <= "я")


def _looks_like_html(data: bytes) -> bool:
    head = data[:600].lstrip().lower()
    return head.startswith((b"<!doctype html", b"<html")) or b"captcha" in head


def _site_shell(data: bytes) -> bool:
    """parliament.bg answers a path it has no file for with its own front page, status 200
    (seen 1.01.2027 on /bills/43/502-01-96_ZID_ZEU.PDF): the file is missing, nobody was
    refused. Any other HTML in place of a file is taken for a refusal."""
    head = data[:3000]
    return b'name="author" content="parliament.bg"' in head and b"/assets/css/uikit" in head


def bill_files(rec: dict[str, Any]) -> list[str]:
    """The files of a bill: ``file_list`` (from the 42nd Assembly on), else ``static_file_rtf``
    and ``static_file`` (older bills, and the merged bills a committee writes)."""
    names = [str(f.get("FILENAME") or "") for f in rec.get("file_list") or []]
    names += [str(rec.get(k) or "") for k in ("static_file_rtf", "static_file")]
    return list(dict.fromkeys(n for n in names if n))


@dataclass
class BillStore:
    """Bills as fetched, kept between runs: ``bill/<id>.json`` (the API record),
    ``rtf/<id>.rtf.gz`` (an RTF bill as served), ``text/<id>.txt`` (the text layer of a PDF
    bill) and ``file/<id>.json`` (what the file was). A PDF's bytes are not kept: only whether
    it has a text layer, and the text."""

    root: Path
    client: PoliteClient | None = None
    fetch: bool = True
    sent: int = 0

    def _get(self, url: str) -> bytes:
        if self.client is None:
            self.client = PoliteClient()
        resp = self.client.request("GET", url)
        self.sent += 1
        if resp.status_code == 404:
            raise FileNotFoundError(url)
        if resp.status_code >= 400:
            raise RefusedError(f"GET {url} → HTTP {resp.status_code}")
        return resp.content

    def record(self, bill: int) -> dict[str, Any] | None:
        p = self.root / "bill" / f"{bill}.json"
        if not p.is_file():
            if not self.fetch:
                raise NotFetchedError(str(bill))
            raw = self._get(f"{parliament.BASE}/bill/{bill}")
            if _looks_like_html(raw):
                raise RefusedError(
                    f"bill {bill}: an HTML page in place of the record: {raw[:200]!r}"
                )
            json.loads(raw)
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(raw)
        d = json.loads(p.read_bytes())
        if isinstance(d, list):
            d = d[0] if d else {}
        return d if isinstance(d, dict) and d else None

    def file(self, bill: int, rec: dict[str, Any]) -> dict[str, Any]:
        """What the bill's file is (``kind``: rtf, pdf-text, pdf-scan, other, none, missing) and,
        for a file with text, where the text is."""
        meta_p = self.root / "file" / f"{bill}.json"
        names = bill_files(rec)
        if meta_p.is_file():
            meta: dict[str, Any] = json.loads(meta_p.read_text(encoding="utf-8"))
            # a record read before ``static_file`` was known as a place of files, or an RTF
            # kept only as the text an earlier reader made of it: look again
            stale = (meta["kind"] == "none" and names) or (
                meta["kind"] == "rtf" and not self._rtf(bill).is_file()
            )
            if not stale:
                return meta
        exts = sorted({n.rsplit(".", 1)[-1].lower() for n in names if "." in n})
        name = next((n for n in names if n.lower().endswith(".rtf")), None) or next(
            (n for n in names if n.lower().endswith(".pdf")), None
        )
        meta = {
            "names": names,
            "exts": exts,
            "name": name,
            "kind": "none" if not names else "other",
        }
        if name is not None:
            if not self.fetch:
                return {**meta, "kind": "not-fetched"}
            folder = rec.get("A_ns_folder") or name.split("-")[0]
            try:
                raw = self._get(f"https://www.parliament.bg/bills/{folder}/{name}")
            except FileNotFoundError:
                raw = b""
                meta["kind"] = "missing"
            if raw and _site_shell(raw):
                raw = b""
                meta["kind"] = "missing"
            if raw:
                if _looks_like_html(raw):
                    raise RefusedError(
                        f"bill {bill}: an HTML page in place of {name}: {raw[:200]!r}"
                    )
                try:
                    text = bill_text(raw, name)
                except subprocess.CalledProcessError:
                    text = ""  # a PDF pdftotext cannot open: counted with the scans
                letters = _letters(text)
                is_rtf = name.lower().endswith(".rtf")
                meta.update(
                    kind="rtf"
                    if is_rtf
                    else ("pdf-text" if letters >= MIN_LETTERS else "pdf-scan"),
                    bytes=len(raw),
                    sha256=hashlib.sha256(raw).hexdigest(),
                    letters=letters,
                )
                if is_rtf:
                    # the file itself: a better reader then reads it again without a fetch
                    self._rtf(bill).parent.mkdir(parents=True, exist_ok=True)
                    self._rtf(bill).write_bytes(gzip.compress(raw))
                elif letters >= MIN_LETTERS:
                    tp = self.root / "text" / f"{bill}.txt"
                    tp.parent.mkdir(parents=True, exist_ok=True)
                    tp.write_text(text, encoding="utf-8")
        meta_p.parent.mkdir(parents=True, exist_ok=True)
        meta_p.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")
        return meta

    def _rtf(self, bill: int) -> Path:
        return self.root / "rtf" / f"{bill}.rtf.gz"

    def text(self, bill: int) -> str | None:
        if self._rtf(bill).is_file():
            return bill_text(gzip.decompress(self._rtf(bill).read_bytes()), "bill.rtf")
        p = self.root / "text" / f"{bill}.txt"
        return p.read_text(encoding="utf-8") if p.is_file() else None


def importer(rec: dict[str, Any]) -> str:
    mps, cm = bool(rec.get("imp_list")), bool(rec.get("imp_list_min"))
    return "both" if mps and cm else "mps" if mps else "council" if cm else "unknown"


# --------------------------------------------------------------------------- one entry


def _log_key(op: dict[str, Any]) -> tuple[str, str, tuple[str, ...]]:
    return (op["unit"], op["kind"], tuple(t["slug"] for t in op.get("targets") or []))


def _loc_key(loc: Located) -> tuple[str, str, tuple[str, ...]]:
    return (loc.op.unit, loc.op.kind, tuple(path_slug(t) for t in loc.op.targets))


def _log_state(step: dict[str, Any] | None) -> str:
    """How the export's rebuild fared with a step: engine (its own rules), ai, failed, or
    absent (our bare reading of the law has an instruction the rebuild's log has not)."""
    if step is None:
        return "absent"
    if not step["ok"]:
        return "failed"
    return "ai" if step.get("by") == "ai" else "engine"


def standing(units: dict[str, dict[str, Any]], slugs: list[str], day: str) -> str | None:
    """How the first unit an instruction names stands in the export around ``day`` (the day
    the law comes into force); the nearest unit above it, when the export never had it."""
    if not slugs:
        return None
    slug = slugs[0]
    u = units.get(slug)
    up = ""
    while u is None and "/" in slug:
        slug = slug.rsplit("/", 1)[0]
        u, up = units.get(slug), "above: "
    if u is None:
        return "never in the export"
    v = version_on(u["versions"], day_before(day))
    that_day = any(x["span"]["from"] == day for x in u["versions"])
    if v is None:
        if that_day:
            return up + "begins that day"
        later = any(x["span"]["from"] > day for x in u["versions"])
        return up + ("begins later" if later else "gone")
    if v["status"] == "pending":
        return up + "promulgated, not yet in force"
    return up + str(v["status"]) + (", changes that day" if that_day else "")


def _norm(s: str | None) -> str:
    return " ".join((s or "").replace("“", "").replace("„", "").split()).lower()


def cause(x: dict[str, Any]) -> str:
    """Why an instruction that was applicable did not apply on the state read from the export,
    as far as the export itself can say."""
    where = str(x.get("standing") or "")
    if x.get("curated"):
        return "the rebuild reads ДВ otherwise than written (a curated reading)"
    if "not yet in force" in where:
        return "the unit is promulgated, not yet in force the day before"
    if "begins that day" in where:
        return "the unit is made the same day (this law or another)"
    if "begins later" in where:
        return "the unit is made on a later day of the same law"
    if x.get("heading"):
        return "a heading: the export keeps only the last one"
    if x.get("new") and _norm(x["new"]) in _norm(x.get("found")):
        return "the state already has the new words"
    if "changes that day" in where:
        return "another change to the unit is in force the same day"
    return "other: " + str(x.get("reasonClass") or x.get("reason_class") or x.get("reason"))


@dataclass
class Entry:
    slug: str
    parliament: int
    id_mat: int
    short: str
    title: str = ""
    row: dict[str, Any] = field(default_factory=dict)
    instructions: list[dict[str, Any]] = field(default_factory=list)
    enacted: list[dict[str, Any]] = field(default_factory=list)


def evaluate(
    e: Entry,
    *,
    export: Path,
    registry: Registry,
    fetcher: Fetcher,
    bills: BillStore,
    rows_whole: dict[int, Any],
) -> None:
    """Fill ``e.row`` (one line of ``bills.jsonl``), ``e.instructions`` and ``e.enacted``."""
    row = e.row
    row.update(slug=e.slug, parliament=e.parliament, idMat=e.id_mat, short=e.short)
    try:
        rec = bills.record(e.parliament)
    except NotFetchedError:
        rec, row["bill"] = None, {"kind": "not-fetched"}
    meta: dict[str, Any] = {"kind": "no-record"}
    if rec is not None:
        meta = bills.file(e.parliament, rec)
        row["bill"] = {
            "sign": rec.get("L_Act_sign"),
            "title": rec.get("L_ActL_title"),
            "date": str(rec.get("L_Act_date") or "")[:10],
            "importer": importer(rec),
            "merged": bool(rec.get("union_list")),
            "exts": meta.get("exts"),
            "kind": meta["kind"],
            "letters": meta.get("letters"),
            "bytes": meta.get("bytes"),
        }
    else:
        row.setdefault("bill", {"kind": "no-record"})
    act_p, cons_p = export / "acts" / f"{e.slug}.json", export / "consolidation" / f"{e.slug}.json"
    if not act_p.is_file() or not cons_p.is_file():
        row["skip"] = "the act is not in the export"
        return
    cons = json.loads(cons_p.read_text(encoding="utf-8"))
    if cons.get("unknownBase"):
        row["skip"] = "the act's first text is not known (unknownBase)"
        return
    log = [s for s in cons["steps"] if s["url"].endswith(f"idMat={e.id_mat}")]
    if not log:
        row["skip"] = "the export has no step of this law on the act"
        return
    # a law's §§ may come into force on several days (one of them years back, or a year
    # ahead): the law is read on the day most of its steps on this act have; the steps of
    # its other days are carried out too, and counted apart („later day“ below)
    days = Counter(str(s["inForce"]) for s in log)
    day = min(days, key=lambda d: (-days[d], d))
    row["day"] = day
    row["days"] = len({s["inForce"] for s in log})
    act = json.loads(act_p.read_text(encoding="utf-8"))
    state, notes = state_from_export(
        act,
        day_before(day),
        seeded=bool(cons.get("seed")),
        whole_annexes=cons.get("annexes") != "not-modelled",
    )
    row["state"] = {
        "units": notes.units,
        "pending": len(notes.pending),
        "parallel": len(notes.parallel),
        "wordless": notes.wordless,
    }
    units = {u["slug"]: u for u in act["units"]}
    ract = registry.get(e.slug)
    gen = ract.genitive or act_genitive(ract.title)
    names = sorted({gen, act_genitive(ract.title), *act_forms(ract)}, key=len, reverse=True)

    def read(lines: list[str], title: str) -> list[Located]:
        return read_ops(
            lines,
            own=amends_by_title(title, names),
            title=ract.title,
            genitive=gen,
            aliases=names,
        )

    # -- the law as promulgated, on the state read from the export
    _, mat = fetch_material(fetcher, e.id_mat, rows_whole=rows_whole.get(e.id_mat, False))
    law = read(mat.lines, e.title or mat.title)
    law_res = check_ops(state, law, day)
    by_key: dict[tuple[str, str, tuple[str, ...]], list[dict[str, Any]]] = {}
    for s in log:
        by_key.setdefault(_log_key(s["op"]), []).append(s)
    law_by_content: dict[Any, tuple[str, Result, bool, bool]] = {}
    for loc, res in zip(law, law_res, strict=True):
        hits = by_key.get(_loc_key(loc)) or []
        step = hits.pop(0) if hits else None
        rebuilt = _log_state(step)
        e.enacted.append(
            {
                "slug": e.slug,
                "parliament": e.parliament,
                "idMat": e.id_mat,
                "unit": loc.op.unit,
                "kind": loc.op.kind,
                "targets": res.target_slugs,
                "here": res.state,
                "reason": res.reason,
                "reasonClass": res.reason_class,
                "notes": res.notes,
                "rebuilt": rebuilt,
                "rebuiltReason": step.get("reason") if step else None,
                "curated": step is not None
                and (_norm(step["op"].get("old")), _norm(step["op"].get("new")))
                != (_norm(loc.op.old), _norm(loc.op.new)),
                "heading": loc.op.heading,
                "new": loc.op.new,
                "standing": standing(units, res.target_slugs, day),
                "onDay": step is not None and step["inForce"] == day,
                "scope": step.get("scope") if step else None,
                "raw": res.raw,
                "found": res.found,
            }
        )
        last = e.enacted[-1]
        law_by_content.setdefault(
            content_key(loc.op), (rebuilt, res, bool(last["curated"]), bool(last["onDay"]))
        )
    row["enacted"] = {
        "read": len(law),
        "logSteps": len(log),
        "logUnmatched": sum(len(v) for v in by_key.values()),
    }

    # -- the bill as introduced
    text = bills.text(e.parliament)
    if text is None:
        return
    bill = read(draft_lines(text), str((rec or {}).get("L_ActL_title") or ""))
    res_bill = check_ops(state, bill, day)
    counts = Counter(r.state for r in res_bill)
    row["draft"] = {"instructions": len(bill), **counts}
    for loc, res in zip(bill, res_bill, strict=True):
        same = law_by_content.get(content_key(loc.op))
        # the law's instructions on the same units, for reading a case against ДВ
        near = [
            x.op.raw[:300]
            for x in law
            if set(path_slug(t) for t in x.op.targets) & set(res.target_slugs)
        ][:3]
        e.instructions.append(
            {
                "slug": e.slug,
                "parliament": e.parliament,
                "sign": (rec or {}).get("L_Act_sign"),
                "idMat": e.id_mat,
                "day": day,
                **res.to_json(),
                "adopted": "as-written" if same else "changed-or-dropped",
                "rebuilt": same[0] if same else None,
                "lawHere": same[1].state if same else None,
                "curated": bool(same and same[2]),
                "onDay": bool(same and same[3]),
                "heading": loc.op.heading,
                "standing": standing(units, res.target_slugs, day),
                "dvSameUnits": near if not same else None,
            }
        )


# --------------------------------------------------------------------------- summary


def _table(title: str, counter: Counter[str], total: int | None = None) -> list[str]:
    total = total if total is not None else sum(counter.values())
    out = [f"### {title}", "", "| | n | share |", "|---|---:|---:|"]
    for k, n in counter.most_common():
        out.append(f"| {k} | {n} | {100 * n / total:.1f}% |" if total else f"| {k} | {n} | |")
    return [*out, f"| **all** | **{total}** | |", ""]


def summary(rows: list[dict[str, Any]], ins: list[dict[str, Any]], law: list[dict[str, Any]],
            stopped: str | None) -> str:  # fmt: skip
    out = ["# Draft check: the harness", ""]
    if stopped:
        out += [f"**Fetching stopped: {stopped}. The numbers below are of what was fetched.**", ""]
    zid = sum(1 for r in rows if str(r["short"]).startswith("ЗИД"))
    uniq = {r["parliament"]: r for r in rows}
    out += [
        f"Amendment entries with a parliament id: **{len(rows)}** ({zid} „ЗИД на …“), "
        f"{len(uniq)} different bills, {len({r['slug'] for r in rows})} acts.",
        "",
    ]
    kinds = Counter(str(r["bill"].get("kind")) for r in uniq.values())
    out += _table("Bill files (one per bill)", kinds)
    by_imp: Counter[str] = Counter(
        f"{r['bill'].get('importer')}: {r['bill'].get('kind')}" for r in uniq.values()
    )
    out += _table("By who introduced it", by_imp)
    out += _table(
        "Entries not measured, and why", Counter(str(r["skip"]) for r in rows if "skip" in r)
    )
    out += _table(
        "Entries with an error", Counter(str(r["error"])[:90] for r in rows if "error" in r)
    )

    out += ["## The state read from the export, tested on the laws as promulgated", ""]
    on_day = [x for x in law if x["rebuilt"] == "engine" and x["onDay"]]
    ok = sum(1 for x in on_day if x["here"] in ("applied", "applied-note"))
    out += [
        f"Instructions of the promulgated laws read: {len(law)}. Carried out by the engine's own "
        f"rules in the export's rebuild, on the law's first day: **{len(on_day)}**; of them "
        f"carried out on the state read from the export: **{ok}** "
        f"({100 * ok / len(on_day):.2f}%)."
        if on_day
        else "No instruction to compare.",
        "",
    ]
    fates = Counter(
        f"{x['rebuilt']}{'' if x['onDay'] else ' (later day)'} → {x['here']}" for x in law
    )
    out += _table("Law's instruction: rebuild → here", fates)
    lost = [x for x in on_day if x["here"] not in ("applied", "applied-note")]
    out += _table("Carried out in the rebuild, not here: reason",
                  Counter(str(x["reasonClass"] or x["reason"]) for x in lost))  # fmt: skip
    out += _table("Carried out in the rebuild, not here: cause", Counter(cause(x) for x in lost))

    out += ["## The bills as introduced", ""]
    read_rows = [r for r in rows if "draft" in r]
    out += [
        f"Entries whose bill has text and was carried out: **{len(read_rows)}** "
        f"({len({r['parliament'] for r in read_rows})} bills). Instructions: **{len(ins)}**.",
        "",
    ]
    out += _table("Instructions by state", Counter(x["state"] for x in ins))
    na = [x for x in ins if x["state"] == "not-applied"]
    out += _table("Not applied: reason", Counter(str(x.get("reason_class")) for x in na))
    out += _table(
        "Not read: kind", Counter(str(x["kind"]) for x in ins if x["state"] == "not-read")
    )
    out += _table("Instruction by state and what became of it in the law", Counter(
        f"{x['state']} | {x['adopted']}" + (f", rebuild: {x['rebuilt']}" if x["rebuilt"] else "")
        for x in ins))  # fmt: skip
    truth = [
        x for x in ins if x["adopted"] == "as-written" and x["rebuilt"] == "engine" and x["onDay"]
    ]
    plain = [x for x in truth if not x.get("curated")]
    fa = [x for x in truth if x["state"] == "not-applied"]
    out += ["### False alarms", ""]
    if truth:
        out += [
            f"Instructions adopted as written that the rebuild carried out by its own rules, on "
            f"the law's main day (applicable, by what happened): **{len(truth)}**. Of them the "
            f"check says „not "
            f"applied“: **{len(fa)}** = **{100 * len(fa) / len(truth):.2f}%**.",
            "",
        ]
        fa_plain = [x for x in plain if x["state"] == "not-applied"]
        out += [
            f"Leaving out the instructions the rebuild reads otherwise than ДВ prints them "
            f"(a curated reading: the check is right to stop at them): {len(fa_plain)} of "
            f"{len(plain)} = **{100 * len(fa_plain) / max(1, len(plain)):.2f}%**.",
            "",
        ]
        out += _table("False alarms: reason", Counter(str(x.get("reason_class")) for x in fa))
        out += _table("False alarms: cause", Counter(cause(x) for x in fa))
        out += _table("False alarms: the same instruction of the law on this state",
                      Counter(str(x["lawHere"]) for x in fa))  # fmt: skip
    return "\n".join(out) + "\n"


def sample(ins: list[dict[str, Any]], n: int) -> str:
    """``n`` instructions the check did not apply, for reading against ДВ: spread over the
    reasons, picked by a hash so that a rerun picks the same ones."""
    na = [x for x in ins if x["state"] == "not-applied"]

    def h(x: dict[str, Any]) -> str:
        return hashlib.sha256(f"{x['slug']}|{x['parliament']}|{x['unit']}".encode()).hexdigest()

    by: dict[str, list[dict[str, Any]]] = {}
    for x in sorted(na, key=h):
        by.setdefault(str(x.get("reason_class")), []).append(x)
    picked: list[dict[str, Any]] = []
    while len(picked) < n and any(by.values()):
        for why in sorted(by, key=lambda w: -len(by[w])):
            if by[why] and len(picked) < n:
                picked.append(by[why].pop(0))
    out = [f"# {len(picked)} instructions not applied, to read against ДВ", ""]
    for k, x in enumerate(picked, 1):
        out += [
            f"## {k}. {x['slug']} · bill {x.get('sign')} ({x['parliament']}) · {x['unit']}",
            "",
            f"- ДВ: https://dv.parliament.bg/DVWeb/showMaterialDV.jsp?idMat={x['idMat']}",
            f"- bill: https://www.parliament.bg/bg/bills/ID/{x['parliament']}",
            f"- state of {x['slug']} the day before {x['day']}",
            f"- instruction: {x.get('raw')}",
            f"- kind: {x['kind']}; targets: {', '.join(x.get('targets') or [])}",
            f"- looked for: {x.get('old')!r}; puts: {x.get('new')!r}",
            f"- reason: {x.get('reason')}",
            f"- stands there: {x.get('found')!r}",
            f"- in the law: {x['adopted']}; rebuild: {x.get('rebuilt')}; "
            f"the law's instruction here: {x.get('lawHere')}",
            f"- the unit in the export: {x.get('standing')}; cause: {cause(x)}",
            *[f"- ДВ on the same unit: {r}" for r in x.get("dvSameUnits") or []],
            "",
        ]
    return "\n".join(out) + "\n"


# --------------------------------------------------------------------------- run


def entries(acts: set[str] | None) -> list[Entry]:
    out = []
    for slug, recipe in load_recipes().items():
        if acts and slug not in acts:
            continue
        for am in recipe.amendments:
            # a recipe may say „parliament: None“ in words: only a number is an id
            if str(am.get("parliament") or "").isdigit() and am.get("idMat"):
                out.append(
                    Entry(
                        slug,
                        int(am["parliament"]),
                        int(am["idMat"]),
                        str(am.get("short") or ""),
                        str(am.get("act") or ""),
                    )
                )
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n", maxsplit=1)[0])
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--cache", type=Path, required=True, help="bills as fetched, kept between runs")
    ap.add_argument("--limit", type=int, default=0, help="only the first N entries (0: all)")
    ap.add_argument("--acts", default="", help="only these acts, comma-separated")
    ap.add_argument("--no-fetch", action="store_true", help="read the cache only")
    ap.add_argument("--sample", type=int, default=60)
    a = ap.parse_args(argv)
    todo = entries({x for x in a.acts.split(",") if x} or None)
    if a.limit:
        todo = todo[: a.limit]
    a.out.mkdir(parents=True, exist_ok=True)
    registry = load_registry()
    fetcher = Fetcher(RawStore(config.raw_dir()), config.manifests_dir(), refetch_missing=True)
    bills = BillStore(a.cache, fetch=not a.no_fetch)
    rows_whole = dict(_rows_whole())
    export = config.data_dir() / "export"
    stopped: str | None = None
    for k, e in enumerate(todo):
        try:
            evaluate(e, export=export, registry=registry, fetcher=fetcher, bills=bills,
                     rows_whole=rows_whole)  # fmt: skip
        except (RefusedError, FetchError) as exc:
            # a block or a bot check: nothing is worked around. What is in the cache is
            # still measured; nothing more is asked of the server
            stopped = stopped or str(exc)
            bills.fetch = False
            e.row.update(slug=e.slug, parliament=e.parliament, idMat=e.id_mat, short=e.short)
            e.row.setdefault("bill", {"kind": "not-fetched"})
            e.row["error"] = "fetch refused"
        except Exception as exc:
            e.row.update(slug=e.slug, parliament=e.parliament, idMat=e.id_mat, short=e.short)
            e.row.setdefault("bill", {"kind": "no-record"})
            e.row["error"] = f"{type(exc).__name__}: {exc}"[:300]
            e.row["trace"] = traceback.format_exc()[-1500:]
        if k % 25 == 0:
            print(f"{k}/{len(todo)} {e.slug} {e.parliament} sent={bills.sent}", file=sys.stderr)
    rows = [e.row for e in todo]
    ins = [x for e in todo for x in e.instructions]
    law = [x for e in todo for x in e.enacted]
    for name, items in (("bills", rows), ("instructions", ins), ("enacted", law)):
        with (a.out / f"{name}.jsonl").open("w", encoding="utf-8") as fh:
            for x in items:
                fh.write(json.dumps(x, ensure_ascii=False) + "\n")
    text = summary(rows, ins, law, stopped)
    (a.out / "summary.md").write_text(text, encoding="utf-8")
    (a.out / "sample.md").write_text(sample(ins, a.sample), encoding="utf-8")
    print(text)
    return 3 if stopped else 0


__all__ = ["BillStore", "Entry", "evaluate", "main", "reason_class", "sample", "summary"]

if __name__ == "__main__":
    raise SystemExit(main())
