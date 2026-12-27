// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The search evaluation set (tests/fixtures/search-eval.json, docs/SEARCH.md) on the certified
 * export: how many of the queries of each kind find what they should. FLOOR is a ratchet: raise a
 * number when the engine gets better, never lower one to make a change pass. Unlike the golden set
 * (every case must pass) this one has queries the engine does not answer yet.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getIndex, getSearchIndex, searchEverything } from "@/lib/data";
import { judge, score, table, type EvalCase } from "./search-eval";

const { cases } = JSON.parse(readFileSync(path.join(import.meta.dirname, "fixtures/search-eval.json"), "utf8")) as { cases: EvalCase[] };
const real = !getIndex().demo;

/** The least share of each kind that must pass, in percent. */
const FLOOR: Record<string, number> = {
  topic: 78,
  question: 65,
  everyday: 79,
  typo: 81,
  inflection: 90,
  translit: 87,
  layout: 95,
  citation: 98,
  "citation-no-act": 100,
  act: 97,
  outside: 100,
  phrase: 100,
  number: 80,
  "dv-issue": 100,
  date: 100,
  finding: 100,
  instant: 92,
  robust: 100,
  all: 86.9,
};

describe("the evaluation set", () => {
  it("has at least 300 queries, each once, each with an expectation and a reason", () => {
    expect(cases.length).toBeGreaterThanOrEqual(300);
    expect(new Set(cases.map((c) => `${c.mode ?? ""}${c.q}`)).size).toBe(cases.length);
    for (const c of cases) expect(c.why, c.q).toBeTruthy();
  });

  it("never throws, whatever the query", () => {
    for (const c of cases) for (const prefix of [false, true]) expect(() => searchEverything(c.q, { limit: 5, prefix, group: "article" }), c.q).not.toThrow();
  });
});

describe.runIf(real)("the evaluation set on the certified export", () => {
  it("finds at least as much as before, kind by kind", () => {
    const have = new Set(getSearchIndex().acts.map((a) => a.slug));
    const rows = cases.map((c) => {
      const t0 = performance.now();
      const r = searchEverything(c.q, { limit: 20, prefix: c.mode === "instant", group: "article" });
      return { c, r, fail: judge(c, r), ms: performance.now() - t0 };
    });
    const s = score(rows);
    // The holdout's failures are counted, not shown: they are not to be tuned for.
    console.log([`${have.size} acts`, table(s), ...rows.filter((x) => x.fail && !x.c.split).map((x) => `- ${x.c.cat} „${x.c.q.slice(0, 60)}“: ${x.fail}`)].join("\n"));
    const below = Object.entries(FLOOR).filter(([cat, floor]) => {
      const of = rows.filter((x) => cat === "all" || x.c.cat === cat);
      return (100 * of.filter((x) => !x.fail).length) / of.length < floor;
    });
    expect(below.map(([cat]) => cat)).toEqual([]);
  });
});
