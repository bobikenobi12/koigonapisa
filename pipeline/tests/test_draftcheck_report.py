# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The draft check's JSON answer: its shape, its plain reasons, and what it refuses."""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from typing import Any

import pytest

from murtvi import config
from murtvi.blast import bill_text, is_scan
from murtvi.draftcheck import check_draft
from murtvi.draftcheck.check import NOT_UNDERSTOOD
from murtvi.draftcheck.report import SCHEMA, standing_otherwise
from murtvi.refs.registry import Registry, RegistryAct, load_registry
from tests.conftest import FIXTURES
from tests.test_draftcheck import ACT, DRAFT

REG = Registry([RegistryAct(slug="x", kind="zakon", title="Закон за пробата", short="ЗП")])
TEXT = "\n".join(DRAFT)


@pytest.fixture
def export(tmp_path: Path) -> Path:
    (tmp_path / "acts").mkdir()
    (tmp_path / "consolidation").mkdir()
    (tmp_path / "acts" / "x.json").write_text(json.dumps(ACT), encoding="utf-8")
    cons = {"act": "x", "asOf": "2026-12-28", "baseInForce": "2020-01-04", "steps": []}
    (tmp_path / "consolidation" / "x.json").write_text(json.dumps(cons), encoding="utf-8")
    return tmp_path


