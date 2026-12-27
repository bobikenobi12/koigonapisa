# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Every law in force published or listed with its reason: the ЗС from the МРРБ's text, the
slugs of published acts, no law of the census dropped in silence."""

import json
import re
from pathlib import Path
from typing import Any

import yaml

from murtvi.bulk import coverage
from murtvi.bulk.census import InForce, build, in_force
from murtvi.bulk.dryrun import add_regs, unaccounted
from murtvi.bulk.scan import dated_title, mentions
from murtvi.config import repo_root
from murtvi.parse.seed import read_seed, sha256_text
from murtvi.parse.structure import parse_structure

DATA = repo_root() / "data"


def _zs() -> list[str]:
    spec = yaml.safe_load((DATA / "bulk/seeds.yaml").read_text("utf-8"))[
        "1951-92:закон за собствеността"
    ]
    text = (DATA / spec["text"]).read_text("utf-8")
    assert sha256_text(text) == spec["textSha256"]
    doc = read_seed(text, type_word="ЗАКОН", layout=spec["layout"])
    assert (doc.history[0].year, doc.history[0].number) == (1951, 92)
    assert (doc.history[-1].year, doc.history[-1].number) == (2022, 18)
    assert not doc.leftovers
    return doc.lines


def test_the_zs_seed_of_1951() -> None:
    lines = _zs()
    arts = [m[1] for x in lines if (m := re.match(r"^Чл\. (\d+[а-я]?)\.", x))]
    numbers = [int(re.sub(r"\D", "", a)) for a in arts]
    assert numbers == sorted(numbers) and set(numbers) == set(range(1, 117))
    assert any(x.startswith("Чл. 99. Правото на собственост се изгубва") for x in lines)
    # чл. 79: придобивната давност, its алинеи counted
    k = next(i for i, x in enumerate(lines) if x.startswith("Чл. 79. (1)"))
    assert lines[k + 1].startswith("(2) Ако владението е добросъвестно")
    # чл. 114: a paragraph between two letters is of the letter before it
    k = next(i for i, x in enumerate(lines) if x.startswith("Чл. 114."))
    marks = [m[0] for x in lines[k + 1 : k + 7] if (m := re.match(r"^(?:\(\d+\)|[а-я]\))", x))]
    assert marks == ["а)", "б)", "в)", "(2)"]
    assert lines.count("Преходни разпоредби") == 1
    (act,) = parse_structure(lines)
    pars = [u.slug for u in act.units if re.fullmatch(r"pr/par-\d+", u.slug)]
    assert pars == [f"pr/par-{i}" for i in range(1, 8)]


def _law(ident: str, title: str) -> InForce:
    return InForce(
        id=ident, title=title, short="X", kind="zakon", base={}, names=[title], first_seen="",
        last_seen="", amended=False, evidence="", status="in-force",
    )  # fmt: skip


def test_no_law_of_the_census_is_dropped_in_silence() -> None:
    laws = [_law("a", "Закон за а"), _law("b", "Закон за б"), _law("c", "Закон за в"),
            _law("d", "Закон за г")]  # fmt: skip
    got = unaccounted(laws, added=[{"id": "a"}], passed=[{"id": "b", "reason": "x"}],
                      curated_keys={"закон за в"})  # fmt: skip
    assert [x["id"] for x in got] == ["d"]


def test_published_slugs_are_one_to_one() -> None:
    slugs = json.loads((DATA / "bulk/slugs.json").read_text("utf-8"))["slugs"]
    assert len(set(slugs.values())) == len(slugs) > 290
    curated = {a["slug"] for a in yaml.safe_load(
        (DATA / "registry/acts.yaml").read_text("utf-8"))["acts"]}  # fmt: skip
    assert not curated & set(slugs.values())


def _seed(census_id: str) -> tuple[set[str], str]:
    spec = yaml.safe_load((DATA / "bulk/seeds.yaml").read_text("utf-8"))[census_id]
    doc = read_seed((DATA / spec["text"]).read_text("utf-8"), type_word="ЗАКОН")
    (act,) = parse_structure(doc.lines)
    assert not act.annexes
    return {u.slug for u in act.units}, "\n".join(doc.lines)


def test_the_seeds_of_the_partial_acts_read_whole() -> None:
    """КТК, ЗА, ЗОСИ and ЗБСППМН: every article up to the last one, the notes cut out."""
    ktk, text = _seed("1970-55:кодекс на търговското корабоплаване")
    # „Приложение към специалните видове кораби“ heads чл. 5; it opens no annex
    assert {"chl-1/al-1", "chl-5/al-3", "chl-346g/al-4", "chl-385/al-3"} <= ktk
    assert "информационно обслужване на корабоплаването\n" in text
    assert "Сиела" not in text
    za, _ = _seed("1988-60:закон за арбитража")
    assert {"chl-1/al-2", "chl-54/al-2"} <= za
    zosi, _ = _seed("1974-54:закон за опазване на селскостопанското имущество")
    assert {"chl-2/al-1/t-6", "chl-47"} <= zosi
    zb, text = _seed(
        "1958-13:закон за борба срещу противообществените прояви на малолетните и непълнолетните"
    )
    assert {"chl-2/al-1/b-a", "chl-4/al-1", "chl-49a/t-5", "chl-50/al-4"} <= zb
    assert "Изв., бр." not in text and "Глава девета Особени разпоредби" in text


def test_an_annex_of_articles_still_opens_an_annex() -> None:
    body = ["ЗАКОН", "за пример", "Чл. 1. Едно.", "Приложение към специалните кораби"]
    (heading,) = parse_structure([*body, "Чл. 2. Две."])
    assert not heading.annexes
    (annex,) = parse_structure([*body, "Чл. 1. Едно.", "Чл. 2. Две."])
    assert len(annex.annexes) == 1


def test_laws_the_index_never_shows_are_in_the_census() -> None:
    """ЗГРБ (ДВ бр. 62/1997) and the law of 2000 on the communist regime, neither amended
    since: in force by the census facts, each with its evidence; a misprinted title mended."""
    acts = {a.id: a for a in build([], None) if a.confirmed}
    assert "1997-62:закон за герб на република българия" in acts
    keep, _ = in_force(list(acts.values()), html_from="2003-01-28")
    assert {a.status for a in keep} == {"in-force"}
    assert all("census facts: " in a.evidence for a in keep)
    note = {"name": "Закона за закрила и развитие накултурата", "role": "ref", "line": 1,
            "key": "закон за закрила и развитие накултурата", "via": None,
            "note": "(обн., ДВ, бр. 50 от 1999 г.; изм., бр. 1 от 2000 г.)"}  # fmt: skip
    rec = {"id_mat": 1, "id_obj": 1, "number": 1, "year": 2020, "date": "2020-01-03",
           "issuer": "", "title": "x", "kind": "other", "mentions": [note]}  # fmt: skip
    (law,) = [a for a in build([rec], None) if a.base == (50, 1999)]
    assert law.current == "Закон за закрила и развитие на културата"


def test_a_pravilnik_whose_base_is_a_scan_starts_from_its_ministrys_text(tmp_path: Path) -> None:
    """ППЗСПЗЗ: only the decrees after the starting text's last issue apply on it, and an
    issue before it that no material explains (бр. 15/2015) holds nothing."""
    (tmp_path / "registry").mkdir()
    acts = {"acts": [{"slug": "zspzz", "kind": "zakon", "title": "Закон", "short": "ЗСПЗЗ"}]}
    (tmp_path / "registry/acts.yaml").write_text(
        yaml.safe_dump(acts, allow_unicode=True), encoding="utf-8"
    )
    (tmp_path / "registry/consolidation.yaml").write_text("acts: {}\n", encoding="utf-8")
    rows = (DATA / "bulk/regs-wave1.jsonl").read_text("utf-8").splitlines()
    (entry,) = [e for x in rows if (e := json.loads(x))["short"] == "ППЗСПЗЗ"]
    seeds = yaml.safe_load((DATA / "bulk/seeds.yaml").read_text("utf-8"))
    slugs = {entry["basis"]: "zspzz"}
    _, held = add_regs(tmp_path, [entry], law_slugs=slugs, pdf={})
    assert len(held) == 1
    added, held = add_regs(tmp_path, [entry], law_slugs=slugs, pdf={}, seeds=seeds)
    assert [a["slug"] for a in added] == ["ppzspzz"] and not held
    rec = yaml.safe_load((tmp_path / "registry/consolidation.yaml").read_text("utf-8"))
    recipe = rec["acts"]["ppzspzz"]
    assert recipe["seed"]["through"] == {"year": 2018, "number": 70} and not recipe["base"]
    assert recipe["amendments"][0]["idMat"] == 131668  # ПМС № 238/2018, ДВ бр. 93/2018


def test_coverage_names_every_law_and_why_one_is_missing() -> None:
    def law(k: str, year: int, mat: int | None) -> InForce:
        base = {"year": year, "number": 1, "idMat": mat}
        return InForce(k, f"Закон за {k}", k, "zakon", base, [], "", "", True, "", "in-force")

    laws = [law("а", 1990, None), law("б", 2005, 5), law("в", 1951, None), law("г", 1999, None),
            law("д", 2006, 6)]  # fmt: skip
    batch = {
        "added": [
            {"id": "б", "slug": "b", "short": "б"},
            {"id": "в", "slug": "v", "short": "в", "partial": True},
            {"id": "д", "slug": "d", "short": "д"},
        ],
        "notBuilt": [{"id": "г", "reason": "no PDF"}],
    }
    index = {
        "acts": [{"slug": s} for s in ("a", "b", "v")],
        "heldBack": [{"slug": "d", "reason": "failed-steps", "detail": "12 of 40 steps"}],
    }
    got = coverage.rows(laws, batch, [{"slug": "a", "title": "Закон за а"}], {}, index)
    assert [r.status for r in got] == ["curated", "automatic", "partial", "missing", "missing"]
    assert [r.reason for r in got][3:] == ["no PDF", "12 of 40 steps"]
    assert coverage.summary(got).startswith("3 of 5 laws in force")


def test_ppzdvp_speed_table_is_read_row_by_row_and_its_annex_stays_the_acts_own() -> None:
    text = (DATA / "seeds/ppzdvp.txt").read_text("utf-8")
    assert "Категория А | 50 | 80 | 100\n" in text
    doc = read_seed(text, type_word="ПРАВИЛНИК")
    act = parse_structure(doc.lines)[0]
    assert [a.title for a in act.annexes] == ["Приложение към чл. 25, ал. 1"]
    assert "chl-210" in {u.slug for u in act.units}


def test_the_regs_in_force_name_the_published_ones() -> None:
    base = {"id_mat": 7, "number": 1, "year": 2010}
    census: list[dict[str, Any]] = [
        {"key": ["pms", "36", "1996"], "kind": "правилник за прилагане", "issuer": "МС",
         "title": None, "base": None, "amendments": [{"title": "ПМС № 22"}], "in_force": True},
        {"key": ["num", "1", "2010"], "kind": "наредба", "issuer": "МВР", "title": "Наредба № 1",
         "base": base, "amendments": [], "in_force": True},
        {"key": ["num", "2", "2010"], "kind": "наредба", "issuer": "МВР", "title": "Наредба № 2",
         "base": base, "amendments": [], "in_force": False},
    ]  # fmt: skip
    wave1 = [{"id": "x", "base": {"idMat": None}, "adoptedBy": "ПМС № 36/1996"}]
    got = coverage.reg_rows(census, wave1, {"regs": [{"id": "x", "slug": "ppzdvp"}]})
    assert [(r["kind"], r["slug"]) for r in got] == [
        ("правилник за прилагане", "ppzdvp"),
        ("наредба", None),
    ]


def test_a_title_that_ends_in_a_date_is_read_whole() -> None:
    zunk = "Закона за уреждане на необслужваните кредити, договорени до 31 декември 1990 г."
    turks = (
        "Закона за възстановяване собствеността върху недвижими имоти на български граждани от "
        "турски произход, направили постъпки за заминаване в Република Турция и други страни "
        "през периода май – септември 1989 г."
    )
    for name, note in ((zunk, "(обн., ДВ, бр. 110 от 1993 г.)"),
                       (turks, "(обн., ДВ, бр. 66 от 1992 г.)")):  # fmt: skip
        got = mentions([f"§ 5. В {name} {note} се правят следните изменения:"])
        assert [m.name for m in got] == [name]
        assert dated_title(got[0].name)
