# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The EU snapshot: rows as CELLAR returned them on 2027-01-01 → acts. No network."""

from __future__ import annotations

import datetime as dt
import json
from urllib.parse import parse_qs

import httpx
import pytest

from murtvi.sources import cellar
from murtvi.sources.http import USER_AGENT, PoliteClient

RT = "http://publications.europa.eu/resource/authority/resource-type/"
GDPR = [
    {
        "celex": "32016R0679",
        "force": "1",
        "eov": "9999-12-31",
        "eif": day,
        "eli": "http://data.europa.eu/eli/reg/2016/679/oj",
        "rt": RT + "REG",
    }
    for day in ("2018-05-25", "2016-05-24")
]
DIR_95_46 = [
    {
        "celex": "31995L0046",
        "force": "0",
        "eov": "2018-05-24",
        "eif": "1995-12-13",
        "eli": "http://data.europa.eu/eli/dir/1995/46/oj",
        "rt": RT + "DIR",
    }
]


def test_two_entry_dates_are_both_kept_and_the_open_end_is_not_a_date():
    (act,), corrigenda, odd = cellar.build_acts("R", GDPR)
    assert (corrigenda, odd) == (0, [])
    assert act.to_json() == {
        "celex": "32016R0679",
        "kind": "R",
        "year": 2016,
        "number": 679,
        "types": ["REG"],
        "eli": "http://data.europa.eu/eli/reg/2016/679/oj",
        "inForce": True,
        "entryIntoForce": ["2016-05-24", "2018-05-25"],
        "openEnded": True,
    }


def test_no_flag_stays_no_data():
    # 31995R0001 as returned: no in-force flag, no end of validity
    rows = [
        {"celex": "31995R0001", "eli": "http://data.europa.eu/eli/reg/1995/1/oj", "rt": RT + "REG"}
    ]
    (act,), _, _ = cellar.build_acts("R", rows)
    assert act.in_force is None
    doc = act.to_json()
    assert "inForce" not in doc and "endOfValidity" not in doc and "openEnded" not in doc
    assert cellar.totals([act])["regulation"] == {
        "acts": 1,
        "inForce": 0,
        "notInForce": 0,
        "noFlag": 1,
        "withBulgarianTitle": 0,
    }


def test_not_in_force_keeps_false_the_last_day_and_who_repealed_it():
    (act,), _, _ = cellar.build_acts(
        "L",
        DIR_95_46,
        titles=[{"celex": "31995L0046", "title": "Директива 95/46/ЕО  на\u00a0Европейския …"}],
        ended=[
            {"celex": "31995L0046", "rel": "repealed", "by": "32016R0679"},
            {"celex": "31995L0046", "rel": "repealed", "by": "32016R0679R(02)"},
            {"celex": "31995L0046", "rel": "implicit", "by": "31995L0046"},
        ],
    )
    doc = act.to_json()
    assert doc["inForce"] is False  # false is data, not an empty field
    assert doc["endOfValidity"] == "2018-05-24"
    assert doc["repealedBy"] == ["32016R0679"]  # not a corrigendum, not itself
    assert "implicitlyRepealedBy" not in doc
    assert doc["title"] == "Директива 95/46/ЕО на Европейския …"


def test_corrigenda_and_unknown_numbers_are_left_out_and_counted():
    rows = [
        *DIR_95_46,
        {"celex": "32016L0097R(01)", "rt": RT + "CORRIGENDUM"},
        {"celex": "32016L0097R(01)", "rt": RT + "DIR"},
        {"celex": "32016LXXXX"},
        {"celex": "32016R0679"},
    ]
    acts, corrigenda, odd = cellar.build_acts("L", rows)
    assert [a.celex for a in acts] == ["31995L0046"]
    assert corrigenda == 1
    assert odd == ["32016LXXXX", "32016R0679"]


def test_two_values_of_the_flag_are_no_data_and_said():
    rows = [{"celex": "32001D0001", "force": "1"}, {"celex": "32001D0001", "force": "0"}]
    (act,), _, _ = cellar.build_acts("D", rows)
    assert act.in_force is None
    assert act.to_json()["conflicts"] == ["inForce"]


def test_two_ends_are_kept_as_stated_and_neither_is_chosen():
    # CELLAR holds two ends for some acts (31995L0026 on 2027-01-01); these days are made up
    rows = [
        {"celex": "31995L0026", "force": "0", "eov": "2000-03-27"},
        {"celex": "31995L0026", "force": "0", "eov": "9999-12-31"},
    ]
    (act,), _, _ = cellar.build_acts("L", rows)
    doc = act.to_json()
    assert "endOfValidity" not in doc and "openEnded" not in doc
    assert doc["endsStated"] == ["2000-03-27", "9999-12-31"]
    assert doc["conflicts"] == ["endOfValidity"]


