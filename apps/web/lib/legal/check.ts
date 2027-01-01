// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * „Проверка на препратка“: check one pasted citation on one day. The verdict uses the certified
 * checker's semantics, line for line with `kernel/Murtvi/Defects/Check.lean` (and its Python
 * mirror `pipeline/src/murtvi/certify/semantics.py`): act repealed → out of scope → dangling →
 * repealed / voided / pending → absent → ambiguous → ok. A citation has no `intended` lineage, so
 * `misdirected` cannot arise, and a pasted citation is always "in force" as text.
 *
 * Out-of-scope is never "ok": an act we do not cover gets its own answer.
 *
 * Pure: the dataset and "today" are passed in. Tested in tests/check.test.ts.
 */

import type { Act, DefectKind, DvIssue, Finding, Index, TextTable, Tier, Unit, Version } from "@murtvi/schema";
import { defaultDay } from "./day-scope";
import { parseCitation, type ActName, type ParsedCitation } from "./citation";
import { isPrefix, partMarker, pathLabel, pathSlug, samePath, type Seg, type Zone } from "./path";
import { kernelVerdictAt, type KernelIndex } from "./kernel-timeline";
import { findEuCitations } from "./eu-cite";
import { euAnswer, type EuAnswer, type EuSource } from "./eu-status";
import { EURO_RULE, readInEuro } from "./leva";
import { wholeSpan } from "./newest-change";
import { isSecond, issueIn } from "./second-unit";
import { findingActiveAt, inSpan, isIsoDate, versionAt } from "./timeline";
import { basisOf, type BasisNote, type CopySource } from "./text-basis";
import { struckDay } from "./unit-status";
import type { ActCore } from "../catalog";

export interface CheckDataset {
  index: Index;
  /**
   * Every covered act: summary, timeline, findings and (at least) the references its findings
   * name. A full {@link Act} is one; the site passes light entries (lib/catalog.ts) and `act`.
   */
  acts: ActCore[];
  /** The full act, units included; when absent, `acts` must hold full acts. */
  act?: (slug: string) => Act | undefined;
  /** Kernel-checked unit timelines per act, when certify produced them. */
  timelines?: (act: string) => KernelIndex | undefined;
  /**
   * The first day an act built from a seed (an official consolidated text) is known (#110): its
   * seed's entry into force. Before it we have no text of the act, so nothing is checked.
   */
  knownFrom?: (act: string) => string | undefined;
  /** The consolidated copies part of an act's words rest on. */
  copies?: (act: string) => CopySource[];
  /** The EU snapshot (lib/eu.ts), when there is one: what is said about a cited EU act comes only from it. */
  eu?: EuSource | null;
}

/** The Lean theorem that decides this verdict, when the unit has a certified timeline. */
export interface KernelBacking {
  theorem: string;
  lemma: string;
  lean: string;
  verdict: CheckVerdict;
  /** False would mean the site and the kernel disagree: then the site's verdict is not shown as checked. */
  agrees: boolean;
}

/** What a citation leads to on the day: "ok" or one of the defect kinds the checker can return. */
export type CheckVerdict = "ok" | Extract<DefectKind, "act-repealed" | "dangling" | "repealed" | "ks-voided" | "pending" | "absent" | "ambiguous">;

export interface CoveredAct {
  slug: string;
  short: string;
  title: string;
  titleEn?: string;
}

export interface CheckSource {
  dv: DvIssue;
  /** Official ДВ page: the issue's table of contents. */
  url?: string;
  /** "version": the issue that produced the text in force; "act": the act as amended up to this issue. */
  role: "version" | "act";
}

export interface ProvisionProblem {
  id: string;
  tier: Tier;
  kind: DefectKind;
  /** In the checked text itself; false: elsewhere in its article or §. */
  own: boolean;
  /** Where it is, and what it refers to. */
  src: string;
  tgt: string;
}

