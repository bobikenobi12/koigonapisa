# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The day of a ruling (``Version.struckFrom``): a provision the Constitutional Court voided before
our text of its act starts shows the ruling's own day, every unit of a voided article has the ruling
for its cause, and the export stops when either is missing."""

from __future__ import annotations

from typing import Any

import pytest

from murtvi.amend.engine import ActState
from murtvi.amend.instructions import Instruction, Located, ops_for_act, split_instructions
from murtvi.export.aireview import fingerprint
from murtvi.export.build import _version, check_voided, put_rulings, seed_state
from murtvi.model import Act, DvIssue, Version
from murtvi.parse.ks import ks_ops
from murtvi.parse.seed import read_seed
from murtvi.parse.structure import parse_structure
from murtvi.timeline import History, Source, build_groups, ruling_day, run

SEED = """НАКАЗАТЕЛЕН КОДЕКС
Обн. ДВ. бр.26 от 2 Април 1968г., изм. ДВ. бр.98 от 1 Декември 2000г., \
изм. ДВ. бр.55 от 16 Юни 2026г.
Чл. 1. (1) Първа.
(2) Втора.
Чл. 2. (Нов - ДВ, бр. 51 от 2000 г., обявен за противоконституционен с РКС № 14 от 2000 г. - ДВ, \
бр. 98 от 2000 г.) (1) Длъжностно лице.
(2) Наказанието е глоба.
Чл. 3. Трета.
"""
START = "2026-06-20"
NAME = "Наказателния кодекс"


def source(sid: str, number: int, day: str, **kw: bool) -> Source:
    dv = DvIssue(year=int(day[:4]), number=number, date=day)
    title = "Решение № 9 от 7 юли 2026 г. по конституционно дело № 1 от 2026 г." if kw.get("ks") \
        else sid  # fmt: skip
    return Source(id=sid, title=title, short=sid, dv=dv, url="", sha256="", id_mat=0, **kw)


def history(rulings: dict[str, Any] | None = None) -> tuple[Source, History]:
    """The seed, a ruling on чл. 1, ал. 2 (ДВ, 10.07.2026), and a law that moves чл. 1."""
    doc = read_seed(SEED, type_word="КОДЕКС")
    start = source("seed-nk", 55, "2026-06-16", seed=True)
    st: ActState = seed_state(parse_structure(doc.lines)[0], doc, start)
    put_rulings("nk", st, rulings)
    ks = source("ks-9", 62, "2026-07-10", ks=True)
    law = source("zid-70", 70, "2026-08-04")
    void = ks_ops(
        ["РЕШИ:", f"Обявява за противоконституционна разпоредбата на чл. 1, ал. 2 от {NAME} (обн., "
         "ДВ, бр. 26 от 1968 г.).", "Председател: Павлина Панова"], [NAME])  # fmt: skip
    moved, _ = ops_for_act(
        split_instructions(["§ 1. Досегашният чл. 1 става чл. 1а."]), own=True,
        target_title="Наказателен кодекс")  # fmt: skip
    item = Instruction(path=(), text="", line=0)
    groups = [
        *build_groups(ks, [Located(o, item, item) for o in void], [], order0=0),
        *build_groups(law, moved, [], order0=1000),
    ]
    return start, run(st, start, START, groups)


def versions(hist: History, slug: str) -> list[Version]:
    return [_version(r, {}) for r in hist.versions[slug]]


def test_the_day_of_a_ruling_is_counted_as_that_of_a_law() -> None:
    # КС Решение № 7/2012 (ДВ бр. 49/2012) on КТ, and № 14/2000 (бр. 98/2000) on НК
    assert ruling_day("2012-06-29") == "2012-07-03"
    assert ruling_day("2000-12-01") == "2000-12-05"


def test_void_before_the_text_starts() -> None:
    words = "Решение № 14/2000 на Конституционния съд по к.д. № 12/2000 (ДВ, бр. 98/2000)."
    _, hist = history({"chl-2": words, "chl-2/al-1": words, "chl-2/al-2": words})
    for slug in ("chl-2", "chl-2/al-1", "chl-2/al-2"):
        (v,) = versions(hist, slug)
        assert (v.status, v.cause.type, v.cause.ruling) == ("voided", "ks-voided", words), slug
        assert v.cause.dv is not None and (v.cause.dv.number, v.cause.dv.year) == (98, 2000)
        assert (v.span.from_, v.struckFrom) == (START, "2000-12-05")
    assert all(v.struckFrom is None for v in versions(hist, "chl-3"))


def test_void_inside_our_history_and_moved_by_a_later_law() -> None:
    _, hist = history()
    live, void = versions(hist, "chl-1/al-2")
    assert (live.status, live.struckFrom) == ("live", None)
    assert void.status == "voided" and void.struckFrom == void.span.from_ == "2026-07-14"
    *_, moved = versions(hist, "chl-1a/al-2")
    assert (moved.status, moved.cause.type) == ("voided", "renumbered")
    assert (moved.span.from_, moved.struckFrom) == ("2026-08-08", None)


RULING = "Решение № 7/2012 на Конституционния съд по к.д. № 2/2012 (ДВ, бр. 49/2012)."


def act(struck_from: str | None = "2012-07-03", status: str = "voided", **cause: Any) -> Any:
    from types import SimpleNamespace as Space

    doc = {"type": "ks-voided", "ruling": RULING,
           "dv": {"year": 2012, "number": 49, "date": "2012-06-29"}, **cause}  # fmt: skip
    v = Version.model_validate({
        "span": {"from": "2026-11-03"}, "status": status,
        "cause": {k: x for k, x in doc.items() if x is not None},
        **({"struckFrom": struck_from} if struck_from else {}),
    })  # fmt: skip
    unit = Space(slug="chl-35/al-1/t-5", versions=[v], parallel=None)
    made: Act = Space(units=[unit], summary=Space(slug="kt"))  # type: ignore[assignment]
    return made


SEED_ISSUE = {"year": 2026, "number": 99, "date": "2026-10-30"}


def test_a_void_provision_with_its_ruling_passes() -> None:
    check_voided(act())
    check_voided(act(ruling="Решение № 7 от 26 юни 2012 г. по конституционно дело № 2 от 2012 г."))
    # printed the year after it was given
    check_voided(act("2011-01-21", ruling="Решение № 15/2010 (ДВ, бр. 5/2011)",
                     dv={"year": 2011, "number": 5, "date": "2011-01-17"}))  # fmt: skip
    # a ruling as new as the text: its day is the text's first
    check_voided(act("2026-11-03", ruling="Решение № 17/2026 (ДВ, бр. 99/2026)", dv=SEED_ISSUE))
    # moved by a later law
    check_voided(act(None, type="renumbered", ruling=None, dv=SEED_ISSUE))
    check_voided(act(None, "live", type="amended", ruling=None))


@pytest.mark.parametrize(
    ("made", "says"),
    [
        (act(None), "without the day of the ruling"),
        (act(type="seed"), "its cause is the starting text"),
        (act(ruling=None), "without a ruling and its issue"),
        (act(dv=None), "without a ruling and its issue"),
        (act("2026-11-03"), "its ruling from 2012-07-03"),
        (act("2026-11-03", dv=SEED_ISSUE), "is not the issue of"),
        (act("2026-11-03", dv=SEED_ISSUE, ruling="Решение № 7/2012"), "is not the issue of"),
        (act("2026-11-03", dv=SEED_ISSUE, ruling="Решение № 3/2026 (ДВ, бр. 20/2026)"),
         "is not the issue of"),
        (act(status="live", type="amended"), "its cause is amended"),
        (act(type="renumbered"), "its cause is renumbered"),
    ],
)  # fmt: skip
def test_the_export_stops(made: Act, says: str) -> None:
    with pytest.raises(ValueError, match=says):
        check_voided(made)


def test_a_verdict_does_not_rest_on_the_new_field() -> None:
    finding = {"asOf": "2026-12-28", "kind": "ks-voided", "tgt": {"act": "kt", "slug": "x"}}
    src = {
        "slug": "y",
        "versions": [{"span": {"from": "2000-01-01"}, "status": "live", "text": "t"}],
    }
    void = {"span": {"from": "2026-11-03"}, "status": "voided"}
    old = {"slug": "x", "versions": [{**void, "cause": {"type": "seed"}}]}
    now = {**void, "cause": {"type": "ks-voided"}, "struckFrom": "2012-07-03"}
    assert fingerprint(finding, src, old) == fingerprint(finding, src, {**old, "versions": [now]})
