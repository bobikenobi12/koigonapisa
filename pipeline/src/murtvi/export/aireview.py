# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""AI review of findings against the official ДВ text (docs/REVIEW-AI.md).

Verdicts live in git, ``data/review/ai/<act>.jsonl`` (the citing act), one JSON object per
line::

    {"id": "<finding id>", "fingerprint": "<16 hex>", "verdict": "holds|false|unsettled",
     "reason": "…", "evidence": [{"dv": "ДВ бр. 86/2023", "quote": "…"}],
     "reviewer": "claude", "date": "2026-12-16"}

A later line for the same id supersedes an earlier one. A verdict is *current* when its
fingerprint is the finding's: a hash of the finding's kind, its target, the citing unit's text
on the finding's day and the target unit's versions (or, for a unit that does not exist, its
nearest ancestor's). When the export changes any of them the verdict goes stale and is ignored.

The export (:func:`apply`): a current „holds“ makes a finding that involves an automatic act
„Вероятно“ (never „Потвърдено от юрист“) and records ``review``; a curated finding only gets
``review``. „false“ moves the finding to the act's ``rejected`` list, out of the counts.
„unsettled“ moves nothing up or out; a finding whose standing verdict it is is never above a
signal („За проверка“), a curated act's too.

The second read (docs/REVIEW-AI.md §4) is another reader's, who does not see the first
verdict. Here it is only its outcome, ``data/review/ai2/<act>.jsonl``: id, fingerprint, ``read``,
verdict and date; the reasons and quotes are kept elsewhere. ``read`` is 2, or 3 for the read that
settles a disagreement, 4 and on for further ones, or 1 for a first read that has no line in the
first store. :func:`settle` says which verdict stands, :func:`firm` whether the readings carry
„Вероятно“; without that the finding is a signal. ``spent`` (the second store only): the citing
paragraph limits itself, in its own words, to a period that is over (``until``: its last day) or to
an act that is done. The
finding goes to ``rejected`` too, with that verdict, so it can be listed apart. ``review.reads`` and
``review.agree`` tell a finding two independent reads agree on from one read once.
"""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Callable, Iterable, Mapping
from functools import cache
from pathlib import Path
from typing import Any

from murtvi import config
from murtvi.amend.ai import provenance
from murtvi.export import wording
from murtvi.model import Act, Finding, Review, Unit

VERDICTS = ("holds", "false", "unsettled")
#: the second store's: also a broken reference of a provision that has run out
VERDICTS2 = (*VERDICTS, "spent")
REVIEWERS = ("claude",)
MAX_QUOTE = 200
FIELDS = {"id", "fingerprint", "verdict", "reason", "evidence", "reviewer", "date"}

#: a line of the second store; a „spent“ one also has ``until``, and one that answers the
#: „false“ reading before it ``answers``
FIELDS2 = {"id", "fingerprint", "read", "verdict", "date"}
#: the blind reads (1, 2), the one that settles a disagreement (3), and the further ones
READS = (1, 2, 3, 4, 5, 6)
#: the schema's largest ``review.reads``: more are given as this many
MAX_READS = 3

#: an automatic finding a review found to hold: what replaces the cap's sentence
AI_HOLDS_BG = wording.AI_HOLDS
AI_HOLDS_EN = (
    "Checked against the State Gazette text by an AI reviewer, not a lawyer: probable, never "
    "lawyer-confirmed."
)

LAPSED_BG = (
    "Срокът по този параграф е изтекъл. Не сме проверили дали предвиденото в него е изпълнено."
)
LAPSED_EN = (
    "The term set in this paragraph has passed. Whether what it requires was done has not been"
    " checked."
)

#: per citing act: finding id -> its verdict lines, oldest first
Verdicts = dict[str, dict[str, list[dict[str, Any]]]]


def review_dir() -> Path:
    env = os.environ.get("MURTVI_AI_REVIEW")
    return Path(env) if env else config.repo_root() / "data" / "review" / "ai"


def second_dir() -> Path:
    env = os.environ.get("MURTVI_AI_REVIEW2")
    return Path(env) if env else config.repo_root() / "data" / "review" / "ai2"


def lifted_file() -> Path:
    env = os.environ.get("MURTVI_AI_LIFTED")
    default = config.repo_root() / "data" / "review" / "broken-despite-rule.jsonl"
    return Path(env) if env else default


@cache
def _lifted(path: Path) -> dict[str, dict[str, Any]]:
    if not path.is_file():
        return {}
    rows = [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]
    return {v["id"]: v for v in rows}


def lifted(ref_id: str, rule: str, fp: Callable[[], str]) -> bool:
    """Whether two blind reads found the reference ``ref_id`` broken although ``rule`` calls it
    deliberate (docs/REVIEW-AI.md §5): an entry for this one problem, this rule and this
    fingerprint. A changed text or target voids the entry, and the rule applies again."""
    v = _lifted(lifted_file()).get(ref_id)
    return v is not None and v["rule"] == rule and v["fingerprint"] == fp()


# --------------------------------------------------------------------------- fingerprint


def _version_at(versions: list[dict[str, Any]], day: str) -> dict[str, Any] | None:
    for v in versions:
        span = v["span"]
        if span["from"] <= day and (span.get("to") is None or day < span["to"]):
            return v
    return None


def _text_key(v: dict[str, Any] | None) -> str:
    if v is None:
        return ""
    if v.get("text") is not None:
        return hashlib.sha256(str(v["text"]).encode("utf-8")).hexdigest()
    return str(v.get("textSha256") or "")


def nearest(units: Mapping[str, Any], slug: str) -> Any | None:
    """The unit at ``slug`` or, when the rebuild has none, its nearest ancestor."""
    parts = slug.split("/")
    while parts:
        u = units.get("/".join(parts))
        if u is not None:
            return u
        parts.pop()
    return None


def fingerprint(
    finding: Mapping[str, Any],
    src_unit: Mapping[str, Any] | None,
    tgt_unit: Mapping[str, Any] | None,
) -> str:
    """What a verdict on ``finding`` rests on, hashed. Units in export form (JSON dicts):
    ``src_unit`` the citing unit, ``tgt_unit`` the target unit or its nearest ancestor. Words of
    the second unit under a number (``Finding.parallel``) stand in that unit's text."""
    day = str(finding["asOf"])
    read = (finding.get("parallel") and src_unit and src_unit.get("parallel")) or (
        src_unit["versions"] if src_unit else []
    )
    citing = _version_at(list(read), day)
    target = (
        [
            [v["span"]["from"], v["span"].get("to"), v["status"], _text_key(v)]
            for v in tgt_unit["versions"]
        ]
        if tgt_unit
        else []
    )
    payload = {
        "kind": finding["kind"],
        "tgt": f"{finding['tgt']['act']}/{finding['tgt']['slug']}",
        "at": tgt_unit["slug"] if tgt_unit else None,
        "citing": _text_key(citing),
        "target": target,
    }
    blob = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]


