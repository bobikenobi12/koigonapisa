# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""EU acts from CELLAR, the Publications Office's repository: one snapshot of the regulations,
directives, decisions and framework decisions (CELEX sector 3, types R, L, D, F) with what
CELLAR states about their validity, and the measures Bulgaria notified for each directive
(docs/EU.md).

Read on 2027-01-01:

* The SPARQL endpoint answers without registration; ``robots.txt`` allows it. Its record in
  the EU's data catalogue (data.europa.eu, dataset ``sparql-cellar-of-the-publications-office``)
  gives the licence as the Commission's reuse decision, 2011/833/EU: reuse for commercial and
  non-commercial purposes, free, without an application (art. 4); the source is acknowledged and
  the meaning is not distorted (art. 6(2)). :data:`ATTRIBUTION` goes with every copy.
* Every sector-3 work of type R, L, D or F has ``resource_legal_year``, so the years
  partition them. A corrigendum is a work of its own (CELEX ``…R(01)``) with no validity
  data: it is not an act and is left out.
* ``resource_legal_in-force`` is missing on most older works. A missing flag stays missing
  here (:attr:`EuAct.in_force` is ``None``): it is never read as "in force".
* ``resource_legal_date_entry-into-force`` may hold several days (32016R0679: 2016-05-24 and
  2018-05-25, entry into force and application). All are kept; CELLAR does not say which is
  which.
* ``resource_legal_date_end-of-validity`` is the last day of validity; 9999-12-31 means none
  is set (:attr:`EuAct.open_ended`).
* Repeals are stated on the repealing act (``resource_legal_repeals_resource_legal``,
  ``…_implicitly_repeals_…``, ``…_replaces_…``) and read from there.
* A national measure is one work linked to every directive it was notified for.

