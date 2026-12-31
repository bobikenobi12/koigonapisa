# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The hand-kept readings: a YAML key given twice silently drops the first one's entries."""

import re
from pathlib import Path

import pytest

DATA = Path(__file__).resolve().parents[2] / "data"


@pytest.mark.parametrize("name", ["bulk/text-readings.yaml", "dvpdf/readings.yaml"])
def test_no_key_twice(name: str) -> None:
    text = (DATA / name).read_text("utf-8")
    tops = re.findall(r"(?m)^([^\s#-][^\n]*?):", text)
    assert len(tops) == len(set(tops))
    for block in re.split(r"(?m)^(?=\S)", text):
        keys = re.findall(r"(?m)^  (\w+):", block)
        assert len(keys) == len(set(keys)), block.split("\n")[0]
