# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The draft check on a small act: the state read from an export, and each instruction's fate."""

from __future__ import annotations

from typing import Any

from murtvi.draftcheck.check import check_ops, content_key, read_ops, reason_class
from murtvi.draftcheck.harness import sample, summary
from murtvi.draftcheck.state import day_before, state_from_export

DV = {"year": 2020, "number": 1, "date": "2020-01-01"}


def _v(text: str | None, frm: str, to: str | None = None, *, status: str = "live",
       cause: str = "enacted", lineage: int = 1) -> dict[str, Any]:  # fmt: skip
    v: dict[str, Any] = {
        "span": {"from": frm, **({"to": to} if to else {})},
        "status": status,
        "cause": {"type": cause, "dv": DV},
        "consolidation": "verbatim",
        "lineage": lineage,
    }
    if text is not None:
        v["text"] = text
    return v


def _unit(slug: str, path: list[dict[str, Any]], versions: list[dict[str, Any]],
          parent: str | None = None) -> dict[str, Any]:  # fmt: skip
    u: dict[str, Any] = {"slug": slug, "path": path, "label": slug, "versions": versions}
    if parent:
        u["parent"] = parent
    return u


A5 = {"t": "art", "n": 5}
A6 = {"t": "art", "n": 6}
ACT: dict[str, Any] = {
    "summary": {"slug": "x"},
    "units": [
        _unit("chl-5", [A5], [_v("", "2020-01-04")]),
        _unit("chl-5/al-1", [A5, {"t": "para", "n": 1}],
              [_v("Пробата се взема от компетентния орган.", "2020-01-04", lineage=2)], "chl-5"),
        _unit("chl-5/al-2", [A5, {"t": "para", "n": 2}],
              [_v("Стара редакция.", "2020-01-04", "2021-06-01", lineage=3),
               _v("Резултатът се съобщава в тридневен срок.", "2021-06-01", cause="amended",
                  lineage=3)], "chl-5"),
        _unit("chl-5/al-3", [A5, {"t": "para", "n": 3}],
              [_v("Отменена по-късно.", "2020-01-04", "2021-06-01", lineage=4),
               _v(None, "2021-06-01", status="repealed", cause="repealed", lineage=4)], "chl-5"),
        _unit("chl-5/al-4", [A5, {"t": "para", "n": 4}],
              [_v("Още не е в сила.", "2022-01-01", "2030-01-01", status="pending",
                  cause="inserted", lineage=6),
               _v("Още не е в сила.", "2030-01-01", cause="inserted", lineage=6)], "chl-5"),
        _unit("chl-6", [A6], [_v("Органът води регистър.", "2020-01-04", lineage=5)]),
    ],
}  # fmt: skip

DRAFT = [
    "З А К О Н",
    "за изменение и допълнение на Закона за пробата",
    "§ 1. В чл. 5 се правят следните изменения:",
    "1. В ал. 1 думите „компетентния орган“ се заменят с „инспектора“.",
    "2. В ал. 2 думите „петдневен срок“ се заменят със „седемдневен срок“.",
    "3. Алинея 3 се отменя.",
    "§ 2. В чл. 6 думата „регистър“ се заменя с „публичен регистър“.",
    "§ 3. В чл. 9 ал. 1 се отменя.",
]


def _check(day: str = "2026-01-01") -> list[Any]:
    state, _ = state_from_export(ACT, day_before(day))
    ops = read_ops(DRAFT, own=True, title="Закон за пробата", genitive="Закона за пробата",
                   aliases=[])  # fmt: skip
    return check_ops(state, ops, day)


def test_state_is_the_text_of_the_day() -> None:
    early, _ = state_from_export(ACT, "2021-01-01")
    assert early.nodes["chl-5/al-2"].text == "Стара редакция."
    assert early.nodes["chl-5/al-3"].status == "live"
    late, notes = state_from_export(ACT, "2026-01-01")
    assert late.nodes["chl-5/al-2"].text == "Резултатът се съобщава в тридневен срок."
    assert late.nodes["chl-5/al-3"].status == "repealed"
    # promulgated, not yet in force: not in the state, but named
    assert "chl-5/al-4" not in late.nodes and notes.pending == {"chl-5/al-4": "2030-01-01"}
    assert late.next_lineage == 6 and notes.units == 5 and notes.repealed == 1
    # nothing stood before the act
    assert not state_from_export(ACT, "2019-12-31")[0].nodes


def test_each_instruction_applies_or_says_why_not() -> None:
    res = {r.unit: r for r in _check()}
    assert len(res) == 5
    ok = res["§ 1, т. 1"]
    assert ok.state == "applied" and ok.old == "компетентния орган" and ok.reason is None
    missing = res["§ 1, т. 2"]
    assert missing.state == "not-applied"
    assert missing.reason is not None and missing.reason.startswith("text not found")
    # the words the drafter should have quoted stand beside the reason
    assert missing.found == "Резултатът се съобщава в тридневен срок."
    assert res["§ 1, т. 3"].state == "not-applied"  # repealed already
    assert res["§ 2"].state == "applied"
    gone = res["§ 3"]
    assert gone.state == "not-applied" and gone.found is None


