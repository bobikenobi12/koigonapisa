# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Acts whose title holds brackets, and the check by title on what the mentions miss."""

from __future__ import annotations

import importlib.util

from murtvi.amend.instructions import ops_for_act, split_instructions
from murtvi.bulk import bytitle, census, scan
from murtvi.config import repo_root
from murtvi.export import repealed_acts
from murtvi.legal.paths import path_slug
from murtvi.sources import dv

OLD = (
    "Закон за изпълнение на Регламент на Съвета (ЕО) № 1236/2005 относно търговията с някои "
    "стоки, които биха могли да бъдат използвани с цел прилагане на смъртно наказание"
)
NEW = "Закон за изпълнение на Регламент (ЕС) 2019/125 относно търговията с някои стоки"
NOTE = "(обн., ДВ, бр. 23 от 2008 г.; изм., бр. 82 от 2009 г. и бр. 14 от 2015 г.)"
REPEAL = f"§ 3. {OLD.replace('Закон ', 'Законът ', 1)} {NOTE} се отменя."


def test_a_title_with_brackets_is_named_whole() -> None:
    line = f"§ 32. В {OLD.replace('Закон ', 'Закона ', 1)} {NOTE} навсякъде думите „а“ се заменят"
    (m,) = scan.mentions([line])
    assert (m.key, m.role, m.note) == (scan.name_key(OLD), "amend", NOTE)
    assert scan.reread_title(m.name)
    (r,) = scan.mentions([REPEAL])
    assert (r.key, r.role) == (scan.name_key(OLD), "repeal")


def test_other_brackets_still_end_a_name() -> None:
    line = "§ 2. В Закона за пътищата (ЗП) и Закона за водите (обн., ДВ, бр. 67 от 1999 г.) думите"
    assert [m.name for m in scan.mentions([line])] == ["Закона за водите"]


def test_the_repealed_law_leaves_the_census() -> None:
    def rec(i: int, title: str, day: str, n: int, lines: list[str]) -> dict[str, object]:
        ms = [vars(m) for m in scan.mentions(lines)]
        issue = {"id_mat": i, "id_obj": i, "number": n, "year": int(day[:4]), "date": day}
        return {
            **issue,
            "issuer": "Народно събрание",
            "title": title,
            "kind": "base",
            "mentions": ms,
        }

    acts = census.build(
        [rec(1, OLD, "2008-03-04", 23, []), rec(2, NEW, "2020-09-18", 82, [REPEAL])], {}
    )
    keep, out = census.in_force(acts, html_from="2003-01-28")
    assert [x.title for x in keep] == [NEW]
    assert [x["reason"] for x in out] == ["repealed: 2020-09-18 idMat=2"]


def test_an_act_named_with_brackets_is_amended() -> None:
    name = NEW.replace("Закон ", "Закона ", 1)
    top = split_instructions(
        [f"§ 9. В {name} (обн., ДВ, бр. 82 от 2020 г.) навсякъде думите „а б“ се заменят с „в г“."]
    )
    mine, _ = ops_for_act(top, own=False, target_title=NEW)
    assert [(x.op.kind, x.op.old, x.op.new, x.op.everywhere) for x in mine] == [
        ("replace-words", "а б", "в г", True)
    ]


def test_the_repeal_of_a_title_with_brackets_is_read_from_the_corpus() -> None:
    m = repealed_acts._NAMED_RE.search(REPEAL)
    assert m is not None and m["name"] == OLD.removeprefix("Закон ") and m["n"] == "23"
    assert repealed_acts._IS_REPEALED_RE.match(REPEAL.removeprefix("§ 3. "))


# --------------------------------------------------------------------------- the check by title

TITLES = bytitle.Titles(
    [OLD, NEW, "Закон за водите", "Търговски закон", "Кодекс за застраховането"]
)


def kinds(*lines: str) -> list[tuple[str, str, str]]:
    return [(p.kind, p.unit, p.title[-1]) for p in bytitle.passages(list(lines), TITLES)]


