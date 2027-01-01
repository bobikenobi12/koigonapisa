// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Read-only access to the static export (`data/export/`, schema in packages/schema). Resolved
 * from the repository root, overridable with MURTVI_DATA_DIR; falls back to the synthetic demo
 * set in `data/demo/export/` when no real export exists. Where the export comes from (a git
 * checkout, `make fetch-export`, a container image) does not matter: only the directory does.
 *
 * Memory stays bounded whatever the number of acts (#137):
 * - a light layer is always in memory: the index, and per act its summary, ДВ timeline,
 *   findings, deliberate references, the references its findings name and the days its versions
 *   start (lib/catalog.ts);
 * - a full act is parsed when a page or a check asks for it, and kept in a small LRU cache
 *   (MURTVI_ACT_CACHE_MB of JSON, default 64; the newest act always stays);
 * - an act's unit list (slugs, spans, statuses), the references that lead to it (lib/incoming.ts),
 *   what the ДВ issues of the last year did to it (lib/legal/watch.ts) and the full-text index live
 *   on disk.
 *
 * The light layer, the unit lists and the search index come from one pass over the acts, one
 * act in memory at a time, and are kept in a cache directory (MURTVI_CACHE_DIR, default
 * `<tmp>/koigonapisa-cache`) keyed by a fingerprint of the export, so the processes of one
 * build or one container share them and only the first one reads every act. Every act file is
 * parsed with the zod mirror of the JSON Schema, in that pass and when loaded, so a contract
 * break fails the build instead of rendering garbage.
 *
 * Problems withheld by id (`data/review/withheld.jsonl`, lib/withheld.ts) are taken out here, when the store
 * is opened and when an act or the graph is read, so nothing that reads the dataset sees them. The cache
 * on disk holds the export as it is: a change of that file needs no new cache.
 */

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { lightOf, skeletonOf, skeletonUnit, type ActCore, type ActLight, type Skeleton } from "./catalog";
import { incomingLines, incomingRef, incomingTo, type IncomingLine, type IncomingRef } from "./incoming";
import { copiesOf, type CopySource } from "./legal/text-basis";
import { euTable, type EuTable } from "./eu";
import { summarizeConsolidation, type ConsolidationFile, type ConsolidationSummary } from "./coverage";
import { inHeadline, isAutomatic } from "./curation";
import { indexTimeline, type KernelIndex, type KernelTimelineFile } from "./legal/kernel-timeline";
import { mayHavePrintFooter, withoutPrintFooters } from "./legal/print-footer";
import { withSecondUnits } from "./legal/second-unit";
import { graphWithout, indexWithout, readWithheld, withoutWithheld } from "./withheld";
import { changeLines, endedRefs, mendsOf, watchedFrom, type ChangeLog, type EndedRef, type MendLine } from "./legal/watch";
import { Lru } from "./lru";
import type { SearchIndex } from "./search";
import { searchAll, type EngineOptions, type EngineResult } from "./search-engine";
import { openSearchIndex, SearchIndexWriter } from "./search-disk";
import {
  Act as ActSchema,
  Graph as GraphSchema,
  Index as IndexSchema,
  type Act,
  type Finding,
  type Graph,
  type Index,
  type Reference,
  type Unit,
  type DvIssue,
} from "@murtvi/schema";

export type { ActCore, ActLight, Skeleton } from "./catalog";

/** Walk up from `start` to the directory holding pnpm-workspace.yaml (the repo root). */
export function findRepoRoot(start = process.cwd()): string {
  let dir = path.resolve(/* turbopackIgnore: true */ start);
  for (;;) {
    if (existsSync(path.join(/* turbopackIgnore: true */ dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(/* turbopackIgnore: true */ start, "../..");
    dir = parent;
  }
}

/** The directory holding index.json, acts/ and graph.json. */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env, root = findRepoRoot()): string {
  if (env.MURTVI_DATA_DIR) return path.resolve(/* turbopackIgnore: true */ root, env.MURTVI_DATA_DIR);
  const real = path.join(/* turbopackIgnore: true */ root, "data", "export");
  if (existsSync(path.join(real, "index.json"))) return real;
  return path.join(/* turbopackIgnore: true */ root, "data", "demo", "export");
}

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Bump when the layout of the cache directory changes, or what the search index counts. */
const CACHE_FORMAT = 15;

interface CatalogFile {
  format: number;
  acts: ActLight[];
  /** Span and status of every unit a finding cites, keyed `act/slug` (lib/view.ts targetsFor). */
  targets: Record<string, Pick<Unit, "versions">>;
  /** Per act, how it was rebuilt (`consolidation/<act>.json` without the step log). */
  consolidation: Record<string, ConsolidationSummary>;
}

export interface StoreOptions {
  /** The export directory (index.json, acts/, graph.json, timelines/, consolidation/). */
  dir: string;
  /** Where the light layer, unit lists and search index are kept. */
  cacheDir?: string;
  /** Budget of the full-act cache, in bytes of act JSON. */
  actBudget?: number;
  /** Ids of problems to leave out (lib/withheld.ts). One that is not in the export does nothing. */
  withheld?: ReadonlySet<string>;
}

export interface Store {
  dir: string;
  index: Index;
  /** The ids of problems left out of this store (lib/withheld.ts). */
  withheld: ReadonlySet<string>;
  /** Light entries of the acts we have, in index order. */
  light: ActLight[];
  bySlug: Map<string, ActLight>;
  /** A full act, parsed on first use and kept in the LRU cache. */
  act(slug: string): Act | undefined;
  skeleton(slug: string): Skeleton | undefined;
  /** The references of every act that lead to a provision of this one. */
  incoming(act: string): IncomingLine[];
  /** What the ДВ issues of the last year did to an act (lib/legal/watch.ts), read from disk each time. */
  changeLog(act: string): ChangeLog;
  targets: Record<string, Pick<Unit, "versions">>;
  findings: Map<string, Finding>;
  /** References named by findings, by id. */
  refs: Map<string, Reference>;
  search(): SearchIndex;
  timelines(act: string): KernelIndex | undefined;
  consolidation(act: string): ConsolidationSummary | undefined;
  /** Diagnostics: how often a full act was parsed, and which acts are cached now. */
  stats(): { actLoads: number; cached: string[]; cachedBytes: number };
}

const actFile = (dir: string, slug: string) => path.join(/* turbopackIgnore: true */ dir, "acts", `${slug}.json`);

/** Every act comes in here, so what is cut from its text or put among its units is so for every page, search and API. */
function readAct(file: string, parse = (json: unknown) => json as Act): Act {
  const raw = readFileSync(file, "utf8");
  const act = parse(JSON.parse(raw));
  return withSecondUnits(mayHavePrintFooter(raw) ? withoutPrintFooters(act) : act);
}

/**
 * The export's identity: index.json (its generation time changes with every export) and the size
 * of every act file. Neither the export's path nor file times enter it, so a cache built next to
 * one copy of the export serves another: the container image ships the cache its build wrote
 * (Dockerfile), and a new container starts warm instead of reading every act first.
 */
function fingerprint(dir: string, indexRaw: string, index: Index): string {
  const h = createHash("sha256").update(`${CACHE_FORMAT}\n`).update(indexRaw);
  for (const s of index.acts) {
    const st = statSync(actFile(dir, s.slug), { throwIfNoEntry: false });
    h.update(`\n${s.slug}:${st ? st.size : "-"}`);
  }
  return h.digest("hex");
}

function sleep(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** One pass over the acts, one in memory at a time: light layer, unit lists, search index. */
function buildCache(dir: string, index: Index, out: string): void {
  mkdirSync(path.join(/* turbopackIgnore: true */ out, "skeleton"), { recursive: true });
  mkdirSync(path.join(/* turbopackIgnore: true */ out, "search"), { recursive: true });
  const writer = new SearchIndexWriter(path.join(/* turbopackIgnore: true */ out, "search"), index.asOf);
  mkdirSync(path.join(/* turbopackIgnore: true */ out, "incoming"), { recursive: true });
  const known = new Set(index.acts.map((a) => a.slug));
  // written out every so often, so that only a part of the corpus' references is in memory
  const incoming = new Map<string, string[]>();
  let held = 0;
  const flush = () => {
    for (const [slug, lines] of incoming) appendFileSync(path.join(/* turbopackIgnore: true */ out, "incoming", `${slug}.jsonl`), `${lines.join("\n")}\n`);
    incoming.clear();
    held = 0;
  };
  const changesFile = (slug: string) => path.join(/* turbopackIgnore: true */ out, "changes", `${slug}.json`);
  mkdirSync(path.join(/* turbopackIgnore: true */ out, "changes"), { recursive: true });
  const since = watchedFrom(index.asOf);
  const ended: EndedRef[] = [];
  const acts: ActLight[] = [];
  for (const s of index.acts) {
    const file = actFile(dir, s.slug);
    if (!existsSync(file)) continue;
    const act = readAct(file, (json) => ActSchema.parse(json));
    for (const [slug, lines] of incomingLines(act)) {
      if (!known.has(slug)) continue;
      let list = incoming.get(slug);
      if (!list) incoming.set(slug, (list = []));
      for (const l of lines) list.push(JSON.stringify(l));
      held += lines.length;
    }
    if (held > 20_000) flush();
    acts.push(lightOf(act));
    writeFileSync(path.join(/* turbopackIgnore: true */ out, "skeleton", `${s.slug}.json`), JSON.stringify(skeletonOf(act)));
    writeFileSync(changesFile(s.slug), JSON.stringify({ changes: changeLines(act, since), mended: [] } satisfies ChangeLog));
    for (const r of endedRefs(act, since)) ended.push(r);
    writer.add(act);
  }
  flush();
  writer.finish();
  const have = new Set(acts.map((a) => a.summary.slug));
  const targets: CatalogFile["targets"] = {};
  const byAct = new Map<string, string[]>();
  for (const a of acts)
    for (const f of a.findings) {
      if (!have.has(f.tgt.act)) continue;
      const slugs = byAct.get(f.tgt.act) ?? [];
      byAct.set(f.tgt.act, [...slugs, f.tgt.slug]);
    }
  for (const [act, slugs] of byAct) {
    const sk = readJson(path.join(/* turbopackIgnore: true */ out, "skeleton", `${act}.json`)) as Skeleton;
    for (const slug of slugs) {
      const u = skeletonUnit(sk, slug);
      if (u) targets[`${act}/${slug}`] = { versions: u.versions as Unit["versions"] };
    }
  }
  // the citing and the cited provision may be in two acts: joined when every unit list is on disk
  const mended = new Map<string, MendLine[]>();
  for (const act of new Set(ended.map((r) => r.tgt.act))) {
    if (!have.has(act)) continue;
    const sk = readJson(path.join(/* turbopackIgnore: true */ out, "skeleton", `${act}.json`)) as Skeleton;
    for (const m of mendsOf(ended.filter((r) => r.tgt.act === act), sk.units)) for (const end of new Set([m.src.act, m.tgt.act])) mended.set(end, [...(mended.get(end) ?? []), m]);
  }
  for (const [slug, list] of mended) writeFileSync(changesFile(slug), JSON.stringify({ ...(readJson(changesFile(slug)) as ChangeLog), mended: list }));
  const consolidation: CatalogFile["consolidation"] = {};
  for (const a of acts) {
    const file = path.join(/* turbopackIgnore: true */ dir, "consolidation", `${a.summary.slug}.json`);
    if (existsSync(file)) consolidation[a.summary.slug] = summarizeConsolidation(readJson(file) as ConsolidationFile);
  }
  const catalog: CatalogFile = { format: CACHE_FORMAT, acts, targets, consolidation };
  writeFileSync(path.join(/* turbopackIgnore: true */ out, "catalog.json"), JSON.stringify(catalog));
}

/**
 * The cache directory for this export, built if missing. Processes sharing the cache root wait
 * for the one building it (a lock directory) instead of each reading every act.
 */
function ensureCache(dir: string, index: Index, indexRaw: string, root: string): string {
  const final = path.join(/* turbopackIgnore: true */ root, fingerprint(dir, indexRaw, index));
  const ready = () => existsSync(path.join(/* turbopackIgnore: true */ final, "catalog.json"));
  if (ready()) return final;
  mkdirSync(root, { recursive: true });
  const lock = `${final}.lock`;
  const deadline = Date.now() + 10 * 60_000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      // Another process is building; a lock older than the deadline is a crashed build.
      if (ready()) return final;
      const st = statSync(lock, { throwIfNoEntry: false });
      if (!st) continue;
      if (Date.now() > deadline || Date.now() - st.mtimeMs > 10 * 60_000) {
        rmSync(lock, { recursive: true, force: true });
        continue;
      }
      sleep(200);
    }
  }
  try {
    if (ready()) return final;
    const tmp = `${final}.tmp-${process.pid}`;
    rmSync(tmp, { recursive: true, force: true });
    try {
      buildCache(dir, index, tmp);
    } catch (e) {
      rmSync(tmp, { recursive: true, force: true });
      throw e;
    }
    rmSync(final, { recursive: true, force: true });
    renameSync(tmp, final);
    prune(root, path.basename(final));
    return final;
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/** Remove cache directories of other exports untouched for a day. */
function prune(root: string, keep: string) {
  const old = Date.now() - 24 * 3600_000;
  for (const name of readdirSync(root)) {
    if (name === keep || !/^[0-9a-f]{64}$/.test(name)) continue;
    const p = path.join(/* turbopackIgnore: true */ root, name);
    const st = statSync(p, { throwIfNoEntry: false });
    if (st && st.mtimeMs < old) rmSync(p, { recursive: true, force: true });
  }
}

export function defaultCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.MURTVI_CACHE_DIR ? path.resolve(/* turbopackIgnore: true */ env.MURTVI_CACHE_DIR) : path.join(/* turbopackIgnore: true */ tmpdir(), "koigonapisa-cache");
}

export function createStore(opts: StoreOptions): Store {
  const { dir } = opts;
  const indexRaw = readFileSync(path.join(/* turbopackIgnore: true */ dir, "index.json"), "utf8");
  const exported = IndexSchema.parse(JSON.parse(indexRaw));
  const cache = ensureCache(dir, exported, indexRaw, opts.cacheDir ?? defaultCacheDir());
  const catalog = readJson(path.join(/* turbopackIgnore: true */ cache, "catalog.json")) as CatalogFile;
  const withheld: ReadonlySet<string> = opts.withheld ?? new Set();
  const light = catalog.acts.map((a) => withoutWithheld(a, withheld));
  const index = indexWithout(
    exported,
    light.flatMap((a, i) => (a === catalog.acts[i] ? [] : [{ summary: a.summary, all: catalog.acts[i]!.findings, kept: a.findings }])),
  );
  const bySlug = new Map(light.map((a) => [a.summary.slug, a]));
  const have = bySlug;
  const findings = new Map<string, Finding>();
  const refs = new Map<string, Reference>();
  for (const a of light) {
    for (const f of a.findings) findings.set(f.id, f);
    for (const r of a.references) refs.set(r.id, r);
  }
  const acts = new Lru<string, Act>(opts.actBudget ?? 64 * 2 ** 20);
  const skeletons = new Lru<string, Skeleton>(16);
  const incoming = new Lru<string, IncomingLine[]>(8 * 2 ** 20);
  const timelines = new Lru<string, KernelIndex | undefined>(32 * 2 ** 20);
  let actLoads = 0;
  let search: SearchIndex | undefined;

  const store: Store = {
    dir,
    index,
    withheld,
    light,
    bySlug,
    targets: catalog.targets,
    findings,
    refs,
    act(slug) {
      if (!have.has(slug)) return undefined;
      const hit = acts.get(slug);
      if (hit) return hit;
      const file = actFile(dir, slug);
      // Validated against the schema when the cache was built from this very export (the
      // fingerprint), and the schema neither strips nor transforms: plain JSON.parse suffices.
      const act = withoutWithheld(readAct(file), withheld);
      actLoads++;
      acts.set(slug, act, statSync(file).size);
      return act;
    },
    skeleton(slug) {
      if (!have.has(slug)) return undefined;
      let s = skeletons.get(slug);
      if (!s) skeletons.set(slug, (s = readJson(path.join(/* turbopackIgnore: true */ cache, "skeleton", `${slug}.json`)) as Skeleton));
      return s;
    },
    incoming(act) {
      if (!have.has(act)) return [];
      let l = incoming.get(act);
      if (!l) {
        const file = path.join(/* turbopackIgnore: true */ cache, "incoming", `${act}.jsonl`);
        const raw = existsSync(file) ? readFileSync(file, "utf8") : "";
        l = raw.split("\n").filter(Boolean).map((x) => JSON.parse(x) as IncomingLine);
        incoming.set(act, l, raw.length);
      }
      return l;
    },
    changeLog(act) {
      return have.has(act) ? (readJson(path.join(/* turbopackIgnore: true */ cache, "changes", `${act}.json`)) as ChangeLog) : { changes: [], mended: [] };
    },
    search() {
      search ??= openSearchIndex(
        path.join(/* turbopackIgnore: true */ cache, "search"),
        light.map((a) => ({ slug: a.summary.slug, short: a.summary.short, title: a.summary.title, kind: a.summary.kind, ...(a.summary.curation === "automatic" ? { automatic: true } : {}), ...(a.summary.status === "repealed" ? { repealed: true } : {}) })),
      );
      return search;
    },
    timelines(act) {
      if (!timelines.has(act)) {
        const file = path.join(/* turbopackIgnore: true */ dir, "timelines", `${act}.json`);
        const there = existsSync(file);
        timelines.set(act, there ? indexTimeline(readJson(file) as KernelTimelineFile) : undefined, there ? statSync(file).size : 0);
      }
      return timelines.get(act);
    },
    consolidation: (act) => catalog.consolidation[act],
    stats: () => ({ actLoads, cached: acts.keys(), cachedBytes: acts.weight }),
  };
  return store;
}

let store: Store | undefined;

/** `data/review/withheld.jsonl` of the repository; in the container image, of /app (Dockerfile). */
export function withheldFile(root = findRepoRoot()): string {
  return path.join(/* turbopackIgnore: true */ root, "data", "review", "withheld.jsonl");
}

function load(): Store {
  if (store) return store;
  const mb = Number(process.env.MURTVI_ACT_CACHE_MB);
  store = createStore({ dir: resolveDataDir(), ...(mb > 0 ? { actBudget: mb * 2 ** 20 } : {}), withheld: readWithheld(withheldFile()) });
  return store;
}

/** Kernel-checked unit timelines of one act (`timelines/<act>.json`), loaded on first use. */
export function getTimelines(act: string): KernelIndex | undefined {
  return load().timelines(act);
}

/** How an act was rebuilt (`consolidation/<act>.json`): base or seed, completeness, number of steps. */
export function getConsolidation(act: string): ConsolidationSummary | undefined {
  return load().consolidation(act);
}

/**
 * The first day a seeded act is known (#110): its seed's entry into force, or for an act whose
 * earliest text is not available (#138) its first amendment we hold; undefined for acts rebuilt
 * from ДВ.
 */
export function knownFrom(act: string): string | undefined {
  const c = getConsolidation(act);
  return c?.seed || c?.unknownBase ? c.baseInForce : undefined;
}

/** The consolidated copies part of an act's words rest on (lib/legal/text-basis.ts). */
export function getCopies(act: string): CopySource[] {
  const light = getActLight(act);
  return light ? copiesOf(light.summary, getConsolidation(act)) : [];
}

export function getIndex(): Index {
  return load().index;
}

/** The full act, units and references included: parsed on demand, a few kept in memory. */
export function getAct(slug: string): Act | undefined {
  return load().act(slug);
}

/** Slugs of the acts we publish, in index order. */
export function actSlugs(): string[] {
  return load().light.map((a) => a.summary.slug);
}

/** Every act's light entry, in index order (summary, timeline, findings, deliberate, …). */
export function getActsLight(): ActLight[] {
  return load().light;
}

/** One act's light entry. */
export function getActLight(slug: string): ActLight | undefined {
  return load().bySlug.get(slug);
}

/** Every act, read one at a time and not cached: for whole-corpus checks in tests and scripts. */
export function* eachAct(): Generator<Act> {
  const s = load();
  for (const slug of actSlugs()) yield withoutWithheld(readAct(actFile(s.dir, slug)), s.withheld);
}

/** An act's units without text: slug, spans and statuses (kept on disk, a few in memory). */
export function getSkeleton(slug: string): Skeleton | undefined {
  return load().skeleton(slug);
}

/** Span and status of a unit a finding cites, keyed `act/slug` (undefined for other units). */
export function getFindingTarget(key: string): Pick<Unit, "versions"> | undefined {
  return load().targets[key];
}

/** The full-text index (lib/search.ts) on disk: hits' texts are read when shown. */
export function getSearchIndex(): SearchIndex {
  return load().search();
}

let graph: WeakRef<Graph> | undefined;

/**
 * The citation graph (static routes and the labyrinth). Held weakly: reused while it is in
 * memory, read again once the garbage collector has dropped it.
 */
export function getGraph(): Graph {
  const kept = graph?.deref();
  if (kept) return kept;
  const s = load();
  const graphFile = path.join(s.dir, "graph.json");
  const g = existsSync(graphFile) ? graphWithout(GraphSchema.parse(readJson(graphFile)), s.withheld) : { nodes: [], edges: [] };
  graph = new WeakRef(g);
  return g;
}

export function getFinding(id: string): Finding | undefined {
  return load().findings.get(id);
}

export function getAllFindings(): Finding[] {
  return [...load().findings.values()];
}

/** Every finding, one array per store (the search engine indexes it once). */
const findingList = new WeakMap<Store, Finding[]>();
function allFindingsCached(): Finding[] {
  const s = load();
  let l = findingList.get(s);
  if (!l) findingList.set(s, (l = [...s.findings.values()]));
  return l;
}

/** The search engine (lib/search-engine.ts) over this dataset. */
export function searchEverything(q: string, opts?: EngineOptions): EngineResult {
  const { index } = load();
  return searchAll({ index: getSearchIndex(), findings: allFindingsCached, issues: issuesCached, heldBack: () => index.heldBack ?? [] }, q, opts);
}

/** Which acts each ДВ issue changed, by `year-number` (the search engine answers „ДВ бр. 55/2026“). */
const issueMaps = new WeakMap<Store, Map<string, { dv: DvIssue; acts: { act: string; change: string }[] }>>();
function issuesCached(): Map<string, { dv: DvIssue; acts: { act: string; change: string }[] }> {
  const s = load();
  let m = issueMaps.get(s);
  if (!m) {
    issueMaps.set(s, (m = new Map()));
    for (const a of s.light)
      for (const t of a.timeline) {
        const k = `${t.dv.year}-${t.dv.number}`;
        const e = m.get(k) ?? { dv: t.dv, acts: [] };
        if (!e.acts.some((x) => x.act === a.summary.slug)) e.acts.push({ act: a.summary.slug, change: t.change });
        m.set(k, e);
      }
  }
  return m;
}

export function getUnit(act: string, slug: string): Unit | undefined {
  return getAct(act)?.units.find((u) => u.slug === slug);
}

/** Resolve the reference a finding names, by id, across all acts. */
export function findReference(id: string): Reference | undefined {
  return load().refs.get(id);
}

/** Child units of `slug` (by `parent`), in document order. */
export function childUnits(act: Act, slug: string): Unit[] {
  return act.units.filter((u) => u.parent === slug);
}

/** The references of all acts that lead to a provision or to a part of it, the citing act's order kept. */
export function incomingRefs(act: string, slug: string): IncomingRef[] {
  return incomingTo(load().incoming(act), slug).map((l) => incomingRef(act, l));
}

/** What the ДВ issues of the last year did to an act. A small file, not kept in memory. */
export function getChangeLog(act: string): ChangeLog {
  return load().changeLog(act);
}

/** The problem recorded against a reference, by the reference's id. */
const byReference = new WeakMap<Store, Map<string, Finding>>();
export function findingOfReference(id: string): Finding | undefined {
  const s = load();
  let m = byReference.get(s);
  if (!m) byReference.set(s, (m = new Map([...s.findings.values()].map((f) => [f.reference, f]))));
  return m.get(id);
}

/** Findings that involve a unit as source or target (including its descendants). */
export function findingsForUnit(act: string, slug: string): Finding[] {
  const hit = (r: { act: string; slug: string }) => r.act === act && (r.slug === slug || r.slug.startsWith(`${slug}/`));
  return getAllFindings().filter((f) => hit(f.src) || hit(f.tgt));
}

/** Acts without „проверена история“ (lib/curation.ts): outside every headline number. */
const others = new WeakMap<Store, Set<string>>();
export function otherActs(): Set<string> {
  const s = load();
  let set = others.get(s);
  if (!set) others.set(s, (set = new Set(s.light.filter((a) => !inHeadline(a.summary)).map((a) => a.summary.slug))));
  return set;
}

/** Acts with the label „автоматично“ (lib/curation.ts). */
export function labelledAutomatic(): Set<string> {
  return new Set(load().light.filter((a) => isAutomatic(a.summary)).map((a) => a.summary.slug));
}

/** Findings of the acts the headline counts. */
export function headlineFindings(): Finding[] {
  const out = otherActs();
  return getAllFindings().filter((f) => !out.has(f.act));
}

export function actShort(slug: string): string {
  return getActLight(slug)?.summary.short ?? slug.toUpperCase();
}

/** Whether the act exists in the dataset (UnitRefs may name amending acts we do not publish). */
export function hasAct(slug: string): boolean {
  return !!getActLight(slug);
}

/**
 * The dataset as the citation checks and the MCP tools read it: light entries for every act,
 * full acts on demand.
 */
export function getDataset(): {
  index: Index;
  acts: ActCore[];
  act: (slug: string) => Act | undefined;
  target: (act: string, slug: string) => Pick<Unit, "versions"> | undefined;
  search: () => SearchIndex;
  timelines: (act: string) => KernelIndex | undefined;
  knownFrom: (act: string) => string | undefined;
  copies: (act: string) => CopySource[];
  /** The EU snapshot, when one was fetched (lib/eu.ts, docs/EU.md). */
  eu: EuTable | null;
} {
  const s = load();
  return {
    index: s.index,
    acts: s.light,
    act: getAct,
    // By slug, as the full act would answer (the kept targets follow a whole-act citation to its first article).
    target: (act, slug) => (slug ? s.targets[`${act}/${slug}`] : undefined) ?? getUnit(act, slug),
    search: getSearchIndex,
    timelines: getTimelines,
    knownFrom,
    copies: getCopies,
    eu: euTable(findRepoRoot()),
  };
}