def test_the_state_is_not_changed_by_a_check() -> None:
    state, _ = state_from_export(ACT, "2025-12-31")
    ops = read_ops(DRAFT, own=True, title="Закон за пробата", genitive="Закона за пробата",
                   aliases=[])  # fmt: skip
    first = [r.to_json() for r in check_ops(state, ops, "2026-01-01")]
    assert state.nodes["chl-5/al-1"].text == "Пробата се взема от компетентния орган."
    assert [r.to_json() for r in check_ops(state, ops, "2026-01-01")] == first


def test_reason_class_drops_the_words_of_the_case() -> None:
    a = reason_class("text not found: „петдневен срок“ in chl-5/al-2")
    b = reason_class("text not found: „в срок до 1 март“ in chl-142u/al-2/t-4")
    assert a == b == "text not found: „…“"
    assert reason_class("target chl-9/al-1 does not exist") == reason_class(
        "target pzr/par-3 does not exist"
    )


def test_an_instruction_is_found_again_whatever_its_section() -> None:
    ops = read_ops(DRAFT, own=True, title="Закон за пробата", genitive="Закона за пробата",
                   aliases=[])  # fmt: skip
    later = [x.replace("§ 2.", "§ 7.") for x in DRAFT]
    moved = read_ops(later, own=True, title="Закон за пробата", genitive="Закона за пробата",
                     aliases=[])  # fmt: skip
    assert [content_key(x.op) for x in ops] == [content_key(x.op) for x in moved]
    assert [x.op.unit for x in ops] != [x.op.unit for x in moved]


def test_summary_counts_a_false_alarm_only_against_what_was_adopted_and_applied() -> None:
    row = {"slug": "x", "parliament": 1, "idMat": 2, "short": "ЗИД на ЗП", "day": "2026-01-01",
           "bill": {"kind": "rtf", "importer": "council"},
           "draft": {"instructions": 4, "setBack": 0}}  # fmt: skip

    def ins(state: str, adopted: str, rebuilt: str | None, moved: bool = False) -> dict[str, Any]:
        return {"slug": "x", "parliament": 1, "idMat": 2, "day": "2026-01-01", "unit": state,
                "introduced": "2025-06-01", "kind": "replace-words", "state": state,
                "adopted": adopted, "rebuilt": rebuilt, "curated": False, "setBack": False,
                "movedAfter": ["бр. 5/2025"] if moved else [], "movedBefore": [],
                "reason_class": "text not found: „…“"}  # fmt: skip

    items = [
        ins("applied", "as-written", "engine"),
        ins("not-applied", "as-written", "engine"),  # the one false alarm
        ins("not-applied", "as-written", "engine", moved=True),  # the text moved: no truth
        ins("not-applied", "changed-or-dropped", None),  # the Assembly changed it: no truth
    ]
    text = summary([row], items, [], None)
    assert "**2**. Of them the check says „not applied“: **1** = **50.00%**" in text
    assert "## 3." in sample(items, 5) and "## 4." not in sample(items, 5)


def test_a_failure_that_is_ours_is_not_checked_and_never_not_applied() -> None:
    # a heading on a day that is not the export's own: the export has only the last heading
    draft = [*DRAFT[:2], "§ 1. В чл. 6 в заглавието думата „Регистри“ се заменя с „Регистър“."]
    state, notes = state_from_export(ACT, "2025-12-31")
    ops = read_ops(draft, own=True, title="Закон за пробата", genitive="Закона за пробата",
                   aliases=[])  # fmt: skip
    (res,) = check_ops(state, ops, "2026-01-01", pending=notes.pending)
    assert res.state == "not-checked" and res.unchecked == "heading"
    # on the export's own day the heading is the day's, and the failure stands
    (res,) = check_ops(state, ops, "2026-01-01", headings_exact=True)
    assert res.state == "not-applied"
    # a unit promulgated and not yet in force
    draft = [*DRAFT[:2], "§ 1. В чл. 5, ал. 4 думата „сила“ се заменя с „действие“."]
    ops = read_ops(draft, own=True, title="Закон за пробата", genitive="Закона за пробата",
                   aliases=[])  # fmt: skip
    (res,) = check_ops(state, ops, "2026-01-01", pending=notes.pending)
    assert res.state == "not-checked" and res.unchecked == "pending-unit"


def test_a_retroactive_law_is_set_aside_for_the_state_as_known_on_a_day() -> None:
    act = {"units": [_unit("chl-1", [{"t": "art", "n": 1}], [
        {**_v("Старо.", "2020-01-04", "2021-01-01"), "published": "2020-01-01"},
        # promulgated in March 2021 with effect from 1 January 2021
        {**_v("Ново.", "2021-01-01", cause="amended"), "published": "2021-03-10"},
    ])]}  # fmt: skip
    plain, _ = state_from_export(act, "2021-02-01")
    known, notes = state_from_export(act, "2021-02-01", as_known=True)
    assert plain.nodes["chl-1"].text == "Ново." and known.nodes["chl-1"].text == "Старо."
    assert notes.set_back == ["chl-1"]
    later, notes = state_from_export(act, "2021-04-01", as_known=True)
    assert later.nodes["chl-1"].text == "Ново." and not notes.set_back
