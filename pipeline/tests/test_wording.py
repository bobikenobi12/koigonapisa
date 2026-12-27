# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The Bulgarian sentences of a finding: every one the pipeline can write goes through the
site's banned patterns, holds no Latin-letter word outside a quotation, and agrees with the
kind of unit it speaks of."""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from pathlib import Path
from typing import get_args

import pytest

from murtvi.export import wording as w
from murtvi.export.build import DELIBERATE_REASON, KIND_BG
from murtvi.model import CauseType, DefectKind, Segment, SegType

HERE = Path(__file__).parent
BANNED = json.loads((HERE / "fixtures/style-banned.json").read_text(encoding="utf-8"))["banned"]
STYLE = HERE.parents[1] / "apps/web/lib/glossary/style.json"
DV = w.issue(12, 2014)
KS = "Решение № 3 на Конституционния съд от 5 април 2016 г."

PATHS: dict[str, tuple[Segment, ...]] = {
    t: (Segment(t="art", n=5), Segment(t=t, n=2)) for t in get_args(SegType)
}
PATHS["act"] = ()


def sentences() -> Iterator[tuple[str, str]]:
    a, b = "чл. 5, ал. 2 от ЗДвП", "§ 3 от ПЗР на ЗЗД"
    yield "cites", w.start(w.cites(a, b))
    for t, p in PATHS.items():
        yield f"dangling {t}", w.dangling(p)
        yield f"absent {t}", w.absent(p, "2026-12-19")
        yield f"not repealed {t}", w.not_repealed_but_gone(p, "2023-07-01")
        yield f"gone {t}", w.gone(p, "2023-07-01", DV)
        for by, note in ((None, False), (DV, False), (DV, True)):
            yield f"repealed {t} {by} {note}", w.repealed(p, by, note)
        yield f"voided {t}", w.voided(p, KS, DV)
        yield f"voided, no ruling {t}", w.voided(p, None, None)
        yield f"pending {t}", w.pending(p)
        for change in get_args(CauseType):
            yield f"fact {change} {t}", w.fact_changed(b, p, change, DV)
        yield f"fact created {t}", w.fact_created(b, p, DV, "2014-02-11", "Срокът е три дни")
        yield f"fact gone {t}", w.fact_gone(b, p, a, DV)
    yield "number given away", w.number_given_away(a, DV)
    yield "new text", w.new_text_without(a, DV)
    yield "text now", w.text_now(b)
    yield "leads nowhere", w.LEADS_NOWHERE
    yield "another text", w.ANOTHER_TEXT_THEN
    yield "update", w.PROBABLY_NEEDS_UPDATE
    yield "renumbered", w.renumbered_to(b, None, None)
    yield "renumbered since", w.renumbered_to(b, "2023-07-01", DV)
    yield "changed since", w.changed_since("2023-07-01", DV)
    yield "two", w.two_hold_it(None)
    yield "two with texts", w.two_hold_it((w.Holder(None, "Редът се"), w.Holder(DV, "Срокът е")))
    yield "which of two", w.WHICH_OF_TWO
    for kind in get_args(DefectKind):
        if kind in KIND_BG:
            yield f"other {kind}", w.other(KIND_BG[kind])
    yield "seed", w.seed("ЗДвП", "2023-07-01", "Министерство на вътрешните работи (mvr.bg)")
    yield "before seed", w.before_seed("ЗДвП", "2023-07-01")
    yield "unknown base", w.unknown_base("ЗДвП", DV)
    yield "range", w.in_range("чл. 164, ал. 1 – 7")
    for name in ("AMBIGUOUS_PARA", "LOST_DASH", "PARTIAL", "DERIVED", "VERBATIM", "UNREVIEWED",
                 "AUTOMATIC", "AI_STEP", "AI_HOLDS", "CONFIRMED"):  # fmt: skip
        yield name, getattr(w, name)
    for rule, (bg, _) in DELIBERATE_REASON.items():
        yield f"deliberate {rule}", bg
    yield "fact never", w.fact_never(b)


ALL = dict(sentences())


def _own_words(text: str) -> str:
    """Without what is quoted: a law's own words are not ours. „Държавен вестник“ stays."""
    return re.sub(r"„(?!Държавен вестник“)[^„“]*“", "„“", text)


@pytest.mark.parametrize("name", ALL)
def test_a_sentence_keeps_the_rules_of_the_site(name: str) -> None:
    text = ALL[name]
    own = _own_words(text)
    for b in BANNED:
        flags = 0 if b.get("caseSensitive") else re.IGNORECASE
        assert not re.search(b["pattern"], own, flags), f"{b['id']}: use {b['use']}: {text}"
    assert not re.search(r"[A-Za-z]", own), text
    assert ".." not in text and "  " not in text and " ." not in text, text
    assert not re.search(r"\d{4}-\d\d", text), text
    assert "доказан" not in text and "{" not in text, text
    if not name.startswith("fact"):
        assert text.endswith("."), text
        assert text.strip()[0].isupper(), text


def test_the_sentence_agrees_with_the_kind_of_unit() -> None:
    art, para, annex = PATHS["art"], PATHS["para"], PATHS["annex"]
    assert w.repealed(art, DV) == "Членът е отменен (ДВ, бр. 12 от 2014 г.)."
    assert w.repealed(para, None) == "Алинеята е отменена."
    assert w.repealed(annex, None) == "Приложението е отменено."
    assert w.repealed(PATHS["sec"], None) == "Параграфът е отменен."
    assert w.absent(annex, "2026-12-19") == "Към 19.12.2026 г. такова приложение няма."
    assert w.voided(para, None, None) == (
        "Алинеята е обявена за противоконституционна и не се прилага."
    )
    assert w.fact_changed("чл. 5 от ЗЗД", art, "ks-voided", DV) == (
        "чл. 5 от ЗЗД: обявен за противоконституционен, ДВ, бр. 12 от 2014 г."
    )


def test_every_kind_of_unit_change_and_problem_has_its_word() -> None:
    assert set(w._NOUNS) == set(get_args(SegType))
    assert set(w._CHANGED) == set(get_args(CauseType))
    assert set(KIND_BG) <= set(get_args(DefectKind))


def test_a_lift_drops_the_remark_that_it_is_a_signal() -> None:
    text = f"А.{w.AMBIGUOUS_PARA} {w.AUTOMATIC}"
    lifted = w.lift(text, (w.AUTOMATIC,), w.AI_HOLDS)
    assert "За проверка" not in lifted and lifted.endswith(w.AI_HOLDS)
    assert w.lift("А.", (w.AUTOMATIC,), w.AI_HOLDS) == f"А. {w.AI_HOLDS}"


@pytest.mark.skipif(not STYLE.exists(), reason="the site's style.json is on branch redesign")
def test_the_banned_patterns_are_the_sites() -> None:
    site = json.loads(STYLE.read_text(encoding="utf-8"))["banned"]
    assert {b["id"]: b["pattern"] for b in site} == {b["id"]: b["pattern"] for b in BANNED}
