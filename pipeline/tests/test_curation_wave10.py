# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Wrong words of today's text found by the readers of 31.12.2026 (docs/SCALE.md): each test
takes ДВ's own words through the repair kept in ``data/bulk/text-readings.yaml``."""

from __future__ import annotations

import importlib.util
from dataclasses import replace
from pathlib import Path
from typing import Any

from murtvi.export import build
from murtvi.export.build import consolidate_sources
from murtvi.legal.paths import parse_slug
from murtvi.refs.registry import load_registry
from tests.test_curation_wave1 import _run
from tests.test_failed_steps import ZID, src
from tests.test_heldback_round1 import _live


def _read(id_mat: int, words: str) -> str:
    """``words`` of the material as the repair kept for it has them."""
    found = [r for r in build._material_reads()[id_mat] if r["was"] in words]
    assert found, id_mat
    for r in found:
        words = words.replace(r["was"], r["read"])
    return words


def test_words_added_in_the_first_sentence_only() -> None:
    """ДВ бр. 85/2026, § 24, т. 2, б. „г“ on ДОПК ДР § 1а, т. 6, б. „б“: the addition of the
    first sentence was made in the second too, which has one of its own."""
    order = _read(245886, "в изречение първо, в буква „б“ след думите „финансови активи“ се "
                  "добавя „или криптоактиви, за които се предоставя информация“, в изречение "
                  "второ след думите „търговия с финансови активи“ се добавя")  # fmt: skip
    first = order.split("в буква „б“ ")[1].split(", в изречение второ")[0]
    st, steps = _run(
        ["Чл. 1. Доходът е от финансови активи, ако образуванието се управлява от друго. Доходът "
         "е от търговия с финансови активи за целите на закона."],
        [f"§ 1. В чл. 1 {first}.",
         "§ 2. В чл. 1, изречение второ след думите „търговия с финансови активи“ се добавя „или "
         "с криптоактиви, за които се предоставя информация“."],
    )  # fmt: skip
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert _live(st)["chl-1"] == (
        "Доходът е от финансови активи или криптоактиви, за които се предоставя информация, ако "
        "образуванието се управлява от друго. Доходът е от търговия с финансови активи или с "
        "криптоактиви, за които се предоставя информация за целите на закона."
    )


def _dated(slug: str, base: list[str], later: tuple[str, list[str]], early: list[str], id_mat: int
           ) -> str:  # fmt: skip
    """Today's text of ``slug``: ``later`` creates the unit, ``early``, in force before that
    day, amends it; the override of ``id_mat`` gives ``early`` the unit's day."""
    head = ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки"]
    end = ["ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА", "§ 9. Законът влиза в сила от деня на обнародването му в "
           "„Държавен вестник“."]  # fmt: skip
    day, make = later
    c = consolidate_sources(
        slug="zpp", short="ЗПП", title="Закон за примерните препратки", kind="zakon",
        base=(src("zpp", 12, "2005-01-01"), ["ЗАКОН", "за примерните препратки", *base]),
        amendments=[
            (src("zid-a-2005-38", 38, "2005-05-03", ZID),
             [*head, *make, "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА", f"§ 9. Законът влиза в сила от {day}."]),
            (replace(src("zid-b-2005-104", 104, "2005-12-27", ZID), id_mat=id_mat),
             [*head, *early, *end]),
        ],
    )  # fmt: skip
    assert not [s.reason for _, s in c.history.steps if not s.ok]
    return c.history.versions[slug][-1].node.text


def test_a_sentence_added_before_its_paragraph_is_in_force() -> None:
    """КСО чл. 5, ал. 10: ДВ бр. 104/2005 (in force 27.12.2005) adds a second sentence to the
    paragraph ДВ бр. 38/2005 makes from 1.01.2006; lost, it let бр. 99/2019 write over the
    sentence on striking the employer off the register."""
    text = _dated(
        "chl-5/al-10",
        ["Чл. 5. (1) Осигурител е лице."],
        ("1 януари 2006 г.", ["§ 1. В чл. 5 се създава ал. 10:",
                              "„(10) Ведомостите се предават. При заличаване се издава "
                              "удостоверение.“"]),
        ["§ 1. В чл. 5, ал. 10 се създава ново изречение второ: „Прилагат се и договорите.“"],
        1188,
    )  # fmt: skip
    assert text == (
        "Ведомостите се предават. Прилагат се и договорите. При заличаване се издава удостоверение."
    )