def _unit_dict(u: Unit | Mapping[str, Any] | None) -> dict[str, Any] | None:
    if u is None:
        return None
    if isinstance(u, Unit):
        return u.model_dump(mode="json", by_alias=True, exclude_none=True)
    return dict(u)


def finding_fingerprint(
    f: Finding | Mapping[str, Any], units_of: Callable[[str], Mapping[str, Any] | None]
) -> str:
    """:func:`fingerprint` of a finding (model or export dict); ``units_of(act)``: that act's
    units by slug (models or dicts), or None when the act is not in the corpus."""
    fd = (
        f.model_dump(mode="json", by_alias=True, exclude_none=True) if isinstance(f, Finding) else f
    )
    src_units = units_of(fd["src"]["act"]) or {}
    tgt_units = units_of(fd["tgt"]["act"]) or {}
    return fingerprint(
        fd,
        _unit_dict(src_units.get(fd["src"]["slug"])),
        _unit_dict(nearest(tgt_units, fd["tgt"]["slug"])),
    )


# --------------------------------------------------------------------------- the store


def load(root: Path | None = None) -> Verdicts:
    """Every verdict line under ``root`` (default :func:`review_dir`); a line that is not a
    JSON object is skipped here (the validator reports it)."""
    root = root or review_dir()
    out: Verdicts = {}
    if not root.is_dir():
        return out
    for p in sorted(root.glob("*.jsonl")):
        act = p.stem
        for line in p.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            try:
                v = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(v, dict) and isinstance(v.get("id"), str):
                out.setdefault(act, {}).setdefault(v["id"], []).append(v)
    return out