export interface CheckVerdictResult {
  type: "verdict";
  input: string;
  date: string;
  /** The dataset's evaluation date: `date` is never after it. */
  asOf: string;
  act: CoveredAct;
  path: Seg[];
  slug: string;
  label: string;
  verdict: CheckVerdict;
  /** Tier of the certified finding behind this verdict, else "signal" (not kernel-checked for this input). */
  tier: Tier;
  /** The certified finding for the same target, defect and day, when there is one. */
  finding?: { id: string; tier: Tier; kind: DefectKind };
  /** The text in force on the day, when the provision has one. */
  text?: string;
  /** The tables in it (docs/DATA-CONTRACT.md). */
  tables?: TextTable[];
  /** The parts under it in force on the day (алинеи, точки, букви), in the act's order, each with the law's own marker. */
  parts?: { marker: string; text: string; tables?: TextTable[] }[];
  /**
   * Published problems on that day in the provision's own article or §, those in the checked text
   * first (`own`). Beside the verdict, never instead of it: a provision in force can refer to one
   * that is not.
   */
  problems?: ProvisionProblem[];
  /** When the text, with its parts, read as it does (lib/legal/newest-change.ts) (round np-0, W3), and whether we rebuilt it only in part (W4). `startUnknown`: struck before our text begins, so `from` is not the day it was struck. `struckFrom`: that day, when the data holds it. */
  version?: { from: string; to?: string; partial?: boolean; startUnknown?: boolean; struckFrom?: string };
  source?: CheckSource;
  /** It has amounts in leva, which the law reads in euro: the provision that says so. */
  euro?: { label: string; href: string };
  /** What the words of the text in force rest on, where the data says it (docs/DATA-CONTRACT.md). */
  basis?: BasisNote;
  /** Site path (no locale prefix) of the finding, the provision, or the act. */
  href: string;
  /** Set when a § was cited without its zone and the act has exactly one such §. */
  zoneAssumed?: Zone;
  /** The kernel theorem behind the verdict (`timeline_at`), when there is one. */
  kernel?: KernelBacking;
}

export type CheckResult =
  | { type: "empty" }
  | { type: "unparsed"; input: string }
  | { type: "bad-date"; input: string; date: string }
  | { type: "no-act"; input: string; label: string; covered: CoveredAct[] }
  | { type: "uncovered"; input: string; actText: string; label: string; covered: CoveredAct[]; /** The act is an EU act: what the EU snapshot says about it on the day. The act, never its article. */ eu?: EuAnswer }
  | { type: "ambiguous"; input: string; act: CoveredAct; candidates: { label: string; href: string }[] }
  | BeforeSeedResult
  | AfterDataResult
  | CheckVerdictResult;

/**
 * A covered act built from a seed, cited on a day before the seed: not checked (#110). Also a
 * provision we cannot place in an act whose earliest text is not available (`reason:
 * "unknown-unit"`, ЗАНН before 1990, #138): none of its amendments names it.
 */
export interface BeforeSeedResult {
  type: "before-seed";
  reason?: "unknown-unit";
  input: string;
  date: string;
  act: CoveredAct;
  label: string;
  /** The first day the act is known to us. */
  knownFrom: string;
  /** The provision (or the act) on the first known day. */
  href: string;
}

/** A covered act cited on a day after the data's: later ДВ issues are not in it, so nothing is checked. */
export interface AfterDataResult {
  type: "after-data";
  input: string;
  date: string;
  /** The data's day: the last one that can be checked. */
  asOf: string;
  act: CoveredAct;
  label: string;
  /** The provision (or the act) on the data's day. */
  href: string;
}

const DV_BASE = "https://dv.parliament.bg/DVWeb";

/** The ДВ issue's table of contents, when its idObj is known. */
export function dvIssueUrl(dv: DvIssue): string | undefined {
  return dv.idObj ? `${DV_BASE}/materiali.faces?idObj=${dv.idObj}` : undefined;
}

