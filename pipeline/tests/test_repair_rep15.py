# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""An instruction applied in part is reported (murtvi.amend.accounted, wave 12)."""

from __future__ import annotations

from typing import Any

import pytest

from murtvi.amend.accounted import Texts, partly_read, unheld
from murtvi.amend.instructions import split_instructions


def _op(kind: str, **k: Any) -> dict[str, Any]:
    return {"kind": kind, **k}


PARTLY: list[tuple[str, list[dict[str, Any]], str]] = [
    # ДВ бр. 8/2007, § 50 on ППЗАДС чл. 73: the added words open with a closing quote
    (
        "В ал.1 след думата „складодържатели“ се поставя запетая и се заличава „и“, а след "
        "думата „лица“ се добавя “, както и другите данъчно задължени лица по закона“.",
        [_op("insert-words", new=",", anchor="складодържатели")],
        "както и другите",
    ),
    # ДВ бр. 94/2024, § 10 on ППЗДФИ чл. 24а
    (
        "В ал. 4 след думата „управление“ се добавя абревиатурата „ЕИК“ и се поставя наклонена "
        "черта, а думите „местожителство и постоянен“ се заличават.",
        [_op("delete-words", old="местожителство и постоянен")],
        "ЕИК",
    ),
    # ДВ бр. 53/2019, § 26 on ЗПУ чл. 35
    (
        "В ал. 1 след думите „и ал. 2“ се поставя запетая, добавя се „както и пратките“ и се "
        "поставя запетая.",
        [_op("insert-words", new=",", anchor="и ал. 2")],
        "както и пратките",
    ),
    # ДВ бр. 92/2017, § 150 on КСО § 1: only the first paragraph under the letter
    (
        "Първият абзац след буква „д“ се изменя така: „В случаите по букви „а“ и „г“:",
        [_op("replace", payload=["„В случаите по букви „а“ и „г“:"])],
        "only a part",
    ),
]


@pytest.mark.parametrize(("raw", "ops", "lost"), PARTLY)
def test_a_dropped_part_is_reported(raw: str, ops: list[dict[str, Any]], lost: str) -> None:
    assert any(lost in x for x in unheld(raw, ops)), unheld(raw, ops)


WHOLE: list[tuple[str, list[dict[str, Any]]]] = [
    (
        "В ал. 2 след думата „А“ се добавя „и 3“, а думата „структурата“ се заменя с „органа“.",
        [
            _op("insert-words", new="и 3", anchor="А"),
            _op("replace-words", old="структурата", new="органа"),
        ],
    ),
    (
        "В чл. 95 след думите „правото на ползване“ се поставя точка и текстът докрая се заличава.",
        [_op("delete-words", new=".", anchor="правото на ползване", note="to end")],
    ),
    (
        "Навсякъде думите „първият търговец“ и „първия търговец“ се заменят съответно с „първият "
        "получател“ и „първия получател“.",
        [
            _op("replace-words", old="първият търговец", new="първият получател"),
            _op("replace-words", old="първия търговец", new="първия получател"),
        ],
    ),
    (
        "В дял втори се създава глава тридесет и втора „а“ с чл. 323з:",
        [_op("insert", payload=["„Глава тридесет и втора „а““"])],
    ),
]


@pytest.mark.parametrize(("raw", "ops"), WHOLE)
def test_an_instruction_read_whole_is_not(raw: str, ops: list[dict[str, Any]]) -> None:
    assert unheld(raw, ops) == []


def test_a_sign_beside_the_words_is_looked_for_in_the_text() -> None:
    raw = "В т. 3 накрая се поставя точка и запетая и се добавя „но не по-късно“."
    ops = [_op("append-words", new="но не по-късно")]
    # the point's own last sign is not the one ordered
    assert unheld(raw, ops, Texts((("до края;", "до края но не по-късно;"),)))
    assert not unheld(raw, ops, Texts((("до края;", "до края; но не по-късно;"),)))
    raw = "В чл. 39 абревиатурата „МВР“ и тирето пред нея се заличават."
    ops = [_op("delete-words", old="МВР")]
    was = "Дирекция „Миграция“ – МВР, уведомява Агенцията"
    assert unheld(raw, ops, Texts(((was, "Дирекция „Миграция“ –, уведомява Агенцията"),)))
    assert not unheld(raw, ops, Texts(((was, "Дирекция „Миграция“, уведомява Агенцията"),)))


def _step(op: dict[str, Any], *, ok: bool = True) -> dict[str, Any]:
    return {
        "source": "dv-1",
        "dv": "бр. 25/2019",
        "instruction": "§ 1",
        "inForce": "2019-01-01",
        "ok": ok,
        "touched": ["chl-1"],
        "op": {"targets": [{"slug": "chl-1"}], **op},
    }


def _unit(text: str) -> dict[str, Any]:
    return {
        "chl-1": {
            "slug": "chl-1",
            "versions": [
                {
                    "span": {"from": "2019-01-01"},
                    "status": "live",
                    "text": text,
                    "cause": {"type": "amended", "dv": {"number": 25, "year": 2019}},
                }
            ],
        }
    }


def test_new_text_cut_at_an_inner_quote_is_reported() -> None:
    line = "„Чл. 1. Агенция „Митници“ води регистър на лицата.“"
    log = [_step(_op("replace", raw="Член 1 се изменя така:", payload=[line]))]
    assert partly_read(log, _unit("Агенция „Митници“ води регистър на лицата.")) == []
    (hit,) = partly_read(log, _unit("Агенция „Митници“"))
    assert "new text" in hit.lost[0]
    # not applied at all: open already, and whole
    assert partly_read([{**log[0], "ok": False}], _unit("Агенция „Митници“")) == []
    # a heading to come is not in the export yet; the same words in the text are
    later = {**log[0], "inForce": "2027-01-01"}
    title = {**later, "op": {**log[0]["op"], "heading": True}}
    at = _unit("Агенция „Митници“")
    assert len(partly_read([title], at)) == 1
    assert partly_read([title], at, "2026-12-28") == []
    assert len(partly_read([title], at, "2027-01-01")) == 1
    assert len(partly_read([later], at, "2026-12-28")) == 1


def test_a_stop_after_the_paragraph_sign() -> None:
    """„§. 15. В чл. 82 се създава ал. 4:“ (ДВ бр. 28/2009 on ППЗАДС, idMat 18989): the § was no
    instruction, and чл. 82 went from ал. 3 to ал. 5."""
    lines = [
        "§ 14. В чл. 80, ал. 4 се създава изречение второ: „В случаите на внасяне не се издава.“",
        "§. 15. В чл. 82 се създава ал. 4:",
        "„(4) В акцизната декларация се посочват и стоките по чл. 21.“",
        "§ 16. В чл. 85 думата „крайни“ се заличава.",
    ]
    tops = split_instructions(lines)
    assert [t.path[0].n for t in tops] == [14, 15, 16]
    assert tops[1].payload == [lines[2]]
