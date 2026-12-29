# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Citations of an act repealed as a whole (murtvi.export.repealed_acts)."""

from __future__ import annotations

import pytest

from murtvi.export.repealed_acts import Repeal, citations, repeals, title_words
from murtvi.legal.paths import parse_slug
from murtvi.model import Unit

AS_OF = "2026-12-28"


def _unit(slug: str, text: str, day: str = "2006-07-12", parent: str | None = None) -> Unit:
    path = parse_slug(slug)
    return Unit.model_validate(
        {
            "slug": slug,
            "path": [s.model_dump(by_alias=True, exclude_none=True) for s in path],
            "label": slug,
            **({"parent": parent} if parent else {}),
            "versions": [
                {
                    "span": {"from": day},
                    "status": "live",
                    "text": text,
                    "textSha256": "0" * 64,
                    "lineage": 0,
                    "cause": {
                        "type": "enacted",
                        "dv": {"year": int(day[:4]), "number": 1, "date": day},
                    },
                }
            ],
        }
    )


def _repeals(
    *units: Unit, names: tuple[str, ...] = ("Закон за кредитните институции",)
) -> list[Repeal]:
    return repeals([("zki", "2006-07-21", list(units))], names, AS_OF)


NOTE = "(обн., ДВ, бр. 52 от 1997 г.; доп., бр. 15 от 1998 г.)"


@pytest.mark.parametrize(
    ("text", "title"),
    [
        # ЗКИ ПЗР § 5
        (f"Законът за банките {NOTE} се отменя.", "Закон за банките"),
        # ЗПСК ПЗР § 12
        (f"Този закон отменя Закона за банките {NOTE}.", "Закон за банките"),
        # one unit of an act, not the act
        (f"Член 5 от Закона за банките {NOTE} се отменя.", None),
        (f"В Закона за банките {NOTE} чл. 5 се отменя.", None),
    ],
)
def test_the_provision_that_repeals_an_act(text: str, title: str | None) -> None:
    got = _repeals(_unit("pzr/par-5", text))
    assert [r.title for r in got] == ([title] if title else [])


def test_a_list_of_repealed_acts() -> None:
    # АПК ПЗР § 2
    got = _repeals(
        _unit("pzr/par-2", "Отменят се:"),
        _unit("pzr/par-2/t-1", f"Законът за банките {NOTE};", parent="pzr/par-2"),
    )
    assert [(r.title, r.promulgated, r.day) for r in got] == [
        ("Закон за банките", (52, 1997), "2006-07-12")
    ]


def test_a_title_a_law_in_force_took_over_is_left_out() -> None:
    # Закон за независимия финансов одит of 2001, and of 2016
    text = f"Този закон отменя Закона за банките {NOTE}."
    assert not _repeals(_unit("pzr/par-5", text), names=("Закон за банките",))


def _found(text: str, *, slug: str = "chl-3", day: str = "1998-05-02") -> list[str]:
    known = _repeals(_unit("pzr/par-5", f"Този закон отменя Закона за банките {NOTE}."))
    titles = title_words(["Закон за банките и кредитното дело"])
    got = citations([_unit(slug, text, day)], known, titles, AS_OF, lambda u, _q: day)
    return [text[x.start : x.end] for x in got]


def test_a_text_that_cites_the_act_as_if_in_force() -> None:
    # ЗПДСК чл. 3
    assert _found("Банката извършва сделките по чл. 1 от Закона за банките.") == [
        "Закона за банките"
    ]


@pytest.mark.parametrize(
    "text",
    [
        "По реда на отменения Закон за банките.",
        "До отмяната на Закона за банките се прилага старият ред.",
        "По Закона за банките (обн., ДВ, бр. 52 от 1997 г.).",
        "По Закона за банките и кредитното дело.",
        "Дружества, приватизирани по реда на Закона за банките.",
        "По Правилника за прилагане на Закона за банките.",
        "В чл. 5 думите „Закона за банките“ се заличават.",
    ],
)
def test_texts_that_are_no_citation_of_a_law_in_force(text: str) -> None:
    assert not _found(text)


def test_transitional_provisions_and_words_written_after_the_repeal() -> None:
    text = "По реда на Закона за банките."
    assert not _found(text, slug="pzr/par-3")
    assert not _found(text, day="2010-01-01")