def _by_unit(rep: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {x["unit"]: x for x in rep["instructions"]}


def test_report_has_a_state_a_reason_and_the_words_for_each_instruction(export: Path) -> None:
    rep = check_draft(TEXT, slug="x", export=export, registry=REG)
    assert rep["schema"] == SCHEMA and rep["act"] == "x"
    # the day is the data's day when none is given, and the answer says so
    assert rep["asOf"] == rep["dataDay"] == "2026-12-28" and "28.12.2026 г." in rep["scope"]
    assert rep["sections"] == 3
    assert rep["counts"] == {
        "instructions": 5, "applied": 2, "applied-note": 0, "not-applied": 3, "not-checked": 0,
        "not-read": 0,
    }  # fmt: skip
    got = _by_unit(rep)
    ok = got["§ 1, т. 1"]
    assert ok["state"] == "applied" and ok["stateText"] == "прилага се" and "reason" not in ok
    assert ok["targets"] == [{"slug": "chl-5/al-1", "label": "чл. 5, ал. 1"}]
    assert ok["lookedFor"] == "компетентния орган" and ok["puts"] == "инспектора"
    bad = got["§ 1, т. 2"]
    assert bad["state"] == "not-applied" and bad["reason"]["code"] == "words-not-found"
    assert bad["reason"]["text"] == "Цитираните думи не са намерени на посоченото място."
    assert bad["reason"]["engine"].startswith("text not found")
    assert bad["lookedFor"] == "петдневен срок"
    assert bad["found"] == "Резултатът се съобщава в тридневен срок."
    assert got["§ 1, т. 3"]["reason"]["code"] == "unit-repealed"
    assert got["§ 3"]["reason"]["code"] == "unit-missing" and "found" not in got["§ 3"]
    # ал. 4 of the article the draft changes is promulgated and not yet in force
    assert rep["pending"] == [{"slug": "chl-5/al-4", "inForceFrom": "2030-01-01"}]


def test_the_day_changes_the_answer(export: Path) -> None:
    early = _by_unit(check_draft(TEXT, slug="x", export=export, registry=REG, day="2021-01-01"))
    # ал. 3 was still in force then, and so can be repealed
    assert early["§ 1, т. 3"]["state"] == "applied"


def test_refusals_check_nothing_and_say_so(export: Path) -> None:
    def code(**kw: Any) -> str:
        rep = check_draft(kw.pop("text", TEXT), export=export, registry=REG, **kw)
        assert "instructions" not in rep and rep["schema"] == SCHEMA
        return str(rep["refused"]["code"])

    assert code(slug="y") == "act-not-covered"
    assert code(slug="x", day="2027-03-01") == "after-data"
    assert code(slug="x", day="2019-01-01") == "before-text"
    # a scan, or a text with no amending instruction: never an all-clear
    assert code(slug="x", text="Мотиви към нещо друго.") == "nothing-read"
    (export / "consolidation" / "x.json").write_text(
        json.dumps({"asOf": "2026-12-28", "unknownBase": {"inForce": "1970-01-01"}, "steps": []}),
        encoding="utf-8",
    )
    assert code(slug="x") == "act-partial"


def test_what_the_machine_did_not_understand_is_not_the_drafters_fault() -> None:
    assert NOT_UNDERSTOOD.search("insertion point not understood: ред 5б в таблицата")
    assert NOT_UNDERSTOOD.search("no target unit")
    assert not NOT_UNDERSTOOD.search("text not found: „петдневен срок“")


def test_a_word_document_is_read_paragraph_by_paragraph(export: Path) -> None:
    body = "".join(
        f'<w:p><w:r><w:t xml:space="preserve">{line}</w:t></w:r></w:p>' for line in DRAFT
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", f"<w:document><w:body>{body}</w:body></w:document>")
    text = bill_text(buf.getvalue(), "проект.docx")
    assert text.splitlines() == DRAFT
    assert check_draft(text, slug="x", export=export, registry=REG)["counts"]["applied"] == 2


def test_a_citation_of_a_unit_the_draft_itself_repeals_is_listed(export: Path) -> None:
    draft = [
        "З А К О Н",
        "за изменение на Закона за пробата",
        "§ 1. В чл. 5 ал. 1 се отменя.",
        "§ 2. В чл. 6 думата „регистър“ се заменя с „регистър на пробите по чл. 5, ал. 1 и на "
        "резултатите по чл. 5, ал. 2“.",
    ]
    rep = check_draft("\n".join(draft), slug="x", export=export, registry=REG)
    assert rep["counts"]["applied"] == 2, rep["instructions"]
    assert [(c["in"]["slug"], c["target"]["slug"], c["state"]) for c in rep["citations"]] == [
        ("chl-6", "chl-5/al-1", "repealed")
    ]


def test_a_failure_that_is_ours_is_said_as_not_checked(export: Path) -> None:
    text = "\n".join(
        ["ЗАКОН", "за изменение на Закона за пробата",
         "§ 1. В чл. 6 в заглавието думата „Регистри“ се заменя с „Регистър“."]
    )  # fmt: skip
    # a heading on a past day: the export keeps only the last heading
    rep = check_draft(text, slug="x", export=export, registry=REG, day="2026-01-01")
    (one,) = rep["instructions"]
    assert one["state"] == "not-checked" and one["stateText"] == "не е проверено"
    assert one["reason"]["code"] == "not-checked-heading" and "found" not in one
    assert rep["counts"]["not-checked"] == 1 and rep["counts"]["not-applied"] == 0


def test_a_scanned_pdf_is_told_from_text() -> None:
    assert is_scan("") and is_scan("12 34 \f \n page 1")
    assert not is_scan("Чл. 1. Този закон урежда пробата. " * 20)


DOPK = config.data_dir() / "export"


@pytest.mark.skipif(
    not (DOPK / "acts" / "dopk.json").is_file(), reason="needs the export (fetched on Actions)"
)
def test_the_dopk_bill_52_602_01_10_on_the_day_it_was_introduced() -> None:
    """The case of docs/BLAST-RADIUS.md, carried out: the Council's bill of 7.5.2026 on the
    ДОПК as it stood that day."""
    text = (FIXTURES / "draftcheck" / "bill-52-602-01-10.txt").read_text(encoding="utf-8")
    rep = check_draft(text, slug="dopk", export=DOPK, registry=load_registry(), day="2026-05-07")
    assert rep["schema"] == SCHEMA and rep["asOf"] == "2026-05-07"
    c = rep["counts"]
    assert c["instructions"] == 86 and rep["sections"] == 32
    # the law this bill became (ДВ, бр. 85 от 2026 г.) is in force from 1.1.2026; on 7.5.2026
    # nobody had it, and the bill is not read against its own result
    assert not any("dv-2026-85" in str(x.get("reason")) for x in rep["instructions"])
    assert c["applied"] + c["applied-note"] >= 74 and c["not-applied"] <= 10
    got = _by_unit(rep)
    # the bill quotes „т. 1-3“; the Code prints „т. 1 – 3“ (the Assembly rewrote these points)
    dash = got["§ 15, т. 2"]
    assert dash["state"] == "not-applied" and dash["lookedFor"] == "т. 1-3"
    assert dash["reason"]["code"] == "words-differ-in-marks" and "„т. 1 – 3“" in dash["reason"]["text"]
    # „… и навсякъде след думите „финансова институция“ се поставя запетая“: not read, said so
    assert got["§ 25, т. 2, б. „н“"]["state"] == "not-read"


def test_words_that_stand_with_other_marks_are_told_apart() -> None:
    assert standing_otherwise("т. 1-3", "посочените в ал. 2, т. 1 – 3, за които") == "т. 1 – 3"
    assert standing_otherwise("имущество на", "цялото имущество – на длъжника") is None
    assert standing_otherwise("т. 1-3", "в т. 1-3 и 5") is None  # the same words: another cause
