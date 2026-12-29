# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Amendments of pre-2003 issues that were lost: the reader refused or misread the issue."""

from pathlib import Path

from murtvi.amend.engine import ActState, Change, apply_group
from murtvi.bulk import pre2003 as pre
from murtvi.export.build import _OTHER_ACT_LEAD_RE, _REPEALS_ACTS_RE, _named_short
from murtvi.legal.paths import parse_slug
from murtvi.model import DvIssue
from murtvi.parse.amending import _Ctx, classify_text
from murtvi.parse.ks import ks_ops
from murtvi.parse.structure import parse_structure
from murtvi.refs.extract import extract_refs
from murtvi.refs.registry import Registry

# ДВ бр. 38/2001, КС Решение № 7/2001
RULING = [
    "Р Е Ш И :",
    "Обявява за противоконституционна разпоредбата на § 6 ПЗР на ЗДС (обн., ДВ, бр. 44 от "
    "1996 г.; изм., бр. 104 от 1996 г., бр. 55, 61, 117 от 1997 г.).",
    "Председател: Христо Данов",
]


def test_a_ruling_that_names_the_law_by_its_abbreviation() -> None:
    ours = DvIssue(year=1996, number=44, date="1996-05-21")
    other = DvIssue(year=2007, number=78, date="2007-09-28")
    assert _named_short(RULING, "Закон за държавната собственост", ours) == "ЗДС"
    # the Закон за дипломатическата служба is ЗДС too: another promulgation
    assert _named_short(RULING, "Закон за дипломатическата служба", other) is None
    (op,) = ks_ops(RULING, ["Закона за държавната собственост", "ЗДС"])
    assert op.kind == "repeal" and op.note == "ks-voided"
    assert (op.targets[0][0].n, op.targets[0][0].zone) == (6, "pzr")
    b = pre.Block(0, 0, 2, "Решение № 7 от 10 април 2001 г.", True, kind="ks")
    assert pre.amends(b, RULING, {"здс (обн., дв, бр. 44 от 1996"})
    assert not pre.amends(b, RULING, {"здс (обн., дв, бр. 78 от 2007"})


def test_the_issue_number_before_the_word() -> None:
    assert pre.names_issue("ДЪРЖАВЕН ВЕСТНИК 111\n\nБРОЙ\n\nСофия\n", 111)
    assert not pre.names_issue("ДЪРЖАВЕН ВЕСТНИК 111\n\nБРОЙ\n\nСофия\n", 11)


def test_an_issue_with_a_hand_text_keeps_its_column_reading() -> None:
    """ДВ бр. 93/1998: ЗБДС is read by hand; the Закон за далекосъобщенията, whose §§ amend
    ЗДС and ЗОС, only passes its checks in column order."""
    hand = [pre.HandText("x.txt", "Законът за X", "УКАЗ № 1\n§ 1. Текст.", "")]
    rd = pre.Reader(None, [], text_of=lambda p: "", text_columns=lambda p: "Чл. 7. Колони.")  # type: ignore[arg-type]
    ip = pre.IssuePdf(93, 1998, "1998-08-11", 5389, text_layer=True, hand=True)
    key = (93, 1998)
    rd._path[key], rd._hand[key] = Path("x.pdf"), hand
    rd._variants[key] = [pre.hand_variant(hand, rd._variant("Чл. 1. Ред."))]
    assert rd.variants(ip) == 2
    raw, _, bs = rd._get(ip, 1)
    assert "Чл. 7. Колони." in raw and [b.hand for b in bs] == [True]


def test_a_range_in_words_of_another_act(registry: Registry) -> None:
    text = "Член 270 до 278 от Закона за задълженията и договорите (обн., ДВ, бр. 275 от 1950 г.)."
    refs = extract_refs(text, act="zapsmp", src=parse_slug("pzr/par-9/t-2"), registry=registry)
    assert {r.act for r in refs} == {"zzd"} and len(refs) == 9
    # an act's own articles stay read as before
    own = extract_refs("чл. 24 до 26 се прилагат", act="zapsmp", src=parse_slug("chl-84"),
                       registry=registry)  # fmt: skip
    assert [r.path[0].n for r in own] == [24]


def test_a_section_that_changes_or_repeals_other_laws() -> None:
    assert _OTHER_ACT_LEAD_RE.match("Изменения в други закони:")  # ЗМСМА ПЗР § 6
    assert _REPEALS_ACTS_RE.match("Този закон отменя:")  # ЗАПСМП ПЗР § 9
    assert not _REPEALS_ACTS_RE.match("Този закон урежда:")


