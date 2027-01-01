// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** Problems withheld by id (data/review/withheld.jsonl, lib/withheld.ts): absent everywhere, and nothing else moves. */

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Act as ActSchema, Graph as GraphSchema, Index as IndexSchema, type Act, type Graph } from "@murtvi/schema";
import { afterAll, describe, expect, it } from "vitest";
import { problemCounts } from "@/lib/buckets";
import { createStore, getAct, getActLight, getAllFindings, getFinding, getIndex, resolveDataDir, withheldFile } from "@/lib/data";
import { toolGetFinding, toolListFindings } from "@/lib/mcp-tools";
import { allProblems } from "@/lib/problem-list";
import { graphWithout, parseWithheld, readWithheld, withoutWithheld } from "@/lib/withheld";
import { DEMO, REPO, demoDataset, readJson } from "./helpers";

const scratch = mkdtempSync(path.join(tmpdir(), "koigonapisa-withheld-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

const FILE = path.join(REPO, "data/review/withheld.jsonl");

describe("data/review/withheld.jsonl", () => {
  const text = readFileSync(FILE, "utf8");

  it("is the file the site reads", () => {
    expect(withheldFile()).toBe(FILE);
  });

  it("has only valid lines: an id once, a day, a reason in one line", () => {
    const { lines, errors } = parseWithheld(text);
    expect(errors).toEqual([]);
    expect(lines.length).toBe(text.split("\n").filter((l) => l.trim()).length);
  });

  it("names every fault of a line, and the site runs on the lines that parse", () => {
    const good = '{"id": "kdp-chl-10--r1", "date": "2027-01-01", "reason": "Read again."}';
    const bad = [
      "{not json",
      '{"id": "a--r1", "date": "1.01.2027", "reason": "x"}',
      '{"id": "a--r2", "date": "2027-01-01"}',
      '{"id": "a--r3", "date": "2027-01-01", "reason": "x", "tier": "proven"}',
      '{"id": "a b", "date": "2027-01-01", "reason": "x"}',
      '{"id": "a--r4", "date": "2027-01-01", "reason": "x", "fingerprint": ""}',
      good,
    ];
    const { lines, errors } = parseWithheld([good, ...bad, ""].join("\n"));
    expect(lines.map((l) => l.id)).toEqual(["kdp-chl-10--r1"]);
    expect(errors.map((e) => e.split(":")[0])).toEqual(["line 2", "line 3", "line 4", "line 5", "line 6", "line 7", "line 8"]);
    const file = path.join(scratch, "mixed.jsonl");
    writeFileSync(file, [...bad, ""].join("\n"));
    expect([...readWithheld(file)]).toEqual(["kdp-chl-10--r1"]);
    expect(readWithheld(path.join(scratch, "none.jsonl")).size).toBe(0);
  });

  it("leaves none of its problems in the data the site runs on", () => {
    const { lines } = parseWithheld(text);
    const dir = resolveDataDir();
    for (const { id } of lines) {
      expect(getFinding(id), id).toBeUndefined();
      expect(getAllFindings().some((f) => f.id === id), id).toBe(false);
    }
    const ids = new Set(lines.map((l) => l.id));
    // only the acts an id can be of are read again from the export
    for (const s of getIndex().acts.filter((a) => lines.some((l) => l.id.startsWith(`${a.slug}-`)))) {
      const file = path.join(dir, "acts", `${s.slug}.json`);
      const light = getActLight(s.slug);
      if (!light || !existsSync(file)) continue;
      const raw = readJson(file) as Act;
      const hidden = raw.findings.filter((f) => ids.has(f.id));
      if (!hidden.length) {
        expect(s.health.findings, s.slug).toEqual(raw.summary.health.findings);
        continue;
      }
      const act = getAct(s.slug)!;
      expect(act.findings.length, s.slug).toBe(raw.findings.length - hidden.length);
      expect(light.findings.map((f) => f.id), s.slug).toEqual(act.findings.map((f) => f.id));
      for (const tier of ["proven", "probable", "signal"] as const) {
        const n = raw.summary.health.findings[tier] - hidden.filter((f) => f.tier === tier).length;
        expect(s.health.findings[tier], `${s.slug} ${tier}`).toBe(n);
        expect(act.summary.health.findings[tier], `${s.slug} ${tier}`).toBe(n);
        expect(light.summary.health.findings[tier], `${s.slug} ${tier}`).toBe(n);
      }
    }
  });
});

describe("a store with withheld problems", () => {
  const { index, acts } = demoDataset();
  const all = acts.flatMap((a) => a.findings);
  // a „Потвърдено“ of kdp and a „За проверка“ of ppzpp
  const HIDDEN = ["kdp-chl-10--r1", "ppzpp-chl-4--r1"];
  const open = (name: string, withheld?: string[]) => createStore({ dir: DEMO, cacheDir: path.join(scratch, name), ...(withheld ? { withheld: new Set(withheld) } : {}) });
  const s = open("hidden", HIDDEN);
  const plain = open("plain");
  const ds = { index: s.index, acts: s.light, act: s.act };

  it("has no page for them: the problem is not found by id", () => {
    for (const id of HIDDEN) {
      expect(plain.findings.get(id)).toBeTruthy();
      expect(s.findings.get(id)).toBeUndefined();
    }
  });

  it("lists and counts without them", () => {
    const rows = allProblems(s.light).map((r) => r.finding.id);
    expect(rows).toEqual(all.map((f) => f.id).filter((id) => !HIDDEN.includes(id)));
    expect(problemCounts(s.index).total).toBe(problemCounts(plain.index).total - 2);
    const kdp = s.bySlug.get("kdp")!.summary;
    expect(kdp.health.findings).toEqual({ proven: 3, probable: 2, signal: 1 });
    expect(s.bySlug.get("ppzpp")!.summary.health.findings).toEqual({ proven: 0, probable: 1, signal: 0 });
    expect(s.index.acts.find((a) => a.slug === "kdp")).toEqual(kdp);
    expect(s.index.totals).toEqual({ ...index.totals, proven: index.totals.proven - 1, signal: index.totals.signal - 1 });
    // the figures of the index are still the sum of its acts (scripts/smoke-api.mjs)
    for (const tier of ["proven", "probable", "signal"] as const) {
      expect(s.index.acts.reduce((n, a) => n + a.health.findings[tier], 0)).toBe(s.index.totals[tier]);
      expect(s.light.flatMap((a) => a.findings).filter((f) => f.tier === tier).length).toBe(s.index.totals[tier]);
    }
  });

  it("gives the act without them, and the act is still one of the contract", () => {
    const kdp = s.act("kdp")!;
    expect(kdp.findings.map((f) => f.id)).not.toContain("kdp-chl-10--r1");
    expect(kdp.findings.length).toBe(acts.find((a) => a.summary.slug === "kdp")!.findings.length - 1);
    expect(kdp.summary).toEqual(s.bySlug.get("kdp")!.summary);
    expect(() => ActSchema.parse(kdp)).not.toThrow();
    expect(() => IndexSchema.parse(s.index)).not.toThrow();
  });

  it("answers the API and MCP without them", () => {
    const list = toolListFindings(ds, { limit: 100 }) as { total: number; findings: { id: string }[] };
    expect(list.total).toBe(all.length - 2);
    expect(list.findings.map((f) => f.id).filter((id) => HIDDEN.includes(id))).toEqual([]);
    expect(toolGetFinding(ds, "kdp-chl-10--r1")).toMatchObject({ error: expect.stringContaining("Unknown") });
    expect(toolGetFinding(ds, "kdp-chl-14--r1")).toHaveProperty("finding.id", "kdp-chl-14--r1");
  });

  it("leaves every other problem, act and figure as it was", () => {
    for (const f of all.filter((x) => !HIDDEN.includes(x.id))) expect(s.findings.get(f.id)).toEqual(plain.findings.get(f.id));
    for (const slug of ["zpp", "zvo"]) {
      expect(s.bySlug.get(slug)).toEqual(plain.bySlug.get(slug));
      expect(s.act(slug)).toEqual(plain.act(slug));
    }
    const kdp = s.act("kdp")!;
    const before = plain.act("kdp")!;
    expect(kdp.units).toEqual(before.units);
    expect(kdp.references).toEqual(before.references);
    expect(kdp.summary.health.references).toBe(before.summary.health.references);
    expect(kdp.summary.health.score).toBe(before.summary.health.score);
    expect(s.index.totals.references).toBe(index.totals.references);
    // only hides: nothing new, no tier moved
    for (const f of s.findings.values()) expect(plain.findings.get(f.id)?.tier).toBe(f.tier);
  });

  it("ignores an id that is not in the export", () => {
    const none = open("unknown", ["no-such-act-chl-1--r1"]);
    expect(none.index).toEqual(plain.index);
    expect(none.light).toEqual(plain.light);
    expect([...none.findings.keys()]).toEqual([...plain.findings.keys()]);
  });
});

describe("withoutWithheld", () => {
  const { acts } = demoDataset();
  const kdp = acts.find((a) => a.summary.slug === "kdp")!;

  it("returns the act itself when none of its problems is withheld", () => {
    expect(withoutWithheld(kdp, new Set())).toBe(kdp);
    expect(withoutWithheld(kdp, new Set(["zpp-chl-9--r1"]))).toBe(kdp);
  });

  it("counts a range of signals once, and a range is gone only with its last member", () => {
    const [a, b, c] = kdp.findings.slice(0, 3).map((f, i) => ({ ...f, id: `s${i}`, tier: "signal" as const, ...(i < 2 ? { range: "chl-5-12" } : {}) }));
    const coverage = { extracted: 9, inScope: 9, outside: 0, wholeAct: 0, steps: 0, failedSteps: 0, failedAnnexSteps: 0, signalRanges: 2, deliberate: 0 };
    const act: Act = { ...kdp, findings: [a!, b!, c!], summary: { ...kdp.summary, coverage, health: { ...kdp.summary.health, findings: { proven: 0, probable: 0, signal: 3 } } } };
    const one = withoutWithheld(act, new Set(["s0"]));
    expect(one.summary.health.findings.signal).toBe(2);
    expect(one.summary.coverage).toEqual(coverage);
    const both = withoutWithheld(act, new Set(["s0", "s1"]));
    expect(both.summary.health.findings.signal).toBe(1);
    expect(both.summary.coverage).toEqual({ ...coverage, signalRanges: 1 });
    expect(withoutWithheld(act, new Set(["s2"])).summary.coverage?.signalRanges).toBe(1);
  });

  it("does not repeat the kernel's verdict on a reference only a withheld problem named", () => {
    const [f, g] = kdp.findings;
    const kernel = { theorem: "T", index: 0, verdict: "defect:repealed" };
    const act: Act = { ...kdp, references: kdp.references.map((r) => (r.id === f!.reference || r.id === g!.reference ? { ...r, kernel } : r)) };
    const out = withoutWithheld(act, new Set([f!.id]));
    expect(out.references.find((r) => r.id === f!.reference)).toEqual(kdp.references.find((r) => r.id === f!.reference));
    expect(out.references.find((r) => r.id === g!.reference)?.kernel).toEqual(kernel);
    expect(out.references.length).toBe(kdp.references.length);
  });
});

describe("graphWithout", () => {
  const graph = GraphSchema.parse(readJson(path.join(DEMO, "graph.json"))) as Graph;

  it("keeps the edge of a withheld problem, without the problem", () => {
    const out = graphWithout(graph, new Set(["zpp-chl-3--r1"]));
    expect(out.edges.length).toBe(graph.edges.length);
    expect(out.edges.some((e) => e.finding === "zpp-chl-3--r1")).toBe(false);
    expect(out.edges.find((e) => e.source === "zpp/chl-3" && e.target === "zpp/chl-5/al-1")).toMatchObject({ status: "ok" });
    expect(out.edges.filter((e) => e.finding)).toEqual(graph.edges.filter((e) => e.finding && e.finding !== "zpp-chl-3--r1"));
    expect(() => GraphSchema.parse(out)).not.toThrow();
    expect(graphWithout(graph, new Set(["none"]))).toBe(graph);
  });
});