/** Today's calendar date in Sofia, as YYYY-MM-DD. */
export function todayInSofia(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The full act of a covered slug: from `ds.act`, or from `ds.acts` when they are full acts. */
export function fullAct(ds: Pick<CheckDataset, "acts" | "act">, slug: string): Act | undefined {
  if (ds.act) return ds.act(slug);
  const a = ds.acts.find((x) => x.summary.slug === slug);
  if (a && !("units" in a)) throw new Error(`dataset acts are light entries: pass act() to read ${slug}`);
  return a as Act | undefined;
}

export function coveredActs(ds: CheckDataset): CoveredAct[] {
  return ds.acts.map(({ summary: s }) => ({ slug: s.slug, short: s.short, title: s.title, ...(s.titleEn ? { titleEn: s.titleEn } : {}) }));
}

export function actNames(ds: CheckDataset): ActName[] {
  return ds.acts.map((a) => ({ slug: a.summary.slug, short: a.summary.short, title: a.summary.title }));
}

interface ActRecord {
  span: { from: string; to?: string };
  status: "inForce" | "repealed" | "pending";
}

/** The act's own records, built as the pipeline builds them for the kernel (`lean.build_corpus`). */
function actRecords(act: Act): ActRecord[] {
  const root = act.units.find((u) => u.path.length === 0);
  if (root) {
    return root.versions.map((v) => ({
      span: v.span,
      status: v.status === "live" ? "inForce" : v.status === "pending" ? "pending" : "repealed",
    }));
  }
  const from = act.summary.promulgated?.date ?? "1879-01-01";
  return [{ span: { from }, status: act.summary.status === "repealed" ? "repealed" : "inForce" }];
}

const unitOf = (act: Act, path: Seg[]): Unit | undefined => act.units.find((u) => u.path.length > 0 && !isSecond(u.slug) && samePath(u.path, path));

/** `Check.lean`'s `check`, for a citation of a covered act that is in force as text. */
export function checkUnit(act: Act, path: Seg[], day: string): { verdict: CheckVerdict; unit?: Unit; version?: Version } {
  if (actRecords(act).some((a) => inSpan(a.span, day) && a.status === "repealed")) return { verdict: "act-repealed" };
  const unit = unitOf(act, path);
  if (!unit || unit.versions.length === 0) return { verdict: "dangling" };
  // a second unit under the same number in a numbering clash (`Unit.parallel`) is a record too
  const now = [...unit.versions, ...(unit.parallel ?? [])].filter((v) => inSpan(v.span, day));
  const live = now.filter((v) => v.status === "live");
  // one of the two in force: the number is, whatever became of the other
  if (!live.length) for (const [status, verdict] of [
    ["repealed", "repealed"],
    ["voided", "ks-voided"],
    ["pending", "pending"],
  ] as const) {
    const v = now.find((x) => x.status === status);
    if (v) return { verdict, unit, version: v };
  }
  if (now.length === 0) return { verdict: "absent", unit };
  if (new Set(live.map((v) => v.lineage)).size > 1) return { verdict: "ambiguous", unit, version: live[0] };
  return { verdict: "ok", unit, version: live[0] };
}

const TIER_RANK: Record<Tier, number> = { proven: 0, probable: 1, signal: 2 };

/** What is wrong inside a provision that itself is in force. */
function problemsIn(ds: CheckDataset, act: Act, path: Seg[], day: string): ProvisionProblem[] {
  const article = path.slice(0, 1);
  if (!article.length) return [];
  const entry = ds.acts.find((a) => a.summary.slug === act.summary.slug);
  const refs = new Map(entry?.references.map((r) => [r.id, r]));
  return (entry?.findings ?? [])
    .filter((f) => {
      if (!isPrefix(article, f.src.path)) return false;
      // on the data's own day every published problem stands; an earlier one asks its target
      const target = day === ds.index.asOf ? undefined : fullActOf(ds, f.tgt.act)?.units.find((u) => !isSecond(u.slug) && samePath(u.path, f.tgt.path));
      return findingActiveAt(f, refs.get(f.reference), target, day);
    })
    .map((f) => ({ id: f.id, tier: f.tier, kind: f.kind, own: isPrefix(path, f.src.path), src: f.src.label, tgt: f.tgt.label }))
    .sort((x, y) => Number(y.own) - Number(x.own) || TIER_RANK[x.tier] - TIER_RANK[y.tier]);
}

const fullActOf = (ds: CheckDataset, slug: string): Act | undefined => (ds.acts.some((a) => a.summary.slug === slug) ? fullAct(ds, slug) : undefined);

/** A certified finding with the same target, the same defect, active on the day. */
function backingFinding(ds: CheckDataset, act: Act, path: Seg[], verdict: CheckVerdict, unit: Unit | undefined, day: string): Finding | undefined {
  if (verdict === "ok") return undefined;
  const hits: Finding[] = [];
  for (const a of ds.acts) {
    for (const f of a.findings) {
      if (f.tgt.act !== act.summary.slug || f.kind !== verdict || !samePath(f.tgt.path, path)) continue;
      const ref = a.references.find((r) => r.id === f.reference);
      if (findingActiveAt(f, ref, unit, day)) hits.push(f);
    }
  }
  return hits.sort((x, y) => TIER_RANK[x.tier] - TIER_RANK[y.tier])[0];
}

/** Fill a missing § zone when exactly one zone of the act has that §; report every candidate. */
function zoneCandidates(act: Act, path: Seg[]): Seg[][] {
  if (!path.some((s) => s.t === "sec" && !s.zone)) return [path];
  const zones = new Set<Zone>();
  for (const u of act.units) {
    if (u.path.length !== path.length) continue;
    const zone = u.path.find((s) => s.t === "sec")?.zone;
    if (!zone) continue;
    const filled = path.map((s) => (s.t === "sec" && !s.zone ? { ...s, zone } : s));
    if (samePath(u.path, filled)) zones.add(zone);
  }
  if (zones.size === 0) return [path];
  return [...zones].map((zone) => path.map((s) => (s.t === "sec" && !s.zone ? { ...s, zone } : s)));
}

function sourceFor(act: Act, verdict: CheckVerdict, by: DvIssue | undefined): CheckSource | undefined {
  if (verdict === "act-repealed") {
    const root = act.units.find((u) => u.path.length === 0);
    const dv = root?.versions.find((v) => v.status !== "live" && v.cause.dv)?.cause.dv;
    if (dv) return { dv, url: dvIssueUrl(dv), role: "version" };
  }
  if (by) return { dv: by, url: dvIssueUrl(by), role: "version" };
  // No text to point at (dangling, absent): the act as amended up to its latest issue. A backing
  // finding's own anchors are one click away on its page.
  const dv = act.summary.lastAmended;
  return { dv, url: dvIssueUrl(dv), role: "act" };
}

/**
 * Check a pasted citation on `date` (empty = `today`, or the data's day when today is after it).
 * The dataset decides what is covered; nothing outside it is ever reported as in order.
 */
export function checkCitation(ds: CheckDataset, input: string, date: string | undefined, today: string): CheckResult {
  const text = input.trim();
  if (!text) return { type: "empty" };
  const d = date?.trim() ? date.trim() : defaultDay(today, ds.index.asOf);
  if (!isIsoDate(d)) return { type: "bad-date", input: text, date: d };
  const parsed = parseCitation(text, actNames(ds));
  if (!parsed) {
    // an EU act named alone: „Регламент (ЕС) 2016/679“
    const eu = ds.eu ? findEuCitations(text)[0] : undefined;
    return eu && ds.eu ? { type: "uncovered", input: text, actText: eu.label, label: "", covered: coveredActs(ds), eu: euAnswer(eu, ds.eu, d) } : { type: "unparsed", input: text };
  }
  const result = checkParsed(ds, text, parsed, d);
  return result.type === "verdict" && (result.verdict === "ok" || result.verdict === "ambiguous") ? { ...result, ...partsOf(fullAct(ds, result.act.slug)!, result.path, d, result.verdict === "ambiguous") } : result;
}

/** Most of an article is in its алинеи, and those are units of their own. `both`: with the second text under the same number, marked by its issue. */
function partsOf(act: Act, path: Seg[], day: string, both: boolean): Pick<CheckVerdictResult, "parts"> {
  const parts = act.units.flatMap((u) => {
    const second = both && isSecond(u.slug) && samePath(u.path, path);
    if (!second && (u.path.length <= path.length || !isPrefix(path, u.path))) return [];
    const v = u.versions.find((x) => inSpan(x.span, day) && x.status === "live");
    return v?.text ? [{ marker: second ? (issueIn(u.label) ?? "") : partMarker(u.path.at(-1)!), text: v.text, ...(v.tables ? { tables: v.tables } : {}) }] : [];
  });
  return parts.length ? { parts } : {};
}

/**
 * An act rebuilt from its amendments alone, its earliest text not available (#138): its first
 * versions put in by those amendments have no text (`lean.unknown_text` in the pipeline). A
 * provision none of them names is unknown to us, not missing.
 */
export function unknownInventory(act: Act): boolean {
  return act.units.some((u) => {
    const v = u.versions[0];
    return !!v && v.cause.type === "seed" && v.consolidation === "partial" && !v.text;
  });
}

/** The verdict for an already parsed citation on an ISO day `d`. Shared with the decree check. */
export function checkParsed(ds: CheckDataset, text: string, parsed: ParsedCitation, d: string): CheckResult {
  const covered = coveredActs(ds);
  if (!parsed.act) {
    if (!parsed.actText) return { type: "no-act", input: text, label: pathLabel(parsed.path), covered };
    // a reading that did not come through parseCitation (a document's) names the EU act in its words
    const eu = ds.eu ? (parsed.eu ?? findEuCitations(parsed.actText)[0]) : undefined;
    return { type: "uncovered", input: text, actText: parsed.actText, label: pathLabel(parsed.path), covered, ...(eu && ds.eu ? { eu: euAnswer(eu, ds.eu, d) } : {}) };
  }
  const act = fullAct(ds, parsed.act)!;
  const actInfo = covered.find((a) => a.slug === act.summary.slug)!;
  const short = act.summary.short;

  const candidates = zoneCandidates(act, parsed.path);
  if (candidates.length > 1) {
    return {
      type: "ambiguous",
      input: text,
      act: actInfo,
      candidates: candidates.map((p) => ({ label: pathLabel(p, short), href: `/akt/${act.summary.slug}/${pathSlug(p)}` })),
    };
  }
  const path = candidates[0]!;
  if (d > ds.index.asOf) {
    const unit = unitOf(act, path);
    return {
      type: "after-data",
      input: text,
      date: d,
      asOf: ds.index.asOf,
      act: actInfo,
      label: pathLabel(path, short),
      href: `/akt/${act.summary.slug}${unit ? `/${unit.slug}` : ""}`,
    };
  }
  const knownFrom = ds.knownFrom?.(act.summary.slug);
  if (knownFrom && d < knownFrom) {
    const unit = unitOf(act, path);
    return {
      type: "before-seed",
      input: text,
      date: d,
      act: actInfo,
      label: pathLabel(path, short),
      knownFrom,
      href: `/akt/${act.summary.slug}${unit ? `/${unit.slug}` : ""}?den=${knownFrom}`,
    };
  }
  if (unknownInventory(act) && !act.units.some((u) => u.path.length > 0 && samePath(u.path, path))) {
    return {
      type: "before-seed",
      reason: "unknown-unit",
      input: text,
      date: d,
      act: actInfo,
      label: pathLabel(path, short),
      knownFrom: knownFrom ?? d,
      href: `/akt/${act.summary.slug}`,
    };
  }
  const zoneAssumed = path === parsed.path ? undefined : path.find((s) => s.t === "sec")?.zone;

  const { verdict, unit, version } = checkUnit(act, path, d);
  const isPartial = (v?: Version) => v?.consolidation === "partial";
  const inForce = verdict === "ok" || verdict === "ambiguous";
  const parts = unit && inForce ? act.units.filter((u) => u.slug.startsWith(`${unit.slug}/`) || (verdict === "ambiguous" && isSecond(u.slug) && isPrefix(path, u.path))) : [];
  const whole = version && inForce ? wholeSpan(version, parts, d) : undefined;
  const finding = backingFinding(ds, act, path, verdict, unit, d);
  const problems = inForce ? problemsIn(ds, act, path, d) : [];
  const slug = pathSlug(path);
  const dayQuery = d === ds.index.asOf ? "" : `?den=${d}`;
  const href = finding ? `/nahodka/${finding.id}` : unit ? `/akt/${act.summary.slug}/${unit.slug}${dayQuery}` : `/akt/${act.summary.slug}${dayQuery}`;
  const shown = version ?? (unit ? versionAt(unit, d) : undefined);
  const tl = unit ? ds.timelines?.(act.summary.slug) : undefined;
  const tu = unit ? tl?.bySlug.get(unit.slug) : undefined;
  const basis = unit && inForce ? basisOf(act.summary, [unit, ...act.units.filter((u) => u.slug.startsWith(`${unit.slug}/`))], d, ds.copies?.(act.summary.slug) ?? []) : undefined;
  const kv = tu ? kernelVerdictAt(tu, d) : undefined;
  const kernel: KernelBacking | undefined =
    tl && tu && kv ? { theorem: tu.theorem, lemma: tl.file.lemma, lean: tl.file.lean, verdict: kv, agrees: kv === verdict } : undefined;
  return {
    type: "verdict",
    input: text,
    date: d,
    asOf: ds.index.asOf,
    act: actInfo,
    path,
    slug,
    label: pathLabel(path, short),
    verdict,
    tier: finding?.tier ?? "signal",
    ...(finding ? { finding: { id: finding.id, tier: finding.tier, kind: finding.kind } } : {}),
    ...(problems.length ? { problems } : {}),
    ...(shown?.text ? { text: shown.text, ...(shown.tables ? { tables: shown.tables } : {}) } : {}),
    ...(shown ? { version: { from: (whole ?? shown.span).from, ...((whole ?? shown.span).to ? { to: (whole ?? shown.span).to } : {}), ...(isPartial(shown) || parts.some((u) => isPartial(versionAt(u, d))) ? { partial: true } : {}), ...(unit && (shown.status === "repealed" || shown.status === "voided") && !struckDay(unit, shown) ? { startUnknown: true } : {}), ...(shown.struckFrom ? { struckFrom: shown.struckFrom } : {}) } } : {}),
    source: sourceFor(act, verdict, whole ? whole.dv : version?.cause.dv),
    ...(unit && inForce && ds.acts.some((a) => a.summary.slug === EURO_RULE.act) && readInEuro([unit, ...parts], d) ? { euro: { label: EURO_RULE.label, href: EURO_RULE.href } } : {}),
    ...(basis ? { basis } : {}),
    href,
    ...(zoneAssumed ? { zoneAssumed } : {}),
    ...(kernel ? { kernel } : {}),
  };
}