def test_the_override_of_a_renumbered_point_waits_for_its_number() -> None:
    """КСО чл. 176, ал. 1, т. 11, б. „а“: ДВ бр. 51/2022, § 28 names т. 11 as ДВ бр. 25/2022
    numbers it from 8.07.2022, three days later."""
    (ov,) = build._text_readings()[174424]
    assert ov["was"] == ["chl-176/al-1/t-11/b-a"] and parse_slug(ov["was"][0])
    assert ov["in_force"] == "2022-07-08"


def test_citations_in_the_second_unit_under_a_number_are_read() -> None:
    """ЗЕС чл. 21, ал. 6 of ДВ бр. 17/2026 beside ал. 6 of бр. 99/2025: the second one's own
    citations were not read. They are marked, and their places are in its text."""
    base = ["ЗАКОН", "за примерните препратки", "Чл. 1. (1) Комисията води регистър.",
            "Чл. 2. (1) Регистърът е публичен.", "(2) Глобата е 100 лв."]  # fmt: skip

    def zid(words: str) -> list[str]:
        return ["ЗАКОН", "за изменение и допълнение на Закона за примерните препратки",
                "§ 1. В чл. 1 се създава ал. 2:", f"„(2) {words}“",
                "ЗАКЛЮЧИТЕЛНА РАЗПОРЕДБА",
                "§ 2. Законът влиза в сила от деня на обнародването му в „Държавен вестник“."
                ]  # fmt: skip

    c = consolidate_sources(
        slug="zpp", short="ЗПП", title="Закон за примерните препратки", kind="zakon",
        base=(src("zpp", 12, "2005-01-01"), base),
        amendments=[(src("zid-a-2025-99", 99, "2025-11-25", ZID), zid("Прилага се чл. 2, ал. 1.")),
                    (src("zid-b-2026-17", 17, "2026-02-17", ZID),
                     zid("Комисията налага глобата по чл. 2, ал. 2."))],
    )  # fmt: skip
    units = build.build_units(c)
    refs, _ = build.build_references(c, units, load_registry())
    got = {r.tgt.slug: r for r in refs if r.src.slug == "chl-1/al-2"}
    assert set(got) == {"chl-2/al-1", "chl-2/al-2"}
    assert got["chl-2/al-1"].parallel is None and got["chl-2/al-2"].parallel is True
    assert len({r.id for r in refs}) == len(refs)
    r = got["chl-2/al-2"]
    unit = build._citing_unit({u.slug: u for u in units}, r)
    assert unit is not None and r.live.from_ == "2026-02-17"
    assert (unit.versions[-1].text or "")[r.start : r.end] == r.quote


def test_the_articles_of_a_struck_section_heading_go_on_in_the_section_before() -> None:
    """ДВ бр. 12/2010, § 42 on ЗРТ: чл. 75 – 81 were left in no раздел."""
    st, steps = _run(
        ["Глава първа", "Програми", "Раздел I", "Общи", "Чл. 1. Едно.", "Раздел II", "Реклама",
         "Чл. 2. Две.", "Раздел III", "Други", "Чл. 3. Три."],
        ["§ 1. В глава първа наименованието „Раздел II Реклама“ се заличава."],
    )  # fmt: skip
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert [st.nodes[k].parent for k in ("chl-1", "chl-2", "chl-3")] == [
        "glava-1/razdel-1",
        "glava-1/razdel-1",
        "glava-1/razdel-3",
    ]


def test_a_ruling_that_voids_by_the_abbreviation_of_the_act() -> None:
    """КС Решение № 5/2005 (idMat 373) on ЗМПВВППРБ was no source of the act."""
    from murtvi.bulk import census, recipes

    title = "Закон за морските пространства, вътрешните водни пътища и пристанищата"
    a = census.Act(key=title.lower(), base=(12, 2000), kind="zakon", title=title)
    a.names.add("Закона за морските пространства, вътрешните водни пътища и пристанищата")
    void = "1. Обявява за противоконституционни разпоредбите на § 46, с който се създава чл. 115а "
    named = "3. Отхвърля искането за § 77 от Закона за морските пространства, вътрешните водни пътища и пристанищата."  # noqa: E501
    assert recipes.voids([void + "ЗМПВВПП.", named], a)
    assert recipes.voids([void + "ЗМПВВПП.", named.replace("пристанищата", "пристанища")], a)
    assert not recipes.voids([void + "ЗМПВВПП."], a)  # the act is named nowhere in full
    assert not recipes.voids([void + "ЗИДЗМПВВПП.", named], a)
    a.title = None  # promulgated before the index: only its names are known
    assert recipes.voids([void + "ЗМПВВПП.", named], a)
    assert not recipes.voids([void + "ЗМПВВПП."], a)


