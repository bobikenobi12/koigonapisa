# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Certify: the Python mirror predicts verdicts; the Lean kernel must confirm them."""

from __future__ import annotations

import datetime as dt
import json
import os
import shutil
from pathlib import Path
from typing import Any

import pytest

from murtvi.certify import run
from murtvi.certify import semantics as sem
from murtvi.certify.run import CertifyError, certify
from murtvi.config import repo_root

ART = lambda n, s=0: {"t": "art", "n": n, "s": s}  # noqa: E731
PARA = lambda n: {"t": "para", "n": n, "s": 0}  # noqa: E731


def ref(act: str, path: list[dict[str, Any]], label: str) -> dict[str, Any]:
    return {"act": act, "path": path, "label": label, "slug": label}


def version(frm: str, to: str | None, status: str, lineage: int) -> dict[str, Any]:
    v: dict[str, Any] = {"span": {"from": frm}, "status": status, "cause": {"type": "seed"},
                         "lineage": lineage}  # fmt: skip
    if to:
        v["span"]["to"] = to
    return v


def unit(path: list[dict[str, Any]], slug: str, versions: list[dict[str, Any]]) -> dict[str, Any]:
    return {"slug": slug, "path": path, "label": slug, "versions": versions}


def finding(fid: str, r: dict[str, Any], kind: str) -> dict[str, Any]:
    return {"id": fid, "act": r["src"]["act"], "reference": r["id"], "src": r["src"],
            "tgt": r["tgt"], "kind": kind, "tier": "probable", "asOf": "2026-12-10",
            "anchors": [], "explanation": {"bg": "-", "en": "-"}}  # fmt: skip


def summary(slug: str, short: str) -> dict[str, Any]:
    return {"slug": slug, "kind": "zakon", "title": slug, "short": short,
            "promulgated": {"year": 2001, "number": 1, "date": "2001-01-01"},
            "lastAmended": {"year": 2023, "number": 50, "date": "2023-06-28"},
            "consolidation": "complete",
            "health": {"score": 90, "references": 3,
                       "findings": {"proven": 0, "probable": 3, "signal": 0}}}  # fmt: skip


