// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Peak memory of the data layer (#137), as one server process uses it. Runs on CI
 * (.github/workflows/web-memory.yml), never on a laptop:
 *   npx jiti bench/memory.ts
 * MURTVI_ACT_CACHE_MB is the act cache, as in production. MURTVI_DATA_DIR picks the export, MURTVI_CACHE_DIR the store's cache (cold on the first run, warm
 * on the next). The work: the light lists, ten searches, citation checks, then every act once with
 * the references that lead to it, as a crawler of the provisions' pages would. Prints one JSON line;
 * maxRSS is the process's peak, heapAfterGc what stays reachable (run with --expose-gc).
 */

import { createStore, defaultCacheDir, resolveDataDir } from "../lib/data";
import { incomingRef, incomingTo } from "../lib/incoming";
import { checkCitation, type CheckDataset } from "../lib/legal/check";
import { search } from "../lib/search";

const QUERIES = ["обжалване", "наказателно постановление", "срок", "съдебно решение", "данъчна ревизия", "обществена поръчка", "глоба", "чл. 78а от ГПК", "медиация", "сигнал"];
const mb = (b: number) => Math.round(b / 2 ** 20);

const t0 = performance.now();
// as lib/data.ts load(): the act cache of production, not the default
const actCacheMb = Number(process.env.MURTVI_ACT_CACHE_MB) || 64;
const store = createStore({ dir: resolveDataDir(), cacheDir: defaultCacheDir(), actBudget: actCacheMb * 2 ** 20 });
const ds: CheckDataset = { index: store.index, acts: store.light, act: store.act };

let checksum = 0;
for (const a of ds.acts) checksum += a.findings.length + a.timeline.length + (a.deliberate?.length ?? 0);
for (const q of QUERIES) checksum += search(store.search(), q).total;
for (const a of ds.acts.slice(0, 10)) checksum += checkCitation(ds, `чл. 1 от ${a.summary.short}`, undefined, ds.index.asOf).type.length;

let incoming = 0;
for (const { summary } of ds.acts) {
  const act = store.act(summary.slug);
  checksum += act?.units.length ?? 0;
  // a page reads the act's lines and keeps those of one provision
  incoming += store.incoming(summary.slug).length;
  for (const u of act?.units.slice(0, 5) ?? []) checksum += incomingTo(store.incoming(summary.slug), u.slug).map((l) => incomingRef(summary.slug, l)).length;
}
if (!incoming) throw new Error("no incoming references were read: the measure would say nothing about them");
console.error(JSON.stringify(store.stats()));

const usage = process.memoryUsage();
(globalThis as { gc?: () => void }).gc?.();
const kept = process.memoryUsage();
console.log(
  JSON.stringify({
    acts: store.light.length,
    incoming,
    actCacheMb,
    cachedActsMB: mb(store.stats().cachedBytes),
    seconds: Math.round((performance.now() - t0) / 100) / 10,
    maxRssMB: Math.round(process.resourceUsage().maxRSS / 1024),
    heapUsedMB: mb(usage.heapUsed),
    heapAfterGcMB: mb(kept.heapUsed),
    checksum,
  }),
);
