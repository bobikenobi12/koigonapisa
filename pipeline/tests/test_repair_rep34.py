# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Citations in the forms and instructions annexed to a правилник (wave 14, blind readings)."""

from __future__ import annotations

from collections.abc import Callable

from murtvi.legal.paths import parse_slug, path_slug
from murtvi.model import Path
from murtvi.refs.extract import extract_refs
from murtvi.refs.registry import load_registry

REG = load_registry()


def _has(*slugs: str) -> Callable[[Path], bool]:
    return lambda p: path_slug(p) in slugs


def _got(
    text: str,
    act: str,
    src: str,
    *own: str,
    law: tuple[str, ...] | None = None,
    had: tuple[str, ...] = (),
) -> list[tuple[str, str]]:
    return [
        (r.act, path_slug(r.path))
        for r in extract_refs(
            text, act=act, src=parse_slug(src), registry=REG, exists=_has(*own),
            basis_has=None if law is None else _has(*law),
            basis_had=None if law is None else _has(*law, *had),
        )
    ]  # fmt: skip


def test_an_article_number_with_a_capital_letter() -> None:
    """ППЗДДС, приложения № 36, 38 and 46."""
    form = "ЗАЯВЛЕНИЕ ЗА ВПИСВАНЕ ИЛИ ПРОМЯНА НА ДАННИ В РЕГИСТЪРА ПО ЧЛ. 176В, АЛ. 10 ЗДДС"
    assert _got(form, "ppzdds", "pril-36") == [("zdds", "chl-176v/al-10")]
    form = "ЗАЛИЧАВАНЕ ОТ РЕГИСТЪРА ПО ЧЛ. 176В, АЛ. 15 ОТ ЗДДС От ......"
    assert _got(form, "ppzdds", "pril-38") == [("zdds", "chl-176v/al-15")]
    form = (
        "ПРОДАЖБИ НА СТОКИ, ВНАСЯНИ ОТ ТРЕТИ СТРАНИ ИЛИ ТЕРИТОРИИ ПО ЧЛ. 159А, АЛ. 2 ОТ "
        "ЗАКОНА ЗА ДАНЪК ВЪРХУ ДОБАВЕНАТА СТОЙНОСТ"
    )
    assert _got(form, "ppzdds", "pril-46") == [("zdds", "chl-159a/al-2")]


def test_the_act_the_annex_names_with_the_same_words() -> None:
    """ППЗДДС, приложение № 39: the codes name ЗДДС, the notes on колона 8 do not."""
    codes = "42 вътреобщностна доставка по чл. 7, ал. 1 от ЗДДС 43 замяна на лицето "
    note = "– вътреобщностна доставка по чл. 7, ал. 1, по която получател е лицето"
    own = ("chl-7", "chl-7/al-1")
    law = [("zdds", "chl-7/al-1")]
    assert _got(codes + note, "ppzdds", "pril-39", *own) == law * 2
    # without the codes, or after other words, the правилник's own article
    mine = [("ppzdds", "chl-7/al-1")]
    assert _got(note, "ppzdds", "pril-39", *own) == mine
    other = "– услугата се посочва съгласно чл. 7, ал. 1, по която получател е лицето"
    assert _got(codes + other, "ppzdds", "pril-39", *own) == law + mine


def test_a_repealed_point_of_the_laws_alineya() -> None:
    """ППЗАДС, приложение № 5, as ДВ бр. 26/2019 has it: чл. 48 of the правилник never had
    алинеи; т. 14 of ЗАДС чл. 48, ал. 2 is repealed since 1.01.2019 (read here as a form of
    ППЗДДС: the registry in the repository names the law of few правилници)."""
    text = "като се прилагат документите по чл. 48, ал. 2, т. 12, 14 и 19."
    law = ("chl-48", "chl-48/al-2", "chl-48/al-2/t-12", "chl-48/al-2/t-19")
    src = "pril-5/red-1/t-11/b-zh"
    want = [("zdds", f"chl-48/al-2/t-{n}") for n in (12, 14, 19)]
    assert _got(text, "ppzdds", src, "chl-48", law=law, had=("chl-48/al-2/t-14",)) == want
    # a point the law never had says nothing of whose it is
    assert ("ppzdds", "chl-48/al-2/t-14") in _got(text, "ppzdds", src, "chl-48", law=law)
    # a правилник whose own чл. 48 has an ал. 2 cites itself
    own = ("chl-48", "chl-48/al-2", *(f"chl-48/al-2/t-{n}" for n in (12, 14, 19)))
    assert {a for a, _ in _got(text, "ppzdds", src, *own, law=law)} == {"ppzdds"}


