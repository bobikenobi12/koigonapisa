"""Days in force of an amending law: clauses ДВ words in ways that were misread, and clauses
a later law moved (data/bulk/moved-commencements.yaml)."""

from murtvi.export.build import _text_readings, apply_reads, move_commencement
from murtvi.legal.paths import path_slug
from murtvi.model import DvIssue
from murtvi.parse.amending import AmendOp, extract_in_force
from murtvi.parse.structure import parse_structure
from murtvi.timeline import Source, in_force_date


def _clauses(*lines: str) -> list[AmendOp]:
    act = parse_structure(
        ["ЗАКОН", "за пример", "Чл. 1. Текст.", "ЗАКЛЮЧИТЕЛНИ РАЗПОРЕДБИ", *lines]
    )
    return extract_in_force(act[0])


def test_a_term_of_n_months_after_promulgation() -> None:
    """ДВ бр. 94/2020, § 11 (ЗИД на ЗРБ)."""
    got = _clauses(
        "§ 11. Законът влиза в сила в 14-месечен срок след обнародването му в „Държавен "
        "вестник“, с изключение на § 9, който влиза в сила от деня на обнародването на закона в "
        "„Държавен вестник“."
    )
    assert [(o.in_force_rule, len(o.targets)) for o in got] == [
        ("promulgation+14m", 0),
        ("promulgation", 1),
    ]


def test_a_term_of_n_days_after_promulgation() -> None:
    """ДВ бр. 51/2020, § 13 (ЗУАВ): 14 days, not the default three; бр. 28/2004, § 12 (ЗОП)."""
    got = _clauses(
        "§ 13. Законът влиза в сила в 14-дневен срок след обнародването му в „Държавен вестник“."
    )
    assert [o.in_force_rule for o in got] == ["promulgation+14d"]
    assert in_force_date("2020-06-05", got[0].in_force_rule, None)[0] == "2020-06-20"
    got = _clauses(
        "§ 12. Този закон влиза в сила от 1 октомври 2004 г., с изключение на § 3, който влиза в "
        "сила от деня на обнародване на закона в „Държавен вестник“."
    )
    assert [(o.in_force_rule, len(o.targets)) for o in got] == [("date", 0), ("promulgation", 1)]


def test_a_paragraph_as_to_some_of_its_points() -> None:
    """ДВ бр. 97/2017, § 52: only т. 17, буква „а“ of § 41 waits, not the whole §."""
    got = _clauses(
        "§ 52. Законът влиза в сила от 1 януари 2018 г. с изключение на § 8 и 9, които влизат в "
        "сила от 1 декември 2017 г., и § 41 относно т. 17, буква „а“, която влиза в сила от 20 "
        "май 2019 г."
    )
    assert [(o.in_force, [path_slug(t) for t in o.targets]) for o in got] == [
        ("2018-01-01", []),
        ("2017-12-01", ["par-8", "par-9"]),
        ("2019-05-20", ["par-41/t-17/b-a"]),
    ]


def test_a_term_from_the_laws_own_day() -> None:
    """ДВ бр. 31/2007, § 37 (ЗЛПХМ); бр. 32/2026, § 10. A clause that names no provision
    („Забраната за улов … влиза в сила една година след …“, бр. 88/2005, § 70) dates nothing."""
    got = _clauses(
        "§ 37. Законът влиза в сила от деня на обнародването му в „Държавен вестник“, с изключение "
        "на § 22, който влиза в сила една година след влизането в сила на този закон."
    )
    assert [(o.in_force_rule, len(o.targets)) for o in got] == [
        ("promulgation", 0),
        ("promulgation+1y", 1),
    ]
    got = _clauses(
        "§ 10. Този закон влиза в сила в 14-дневен срок от обнародването му в „Държавен вестник“, "
        "с изключение на § 5, който влиза в сила 12 месеца след влизането в сила на този закон."
    )
    assert got[1].in_force_rule == "promulgation+14d+12m"
    assert in_force_date("2026-04-14", got[1].in_force_rule, None)[0] == "2027-04-29"
    assert not _clauses(
        "§ 70. Забраната влиза в сила една година след влизането в сила на този закон."
    )