def test_a_verdict_on_words_of_the_second_unit_expires_with_its_text() -> None:
    """ЗЕС чл. 21, ал. 6: two laws gave the number; the first unit's text says nothing of a
    reference that stands in the second."""
    import copy
    import json
    from pathlib import Path

    from murtvi.export.aireview import finding_fingerprint, fingerprint

    cases = json.loads((Path(__file__).parent / "fixtures/lawyers/cases.json").read_text("utf-8"))
    case = next(c for c in cases["fingerprints"] if c["finding"].get("parallel"))
    f, src, tgt = case["finding"], case["src"], case["tgt"]
    units = {f["src"]["act"]: {src["slug"]: src}, f["tgt"]["act"]: {tgt["slug"]: tgt}}
    assert finding_fingerprint(f, units.get) == case["fingerprint"]
    second, first = copy.deepcopy(src), copy.deepcopy(src)
    second["parallel"][1]["text"] += " Нов край."
    first["versions"][0]["text"] += " Нов край."
    assert fingerprint(f, second, tgt) != case["fingerprint"]
    assert fingerprint(f, first, tgt) == case["fingerprint"]
    own = {**f, "parallel": None}  # a reference of the first unit: the other way round
    assert fingerprint(own, second, tgt) == fingerprint(own, src, tgt)
    assert fingerprint(own, first, tgt) != fingerprint(own, src, tgt)


def test_a_law_read_from_a_pdf_whose_first_day_was_moved() -> None:
    """ЗМ, ДВ бр. 15/1998, § 14: ДВ бр. 89/1998 moved „шест месеца след обнародването“."""
    from murtvi.model import DvIssue
    from murtvi.parse.amending import extract_in_force
    from murtvi.parse.structure import parse_structure
    from murtvi.timeline import Source, resolve_in_force

    act = parse_structure(
        ["ЗАКОН", "за митниците", "Чл. 1. Текст.", "ПРЕХОДНИ И ЗАКЛЮЧИТЕЛНИ РАЗПОРЕДБИ",
         "§ 14. Този закон влиза в сила шест месеца след обнародването му в „Държавен "
         "вестник“ и отменя:",
         "1. Закона за митниците."]
    )[0]  # fmt: skip
    base = "https://dv.parliament.bg/DVWeb/fileUploadShowing.jsp?idFileAtt={}&allowCache=true"

    def day(att: int) -> str:
        src = Source(
            id="zm",
            title="Закон за митниците",
            short="ЗМ",
            dv=DvIssue(year=1998, number=15, date="1998-02-06"),
            url=base.format(att),
            sha256="",
            id_mat=0,
        )
        ops = build.move_commencement(src, extract_in_force(act))
        return resolve_in_force(src.promulgated, ops, ())[0]

    assert day(190343) == "1999-01-01"
    assert day(1) == "1998-08-07"


def test_an_order_on_a_named_act_keeps_its_name() -> None:
    """ПЗР на ЗМ, § 7, under „навсякъде думите … се заменят“ of ДВ бр. 30/2006, § 84."""
    from murtvi.amend.engine import _quoted_in_an_order

    old = "Закона за административното производство"
    order = (
        f"В чл. 34 от {old} (обн., ДВ, бр. 90 от 1979 г.; изм., бр. 9 от 1983 г.) т. 3 се отменя."
    )
    assert _quoted_in_an_order(order, old)
    assert not _quoted_in_an_order(f"Заповедта се обжалва по реда на {old}.", old)
    assert not _quoted_in_an_order(f"В чл. 5 по реда на {old} срокът се заменя с глоба.", old)


def test_two_sentences_that_change_places() -> None:
    """ДВ бр. 13/2007, § 33, т. 1 on ЗВСГЗГФ чл. 13, ал. 3."""
    one = "Само писмени декларации на заявителите не могат да бъдат основание за доказване правото на собственост."  # noqa: E501
    two = "При възможност заявлението се придружава и с описание на имота."
    order = _read(3252, "б) досегашното изречение трето става изречение второ;")
    st, steps = _run(
        ["Чл. 1. (1) Едно.", f"(3) Правото се доказва с актове. {one} {two}"],
        ["§ 1. В чл. 1, ал. 3:", order,
         "в) досегашното изречение второ става изречение трето и се изменя така: „Не могат да "
         "бъдат основание за доказване правото на собственост:",
         "1. писмени декларации на заявителите;", "2. свидетелски показания“."],
    )  # fmt: skip
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert st.nodes["chl-1/al-3"].text == (
        f"Правото се доказва с актове. {two} Не могат да бъдат основание за доказване правото на "
        "собственост:"
    )
    assert st.nodes["chl-1/al-3/t-2"].text == "свидетелски показания"