def test_passages_by_title() -> None:
    assert kinds(REPEAL) == [("repeal", "§ 3", "наказание")]
    assert kinds("§ 4. Отменят се:", "1. Законът за водите (обн., ДВ, бр. 67 от 1999 г.);") == [
        ("repeal", "§ 4", "водите")
    ]
    assert kinds("§ 4. Отменят се: 1. Законът за горите; 2. Законът за водите.") == [
        ("repeal", "§ 4", "водите")
    ]
    assert kinds("§ 5. Този закон отменя Закона за водите.") == [("repeal", "§ 5", "водите")]
    # no note, the name in another case, a part of the act
    assert kinds("§ 6. Навсякъде в Търговския закон думите „а“ се заменят с „б“.") == [
        ("amend", "§ 6", "закон")
    ]
    assert kinds("§ 7. Член 5, ал. 2 от Закона за водите се отменя.") == [
        ("amend", "§ 7", "водите")
    ]
    assert (
        kinds("§ 8. В Кодекса на застраховането (обн., ДВ, бр. 102 от 2015 г.) се създава чл. 7:")
        == []
    )  # the title is misprinted: census facts, `titles`


def test_a_quote_never_closed_ends_at_the_next_provision() -> None:
    assert kinds(
        "§ 2. В Закона за горите се създава чл. 7:",
        "„Чл. 7. Дърва се добиват.",
        "§ 3. (1) Законът за водите (обн., ДВ, бр. 67 от 1999 г.) се отменя.",
    ) == [("repeal", "§ 3", "водите")]


def test_what_only_cites_orders_nothing() -> None:
    assert kinds("Чл. 3. Разрешението по чл. 5 от Закона за водите се отменя от министъра.") == [
        ("name", "Чл. 3", "водите")
    ]
    assert kinds("§ 2. В Закона за горите се създава чл. 7:", "„Чл. 7. В Закона за водите:“") == []
    assert kinds("§ 2. В Правилника за прилагане на Закона за водите се създава чл. 7.") == []


def test_the_rules_of_an_amending_law_are_not_the_acts() -> None:
    line = (
        "§ 5. В Закона за водите (обн., ДВ, бр. 67 от 1999 г.) в § 9 от преходните и "
        "заключителните разпоредби на Закона за изменение на Закона за водите (обн., ДВ, бр. 6 "
        "от 2010 г.) ал. 1 се отменя."
    )
    assert "amend" not in {k for k, _, _ in kinds(line)}


def test_unanswered() -> None:
    own = bytitle.Own("zv", ("Закон за водите",), (67, 1999), (67, 1999))
    line = "§ {}. В Закона за водите (обн., ДВ, бр. {} от 1999 г.) чл. 5 се отменя."
    r = {"id_mat": 7, "number": 3, "year": 2020}
    ps = bytitle.passages([line.format(1, 67), line.format(2, 67)], TITLES)
    steps = [{"dv": "бр. 3/2020", "url": "https://x?idMat=7", "instruction": "§ 1, т. 1"}]
    assert [x["unit"] for x in bytitle.unanswered(own, [(r, ps)], steps)] == ["§ 2"]
    # the law of the same title it replaced; an issue its base already holds
    old = bytitle.passages([line.format(2, 5)], TITLES)
    others = [(bytitle.words("Закон за водите"), (5, 1999))]
    assert bytitle.unanswered(own, [(r, old)], steps, others) == []
    held = bytitle.Own("zv", ("Закон за водите",), (67, 1999), (3, 2020))
    assert bytitle.unanswered(held, [(r, ps)], steps) == []


# --------------------------------------------------------------------------- the „issues“ item


def test_an_unanswered_passage_fails_the_item_until_its_provision_is_named() -> None:
    path = repo_root() / "scripts" / "curation.py"
    spec = importlib.util.spec_from_file_location("curation_script", path)
    assert spec and spec.loader
    cur = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cur)
    x = {"dv": "16/2026", "idMat": 241045, "unit": "§ 8", "kind": "amend", "text": "…"}
    said = "16/2026 § 8 (idMat 241045): amend"
    assert cur.unanswered({"byTitle": []}, {}) == []
    assert cur.unanswered({"byTitle": [x]}, {}) == [said]
    why = {"kind": "no-change", "why": "Законът не изменя кодекса."}
    assert cur.unanswered({"byTitle": [x]}, {"issues": {"16/2026": why}}) == [said]
    why = {"kind": "other-act", "why": "§ 8 изменя друг закон."}
    assert cur.unanswered({"byTitle": [x]}, {"issues": {"16/2026": why}}) == []
    # figures made before the check say nothing about it: not a pass
    assert cur.unanswered({}, {}) != []