def fictional_export(tmp: Path) -> Path:
    zpp_ref = {"id": "r-basis", "src": ref("ppzpp", [ART(1)], "чл. 1 ППЗПП"),
               "tgt": ref("zpp", [ART(7)], "чл. 7 ЗПП"), "kind": "delegation",
               "quote": "чл. 7", "live": {"from": "2002-01-01"}, "intended": 70}  # fmt: skip
    renum = {"id": "r-renum", "src": ref("zpp", [ART(20)], "чл. 20 ЗПП"),
             "tgt": ref("zpp", [ART(9), PARA(3)], "чл. 9, ал. 3 ЗПП"), "kind": "explicit",
             "quote": "чл. 9, ал. 3", "live": {"from": "2010-01-01"}, "intended": 93}  # fmt: skip
    phantom = {"id": "r-phantom", "src": ref("zpp", [ART(5)], "чл. 5 ЗПП"),
               "tgt": ref("zpp", [ART(40)], "чл. 40 ЗПП"), "kind": "explicit",
               "quote": "чл. 40", "live": {"from": "2001-01-01"}}  # fmt: skip
    # in order: чл. 9, ал. 4 is in force; out of scope: an act outside the corpus, and the
    # act as a whole ("този закон"); a reference into an article no unit of which exists
    fine = {"id": "r-ok", "src": ref("zpp", [ART(21)], "чл. 21 ЗПП"),
            "tgt": ref("zpp", [ART(9), PARA(4)], "чл. 9, ал. 4 ЗПП"), "kind": "explicit",
            "quote": "чл. 9, ал. 4", "live": {"from": "2023-07-01"}}  # fmt: skip
    outside = {"id": "r-out", "src": ref("zpp", [ART(22)], "чл. 22 ЗПП"),
               "tgt": ref("zzd", [ART(45)], "чл. 45 ЗЗД"), "kind": "explicit",
               "quote": "чл. 45 ЗЗД", "live": {"from": "2001-01-01"}}  # fmt: skip
    whole = {"id": "r-act", "src": ref("zpp", [ART(23)], "чл. 23 ЗПП"),
             "tgt": ref("zpp", [], "ЗПП"), "kind": "self",
             "quote": "този закон", "live": {"from": "2001-01-01"}}  # fmt: skip
    zpp = {"summary": summary("zpp", "ЗПП"), "timeline": [],
           "units": [unit([ART(7)], "chl-7", [version("2001-01-01", "2020-03-01", "live", 70),
                                              version("2020-03-01", None, "repealed", 70)]),
                     unit([ART(9), PARA(3)], "chl-9/al-3",
                          [version("2001-01-01", "2023-07-01", "live", 93),
                           version("2023-07-01", None, "live", 94)]),
                     unit([ART(9), PARA(4)], "chl-9/al-4",
                          [version("2023-07-01", None, "live", 93)])],
           "references": [renum, phantom, fine, outside, whole],
           "findings": [finding("zpp-renum", renum, "misdirected"),
                        finding("zpp-phantom", phantom, "dangling")]}  # fmt: skip
    pp = {"summary": summary("ppzpp", "ППЗПП"), "timeline": [],
          "units": [unit([ART(1)], "chl-1", [version("2002-01-01", None, "live", 900)])],
          "references": [zpp_ref],
          "findings": [finding("ppzpp-basis", zpp_ref, "orphan-delegation")]}  # fmt: skip
    index = {"generatedAt": "2026-12-10T00:00:00Z", "asOf": "2026-12-10", "demo": True,
             "acts": [zpp["summary"], pp["summary"]],
             "totals": {"acts": 2, "references": 3, "proven": 0, "probable": 3,
                        "signal": 0}}  # fmt: skip
    (tmp / "acts").mkdir(parents=True)
    (tmp / "index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    for a in (zpp, pp):
        p = tmp / "acts" / f"{a['summary']['slug']}.json"  # type: ignore[index]
        p.write_text(json.dumps(a, ensure_ascii=False), encoding="utf-8")
    return tmp


def test_day_matches_lean_epoch() -> None:
    assert sem.day("1879-01-01") == 0
    assert sem.day("2026-12-10") - sem.day("1970-01-01") == 20797  # same as Date.lean


def test_mirror_predicts_and_mismatch_is_rejected(tmp_path: Path) -> None:
    exp = fictional_export(tmp_path / "export")
    em = certify(exp, tmp_path / "kernel", build=False)
    assert set(em.proofs) == {"zpp-renum", "zpp-phantom", "ppzpp-basis"}
    statement = em.proofs["zpp-renum"]["statement"]
    assert "brokenSince corpus r_zpp_renum (ymd " in statement
    assert statement.endswith(" = some (ymd 2023 7 1)")
    assert "orphanDelegation" in em.proofs["ppzpp-basis"]["source"]
    # Claiming a kind the data does not imply must fail loudly.
    act = json.loads((exp / "acts" / "zpp.json").read_text(encoding="utf-8"))
    act["findings"][1]["kind"] = "repealed"
    (exp / "acts" / "zpp.json").write_text(json.dumps(act, ensure_ascii=False), encoding="utf-8")
    with pytest.raises(CertifyError, match="data implies dangling"):
        certify(exp, tmp_path / "kernel", build=False)


def test_every_reference_gets_a_verdict_list(tmp_path: Path) -> None:
    exp = fictional_export(tmp_path / "export")
    em = certify(exp, tmp_path / "kernel", build=False)
    assert em.scope == {"r-out": "outside", "r-act": "act"}
    verdicts = {rid: p["verdict"] for rid, p in em.refs.items()}
    assert verdicts == {
        "r-ok": "ok",
        "r-renum": "defect:misdirected",
        "r-phantom": "defect:dangling",  # no unit of чл. 40: its key has no group
        "r-basis": "defect:repealed",
    }
    assert em.no_finding == []
    files = {p.name: t for p, t in em.files.items()}
    restated = files["ZppRefs0.lean"]
    assert "map_check_member parts_ok parts_asc" in restated
    assert "map_check_absent parts_ok" in restated
    assert "check corpus r asOf) =" in restated
    # the lists are decided next to their bucket, which they alone import besides the acts
    local = next(t for n, t in files.items() if n.endswith("R.lean") and "B" in n)
    assert "import Corpus.Facts" not in local and "by decide +kernel" in local
    assert "check ⟨acts, []⟩ r (ymd 2026 12 10)" in files["RefsAbsent.lean"]
    # a list that does not build leaves its references unchecked, and only those
    mod = em.refs["r-ok"]["module"]
    unchecked = run.drop_failed(em, {mod})
    assert set(unchecked) == {r for r, p in em.refs.items() if p["module"] == mod}
    assert run.drop_failed(em, set()) == {}


def test_failed_modules_are_read_from_lakes_log() -> None:
    log = (
        "✔ [3/9] Built Corpus.Acts (1.2s)\n"
        "✖ [7/9] Building Corpus.ZppB0R\n"
        "error: ././././Corpus/ZppB0R.lean:12:0: (kernel) declaration type mismatch, 'Corpus.rv1'\n"
        "Some required targets logged failures:\n- Corpus.ZppB0R\n"
    )
    assert run.failed_modules(log) >= {"Corpus.ZppB0R"}
    assert run.is_ref_module("Corpus.ZppB0R") and run.is_ref_module("Corpus.ZppRefs0")
    assert run.is_ref_module("Corpus.RefsAbsent")
    assert not run.is_ref_module("Corpus.ZppB0") and not run.is_ref_module("Corpus.Zpp")
    assert not run.is_ref_module("Corpus.ZppTl0") and not run.is_ref_module("Corpus.Facts")
    times = run.build_times(["✔ [3/9] Built Corpus.ZppB0R (2.5s)", "✔ Built Corpus.ZppB0 (40ms)"])
    assert any(t.startswith("verdict lists, local: 1 built, 2 s") for t in times)


@pytest.mark.skipif(
    shutil.which("lake") is None and not (Path.home() / ".elan/bin/lake").exists(),
    reason="Lean toolchain not installed",
)
@pytest.mark.skipif(
    not (os.environ.get("CI") or os.environ.get("MURTVI_LEAN")),
    reason="builds Lean: on CI, or locally with MURTVI_LEAN=1 (no Lean builds on dev machines)",
)
def test_kernel_confirms_every_finding(tmp_path: Path) -> None:
    exp = fictional_export(tmp_path / "export")
    kernel = tmp_path / "kernel"
    src = repo_root() / "kernel"
    shutil.copytree(src, kernel, ignore=shutil.ignore_patterns("Corpus"), symlinks=True)
    em = certify(exp, kernel, build=True, write=True)
    assert len(em.proofs) == 3
    out = json.loads((exp / "acts" / "zpp.json").read_text(encoding="utf-8"))
    proof = out["findings"][0]["proof"]
    assert proof["theorem"] == "Corpus.Zpp.f_zpp_renum"
    assert set(proof["axioms"]) <= {"propext", "Classical.choice", "Quot.sound"}
    assert out["findings"][0]["brokenSince"]["date"] == "2023-07-01"
    refs = {r["id"]: r["kernel"] for r in out["references"]}
    assert refs["r-ok"]["verdict"] == "ok"
    assert refs["r-ok"]["theorem"].startswith("Corpus.ZppRefs0.")
    assert refs["r-out"] == {"scope": "outside"} and refs["r-act"] == {"scope": "act"}
    k = out["summary"]["kernel"]
    assert (k["checked"], k["ok"], k["defect"], k["outOfScope"], k["unchecked"]) == (3, 1, 2, 2, 0)
    index = json.loads((exp / "index.json").read_text(encoding="utf-8"))
    assert index["acts"][0]["kernel"] == k


def test_a_seeded_act_is_unknown_before_its_seed() -> None:
    # НК starts from the Ministry of Justice's text in force on 2026-06-20: a citation of
    # it from 2016 is unchecked before that day, so it breaks no earlier than the seed
    from murtvi.certify import semantics as sem

    seed, repeal = sem.day("2026-06-20"), sem.day("2026-09-01")
    unit = ("nk", (("art", 159, 0, 0, ""),))
    rec = sem.Rec(unit, sem.Span(seed, repeal), "live", 1)
    gone = sem.Rec(unit, sem.Span(repeal, None), "repealed", 1)
    acts = (sem.ActRec("nk", sem.Span(sem.day("1968-05-01"), None), "inForce"),)
    corpus = sem.Corpus(acts, (rec, gone), frozenset({"nk"}))
    live = sem.Span(sem.day("2016-04-15"), None)
    ref = sem.Ref("r", ("zop", ()), unit, "explicit", sem.checkable(corpus, "nk", live), 1)
    assert sem.check(corpus, ref, sem.day("2020-01-01")) == "inactive"
    assert sem.first_break(corpus, ref) == repeal
    # not seeded: the act's own history is all there, "absent" before the unit is a defect
    plain = sem.Corpus(acts, (rec, gone))
    raw = sem.Ref("r", ("zop", ()), unit, "explicit", sem.checkable(plain, "nk", live), 1)
    assert sem.first_break(plain, raw) == sem.day("2016-04-15")
    # a citation that ended before the seed checks nothing
    old = sem.checkable(corpus, "nk", sem.Span(sem.day("2016-04-15"), sem.day("2020-01-01")))
    assert old.start == old.stop


def test_the_repeal_of_a_unit_that_took_the_cited_number_is_a_misdirection() -> None:
    # ЗСВ ПЗР § 8 "по чл. 164, ал. 2, 3 и 4" (2007): ДВ бр. 1/2011 § 44 inserts a new ал. 3
    # and makes the old ал. 3 and 4 into ал. 4 and 5; бр. 32/2022 § 26 repeals the new ал. 3
    from murtvi.certify import semantics as sem

    al3 = ("zsv", (("art", 164, 0, 0, ""), ("para", 3, 0, 0, "")))
    al4 = ("zsv", (("art", 164, 0, 0, ""), ("para", 4, 0, 0, "")))
    y2011, y2022 = sem.day("2011-01-04"), sem.day("2022-07-28")
    recs = (
        sem.Rec(al3, sem.Span(sem.day("2007-08-11"), y2011), "live", 1),
        sem.Rec(al3, sem.Span(y2011, y2022), "live", 2),  # the new ал. 3
        sem.Rec(al3, sem.Span(y2022, None), "repealed", 2),
        sem.Rec(al4, sem.Span(y2011, None), "live", 1),  # the old ал. 3, moved
    )
    acts = (sem.ActRec("zsv", sem.Span(sem.day("2007-08-11"), None), "inForce"),)
    c = sem.Corpus(acts, recs)
    ref = sem.Ref("r", ("zsv", ()), al3, "explicit", sem.Span(sem.day("2007-08-11"), None), 1)
    assert sem.check(c, ref, sem.day("2026-12-13")) == ("defect", "misdirected")
    assert sem.first_break(c, ref) == y2011
    # without an intended lineage, the repeal of whatever holds the number still counts
    plain = sem.Ref("r", ("zsv", ()), al3, "explicit", sem.Span(sem.day("2007-08-11"), None), None)
    assert sem.check(c, plain, sem.day("2026-12-13")) == ("defect", "repealed")


def test_of_two_units_with_one_number_the_one_in_force_holds_it() -> None:
    """ЗЗО чл. 40, ал. 1, т. 1, б. „г“: two units from 2003, the first repealed in 2008, the
    second in force until 2010."""
    from murtvi.certify import semantics as sem

    u = ("zzo", (("art", 40, 0, 0, ""), ("letter", 4, 0, 0, "")))
    y2003, y2008, y2010 = (sem.day(x) for x in ("2003-06-03", "2008-01-01", "2010-01-02"))
    recs = (
        sem.Rec(u, sem.Span(y2003, y2008), "live", 1),
        sem.Rec(u, sem.Span(y2008, None), "repealed", 1),
        sem.Rec(u, sem.Span(y2003, y2010), "live", 2),
    )
    acts = (sem.ActRec("zzo", sem.Span(sem.day("1998-01-01"), None), "inForce"),)

    def at(day: str, intended: int | None) -> sem.Verdict:
        ref = sem.Ref("r", ("y", ()), u, "explicit", sem.Span(y2003, None), intended)
        return sem.check(sem.Corpus(acts, recs), ref, sem.day(day))

    assert at("2005-01-01", None) == ("defect", "ambiguous")
    assert at("2009-01-01", None) == "ok"
    assert at("2009-01-01", 2) == "ok"
    # the words meant the repealed one: its repeal stands
    assert at("2009-01-01", 1) == ("defect", "repealed")
    assert at("2011-01-01", None) == ("defect", "repealed")


def _broken_since(
    live_from: str, runs: list[tuple[str, str | None, str]], as_of: str = "2026-12-28"
) -> tuple[str | None, str | None]:
    """(first broken day, broken since) of a citation of one unit with these records."""
    unit = ("x", (("art", 55, 2, 0, ""),))
    recs = tuple(
        sem.Rec(unit, sem.Span(sem.day(a), None if b is None else sem.day(b)), st, 1)  # type: ignore[arg-type]
        for a, b, st in runs
    )
    c = sem.Corpus((sem.ActRec("x", sem.Span(sem.day("1998-01-01"), None), "inForce"),), recs)
    ref = sem.Ref("r", ("y", ()), unit, "explicit", sem.Span(sem.day(live_from), None), None)

    def iso(n: int | None) -> str | None:
        return None if n is None else (sem.EPOCH + dt.timedelta(days=n)).isoformat()

    return iso(sem.first_break(c, ref)), iso(sem.broken_since(c, ref, sem.day(as_of)))


def test_broken_since_is_the_last_break_of_a_target_that_waited_and_worked() -> None:
    # ППЗДДС ПЗР § 3 → чл. 75, ал. 1: promulgated 19.12.2006, in force 1.01.2007, repealed by
    # ДВ бр. 116/2026
    assert _broken_since("2006-12-19", [
        ("2006-12-19", "2007-01-01", "pending"), ("2007-01-01", "2026-12-27", "live"),
        ("2026-12-27", None, "repealed")]) == ("2006-12-19", "2026-12-27")  # fmt: skip
    # ЗЗО ПЗР § 19м → чл. 55а, 55б; § 19н → чл. 55в, ал. 1: ДВ бр. 98/2010, repealed by 60/2012
    assert _broken_since("2010-12-14", [
        ("2010-12-14", "2011-01-01", "pending"), ("2011-01-01", "2012-08-07", "live"),
        ("2012-08-07", None, "repealed")]) == ("2010-12-14", "2012-08-07")  # fmt: skip
    # ЗМВР ПЗР § 30 → ЗСВ чл. 144, ал. 3: repealed, written anew in 2021, repealed again
    assert _broken_since("2014-07-01", [
        ("2009-01-01", "2015-02-24", "live"), ("2015-02-24", "2021-02-27", "repealed"),
        ("2021-02-27", "2022-07-27", "live"), ("2022-07-27", None, "repealed")]
    ) == ("2015-02-24", "2022-07-27")  # fmt: skip


def test_broken_since_stands_when_the_target_never_worked() -> None:
    # words in force retroactively, before the act that writes their target: the first day of
    # the citing text is right and does not move, however the target went on
    assert _broken_since("2006-01-01", [
        ("2006-06-01", "2007-01-01", "pending"), ("2007-01-01", None, "repealed")]
    ) == ("2006-01-01", "2006-01-01")  # fmt: skip
    # not yet in force on the day: broken since the words were written
    assert _broken_since("2026-12-01", [("2026-12-01", "2027-01-01", "pending"),
                                        ("2027-01-01", None, "live")]) == (
        "2026-12-01", "2026-12-01")  # fmt: skip
    # working on the day: broken since never
    assert _broken_since("2010-12-14", [
        ("2010-12-14", "2011-01-01", "pending"), ("2011-01-01", None, "live")]
    ) == ("2010-12-14", None)  # fmt: skip