def test_a_point_whose_paragraph_dv_does_not_name() -> None:
    """ДВ бр. 106/2023, § 20, т. 4, б. „б“ on КСО ДР § 1, т. 5б."""
    st, steps = _run(
        ["Чл. 1. (1) Списък:", "1. едно;", "5а. пет.", "(2) Друг:", "1. две."],
        ["§ 1. В чл. 1:", _read(201800, "б) създава се т. 5б:"), "„5б. шест.“"],
    )
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert "chl-1/al-1/t-5b" in st.nodes


def test_the_void_unit_moves_on_when_the_one_in_its_place_also_changed_words() -> None:
    """ДВ бр. 62/2022, § 2 on ЗСВ чл. 136: „Досегашната ал. 10 става ал. 11 и в нея думите …“."""
    st, steps = _run(
        ["Чл. 1. (1) Първа.", "(2) Втора на Съвета.", "(3) Трета."],
        ["§ 1. В чл. 1, ал. 3 се отменя."],
        [
            "§ 1. В чл. 1 се правят следните изменения:",
            "1. Създава се нова ал. 2:",
            "„(2) Нова.“",
            "2. Досегашната ал. 2 става ал. 3 и в нея думите „на Съвета“ се заличават.",
            "3. Досегашната ал. 3 става ал. 4.",
        ],
    )
    live = {n.slug: n.text for n in st.nodes.values() if n.status == "live"}
    assert all(s.ok for s in steps), [s.reason for s in steps]
    assert live["chl-1/al-2"] == "Нова."
    assert live["chl-1/al-3"] == "Втора."
    assert "chl-1/al-4" not in live


def test_a_second_unit_under_one_number_counts_as_applied_only_when_held_and_read() -> None:
    """ЗЕС чл. 21, ал. 6: ДВ бр. 17/2026, § 52 creates it where бр. 99/2025 already had."""
    audit, curation = _script("curation-audit"), _script("curation")

    def version(number: int, year: int) -> dict[str, Any]:
        return {"cause": {"type": "inserted", "dv": {"number": number, "year": year}}}

    step: dict[str, Any] = {
        "ok": False,
        "dv": "бр. 17/2026",
        "instruction": "§ 52",
        "op": {"kind": "insert", "targets": [{"slug": "chl-21/al-6"}, {"slug": "chl-21/al-7"}]},
    }
    first = {"versions": [version(99, 2025)]}
    held = {
        "chl-21/al-6": {**first, "parallel": [version(17, 2026)]},
        "chl-21/al-7": {"versions": [version(17, 2026)]},
    }
    assert audit.held_seconds(step, held) == ["chl-21/al-6"]
    # not in the export, of another issue, or a part of the step missing: not applied
    assert not audit.held_seconds(step, {**held, "chl-21/al-6": first})
    other = {**first, "parallel": [version(18, 2026)]}
    assert not audit.held_seconds(step, {**held, "chl-21/al-6": other})
    assert not audit.held_seconds(step, {"chl-21/al-6": held["chl-21/al-6"]})
    # a renumbering to a taken number: the unit counts at its new place, not at its old one
    moved = {**step["op"], "kind": "renumber", "targets": [{"slug": "chl-21/al-5"}]}
    moved["to"] = [{"slug": "chl-21/al-6"}]
    assert audit.held_seconds({**step, "op": moved}, held) == ["chl-21/al-6"]
    assert not audit.held_seconds({**step, "op": moved}, {**held, "chl-21/al-6": first})
    # an instruction that creates nothing is not one
    changed = {**step, "op": {**step["op"], "kind": "replace"}}
    assert not audit.held_seconds(changed, held)

    f = {"secondUnits": {"k": ["chl-21/al-6"]}}
    read = {"sample": [{"read": ["chl-21"]}]}
    assert curation.second_read("k", f, read)
    assert not curation.second_read("k", {}, read)  # the reader's word is not enough
    assert not curation.second_read("k", f, {"sample": [{"read": ["chl-3"]}]})
    assert not curation.second_read("k", f, {"sample": [{"read": ["chl-21"], "wrong": ["chl-21"]}]})
    later = [*read["sample"], {"read": ["chl-21"], "unsettled": ["chl-21"]}]
    assert not curation.second_read("k", f, {"sample": later})


