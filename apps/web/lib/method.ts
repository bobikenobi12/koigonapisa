// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { DefectKind, Finding, Unit, Version } from "@murtvi/schema";
import type { SpanState } from "@/components/ui/in-force-strip";
import { brokenOn } from "@/lib/broken-since";

/**
 * /metodologia shows the method on one real problem. This one is short, its issue of ДВ is a
 * ruling anybody can open, and both texts fit on a phone.
 */
export const EXAMPLE = "zlz-chl-101-al-6--r2";

/** The example problem, or the first that can stand in for it: with a day, an issue of ДВ and a proof. */
export function exampleOf(findings: readonly Finding[]): Finding | undefined {
  const fits = (f: Finding) => Boolean(brokenOn(f) && f.brokenSince?.cause?.dv && f.proof && f.tier !== "signal");
  return findings.find((f) => f.id === EXAMPLE && fits(f)) ?? findings.find((f) => fits(f) && f.review) ?? findings.find(fits);
}

const STATE: Record<Version["status"], SpanState> = { live: "live", repealed: "dead", voided: "dead", pending: "soon" };

/** The spans of a provision for InForceStrip, equal neighbours joined; `quote` marks the wordings that hold the reference. */
export function spansOf(unit: Pick<Unit, "versions"> | undefined, quote?: string): { from: string; to?: string; state: SpanState }[] {
  const out: { from: string; to?: string; state: SpanState }[] = [];
  for (const v of unit?.versions ?? []) {
    const state = quote && v.status === "live" ? (v.text?.includes(quote) ? "cites" : "other") : STATE[v.status];
    const last = out.at(-1);
    if (last && last.state === state && last.to === v.span.from) {
      if (v.span.to) last.to = v.span.to;
      else delete last.to;
    } else out.push({ from: v.span.from, ...(v.span.to ? { to: v.span.to } : {}), state });
  }
  return out;
}

/** The dictionary's word for each kind of problem (lib/glossary). */
export const KIND_TERM: Record<DefectKind, string> = {
  dangling: "nyama-takava",
  absent: "lipsva",
  repealed: "kam-otmenena",
  "act-repealed": "kam-otmenen-akt",
  pending: "oshte-ne-e-v-sila",
  "ks-voided": "kam-protivokonstitutsionna",
  "ks-partial": "otchasti-protivokonstitutsionna",
  misdirected: "druga-razporedba",
  ambiguous: "dvusmislen-nomer",
  "orphan-delegation": "bez-osnovanie",
  "expired-deadline": "iztekal-srok",
  cycle: "v-krag",
};

/** The kinds the data has, the most frequent first, each with how many and one to look at („Вероятно“ before „За проверка“). */
export function kindsOf(findings: readonly Finding[]): { kind: DefectKind; count: number; example: Finding }[] {
  const by = new Map<DefectKind, Finding[]>();
  for (const f of findings) by.set(f.kind, [...(by.get(f.kind) ?? []), f]);
  return [...by.entries()]
    .map(([kind, list]) => ({ kind, count: list.length, example: list.find((f) => f.tier !== "signal") ?? list[0]! }))
    .sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind));
}
