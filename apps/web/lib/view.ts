// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Finding, Reference, Unit, UnitRef } from "@murtvi/schema";
import { skeletonUnit } from "./catalog";
import { actSlugs, headlineFindings, getAct, getFindingTarget, getIndex, getSkeleton, hasAct } from "./data";
import type { Lang } from "./trust";

const key = (r: { act: string; slug: string }) => `${r.act}/${r.slug}`;

/**
 * The target units that decide whether findings hold on a day, keyed `act/slug`. Only what
 * {@link findingActiveAt} reads (span and status of each version) goes to the client: a
 * target's full versions (ДВ data, lineage, text) would multiply the page's payload.
 * Pass findings; on a day other than the data's, the references too (lib/legal/ref-mark.ts). The targets of
 * findings are kept in memory (lib/data.ts); any other unit is read from its act's unit list.
 */
export function targetsFor(items: { tgt: UnitRef }[]): Record<string, Pick<Unit, "versions">> {
  const out: Record<string, Pick<Unit, "versions">> = {};
  // one lookup table per cited act: a code cites the same acts thousands of times
  const units = new Map<string, Map<string, ReturnType<typeof skeletonUnit>>>();
  for (const { tgt } of items) {
    const k = key(tgt);
    if (k in out) continue;
    const known = getFindingTarget(k);
    if (known) {
      out[k] = known;
      continue;
    }
    const sk = getSkeleton(tgt.act);
    // A whole-act reference (slug "") follows the act's first provision; act-level repeal repeals all.
    if (!sk) continue;
    let bySlug = units.get(tgt.act);
    if (!bySlug) units.set(tgt.act, (bySlug = new Map(sk.units.map((x) => [x.slug, x]))));
    const u = tgt.slug ? bySlug.get(tgt.slug) : skeletonUnit(sk, "");
    if (u) out[k] = { versions: u.versions as Unit["versions"] };
  }
  return out;
}

/** Page paths of cited units we publish, keyed `act/slug`. */
export function targetHrefs(items: { tgt: UnitRef }[]): Record<string, string> {
  const out: Record<string, string> = {};
  const slugs = new Map<string, Set<string>>();
  for (const { tgt } of items) {
    if (!hasAct(tgt.act)) continue;
    let units = slugs.get(tgt.act);
    if (tgt.slug && !units) slugs.set(tgt.act, (units = new Set(getSkeleton(tgt.act)!.units.map((u) => u.slug))));
    const exists = !tgt.slug || units!.has(tgt.slug);
    if (exists) out[key(tgt)] = tgt.slug ? `/akt/${tgt.act}/${tgt.slug}` : `/akt/${tgt.act}`;
  }
  return out;
}

export function unitsUnder(act: Act, slug: string): Unit[] {
  const self = act.units.find((u) => u.slug === slug);
  if (!self) return [];
  const desc = act.units.filter((u) => u.slug.startsWith(`${slug}/`) || u.parent === slug);
  return [self, ...desc.filter((u, i, a) => a.indexOf(u) === i)];
}

export function refsUnder(act: Act, units: Unit[]): Reference[] {
  const slugs = new Set(units.map((u) => u.slug));
  return act.references.filter((r) => slugs.has(r.src.slug));
}

export function actTitle(act: Pick<Act, "summary">, lang: Lang): string {
  return lang === "en" ? (act.summary.titleEn ?? act.summary.title) : act.summary.title;
}

/** A citation to offer as the „Проверка на препратка“ example: a finding's target, else an article. */
export function checkExample(): string | undefined {
  const f = headlineFindings().find((x) => hasAct(x.tgt.act) && x.tgt.path.length > 0);
  if (f) return f.tgt.label;
  const first = actSlugs()[0];
  const a = first ? getAct(first) : undefined;
  const art = a?.units.find((u) => u.path.length === 1 && u.path[0]!.t === "art");
  return a && art ? `${art.label} от ${a.summary.short}` : undefined;
}