def test_the_articles_own_alineya_before_another_acts_article() -> None:
    """ЗЗ чл. 183, ал. 5 (ДВ бр. 75/2006)."""
    text = (
        "Магистър-фармацевтите упражняват медицинска професия при условията на ал. 1 и чл. 3, "
        "ал. 1 от Закона за съсловната организация на магистър-фармацевтите."
    )
    got = _got(text, "zz", "chl-183/al-5", "chl-183", "chl-183/al-1")
    assert got[0] == ("zz", "chl-183/al-1")
    assert got[1][0] != "zz" and got[1][1] == "chl-3/al-1"
    # an алинея the citing article never had is left with the act named
    assert _got(text, "zz", "chl-183/al-5", "chl-183")[0][0] != "zz"
    # "ал. 4" that goes on with a list of an EU act's units (ЗПФИ чл. 290, ал. 1, т. 3)
    text = (
        "нарушение на чл. 11а, параграф 1, ал. 2, изречение първо и ал. 4, чл. 12 от Регламент "
        "(ЕС) № 600/2014"
    )
    got = _got(text, "zpfi", "chl-290/al-1/t-3", "chl-290", "chl-290/al-2", "chl-290/al-4")
    assert all(a != "zpfi" for a, _ in got)


def test_the_act_another_annex_names_with_the_same_words() -> None:
    """ППЗДДС, приложения № 12 and 13 name ЗДДС once and leave it out once."""
    text = "Данъчна основа на доставки на услуги по чл. 21, ал. 2 с място на изпълнение"

    def got(*others: str) -> list[str]:
        return [
            r.act
            for r in extract_refs(
                text, act="ppzdds", src=parse_slug("pril-13"), registry=REG,
                exists=_has("chl-21", "chl-21/al-2"), annexes=lambda: others,
            )
        ]  # fmt: skip

    named = "ДО на доставки на услуги по чл. 21, ал. 2 ЗДДС с място на изпълнение"
    assert got(named) == ["zdds"]
    assert got() == got("доставки на услуги по чл. 21, ал. 2 с място") == ["ppzdds"]
    own = "доставки на услуги по чл. 21, ал. 2 от този правилник"
    assert got(named, own) == ["ppzdds"]


def test_the_members_of_a_commission_are_no_articles() -> None:
    """ППЗФИ, приложение № 9а: the heading of a table of scores."""
    own = tuple(f"chl-{n}" for n in range(1, 8))
    text = "Критерии Национална художествена комисия член 1 член 2 член 3 Общо Оценка на проекта"
    assert _got(text, "ppzfi", "pril-9a/chast-1", *own) == []
    got = _got("съгласно член 1 и член 2 се оценява", "ppzfi", "pril-9a/chast-1", *own)
    assert [s for _, s in got] == ["chl-1", "chl-2"]


def test_a_forms_first_word_is_no_act() -> None:
    """ППЗДДС, приложение № 36; ППЗЗКИ, приложение № 13."""
    form = "към чл. 111б, ал. 1, чл. 111г, ал. 1 и чл. 111и ТД на НАП/офис"
    assert {a for a, _ in _got(form, "ppzdds", "pril-36", "chl-111b", "chl-111g", "chl-111i")} == {
        "ppzdds"
    }
    own = ("chl-145", "chl-145/al-2")
    form = "към чл. 145, ал. 2 ОТКАЗ за издаване на разрешение"
    assert _got(form, "ppzzki", "pril-13", *own) == [("ppzzki", "chl-145/al-2")]
    # a law outside the registry keeps its citation
    assert _got("към чл. 145, ал. 2 ЗТТИ", "ppzzki", "pril-13", *own)[0][0] == "unresolved"