def test_a_list_of_paragraphs_with_points_in_parentheses() -> None:
    """ДВ бр. 101/2009, § 77, т. 1 (ЗЗО): § 35 stands after two narrowed §§ of the list."""
    got = _clauses(
        "§ 77. Законът влиза в сила от деня на обнародването му в „Държавен вестник“, с "
        "изключение на:",
        "1. параграфи 4, 5, 10 (относно чл. 15, ал. 1, т. 2), 26, 27 (т. 1, буква „б“, т. 2, 4, 5 "
        "и 6), 28, 35 и 75, които влизат в сила от 1 януари 2010 г.",
    )
    late = next(o for o in got if o.in_force == "2010-01-01")
    slugs = [path_slug(t) for t in late.targets]
    assert {"par-4", "par-5", "par-26", "par-27/t-1/b-b", "par-27/t-6", "par-28", "par-35",
            "par-75"} <= set(slugs)  # fmt: skip
    assert "par-27" not in slugs


def test_in_force_on_a_date() -> None:
    """ДВ бр. 11/2023, § 23 (ППЗПП): „влиза в сила на“, not „от“."""
    got = _clauses("§ 23. Постановлението влиза в сила на 1 март 2023 г.")
    assert [o.in_force for o in got] == ["2023-03-01"]


def test_a_list_goes_on_after_quoted_words_dv_leaves_open() -> None:
    """ДВ бр. 61/2025, § 61, т. 2."""
    got = _clauses(
        "§ 61. Законът влиза в сила от деня на обнародването му в „Държавен вестник“, с "
        "изключение на:",
        "1. параграфи 42, § 45, т. 9, 10 (относно думите „след думите „глава първа“ се поставя "
        "запетая и се добавя „глава първа „а“), т. 11 и 16, § 46, т. 1, буква „а“, буква „аа“ "
        "относно думите „в текста преди т. 1 думите „по чл. 108а, 109, 110 (приготовление към "
        "тероризъм), чл. 111“ се заменят с „по чл. 114а – 114с“; § 48, 53 – 55 и § 60, които "
        "влизат в сила 6 месеца след обнародването на закона в „Държавен вестник“.",
    )
    late = next(o for o in got if o.in_force_rule == "promulgation+6m")
    assert [path_slug(t) for t in late.targets] == [
        "par-42", "par-45/t-9", "par-45/t-10", "par-45/t-11", "par-45/t-16",
        "par-46/t-1/b-a/b-aa", "par-48", "par-53", "par-54", "par-55", "par-60",
    ]  # fmt: skip


def test_a_day_moved_by_a_later_law() -> None:
    """ЗТР § 56: 1.10.2006, moved by ДВ бр. 80/2006 and бр. 53/2007 to 1.1.2008; the two
    §§ in force at once stay."""
    src = Source(id="ztr", title="", short="", dv=DvIssue(year=2006, number=34, date="2006-04-25"),
                 url="", sha256="", id_mat=1721)  # fmt: skip
    for unit in ("§ 56", "pzr/par-56"):
        ops = [
            AmendOp(kind="set-in-force", unit=unit, raw="", in_force="2006-10-01",
                    in_force_rule="date"),
            AmendOp(kind="set-in-force", unit=unit, raw="", in_force_rule="promulgation"),
        ]  # fmt: skip
        assert [o.in_force for o in move_commencement(src, ops)] == ["2008-01-01", None]


def test_the_day_of_an_order_is_not_the_laws() -> None:
    """ЗПУО, ДВ бр. 79/2015, § 16, ал. 10 stands before § 60, the law's own clause."""
    got = _clauses(
        "§ 16. Министърът на образованието и науката със заповед закрива частните училища. "
        "Заповедта се обнародва в „Държавен вестник“ и влиза в сила от деня на обнародването й, "
        "освен ако в нея е предвидено друго.",
        "§ 60. Законът влиза в сила от 1 август 2016 г.",
    )
    assert [o.in_force for o in got] == ["2016-08-01"]


def test_the_day_of_an_event_is_read_for_every_act_the_law_amends() -> None:
    """ЗИД на ЗЛПХМ, ДВ бр. 84/2018, § 78: six months after a notice of the Commission; the day is
    in data/bulk/text-readings.yaml, so ЗЛПХМ, assembled without a recipe of ours, gets it too."""
    reads = _text_readings("reads")[130493]
    got = _clauses(*apply_reads([str(reads[0]["line"])], {"idMat": 130493, "reads": reads}))
    dated = [o for o in got if o.targets]
    assert [(o.in_force, len(o.targets)) for o in dated] == [("2022-01-31", 43)]
