// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Problems withheld from the site by id (`data/review/withheld.jsonl`, docs/REVIEW-AI.md §6): a later reading
 * refuted them and the next export, which drops them for good, is hours away. The file can only hide: it adds
 * no problem and changes no tier. lib/data.ts applies it where the export is read, so every page, list, count,
 * check, feed and API answer is without them.
 *
 * A line that does not parse is skipped when the site runs and fails tests/withheld.test.ts.
 */

import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import type { ActSummary, Finding, Graph, Index, Reference, Totals } from "@murtvi/schema";

export const WithheldLine = z
  .object({
    /** The problem's id, as in the export. One that is not in the export hides nothing. */
    id: z.string().regex(/^\S+$/),
    /**
     * What the reading rested on (pipeline `aireview.fingerprint`: the citing words and every version of the target).
     * The export does not carry it, and working it out here would take both acts whole and a second copy of the
     * pipeline's hashing, so the site hides by id; the pipeline's export check removes a line whose fingerprint is
     * no longer the problem's.
     */
    fingerprint: z.string().regex(/^[0-9a-f]{16}$/).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** One line, English. */
    reason: z.string().regex(/^\S[^\n\r]*$/),
  })
  .strict();
export type WithheldLine = z.infer<typeof WithheldLine>;

/** The file's lines, and what is wrong with those that are not one (`line 3: …`). Blank lines are skipped. */
export function parseWithheld(text: string): { lines: WithheldLine[]; errors: string[] } {
  const lines: WithheldLine[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  text.split("\n").forEach((raw, i) => {
    if (!raw.trim()) return;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      errors.push(`line ${i + 1}: not JSON`);
      return;
    }
    const parsed = WithheldLine.safeParse(json);
    if (!parsed.success) errors.push(`line ${i + 1}: ${parsed.error.issues.map((x) => `${x.path.join(".") || "line"}: ${x.message}`).join("; ")}`);
    else if (seen.has(parsed.data.id)) errors.push(`line ${i + 1}: ${parsed.data.id} is there twice`);
    else {
      seen.add(parsed.data.id);
      lines.push(parsed.data);
    }
  });
  return { lines, errors };
}

/** The ids the file withholds; none when there is no file. Never throws: the site runs on the lines that parse. */
export function readWithheld(file: string): Set<string> {
  try {
    if (!existsSync(file)) return new Set();
    return new Set(parseWithheld(readFileSync(file, "utf8")).lines.map((l) => l.id));
  } catch {
    return new Set();
  }
}

type Less = Record<Finding["tier"] | "signalRanges", number>;

/** As lib/buckets.ts signalRanges: a range of signals once. */
const ranges = (findings: Finding[]) => new Set(findings.filter((f) => f.tier === "signal").map((f) => f.range ?? f.id)).size;

function lessOf(all: Finding[], kept: Finding[]): Less {
  const n = (l: Finding[], t: string) => l.filter((f) => f.tier === t).length;
  return { proven: n(all, "proven") - n(kept, "proven"), probable: n(all, "probable") - n(kept, "probable"), signal: n(all, "signal") - n(kept, "signal"), signalRanges: ranges(all) - ranges(kept) };
}

const minus = (n: number, k: number) => Math.max(0, n - k);

function summaryLess(s: ActSummary, less: Less): ActSummary {
  const f = s.health.findings;
  return {
    ...s,
    health: { ...s.health, findings: { proven: minus(f.proven, less.proven), probable: minus(f.probable, less.probable), signal: minus(f.signal, less.signal) } },
    ...(s.coverage ? { coverage: { ...s.coverage, signalRanges: minus(s.coverage.signalRanges, less.signalRanges) } } : {}),
  };
}

/**
 * An act (whole, or its light entry) without the withheld problems: they leave `findings`, the summary counts
 * them no more, and the kernel's verdict on a reference only they named is not repeated, so the reference reads
 * as any other nothing was recorded against. The same object when the act has none of them.
 */
export function withoutWithheld<A extends { summary: ActSummary; findings: Finding[]; references: Reference[] }>(act: A, ids: ReadonlySet<string>): A {
  if (!ids.size || !act.findings.some((f) => ids.has(f.id))) return act;
  const kept = act.findings.filter((f) => !ids.has(f.id));
  const named = new Set(kept.map((f) => f.reference));
  const gone = new Set(act.findings.filter((f) => ids.has(f.id) && !named.has(f.reference)).map((f) => f.reference));
  return {
    ...act,
    summary: summaryLess(act.summary, lessOf(act.findings, kept)),
    findings: kept,
    references: act.references.map((r) => {
      if (!gone.has(r.id) || !r.kernel) return r;
      const rest = { ...r };
      delete rest.kernel;
      return rest;
    }),
  };
}

function totalsLess(t: Totals, less: Less): Totals {
  return {
    ...t,
    proven: minus(t.proven, less.proven),
    probable: minus(t.probable, less.probable),
    signal: minus(t.signal, less.signal),
    ...(t.signalRanges === undefined ? {} : { signalRanges: minus(t.signalRanges, less.signalRanges) }),
  };
}

/**
 * The index for acts some of whose problems are withheld: `acts` as (summary now, its findings in the export, its
 * findings now). Each summary is replaced, and the totals its act belongs to (the export's split: `curation`)
 * lose what the act lost.
 */
export function indexWithout(index: Index, acts: { summary: ActSummary; all: Finding[]; kept: Finding[] }[]): Index {
  if (!acts.length) return index;
  const now = new Map(acts.map((a) => [a.summary.slug, a.summary]));
  let { totals, totalsAutomatic } = index;
  for (const a of acts) {
    const less = lessOf(a.all, a.kept);
    if (a.summary.curation === "automatic") totalsAutomatic = totalsAutomatic && totalsLess(totalsAutomatic, less);
    else totals = totalsLess(totals, less);
  }
  return { ...index, acts: index.acts.map((s) => now.get(s.slug) ?? s), totals, ...(totalsAutomatic ? { totalsAutomatic } : {}) };
}

/** The graph with the edge of a withheld problem as an edge nothing is recorded against. */
export function graphWithout(graph: Graph, ids: ReadonlySet<string>): Graph {
  if (!ids.size || !graph.edges.some((e) => e.finding && ids.has(e.finding))) return graph;
  return {
    ...graph,
    edges: graph.edges.map((e) => {
      if (!e.finding || !ids.has(e.finding)) return e;
      const rest = { ...e, status: "ok" as const };
      delete rest.finding;
      return rest;
    }),
  };
}