def test_a_flag_that_is_not_a_boolean_stops_the_snapshot():
    with pytest.raises(cellar.CellarError):
        cellar.build_acts("D", [{"celex": "32001D0001", "force": "maybe"}])


def test_a_second_act_under_one_number_is_an_act():
    acts, _, odd = cellar.build_acts("D", [{"celex": "32010D0001(01)"}, {"celex": "32010D0001"}])
    assert [a.celex for a in acts] == ["32010D0001", "32010D0001(01)"] and odd == []


M = "http://publications.europa.eu/resource/cellar/"
MEASURES = [
    # one measure notified for two directives: each row carries the directive it is listed under
    {
        "celex": "32016L0680",
        "m": M + "c02c3a26",
        "id": "270696",
        "title": "Закон за изменение и допълнение на Закона за защита на личните данни",
        "type": "Закон",
        "oj": "Държавен вестник",
        "ojno": "17",
        "ojdate": "2019-02-26",
        "notified": "2019-03-15",
    },
    {
        "celex": "32016L0680",
        "m": M + "18996ba3",
        "id": "202606905",
        "title": "Закон за Министерство на вътрешните работи",
        "type": "Закон",
        "oj": "Държавен вестник",
        "ojno": "66",
        "ojdate": "2026-07-21",
        "notified": "2026-09-04",
        "link": "https://dv.parliament.bg/DVWeb/showMaterialDV.jsp?idMat=244673",
    },
    {"celex": "32016L0680", "m": M + "18996ba3", "id": "202606905", "ojno": "66"},
    {"celex": "32016L9999", "m": M + "x", "id": "1"},
]


def test_bulgarian_measures_once_each_with_the_dv_issue():
    (act,), _, _ = cellar.build_acts(
        "L", [{"celex": "32016L0680", "force": "1"}], measures=MEASURES
    )
    assert [m.to_json() for m in act.measures] == [
        {
            "id": "270696",
            "title": "Закон за изменение и допълнение на Закона за защита на личните данни",
            "type": "Закон",
            "journal": "Държавен вестник",
            "number": "17",
            "date": "2019-02-26",
            "notified": "2019-03-15",
        },
        {
            "id": "202606905",
            "title": "Закон за Министерство на вътрешните работи",
            "type": "Закон",
            "journal": "Държавен вестник",
            "number": "66",
            "date": "2026-07-21",
            "notified": "2026-09-04",
            "url": "https://dv.parliament.bg/DVWeb/showMaterialDV.jsp?idMat=244673",
        },
    ]
    t = cellar.totals([act])
    assert t["bulgarianMeasureLinks"] == 2 and t["directivesWithBulgarianMeasures"] == 1


def fake_select(query: str) -> list[dict[str, str]]:
    if "GROUP BY ?y" in query:
        if '"R"^^' in query:
            return [{"y": "2016", "n": "1"}]
        if '"L"^^' in query:
            return [{"y": "1995", "n": "1"}, {"y": "2016", "n": "3"}]
        return []
    if "measure_national_implementing" in query:
        return MEASURES if '"2016"^^' in query else []
    if "expression_title" in query:
        return []
    if "BIND(" in query:
        if '"L"^^' in query and '"1995"^^' in query:
            return [{"celex": "31995L0046", "rel": "repealed", "by": "32016R0679"}]
        return []
    if '"R"^^' in query:
        return GDPR
    if '"1995"^^' in query:
        return DIR_95_46
    return [{"celex": "32016L0680", "force": "1"}, {"celex": "32016L0097R(01)"}]


def test_snapshot_walks_types_and_years_and_the_known_answers_hold():
    log: list[str] = []
    acts = list(cellar.snapshot(fake_select, log=log.append))
    assert [a.celex for a in acts] == ["32016R0679", "31995L0046", "32016L0680"]
    assert log[-1] == "L 2016: 1 acts, 1 corrigenda left out; CELLAR counts 3 works"
    assert cellar.canaries({a.celex: a for a in acts}) == []
    only = list(cellar.snapshot(fake_select, kinds=["L"], years=[1995]))
    assert [a.celex for a in only] == ["31995L0046"]


def test_known_answers_fail_when_cellar_changes_under_us():
    acts = {a.celex: a for a in cellar.snapshot(fake_select)}
    acts["32016R0679"].in_force = None
    acts["31995L0046"].repealed_by = []
    assert cellar.canaries(acts) == [
        "32016R0679 is not in force without an end",
        "31995L0046 is not repealed by 32016R0679",
    ]
    assert len(cellar.canaries({})) == 2