def _script(name: str) -> Any:
    path = Path(__file__).resolve().parents[2] / "scripts" / f"{name}.py"
    spec = importlib.util.spec_from_file_location(name.replace("-", "_"), path)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_a_ruling_on_the_amending_section_that_the_history_note_names() -> None:
    """КС Решение № 1/2011 (idMat 48075) on § 83 of the budget law, which rewrote чл. 17 ЗФИ."""
    from murtvi.bulk import census, recipes
    from murtvi.export.build import _KS_WORDING_RE, _material_reads
    from murtvi.parse.ks import ks_ops

    line = (
        "Установява противоконституционността на § 83 от Закона за държавния бюджет на Република "
        "България за 2011 г. (ДВ, бр. 99 от 17 декември 2010 г.)."
    )
    a = census.Act(key="закон за филмовата индустрия", base=(105, 2003), kind="zakon")
    a.names.add("Закона за филмовата индустрия")
    a.seen.append(("2011-04-15", 48075, "ref"))
    r = {
        "id_mat": 48075,
        "id_obj": 1,
        "date": "2011-04-15",
        "number": 31,
        "year": 2011,
        "kind": "ks",
        "title": "Решение № 1 от 31 март 2011 г. по конституционно дело № 22 от 2010 г.",
        "dispositive": [line],
    }

    def got() -> list[int]:
        return [
            e["idMat"]
            for e in recipes.generate(a, {48075: r}, [r], through="2026-12-28").amendments
        ]

    assert got() == []  # the note does not count it among the act's changes
    a.note_issues.add((31, 2011))
    assert got() == [48075]
    r["dispositive"] = ["Отхвърля искането за противоконституционност на § 83."]
    assert got() == []

    (reading,) = _material_reads()[48075]
    assert reading["was"] == line
    (op,) = ks_ops(["Р Е Ш И :", reading["read"]], ["Закона за филмовата индустрия"])
    assert op.note == "voids a wording" and [p[0].n for p in op.targets] == [17]
    m = _KS_WORDING_RE.search(reading["read"])
    assert m and (m["n"], m["y"]) == ("99", "2010")


def test_the_second_store_alone_settles_a_problem_read_again() -> None:
    from murtvi.export import aireview

    old = [{"id": "x", "fingerprint": "a", "verdict": "holds"}]
    two = [{"id": "x", "fingerprint": "b", "read": n, "verdict": "false"} for n in (1, 2)]
    got = aireview.standing(old, two, "b")
    assert got and got["verdict"] == "false"
    assert aireview.standing(old, None, "b") is None  # stale
    third = [*two[:1], {**two[1], "verdict": "holds"}, {**two[1], "read": 3, "verdict": "holds"}]
    got = aireview.standing(None, third, "b")
    assert got and got["verdict"] == "holds"


def test_one_false_reading_is_not_outvoted() -> None:
    from murtvi.export import aireview

    def r(*verdicts: str) -> list[dict[str, str] | None]:
        return [
            {"verdict": "holds", "answers": "false"} if v == "answers" else {"verdict": v}
            for v in verdicts
        ]

    assert aireview.firm(*r("holds", "holds"))
    assert aireview.firm(*r("holds", "spent", "holds"))
    assert aireview.firm(*r("unsettled", "holds", "holds"))
    assert not aireview.firm(*r("holds"))
    assert not aireview.firm(None, None)
    assert not aireview.firm(*r("unsettled", "false", "holds"))
    assert not aireview.firm(*r("holds", "false", "holds"))
    assert not aireview.firm(*r("holds", "false", "holds", "holds"))  # blind again: no answer
    assert aireview.firm(*r("false", "holds", "holds", "holds", "answers"))
    assert not aireview.firm(*r("holds", "answers", "false"))


def test_a_further_reading_stands() -> None:
    from murtvi.export import aireview

    def line(n: int, verdict: str) -> dict[str, object]:
        return {"read": n, "verdict": verdict, "fingerprint": "b"}

    got = aireview.standing(
        [{"verdict": "holds", "fingerprint": "b"}],
        [line(2, "false"), line(3, "holds"), line(4, "false")],
        "b",
    )
    assert got is not None
    assert got["verdict"] == "false"