One partition (a type and a year) is three small queries, or four for directives; a heavy
aggregate over everything got no answer in 90 s.
"""

from __future__ import annotations

import datetime as dt
import json
import re
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlencode

from murtvi.sources.http import FetchError, PoliteClient

ENDPOINT = "https://publications.europa.eu/webapi/rdf/sparql"
LICENCE = "http://data.europa.eu/eli/dec/2011/833/oj"
ATTRIBUTION = (
    "Source: Publications Office of the European Union, CELLAR (publications.europa.eu), "
    "© European Union. Reused under Commission Decision 2011/833/EU. The data were selected and "
    "restructured; only the Official Journal of the European Union is authentic."
)
ATTRIBUTION_BG = (
    "Източник: Служба за публикации на Европейския съюз, CELLAR, © Европейски съюз. "
    "Автентичен е само Официален вестник на Европейския съюз."
)

#: CELEX type letter → what the act is.
KINDS: dict[str, str] = {
    "R": "regulation",
    "L": "directive",
    "D": "decision",
    "F": "frameworkDecision",
}
#: a snapshot whose count of acts of a kind differs by more than this share from the one
#: before is not believed
MAX_MOVE = 0.03
PAGE = 5000
OPEN_END = "9999-12-31"

PREFIXES = (
    "PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>\n"
    "PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>\n"
)
BGR = "<http://publications.europa.eu/resource/authority/country/BGR>"
BUL = "<http://publications.europa.eu/resource/authority/language/BUL>"

# An act's CELEX: sector 3, year, type, number; „(01)“ tells apart acts published under one
# number. A corrigendum ends in „R(01)“ and does not match.
_CELEX = re.compile(r"^3(\d{4})([RLDF])(\d{4})(\(\d{2}\))?$")
_CORRIGENDUM = re.compile(r"R\(\d+\)$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

Row = dict[str, str]
Select = Callable[[str], list[Row]]


class CellarError(RuntimeError):
    """The endpoint gave no usable answer."""


def _works(kind: str, year: int) -> str:
    return (
        '?w cdm:resource_legal_id_sector "3"^^xsd:string ; '
        f'cdm:resource_legal_type "{kind}"^^xsd:string ; '
        f'cdm:resource_legal_year "{year}"^^xsd:gYear ; '
        "cdm:resource_legal_id_celex ?celex ."
    )


def years_query(kind: str) -> str:
    return (
        f"{PREFIXES}SELECT ?y (COUNT(DISTINCT ?w) AS ?n) WHERE {{ "
        '?w cdm:resource_legal_id_sector "3"^^xsd:string ; '
        f'cdm:resource_legal_type "{kind}"^^xsd:string ; cdm:resource_legal_year ?y }} '
        "GROUP BY ?y ORDER BY ?y"
    )


def base_query(kind: str, year: int) -> str:
    return (
        f"{PREFIXES}SELECT ?celex ?force ?eov ?eif ?eli ?rt WHERE {{ {_works(kind, year)} "
        "OPTIONAL { ?w cdm:resource_legal_in-force ?force } "
        "OPTIONAL { ?w cdm:resource_legal_date_end-of-validity ?eov } "
        "OPTIONAL { ?w cdm:resource_legal_date_entry-into-force ?eif } "
        "OPTIONAL { ?w cdm:resource_legal_eli ?eli } "
        "OPTIONAL { ?w cdm:work_has_resource-type ?rt } } "
        "ORDER BY ?celex ?force ?eov ?eif ?eli ?rt"
    )


def title_query(kind: str, year: int) -> str:
    return (
        f"{PREFIXES}SELECT ?celex ?title WHERE {{ {_works(kind, year)} "
        f"?e cdm:expression_belongs_to_work ?w ; cdm:expression_uses_language {BUL} ; "
        "cdm:expression_title ?title } ORDER BY ?celex ?title"
    )


def ended_query(kind: str, year: int) -> str:
    return (
        f"{PREFIXES}SELECT ?celex ?rel ?by WHERE {{ {_works(kind, year)} "
        "{ ?x cdm:resource_legal_repeals_resource_legal ?w . BIND('repealed' AS ?rel) } UNION "
        "{ ?x cdm:resource_legal_implicitly_repeals_resource_legal ?w . "
        "BIND('implicit' AS ?rel) } UNION "
        "{ ?x cdm:resource_legal_replaces_resource_legal ?w . BIND('replaced' AS ?rel) } "
        "?x cdm:resource_legal_id_celex ?by } ORDER BY ?celex ?rel ?by"
    )


def measures_query(year: int) -> str:
    m = "cdm:measure_national_implementing_"
    return (
        f"{PREFIXES}SELECT ?celex ?m ?id ?title ?type ?oj ?ojno ?ojdate ?notified ?link "
        f"WHERE {{ {_works('L', year)} "
        f"?m {m}implements_resource_legal ?w ; {m}implemented_by_country {BGR} . "
        "OPTIONAL { ?m cdm:work_id_document ?id } "
        "OPTIONAL { ?m cdm:work_title ?title } "
        f"OPTIONAL {{ ?m {m}type_act ?type }} "
        f"OPTIONAL {{ ?m {m}name_official_journal ?oj }} "
        f"OPTIONAL {{ ?m {m}number_official_journal ?ojno }} "
        f"OPTIONAL {{ ?m {m}date_official_journal ?ojdate }} "
        f"OPTIONAL {{ ?m {m}date_notification ?notified }} "
        f"OPTIONAL {{ ?m {m}national_website_link ?link }} }} "
        "ORDER BY ?celex ?m ?id ?title ?type ?oj ?ojno ?ojdate ?notified ?link"
    )


def sparql_select(client: PoliteClient, query: str) -> list[Row]:
    """Every row of a SELECT, read page by page; values as plain strings."""
    rows: list[Row] = []
    while True:
        paged = f"{query} LIMIT {PAGE} OFFSET {len(rows)}"
        url = f"{ENDPOINT}?{urlencode({'query': paged})}"
        try:
            resp = client.request("GET", url, headers={"Accept": "application/sparql-results+json"})
        except FetchError as exc:
            raise CellarError(str(exc)) from exc
        if resp.status_code != 200:
            raise CellarError(f"HTTP {resp.status_code} for: {paged[-200:]}")
        try:
            bindings = resp.json()["results"]["bindings"]
        except (ValueError, KeyError, TypeError) as exc:
            raise CellarError(f"not SPARQL JSON results for: {paged[-200:]}") from exc
        page = [{k: str(v["value"]) for k, v in b.items()} for b in bindings]
        rows.extend(page)
        if len(page) < PAGE:
            return rows


@dataclass
class Measure:
    """One measure Bulgaria notified to the Commission for a directive, as notified."""

    id: str
    title: str | None = None
    type: str | None = None
    journal: str | None = None
    number: str | None = None
    date: str | None = None
    notified: str | None = None
    url: str | None = None

    def to_json(self) -> dict[str, Any]:
        return {k: v for k, v in self.__dict__.items() if v is not None}


@dataclass
class EuAct:
    celex: str
    kind: str
    year: int
    number: int
    #: CELLAR's resource types (REG, REG_IMPL, DIR_DEL, DEC …)
    types: list[str] = field(default_factory=list)
    title: str | None = None
    eli: str | None = None
    #: CELLAR's flag; ``None`` when there is none, or when CELLAR holds both values
    in_force: bool | None = None
    entry_into_force: list[str] = field(default_factory=list)
    #: the last day of validity, when CELLAR names one
    end_of_validity: str | None = None
    #: CELLAR says no end is set (9999-12-31)
    open_ended: bool = False
    #: every value, when CELLAR holds more than one end (then neither field above is set)
    ends_stated: list[str] = field(default_factory=list)
    repealed_by: list[str] = field(default_factory=list)
    implicitly_repealed_by: list[str] = field(default_factory=list)
    replaced_by: list[str] = field(default_factory=list)
    measures: list[Measure] = field(default_factory=list)
    #: fields on which CELLAR holds more than one value; they are left empty
    conflicts: list[str] = field(default_factory=list)

    def to_json(self) -> dict[str, Any]:
        """One JSONL line: empty fields are left out, so an absent ``inForce`` is "no data"."""
        doc: dict[str, Any] = {
            "celex": self.celex,
            "kind": self.kind,
            "year": self.year,
            "number": self.number,
        }
        pairs: list[tuple[str, Any]] = [
            ("types", self.types),
            ("title", self.title),
            ("eli", self.eli),
            ("inForce", self.in_force),
            ("entryIntoForce", self.entry_into_force),
            ("endOfValidity", self.end_of_validity),
            ("openEnded", self.open_ended or None),
            ("endsStated", self.ends_stated),
            ("repealedBy", self.repealed_by),
            ("implicitlyRepealedBy", self.implicitly_repealed_by),
            ("replacedBy", self.replaced_by),
            ("measures", [m.to_json() for m in self.measures]),
            ("conflicts", self.conflicts),
        ]
        for key, value in pairs:
            if value is not None and value != []:
                doc[key] = value
        return doc


def _flag(value: str) -> bool | None:
    return {"1": True, "true": True, "0": False, "false": False}.get(value.strip().lower())


def _clean(text: str) -> str:
    return " ".join(text.replace("\u00a0", " ").split())


def _is_act(celex: str) -> bool:
    return bool(_CELEX.match(celex))


def build_acts(
    kind: str,
    base: Iterable[Row],
    titles: Iterable[Row] = (),
    ended: Iterable[Row] = (),
    measures: Iterable[Row] = (),
) -> tuple[list[EuAct], int, list[str]]:
    """The acts of one partition from its query rows; how many corrigenda were left out; and
    the CELEX numbers that are neither (left out too, and named: nothing is guessed).

    Pure.
    """
    acts: dict[str, EuAct] = {}
    flags: dict[str, set[bool]] = {}
    ends: dict[str, set[str]] = {}
    elis: dict[str, set[str]] = {}
    corrigenda: set[str] = set()
    odd: set[str] = set()
    for row in base:
        celex = row["celex"]
        m = _CELEX.match(celex)
        if not m:
            (corrigenda if _CORRIGENDUM.search(celex) else odd).add(celex)
            continue
        if m.group(2) != kind:
            odd.add(celex)
            continue
        act = acts.setdefault(
            celex, EuAct(celex=celex, kind=kind, year=int(m.group(1)), number=int(m.group(3)))
        )
        if "force" in row:
            flag = _flag(row["force"])
            if flag is None:
                raise CellarError(f"{celex}: in-force flag {row['force']!r}")
            flags.setdefault(celex, set()).add(flag)
        if "eov" in row:
            ends.setdefault(celex, set()).add(_day(celex, row["eov"]))
        if "eif" in row:
            day = _day(celex, row["eif"])
            if day not in act.entry_into_force:
                act.entry_into_force.append(day)
        if "eli" in row:
            elis.setdefault(celex, set()).add(row["eli"])
        if "rt" in row:
            rt = row["rt"].rsplit("/", 1)[-1]
            if rt not in act.types:
                act.types.append(rt)
    for celex, act in acts.items():
        act.entry_into_force.sort()
        act.types.sort()
        if len(flags.get(celex, ())) == 1:
            act.in_force = next(iter(flags[celex]))
        elif celex in flags:
            act.conflicts.append("inForce")
        if len(ends.get(celex, ())) == 1:
            end = next(iter(ends[celex]))
            if end == OPEN_END:
                act.open_ended = True
            else:
                act.end_of_validity = end
        elif celex in ends:
            act.conflicts.append("endOfValidity")
            act.ends_stated = sorted(ends[celex])
        if len(elis.get(celex, ())) == 1:
            act.eli = next(iter(elis[celex]))
        elif celex in elis:
            act.conflicts.append("eli")
    for row in titles:
        found = acts.get(row["celex"])
        title = _clean(row.get("title", ""))
        # several Bulgarian expressions: keep the first in the query's order (sorted)
        if found and title and found.title is None:
            found.title = title
    for row in ended:
        found = acts.get(row["celex"])
        by = row.get("by", "")
        if not found or not _is_act(by) or by == found.celex:
            continue
        target = {
            "repealed": found.repealed_by,
            "implicit": found.implicitly_repealed_by,
            "replaced": found.replaced_by,
        }.get(row.get("rel", ""))
        if target is None:
            raise CellarError(f"{found.celex}: relation {row.get('rel')!r}")
        if by not in target:
            target.append(by)
    seen: dict[str, dict[str, Measure]] = {}
    for row in measures:
        found = acts.get(row["celex"])
        if not found:
            continue
        key = row.get("id") or row["m"].rsplit("/", 1)[-1]
        mine = seen.setdefault(found.celex, {})
        measure = mine.get(key)
        if measure is None:
            measure = mine[key] = Measure(id=key)
            found.measures.append(measure)
        for attr, col in (
            ("title", "title"),
            ("type", "type"),
            ("journal", "oj"),
            ("number", "ojno"),
            ("date", "ojdate"),
            ("notified", "notified"),
            ("url", "link"),
        ):
            value = _clean(row.get(col, ""))
            if value and getattr(measure, attr) is None:
                setattr(measure, attr, value)
    for act in acts.values():
        act.repealed_by.sort()
        act.implicitly_repealed_by.sort()
        act.replaced_by.sort()
        act.measures.sort(key=lambda x: (x.date or "", x.id))
    return [acts[c] for c in sorted(acts)], len(corrigenda), sorted(odd)


def _day(celex: str, value: str) -> str:
    day = value[:10]
    if not _DATE.match(day):
        raise CellarError(f"{celex}: date {value!r}")
    return day


def partitions(select: Select, kinds: Iterable[str]) -> list[tuple[str, int, int]]:
    """(type, year, works) for every year CELLAR holds works of each type."""
    out: list[tuple[str, int, int]] = []
    for kind in kinds:
        for row in select(years_query(kind)):
            out.append((kind, int(row["y"][:4]), int(row["n"])))
    return out


def snapshot(
    select: Select,
    kinds: Iterable[str] = tuple(KINDS),
    years: Iterable[int] | None = None,
    log: Callable[[str], None] = lambda _: None,
) -> Iterator[EuAct]:
    """Every act of the given types (and years, when given), in CELEX order per partition."""
    wanted = set(years) if years is not None else None
    for kind, year, works in partitions(select, kinds):
        if wanted is not None and year not in wanted:
            continue
        acts, corrigenda, odd = build_acts(
            kind,
            select(base_query(kind, year)),
            select(title_query(kind, year)),
            select(ended_query(kind, year)),
            select(measures_query(year)) if kind == "L" else (),
        )
        line = f"{kind} {year}: {len(acts)} acts, {corrigenda} corrigenda left out"
        if odd:
            line += f"; not read as acts: {', '.join(odd[:20])}"
        if len(acts) + corrigenda + len(odd) != works:
            # one CELEX on two works, or a work with two: say so, keep what was read
            line += f"; CELLAR counts {works} works"
        log(line)
        yield from acts


def totals(acts: Iterable[EuAct]) -> dict[str, Any]:
    by_kind: dict[str, dict[str, int]] = {
        k: {"acts": 0, "inForce": 0, "notInForce": 0, "noFlag": 0, "withBulgarianTitle": 0}
        for k in KINDS.values()
    }
    measures = with_measures = measures_dv = conflicts = 0
    for a in acts:
        t = by_kind[KINDS[a.kind]]
        t["acts"] += 1
        t["inForce" if a.in_force else "noFlag" if a.in_force is None else "notInForce"] += 1
        t["withBulgarianTitle"] += a.title is not None
        measures += len(a.measures)
        with_measures += bool(a.measures)
        measures_dv += sum(1 for m in a.measures if m.number)
        conflicts += bool(a.conflicts)
    return {
        **by_kind,
        "directivesWithBulgarianMeasures": with_measures,
        "bulgarianMeasureLinks": measures,
        "bulgarianMeasureLinksWithJournalNumber": measures_dv,
        "actsWithConflictingValues": conflicts,
    }


#: What CELLAR must still say about two acts for a full snapshot to be believed: Directive
#: 95/46/EC ended and was repealed by Regulation (EU) 2016/679, which is in force.
def canaries(acts: dict[str, EuAct]) -> list[str]:
    bad: list[str] = []
    gdpr, old = acts.get("32016R0679"), acts.get("31995L0046")
    if gdpr is None or gdpr.in_force is not True or not gdpr.open_ended:
        bad.append("32016R0679 is not in force without an end")
    elif "2016-05-24" not in gdpr.entry_into_force:
        bad.append("32016R0679 has lost its entry into force")
    if old is None or old.in_force is not False or old.end_of_validity != "2018-05-24":
        bad.append("31995L0046 is not ended on 2018-05-24")
    elif "32016R0679" not in old.repealed_by:
        bad.append("31995L0046 is not repealed by 32016R0679")
    return bad


def meta(acts: list[EuAct], taken_at: dt.datetime, partial: bool) -> dict[str, Any]:
    return {
        "takenAt": taken_at.astimezone(dt.UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "endpoint": ENDPOINT,
        "licence": LICENCE,
        "attribution": ATTRIBUTION,
        "attributionBg": ATTRIBUTION_BG,
        "partial": partial,
        "totals": totals(acts),
    }


def changes(old: Iterable[dict[str, Any]], new: Iterable[EuAct], limit: int = 200) -> list[str]:
    """What differs in validity between the snapshot before and this one, one line each."""
    before = {d["celex"]: d for d in old}
    lines: list[str] = []
    added = 0
    keys = ("inForce", "endOfValidity", "openEnded", "repealedBy", "replacedBy")
    for act in sorted(new, key=lambda a: a.celex):
        doc = act.to_json()
        was = before.pop(act.celex, None)
        if was is None:
            added += 1
            continue
        diff = [f"{k}: {was.get(k)!r} → {doc.get(k)!r}" for k in keys if was.get(k) != doc.get(k)]
        if diff:
            lines.append(f"{act.celex}: {'; '.join(diff)}")
    head = [f"{added} new acts, {len(before)} no longer listed, {len(lines)} changed in validity"]
    return head + lines[:limit]


def moved(old: Iterable[dict[str, Any]], new: Iterable[EuAct]) -> list[str]:
    """The kinds whose count of acts differs by more than :data:`MAX_MOVE` from the snapshot
    before: CELLAR answered differently, or in part."""
    was: dict[str, int] = {}
    now: dict[str, int] = {}
    for d in old:
        was[d["kind"]] = was.get(d["kind"], 0) + 1
    for a in new:
        now[a.kind] = now.get(a.kind, 0) + 1
    return [
        f"{KINDS.get(k, k)}: {now.get(k, 0)} acts, {n} before"
        for k, n in sorted(was.items())
        if abs(now.get(k, 0) - n) > MAX_MOVE * n
    ]


def dump_jsonl(acts: Iterable[EuAct]) -> str:
    """One act a line, CELEX order: the same acts always give the same bytes."""
    lines = [
        json.dumps(a.to_json(), ensure_ascii=False, separators=(",", ":"))
        for a in sorted(acts, key=lambda a: a.celex)
    ]
    return "\n".join(lines) + "\n"


__all__ = [
    "ATTRIBUTION",
    "ATTRIBUTION_BG",
    "ENDPOINT",
    "KINDS",
    "LICENCE",
    "CellarError",
    "EuAct",
    "Measure",
    "build_acts",
    "canaries",
    "changes",
    "dump_jsonl",
    "meta",
    "moved",
    "partitions",
    "snapshot",
    "sparql_select",
    "totals",
]