def test_the_file_is_sorted_one_act_a_line_and_meta_names_the_source():
    acts = list(cellar.snapshot(fake_select))
    text = cellar.dump_jsonl(acts)
    lines = [json.loads(line) for line in text.splitlines()]
    assert [d["celex"] for d in lines] == ["31995L0046", "32016L0680", "32016R0679"]
    assert text == cellar.dump_jsonl(reversed(acts))
    doc = cellar.meta(acts, dt.datetime(2027, 1, 1, 3, 0, tzinfo=dt.UTC), partial=False)
    assert doc["takenAt"] == "2027-01-01T03:00:00Z"
    assert doc["licence"] == "http://data.europa.eu/eli/dec/2011/833/oj"
    assert "Publications Office of the European Union" in doc["attribution"]
    assert doc["totals"]["directive"]["acts"] == 2


def test_changes_name_the_acts_whose_validity_moved():
    acts = list(cellar.snapshot(fake_select))
    old = [a.to_json() for a in acts if a.celex != "32016L0680"]
    for d in old:
        if d["celex"] == "31995L0046":
            d["inForce"] = True
            d.pop("endOfValidity")
    old.append({"celex": "31990L0001"})
    lines = cellar.changes(old, acts)
    assert lines[0] == "1 new acts, 1 no longer listed, 1 changed in validity"
    assert lines[1].startswith("31995L0046: inForce: True → False; endOfValidity: None → ")


def test_a_count_that_moved_by_more_than_a_few_percent_is_not_believed():
    old = [{"celex": f"3201{i % 10}L{i:04d}", "kind": "L"} for i in range(100)]
    acts = [cellar.EuAct(celex=d["celex"], kind="L", year=2010, number=1) for d in old]
    assert cellar.moved(old, acts[:97]) == []
    assert cellar.moved(old, acts[:96]) == ["directive: 96 acts, 100 before"]
    assert cellar.moved(old, []) == ["directive: 0 acts, 100 before"]
    assert cellar.moved([], acts) == []


def test_framework_decisions_are_acts():
    acts, _, odd = cellar.build_acts("F", [{"celex": "32008F0977", "force": "0"}])
    assert [a.kind for a in acts] == ["F"] and odd == []
    assert cellar.totals(acts)["frameworkDecision"]["notInForce"] == 1


def test_a_line_is_an_eu_act_of_the_schema():
    import jsonschema
    from referencing import Registry, Resource

    from murtvi import model
    from murtvi.config import schema_path

    schema = json.loads(schema_path().read_text(encoding="utf-8"))
    reg = Registry().with_resource(schema["$id"], Resource.from_contents(schema))
    validator = jsonschema.Draft202012Validator(
        {"$ref": f"{schema['$id']}#/$defs/EuAct"}, registry=reg
    )
    two_ends = [
        {"celex": "31995L0026", "eov": "2000-03-27"},
        {"celex": "31995L0026", "eov": "9999-12-31"},
    ]
    acts = [*cellar.snapshot(fake_select), *cellar.build_acts("L", two_ends)[0]]
    assert len(acts) == 4
    for act in acts:
        doc = act.to_json()
        validator.validate(doc)
        assert model.EuAct.model_validate(doc).model_dump(exclude_none=True) == doc


def test_select_pages_sends_a_generic_agent_and_nothing_else(monkeypatch):
    monkeypatch.setattr(cellar, "PAGE", 2)
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(200, text="User-agent: *\nAllow: /\n")
        seen.append(request)
        offset = int(parse_qs(request.url.query.decode())["query"][0].rsplit(" ", 1)[-1])
        rows = [{"celex": {"type": "literal", "value": f"3201{i}R0001"}} for i in range(3)]
        return httpx.Response(200, json={"results": {"bindings": rows[offset : offset + 2]}})

    with PoliteClient(transport=httpx.MockTransport(handler), sleep=lambda _: None) as client:
        rows = cellar.sparql_select(client, "SELECT ?celex WHERE { }")
    assert [r["celex"] for r in rows] == ["32010R0001", "32011R0001", "32012R0001"]
    assert len(seen) == 2
    for request in seen:
        assert request.url.host == "publications.europa.eu"
        assert request.headers["user-agent"] == USER_AGENT
        assert request.headers["accept"] == "application/sparql-results+json"
        assert "cookie" not in request.headers


def test_an_error_page_is_not_an_empty_answer():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404)
        return httpx.Response(200, text="<html>Virtuoso 42000 Error</html>")

    with (
        PoliteClient(transport=httpx.MockTransport(handler), sleep=lambda _: None) as client,
        pytest.raises(cellar.CellarError),
    ):
        cellar.sparql_select(client, "SELECT ?x WHERE { }")