# --------------------------------------------------------------------------- a broken heading


def lines_of(*paragraphs: str) -> list[str]:
    body = "".join(paragraphs)
    page = f'<html><body><div style="width:100%">{body}</div></body></html>'
    return dv.parse_material(page).lines


def test_a_heading_broken_over_two_lines() -> None:
    head = '<p align="center"><i>Надзор върху мерките за процесуална<br />принуда</i></p>'
    art = "<p><b>Чл. 18.</b> Прокурорът упражнява надзор.</p>"
    assert lines_of("<p>(4) Преди.</p>", head, art) == [
        "(4) Преди.",
        "Надзор върху мерките за процесуална принуда",
        "Чл. 18. Прокурорът упражнява надзор.",
    ]
    # the title of a law keeps its two lines, and so does what stands over no article
    title = '<p align="center">ЗАКОН<br />за водите</p>'
    assert lines_of(title, art)[:2] == ["ЗАКОН", "за водите"]
    assert len(lines_of(head, "<p>(5) След.</p>")) == 3


def test_a_letter_of_a_section_of_the_zone() -> None:
    line = (
        "§ 41. В § 1, т. 10, буква „в“ от допълнителната разпоредба на Правилника за прилагане "
        "на Закона за социално подпомагане (обн., ДВ, бр. 133 от 1998 г.) след думите „чл. 6“ "
        "се поставя запетая и се добавя „чл. 8г“."
    )
    title = "Правилник за прилагане на Закона за социално подпомагане"
    mine, _ = ops_for_act(
        split_instructions([line]),
        own=False,
        target_title=title,
        target_genitive=title.replace("Правилник ", "Правилника "),
    )
    assert [path_slug(x) for o in mine for x in o.op.targets] == ["dr/par-1/t-10/b-v"]


def test_a_regulation_named_after_its_article() -> None:
    title = "Правилник за прилагане на Закона за тютюна и тютюневите изделия"
    line = (
        "§ 12. Член 52а от Правилника за прилагане на Закона за тютюна и тютюневите изделия, "
        "приет с Постановление № 39 на Министерския съвет от 1994 г. (обн., ДВ, бр. 18 от "
        "1994 г.), се изменя така:"
    )
    mine, _ = ops_for_act(
        split_instructions([line, "„Чл. 52а. Забранява се продажбата.“"]),
        own=False,
        target_title=title,
        target_genitive=title.replace("Правилник ", "Правилника "),
    )
    assert [(o.op.kind, path_slug(o.op.targets[0])) for o in mine] == [("replace", "chl-52a")]


def test_a_regulation_named_with_no_history_note() -> None:
    title = "Правилник за прилагане на Закона за насърчаване на заетостта"
    lines = [
        "§ 27. В Правилника за прилагане на Закона за насърчаване на заетостта се правят "
        "следните изменения:",
        "1. В чл. 29:",
        "а) в ал. 2 т. 8 се изменя така:",
        "„8. копие от гаранция за произход;“",
        "2. В чл. 51 ал. 1 се изменя така:",
        "„(1) Работодател може да сключи договор.“",
    ]
    mine, _ = ops_for_act(
        split_instructions(lines),
        own=False,
        target_title=title,
        target_genitive=title.replace("Правилник ", "Правилника "),
    )
    assert [path_slug(o.op.targets[0]) for o in mine] == ["chl-29/al-2/t-8", "chl-51/al-1"]


def test_the_only_paragraph_is_paragraph_one() -> None:
    """ЗБГ, ДВ бр. 11/2012: „Параграф единствен“ of the ratification is the step „§ 1“."""
    from murtvi.bulk.bytitle import _same_unit

    assert _same_unit("Параграф единствен", "§ 1")
    assert _same_unit("Параграф единствен", "Параграф единствен")
    assert not _same_unit("Параграф единствен", "§ 2")
