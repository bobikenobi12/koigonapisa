// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Reference } from "@murtvi/schema";
import { formatDv } from "@/lib/format";
import { getAct, getActsLight, getIndex } from "@/lib/data";
import type { MapAct } from "./ref-map";

/** The order of the patches: first what everything rests on. */
const KINDS = ["konstitutsiya", "kodeks", "zakon"];

/**
 * Whether the reference is in the text on `day`: the rule by which the export counts `health.references`
 * (`_live_at` in pipeline/src/murtvi/export/build.py). An act's file also has the references of its old
 * texts and of those not yet in force.
 */
export const inText = (r: Pick<Reference, "live">, day: string): boolean => r.live.from <= day && (!r.live.to || day < r.live.to);

let kept: MapAct[] | undefined;

/**
 * The curated acts for the map of the home page, with the references in their text on the day of the data, so
 * that the map adds up to the headline (`totals.references`). From the export: read once per process (each act's
 * file is parsed and dropped), then kept, about 100 KB. Call it from a cached page only.
 */
export function curatedMap(): MapAct[] {
  if (kept) return kept;
  const acts = getActsLight().filter((a) => (a.summary.curation ?? "curated") === "curated");
  const day = getIndex().asOf;
  const out = acts.map(({ summary }): MapAct => {
    const act = getAct(summary.slug);
    const refs = act?.references.filter((r) => inText(r, day)) ?? [];
    const place = new Map(refs.map((r, i) => [r.id, i]));
    const ranges = new Set<string>();
    const problems: MapAct["problems"] = [];
    for (const f of act?.findings ?? []) {
      const at = place.get(f.reference);
      if (at === undefined) continue;
      // the members of one range are one problem
      if (f.range) {
        if (ranges.has(f.range)) continue;
        ranges.add(f.range);
      }
      const since = f.brokenSince?.cause?.dv;
      problems.push({ id: f.id, at, tier: f.tier, label: `${f.src.label} → ${f.tgt.label}${since ? `, ${formatDv(since, "bg")}` : ""}` });
    }
    return { slug: summary.slug, short: summary.short, title: summary.title, refs: refs.length, problems };
  });
  const rank = (slug: string) => {
    const i = KINDS.indexOf(acts.find((a) => a.summary.slug === slug)?.summary.kind ?? "");
    return i < 0 ? KINDS.length : i;
  };
  kept = out.filter((a) => a.refs > 0).sort((a, b) => rank(a.slug) - rank(b.slug) || b.refs - a.refs);
  return kept;
}