def current(lines: Iterable[dict[str, Any]] | None, fp: str) -> dict[str, Any] | None:
    """The latest verdict line whose fingerprint is ``fp``, if the latest line overall has it
    (a newer line on another fingerprint means the finding was re-read since)."""
    last = None
    for v in lines or []:
        last = v
    if last is None or last.get("fingerprint") != fp or last.get("verdict") not in VERDICTS2:
        return None
    return last


def settle(
    first: dict[str, Any] | None,
    second: dict[str, Any] | None,
    third: dict[str, Any] | None,
    *later: dict[str, Any] | None,
) -> tuple[dict[str, Any] | None, int, bool | None]:
    """The verdict line that stands, how many reads there are, and whether they all agree
    (None with fewer than two). The third decides between two that do not agree, and a later one
    decides after it. Without a third nothing changes: the first stands."""
    reads = [v for v in (first, second, third, *later) if v is not None]
    if not reads:
        return None, 0, None
    agree = len({v["verdict"] for v in reads}) == 1 if len(reads) > 1 else None
    last = reads[-1]
    if agree is False and not any(v is not None for v in (third, *later)):
        return first, len(reads), agree
    # the outcome's line has no reason of its own: the first read's, when it says the same
    if "reason" not in last and first is not None and first["verdict"] == last["verdict"]:
        last = {**last, "reason": first.get("reason")}
    return last, len(reads), agree


def firm(*reads: dict[str, Any] | None) -> bool:
    """Whether the readings on the present text carry „Вероятно“: at least two hold, and none says
    „false“ unless a later one that holds answers it (``answers: "false"``: its reasons, kept with
    the others, take up what the „false“ one said). Reads in their order."""
    have = [v for v in reads if v is not None]
    if sum(v["verdict"] == "holds" for v in have) < 2:
        return False
    wrong = [n for n, v in enumerate(have) if v["verdict"] == "false"]
    return not wrong or any(
        v["verdict"] == "holds" and v.get("answers") == "false" for v in have[wrong[-1] + 1 :]
    )


def standing(
    first: list[dict[str, Any]] | None, second: list[dict[str, Any]] | None, fp: str
) -> dict[str, Any] | None:
    """The verdict of both stores on one finding as it is today (as :func:`apply` settles it)."""

    def of(n: int) -> dict[str, Any] | None:
        return current([v for v in second or [] if v.get("read") == n], fp)

    return settle(current(first, fp) or of(1), *(of(n) for n in READS[1:]))[0]


# --------------------------------------------------------------------------- the export


def _finder(
    lines_of: Mapping[str, list[dict[str, Any]]], ids: set[str]
) -> Callable[[str, str], dict[str, Any] | None]:
    """(finding id, fingerprint) -> its current line among ``lines_of``."""
    by_fp: dict[str, dict[str, Any]] = {}
    for fid, lines in lines_of.items():
        if fid not in ids and (v := current(lines, (lines or [{}])[-1].get("fingerprint", ""))):
            by_fp[v["fingerprint"]] = v
    return lambda fid, fp: current(lines_of[fid], fp) if fid in lines_of else by_fp.get(fp)