def _amended(law: list[str], instruction: str) -> dict[str, str]:
    st = ActState.from_parsed(parse_structure(["ЗАКОН", "за таксите", *law])[0], "z")
    ops, _ = classify_text(instruction, _Ctx(), unit="par-1")
    steps = apply_group(st, [(o, Change("amended", "x")) for o in ops])
    assert steps and all(s.ok for s in steps)
    return {k: n.text for k, n in st.nodes.items()}


def test_the_full_stop_of_a_sentence_becomes_a_comma() -> None:
    """ДВ бр. 111/1999, § 17 on ЗУНК чл. 12а, ал. 3."""
    got = _amended(
        ["Чл. 12а. Задълженията се обявяват с решението. Когато е взето решение, размерът е друг."],
        "В чл. 12а в края на изречение първо точката се заменя със запетая и се добавя „освен в "
        "случаите на избран купувач“, а изречение второ се заличава.",
    )
    assert got["chl-12a"] == (
        "Задълженията се обявяват с решението, освен в случаите на избран купувач."
    )


def test_words_with_their_own_full_stop_before_the_units() -> None:
    """ДВ бр. 93/1998, § 4 on ЗДС ПЗР § 6а."""
    got = _amended(
        ["Чл. 6. Държавата осъществява суверенни права."],
        "В чл. 6 след думите „суверенни права“ се поставя запетая и се добавя „освен ако със "
        "закон не е установено друго.“.",
    )
    assert got["chl-6"].endswith("суверенни права, освен ако със закон не е установено друго.")


def test_fines_quoted_in_words_and_raised_in_figures() -> None:
    """ДВ бр. 11/1998, § 11 on ЗПРПМ чл. 84 (its text read in new leva)."""
    got = _amended(
        ["Чл. 84. Наказва се с глоба от пет до петдесет лева."],
        "В чл. 84 думите „пет хиляди“ и „петдесет хиляди“ се заменят съответно със „100 000“ и "
        "„1 000 000“.",
    )
    assert got["chl-84"] == "Наказва се с глоба от 100 до 1000 лева."


def test_an_article_a_list_names_by_its_number() -> None:
    """ДВ бр. 28/2000, §§ 32 and 34 on ЗАПСМП чл. 84 and 90."""
    got = _amended(
        ["Чл. 84. Разпоредбите на чл. 23, т. 4, чл. 24 до 26, чл. 32 до 34 и чл. 37 се прилагат."],
        "В чл. 84 след думите „чл. 34“ съюзът „и“ се заменя със запетая, а след думите „чл. 37“ "
        "се добавя „и чл. 58“.",
    )
    assert "чл. 24 до 26, чл. 32 до 34, чл. 37 и чл. 58 се прилагат." in got["chl-84"]
    got = _amended(
        ["Чл. 90. Разпоредбите на чл. 23, т. 4 и 7, чл. 25 и 26 се прилагат."],
        "В чл. 90 след думите „чл. 25“ съюзът „и“ се заменя със запетая, а след думите „чл. 26“ "
        "се добавя „и чл. 58“.",
    )
    assert got["chl-90"] == "Разпоредбите на чл. 23, т. 4 и 7, чл. 25, 26 и чл. 58 се прилагат."


def test_leva_written_out_and_a_trailing_zero() -> None:
    got = _amended(
        ["Чл. 84. Наказва се с глоба от 100 до 1000 лева."],
        "В чл. 84 думите „от 100 до 1000 лв.“ се заменят с „от 1000 до 20 000 лв.“.",
    )
    assert got["chl-84"].endswith("от 1000 до 20 000 лв.")
    got = _amended(
        ["Чл. 22. Наказва се с глоба от 0,2 до 1 лв., ако не подлежи на друго."],
        "В чл. 22 думите „0,20 до 1 лв.“ се заменят с „50 до 200 лв.“.",
    )
    assert got["chl-22"] == "Наказва се с глоба от 50 до 200 лв., ако не подлежи на друго."


def test_a_range_of_old_leva_in_words() -> None:
    """ДВ бр. 10/1998, § 2 on ЗАПСМП чл. 97, ал. 4 (its text read in new leva)."""
    got = _amended(
        ["Чл. 97. Налага се имуществена санкция в размер от двадесет до двеста лева."],
        "В чл. 97 думите „двадесет хиляди до двеста хиляди“ се заменят с „двеста хиляди до два "
        "милиона“.",
    )
    assert got["chl-97"].endswith("от двеста до две хиляди лева.")


