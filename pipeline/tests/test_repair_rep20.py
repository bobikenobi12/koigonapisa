# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""What a text shows after a ruling: earlier words come back only when the ruling names the
law that gave the struck ones; a ruling behind a seed's text is said in ``cause.ruling``."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

import pytest

from murtvi.amend.engine import ActState, Change
from murtvi.amend.instructions import Located
from murtvi.export.build import _cause, _ks_amending, check_rulings, put_rulings
from murtvi.model import DvIssue, Segment
from murtvi.parse.ks import ks_ops
from murtvi.timeline import Source, VersionRec

ACT = "Закона за държавния служител"
SEEN: dict[tuple[int, int], list[Located]] = {(103, 2018): []}


def kinds(sentence: str) -> list[str]:
    lines = ["РЕШИ:", sentence, "Председател: Борис Велчев"]
    return [_ks_amending(op, lines, SEEN).kind for op in ks_ops(lines, [ACT])]


def test_silent_ruling_brings_nothing_back() -> None:
    assert kinds(
        f"Обявява за противоконституционна разпоредбата на чл. 7, ал. 2, т. 8 от {ACT} "
        "(обн., ДВ, бр. 67 от 1999 г.; последно изм. и доп., бр. 103 от 2018 г.)."
    ) == ["repeal"]


def test_ruling_that_names_the_wording_brings_the_earlier_one_back() -> None:
    assert kinds(
        f"Обявява за противоконституционни разпоредбите на чл. 7, ал. 2, т. 8 от {ACT} "
        "(обн., ДВ, бр. 67 от 1999 г.) в редакция след промените, осъществени с § 14, т. 1 от "
        "Закона за държавния бюджет на Република България за 2019 г. (обн., ДВ, бр. 103 от "
        "13.12.2018 г.)."
    ) == ["revive"]


def seeded(kind: str) -> ActState:
    st = ActState(unknown_base=True, unknown_source="seed-kt")
    st.put_unknown((Segment(t="art", n=355), Segment(t="para", n=2)))
    n = st.nodes["chl-355/al-2"]
    n.status = "voided" if kind == "ks-voided" else "live"
    n.change = Change(kind, "seed-kt")  # type: ignore[arg-type]
    return st


@pytest.mark.parametrize("kind", ["seed", "ks-voided"])
def test_ruling_of_a_seed_reaches_the_cause(kind: str) -> None:
    st = seeded(kind)
    n = st.nodes["chl-355/al-2"]
    before = (n.text, n.status)
    put_rulings("kt", st, {"chl-355/al-2": "Решение № 17/2026"})
    issue = DvIssue(year=2026, number=99, date="2026-10-30")
    src = Source(id="seed-kt", title="Консолидиран текст", short="seed", url="", sha256="",
                 dv=issue, id_mat=0, seed=True)  # fmt: skip
    rec = VersionRec(start="2026-11-03", stop=None, status=n.status, node=n, source=src,
                     published="2026-10-30")  # fmt: skip
    assert _cause(rec, {}).ruling == "Решение № 17/2026"
    assert (n.text, n.status) == before


def test_ruling_of_a_unit_the_seed_lacks_is_an_error() -> None:
    with pytest.raises(ValueError, match="no such unit"):
        put_rulings("kt", seeded("seed"), {"chl-999": "Решение"})


def test_a_struck_seed_unit_without_a_recorded_ruling_names_none() -> None:
    n = seeded("ks-voided").nodes["chl-355/al-2"]
    issue = DvIssue(year=2026, number=99, date="2026-10-30")
    title = "Консолидиран текст (Министерство на правосъдието), към ДВ бр. 99/2026"
    src = Source(id="seed-kt", title=title, short="seed", url="", sha256="",
                 dv=issue, id_mat=0, seed=True)  # fmt: skip
    rec = VersionRec(start="2026-11-03", stop=None, status=n.status, node=n, source=src,
                     published="2026-10-30")  # fmt: skip
    cause = _cause(rec, {})
    assert cause.type == "ks-voided" and cause.ruling is None


def test_the_export_refuses_a_ruling_that_names_no_decision() -> None:
    def act(ruling: str | None) -> Any:
        v = SimpleNamespace(cause=SimpleNamespace(ruling=ruling))
        u = SimpleNamespace(slug="chl-1", versions=[v], parallel=None)
        return SimpleNamespace(units=[u], summary=SimpleNamespace(slug="kt"))

    check_rulings(act(None))
    check_rulings(act("Текстът е след Решение № 17/2026 на Конституционния съд"))
    check_rulings(act("Решение № 5095 от 21 май 2025 г. по административно дело № 1/2025 г."))
    with pytest.raises(ValueError, match="kt: chl-1: not a ruling"):
        check_rulings(act("Консолидиран текст (Министерство на правосъдието), към ДВ бр. 99/2026"))