def _of_read(lines_of: Mapping[str, list[dict[str, Any]]], n: int) -> dict[str, Any]:
    out = {fid: [v for v in lines if v.get("read") == n] for fid, lines in lines_of.items()}
    return {fid: lines for fid, lines in out.items() if lines}


def apply(
    a: Act,
    verdicts: Verdicts,
    units_of: Callable[[str], Mapping[str, Any] | None],
    automatic: set[str],
    second: Verdicts | None = None,
) -> int:
    """Apply the current verdicts on ``a``'s findings (module doc); ``second``: the second
    store's lines. Returns how many findings changed (tier, review or list)."""
    mine = verdicts.get(a.summary.slug) or {}
    others = (second or {}).get(a.summary.slug) or {}
    if not mine and not others:
        return 0
    kept: list[Finding] = []
    rejected = list(a.rejected or [])
    changed = 0
    # a finding renumbered since its verdict (its id ends in the reference's ordinal in the
    # act, which moves when the act cites more: ЗВД ПЗР § 27, т. 4 „--r60“ → „--r126“ once the
    # laws cut from pre-2003 PDFs were built) keeps the verdict whose fingerprint it has; the
    # fingerprint is everything the verdict rests on. Ids still in use keep theirs only
    ids = {f.id for f in a.findings}
    one = _finder(mine, ids)
    zero, *more = (_finder(_of_read(others, n), ids) for n in READS)
    for f in a.findings:
        fp = finding_fingerprint(f, units_of)
        lines = [one(f.id, fp) or zero(f.id, fp), *(m(f.id, fp) for m in more)]
        v, reads, agree = settle(*lines)
        if v is None or v["verdict"] == "unsettled":
            # read against ДВ, and ДВ does not settle it (ЗМИП чл. 46, ал. 1, т. 5): not
            # „Вероятно“, whatever put it there
            if v is not None and f.tier == "probable":
                f.tier = "signal"
                changed += 1
            kept.append(f)
            continue
        f.review = Review(by="ai", date=v["date"], verdict=v["verdict"],
                          reason=v.get("reason") or None, until=v.get("until"),
                          lapsed=v.get("lapsed") or None,
                          reads=min(reads, MAX_READS) if reads > 1 else None,
                          agree=agree)  # fmt: skip
        changed += 1
        if v["verdict"] in ("false", "spent"):
            rejected.append(f)
            continue
        # a duty whose term has run out: whether it was carried out is not known, so the
        # finding stays, but never above a signal
        if v.get("lapsed"):
            f.tier = "signal"
            f.explanation.bg = f"{f.explanation.bg} {LAPSED_BG}"
            f.explanation.en = f"{f.explanation.en} {LAPSED_EN}"
            kept.append(f)
            continue
        # two readings that hold, and no „false“ one left unanswered (docs/REVIEW-AI.md §4)
        if second is not None and not firm(*lines):
            f.tier = "signal"
            kept.append(f)
            continue
        # a range member is a signal by design, whatever the reading (build: range)
        # nor one that rests on an AI-applied step (docs/AI-STEPS.md): never lifted
        if (
            {f.src.act, f.tgt.act} & automatic
            and f.tier == "signal"
            and not f.range
            and not provenance.capped(f)
            and f.kind != "act-repealed"  # no kernel proof: the cited act is not in the corpus
        ):
            f.tier = "probable"
            f.explanation.bg = _swap(f.explanation.bg, "bg")
            f.explanation.en = _swap(f.explanation.en, "en")
        kept.append(f)
    a.findings = kept
    a.rejected = rejected or None
    return changed


_CAP_EN = "The reference involves an automatically assembled act, so this is at most a signal."


def _swap(text: str, lang: str) -> str:
    if lang == "bg":
        return wording.lift(text, (wording.AUTOMATIC, *wording.AUTOMATIC_BEFORE), AI_HOLDS_BG)
    if _CAP_EN in text:
        return text.replace(_CAP_EN, AI_HOLDS_EN)
    return f"{text} {AI_HOLDS_EN}".strip()