def test_a_form_title_after_an_annex_basis_is_no_act(registry: Registry) -> None:
    """ППЗЗКИ, приложение № 20."""
    text = "към чл. 159, ал. 6 РЕГИСТЪР (електронен) за отчет на проведено обучение"
    (ref,) = extract_refs(text, act="ppzzki", src=parse_slug("pril-20"), registry=registry)
    assert ref.act == "ppzzki"
    (ref,) = extract_refs("съгласно чл. 346 ДФЕС", act="zop", src=parse_slug("chl-1"),
                          registry=registry)  # fmt: skip
    assert ref.act == "unresolved"


def test_everywhere_reads_a_slash_with_and_without_its_space() -> None:
    """ДВ бр. 41/2003, § 81 on ППЗЛОД, приложение № 3."""
    got = _amended(
        ["Чл. 7. Preis DM/Цени в ГМ за дивеч и Preis DM/ Цени в ГМ за услуга."],
        "В чл. 7 навсякъде думите „Preis DM/ Цени в ГМ“ се заменят с „Preis EUR/Цени в евро“.",
    )
    assert got["chl-7"] == "Preis EUR/Цени в евро за дивеч и Preis EUR/Цени в евро за услуга."


def test_a_point_after_the_text_before_the_points() -> None:
    """ДВ бр. 84/2023, § 3 on ЗОНПИ чл. 11, ал. 1."""
    got = _amended(
        ["Чл. 11. Правоотношението се прекратява при:", "1. смърт;", "2. акт по глава осма."],
        "В чл. 11 в текста преди т. 1 думата „Правоотношението“ се заменя с „Правомощията“, а в "
        "т. 2 накрая се добавя „от Закона за противодействие на корупцията“.",
    )
    assert got["chl-11"] == "Правомощията се прекратява при:"
    assert got["chl-11/t-2"].startswith("акт по глава осма от Закона за противодействие на")


def test_running_heads_read_into_the_text() -> None:
    from murtvi.parse.dvpdf import drop_heads

    assert drop_heads(
        [
            "5. ползването в съответстСТР. 7 вие с изискванията",
            "ал. 1 (бр. СТР. 4 33, 34 и 46 от 1990 г.)",
            "които биха се дължаС ТР . 2 1 ли на същата дата",
            "вноски от продажби на",
            "БРО Й",
            "101 манипулиран тютюн",
            "БРОЙ",
            "Цена 0,55 лв. (550 лв.)",
            "101 лв. за всеки БРОЙ стоки",
        ],
        101,
    ) == [
        "5. ползването в съответствие с изискванията",
        "ал. 1 (бр. 33, 34 и 46 от 1990 г.)",
        "които биха се дължали на същата дата",
        "вноски от продажби на",
        "манипулиран тютюн",
        "101 лв. за всеки БРОЙ стоки",
    ]


def test_a_struck_comma_is_the_one_right_before_the_words() -> None:
    """ДВ бр. 54/2023, § 6 on ЗДРВЗ чл. 19, ал. 7: no comma stands before the word, and the cut
    ran back to an earlier clause's."""
    got = _amended(
        ["Чл. 19. Заповедите за освобождаване на резервите, за тяхното преместване са "
         "задължителни за търговците предприятието и организациите съхранители."],
        "В чл. 19 думата „предприятието“ и запетаята пред нея се заличават.",
    )  # fmt: skip
    assert got["chl-19"] == (
        "Заповедите за освобождаване на резервите, за тяхното преместване са задължителни за "
        "търговците и организациите съхранители."
    )


def test_a_struck_comma_picks_its_words() -> None:
    """ДВ бр. 99/2025, § 29 on ЗПФИ чл. 200, ал. 1."""
    got = _amended(
        ["Чл. 200. Място, на което се търгуват деривати върху стоки, квоти за емисии или "
         "деривати върху квоти за емисии, изготвя доклад."],
        "В чл. 200 думите „квоти за емисии“ и запетаята пред тях се заличават.",
    )  # fmt: skip
    assert got["chl-200"] == (
        "Място, на което се търгуват деривати върху стоки или деривати върху квоти за емисии, "
        "изготвя доклад."
    )
