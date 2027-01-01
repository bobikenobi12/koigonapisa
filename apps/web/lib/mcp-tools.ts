// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The MCP tools' logic, separate from transport so it is unit-tested. Read-only. Every result
 * that contains a finding carries its tier and the trust-boundary sentence (BLUEPRINT §4.2).
 */

import type { Act, Finding, Unit } from "@murtvi/schema";
import { fullAct, type CheckDataset } from "./legal/check";
import { dayGap, type DayGap } from "./legal/day-scope";
import { parseCitation, type ActName } from "./legal/citation";
import { checkDecree, checkReading, readDecree } from "./legal/decree";
import { parsePathSlug, pathSlug, samePath, type Seg } from "./legal/path";
import { firstSlug, inSecond, isSecond, secondUnder } from "./legal/second-unit";
import { cutText, hasTable, plainBars, versionText } from "./legal/text-table";
import { findingActiveAt, isIsoDate, referenceLiveAt, versionAt } from "./legal/timeline";
import { wholeSpan } from "./legal/newest-change";
import { euAnswer } from "./legal/eu-status";
import { basisOf } from "./legal/text-basis";
import { struckBy, struckDay } from "./legal/unit-status";
import { inHeadline } from "./curation";
import { SITE_URL } from "./format";
import { hitHref, search, searchIndex, type SearchIndex } from "./search";
import { findingUrl, unitUrl } from "./markdown";
import { TIER_DEFINITION, TIER_LABEL, trustSentence } from "./trust";
import { beforeHistory, brokenOn } from "@/lib/broken-since";

/**
 * The dataset the tools read: every act's light entry in `acts`, the full act from `act` (see
 * {@link CheckDataset}). Tests may pass full acts alone; then the rest is derived from them.
 */
export interface Dataset extends CheckDataset {
  /** Span and status of a cited unit, for whether a finding holds on a day. */
  target?: (act: string, slug: string) => Pick<Unit, "versions"> | undefined;
  /** The full-text index; without it, one is built in memory from the full acts. */
  search?: () => SearchIndex;
}

const DEMO_NOTICE = "DEMO DATA: every act in this dataset is fictional. Do not present any of it as Bulgarian law.";

function envelope<T extends object>(ds: Dataset, body: T) {
  return ds.index.demo ? { notice: DEMO_NOTICE, demo: true, ...body } : { demo: false, ...body };
}

function actOf(ds: Dataset, slug: string): Act | undefined {
  return ds.acts.some((a) => a.summary.slug === slug) ? fullAct(ds, slug) : undefined;
}

function unitOf(ds: Dataset, act: string, slug: string): Pick<Unit, "versions"> | undefined {
  return ds.target ? ds.target(act, slug) : actOf(ds, act)?.units.find((u) => u.slug === slug);
}

function searchOf(ds: Dataset): SearchIndex {
  if (ds.search) return ds.search();
  // Full acts passed alone keep their array, so the in-memory index is built once.
  return searchIndex(ds.act ? ds.acts.map((a) => fullAct(ds, a.summary.slug)!) : (ds.acts as Act[]), ds.index.asOf);
}

function refOf(ds: Dataset, id: string) {
  for (const a of ds.acts) {
    const r = a.references.find((x) => x.id === id);
    if (r) return r;
  }
  return undefined;
}

function isActive(ds: Dataset, f: Finding, day: string): boolean {
  return findingActiveAt(f, refOf(ds, f.reference), unitOf(ds, f.tgt.act, f.tgt.slug), day);
}

/** A finding as tools return it: the export record plus tier wording, trust boundary and permalink. */
export function presentFinding(f: Finding, opts: { full?: boolean } = {}) {
  const base = {
    id: f.id,
    claim: f.explanation.en,
    claimBg: f.explanation.bg,
    source: f.src.label,
    target: f.tgt.label,
    kind: f.kind,
    tier: f.tier,
    tierLabel: `${TIER_LABEL[f.tier].en} / ${TIER_LABEL[f.tier].bg}`,
    tierMeaning: TIER_DEFINITION[f.tier].en,
    trustBoundary: trustSentence(f, "en"),
    trustBoundaryBg: trustSentence(f, "bg"),
    asOf: f.asOf,
    brokenSince: brokenOn(f),
    ...(beforeHistory(f) ? { brokenBeforeHistory: `not known since when; our text starts on ${f.brokenSince!.date}` } : {}),
    permalink: findingUrl("bg", f.id),
  };
  if (!opts.full) return base;
  return { ...base, brokenSinceCause: f.brokenSince?.cause, proof: f.proof ?? null, anchors: f.anchors, reference: f.reference };
}

function actNames(ds: Dataset): ActName[] {
  return ds.acts.map((a) => ({ slug: a.summary.slug, short: a.summary.short, title: a.summary.title }));
}

function day(ds: Dataset, date?: string): string {
  return date && isIsoDate(date) ? date : ds.index.asOf;
}

/** Why nothing is said about an act on `d`; undefined when the day can be judged. */
function gapOn(ds: Dataset, act: Act, d: string): { status: "unknown"; reason: DayGap["kind"]; nearestKnownDay: string; note: string } | undefined {
  const k = dayGap(d, { asOf: ds.index.asOf, knownFrom: ds.knownFrom?.(act.summary.slug) });
  if (!k) return undefined;
  const why =
    k.kind === "after-data"
      ? `The data ends on ${k.nearest}; later State Gazette issues are not in it.`
      : `The text of ${act.summary.short} is known only from ${k.nearest}.`;
  return { status: "unknown", reason: k.kind, nearestKnownDay: k.nearest, note: `${why} Nothing is claimed about ${d}, neither that references work nor that they do not.` };
}

/** On an earlier day the list is today's findings wound back: say so, so an empty one is not read as clean. */
const pastNote = (ds: Dataset, d: string) =>
  d < ds.index.asOf ? { findingsNote: `Findings are judged on ${ds.index.asOf} and wound back to ${d}. Problems already fixed before ${ds.index.asOf} are not listed, so an empty list does not mean there were none.` } : {};

function presentUnit(ds: Dataset, act: Act, unit: Unit, d: string) {
  const v = versionAt(unit, d);
  // another unit under the same number, while the Gazette has two
  const [second] = secondUnder(act, unit.slug);
  const other = second && versionAt(second, d);
  const parts = act.units.filter((u) => u.slug.startsWith(`${unit.slug}/`));
  const whole = v?.status === "live" ? wholeSpan(v, parts, d) : undefined;
  const missing = [unit, ...parts].some((u) => versionAt(u, d)?.consolidation === "partial");
  const basis = basisOf(act.summary, [unit, ...parts], d, ds.copies?.(act.summary.slug) ?? []);
  const refs = act.references.filter((r) => r.src.slug === unit.slug && referenceLiveAt(r, d));
  const findings = act.findings.filter((f) => f.src.slug === unit.slug && isActive(ds, f, d));
  const citedBy = ds.acts.flatMap((a) => a.findings).filter((f) => f.tgt.act === act.summary.slug && f.tgt.slug === unit.slug && isActive(ds, f, d));
  return {
    act: act.summary.slug,
    actTitle: act.summary.title,
    actShort: act.summary.short,
    provision: unit.label,
    slug: unit.slug,
    date: d,
    status: v?.status ?? "absent",
    text: v?.text ?? null,
    versionSpan: v?.span ?? null,
    ...(v?.struckFrom ? { struckFrom: v.struckFrom } : {}),
    ...(v && (v.status === "repealed" || v.status === "voided") && !struckDay(unit, v) ? { struckBeforeHistory: `not known since when; our text starts on ${v.span.from}${struckBy(v) ? `. Struck by: ${struckBy(v)}` : ""}` } : {}),
    ...(second && other ? { parallel: { provision: second.label, status: other.status, text: other.text ?? null, versionSpan: other.span } } : {}),
    ...(whole ? { lastChange: whole } : {}),
    ...(missing ? { missingChange: "At least one change is missing from this text or from its parts. Check it against the State Gazette." } : {}),
    ...(basis ? { basis } : {}),
    references: refs.map((r) => ({ quote: r.quote, target: r.tgt.label, kind: r.kind, ...(inSecond(r) && other ? { parallel: true } : {}) })),
    findings: findings.map((f) => presentFinding(f)),
    findingsCitingThis: citedBy.map((f) => presentFinding(f)),
    ...pastNote(ds, d),
    url: unitUrl("bg", act.summary.slug, unit.slug),
  };
}

/** Resolve a path given as slug (`chl-5/al-1`) or citation words (`чл. 5, ал. 1`). */
function pathFrom(input: string): Seg[] | null {
  const bySlug = parsePathSlug(firstSlug(input.trim()));
  if (bySlug) return bySlug;
  return parseCitation(input)?.path ?? null;
}

/** Deepest unit of the act whose path is a prefix of `path`. */
function deepestUnit(act: Act, path: Seg[]): { unit: Unit; exact: boolean } | undefined {
  for (let n = path.length; n > 0; n--) {
    const prefix = path.slice(0, n);
    const unit = act.units.find((u) => !isSecond(u.slug) && samePath(u.path, prefix));
    if (unit) return { unit, exact: n === path.length };
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------

export function toolSearch(ds: Dataset, query: string, limit = 10) {
  const q = query.trim().toLowerCase();
  const results: { type: string; id: string; title: string; snippet?: string; url: string; tier?: string; trustBoundary?: string }[] = [];
  if (!q) return envelope(ds, { query, results });
  for (const a of ds.acts) {
    const s = a.summary;
    if ([s.title, s.titleEn ?? "", s.short, s.slug].some((x) => x.toLowerCase().includes(q))) {
      results.push({ type: "act", id: s.slug, title: `${s.title} (${s.short})`, url: unitUrl("bg", s.slug, "") });
    }
    for (const f of a.findings) {
      const hay = [f.id, f.explanation.bg, f.explanation.en, f.src.label, f.tgt.label, f.kind].join(" ").toLowerCase();
      if (hay.includes(q)) {
        results.push({ type: "finding", id: f.id, title: `${f.src.label} → ${f.tgt.label}`, snippet: f.explanation.en, url: findingUrl("bg", f.id), tier: f.tier, trustBoundary: trustSentence(f, "en") });
      }
    }
  }
  // Provisions: the stemmed full-text index (all versions), with citation jumps first.
  const found = search(searchOf(ds), query, 200);
  if (found.jump) {
    results.unshift({ type: "provision", id: `${found.jump.act}/${found.jump.slug}`, title: found.jump.label, url: unitUrl("bg", found.jump.act, found.jump.slug) });
  }
  for (const h of found.hits) {
    results.push({ type: "provision", id: `${h.act}/${firstSlug(h.slug)}`, title: `${h.label} от ${h.short}${h.historic ? " (earlier version)" : ""}`, snippet: plainBars(h.snippet), url: `${SITE_URL}${hitHref(h)}` });
  }
  return envelope(ds, { query, results: results.slice(0, limit), total: results.length - found.hits.length + found.total });
}

export function toolGetAct(ds: Dataset, slug: string, date?: string) {
  const act = actOf(ds, slug);
  if (!act) return envelope(ds, { error: `Unknown act '${slug}'.`, acts: ds.acts.map((a) => a.summary.slug) });
  const d = day(ds, date);
  const gap = gapOn(ds, act, d);
  if (gap) return envelope(ds, { summary: act.summary, date: d, timeline: act.timeline, ...gap, url: unitUrl("bg", slug, "") });
  return envelope(ds, {
    summary: act.summary,
    date: d,
    timeline: act.timeline,
    // both units under one number have its slug; the label of the second names its issue
    provisions: act.units.map((u) => ({ slug: firstSlug(u.slug), label: u.label, heading: u.heading, status: versionAt(u, d)?.status ?? "absent" })),
    findings: act.findings.filter((f) => isActive(ds, f, d)).map((f) => presentFinding(f)),
    ...pastNote(ds, d),
    url: unitUrl("bg", slug, ""),
  });
}

export function toolGetProvision(ds: Dataset, actSlug: string, path: string, date?: string) {
  const act = actOf(ds, actSlug) ?? actOf(ds, ds.acts.find((a) => a.summary.short.toLowerCase() === actSlug.toLowerCase())?.summary.slug ?? "");
  if (!act) return envelope(ds, { error: `Unknown act '${actSlug}'.` });
  const segs = pathFrom(path);
  if (!segs) return envelope(ds, { error: `Cannot read path '${path}'. Use a slug like 'chl-5/al-1' or a citation like 'чл. 5, ал. 1'.` });
  const hit = deepestUnit(act, segs);
  if (!hit) return envelope(ds, { error: `${act.summary.short} has no provision ${pathSlug(segs)}.` });
  const d = day(ds, date);
  const gap = gapOn(ds, act, d);
  if (gap) return envelope(ds, { exact: hit.exact, act: act.summary.slug, actShort: act.summary.short, provision: hit.unit.label, slug: hit.unit.slug, date: d, ...gap, text: null, url: unitUrl("bg", act.summary.slug, hit.unit.slug) });
  return envelope(ds, { exact: hit.exact, ...presentUnit(ds, act, hit.unit, d) });
}

export function toolResolveCitation(ds: Dataset, text: string, date?: string) {
  const parsed = parseCitation(text, actNames(ds));
  if (!parsed) return envelope(ds, { input: text, error: "Not a structural citation (expected чл./ал./т./б./§ …)." });
  const d = day(ds, date);
  const base = { input: text, date: d, parsed: { act: parsed.act ?? null, actText: parsed.actText ?? null, path: parsed.path, slug: pathSlug(parsed.path) } };
  if (!parsed.act) {
    // an EU act: what the EU snapshot says about the act on the day (never about its article)
    const eu = parsed.eu && ds.eu ? euAnswer(parsed.eu, ds.eu, d) : undefined;
    return envelope(ds, { ...base, resolved: false, reason: parsed.actText ? `Unknown act '${parsed.actText}'.` : "No act named; add 'от <акт>'.", ...(eu ? { eu } : {}) });
  }
  const act = actOf(ds, parsed.act)!;
  const hit = deepestUnit(act, parsed.path);
  if (!hit) {
    return envelope(ds, {
      ...base,
      resolved: false,
      leadsTo: "nothing",
      reason: `${act.summary.short} has never contained ${pathSlug(parsed.path)} in this dataset (a dangling reference).`,
    });
  }
  const gap = gapOn(ds, act, d);
  if (gap) return envelope(ds, { ...base, resolved: false, leadsTo: "unknown", provision: hit.unit.label, ...gap });
  const p = presentUnit(ds, act, hit.unit, d);
  const leadsTo = p.status === "live" ? "a provision in force" : `a provision that is ${p.status} on ${d}`;
  const note = hit.exact ? undefined : `The dataset does not model ${pathSlug(parsed.path)} as its own unit; this is the enclosing provision.`;
  return envelope(ds, { ...base, resolved: true, exact: hit.exact, ...(note ? { note } : {}), leadsTo, ...p });
}

export interface FindingFilters {
  act?: string;
  tier?: "proven" | "probable" | "signal";
  kind?: string;
  /** true: the acts the headline counts; false: all the others. */
  curated?: boolean;
  date?: string;
  limit?: number;
  offset?: number;
}

export function toolListFindings(ds: Dataset, filters: FindingFilters = {}) {
  const d = filters.date ? day(ds, filters.date) : undefined;
  if (d && d > ds.index.asOf) return envelope(ds, { error: `The data ends on ${ds.index.asOf}; findings on ${d} are not known.`, asOf: ds.index.asOf });
  const all = ds.acts
    .filter((a) => {
      const from = d && ds.knownFrom?.(a.summary.slug);
      return !from || d >= from;
    })
    .filter((a) => filters.curated === undefined || inHeadline(a.summary) === filters.curated)
    .flatMap((a) => a.findings)
    .filter((f) => !filters.act || f.act === filters.act || f.tgt.act === filters.act)
    .filter((f) => !filters.tier || f.tier === filters.tier)
    .filter((f) => !filters.kind || f.kind === filters.kind)
    .filter((f) => !d || isActive(ds, f, d));
  const offset = filters.offset ?? 0;
  const limit = filters.limit ?? 50;
  return envelope(ds, { date: d ?? ds.index.asOf, total: all.length, offset, limit, findings: all.slice(offset, offset + limit).map((f) => presentFinding(f)), ...(d ? pastNote(ds, d) : {}) });
}

export function toolGetFinding(ds: Dataset, id: string) {
  const f = ds.acts.flatMap((a) => a.findings).find((x) => x.id === id);
  if (!f) return envelope(ds, { error: `Unknown finding '${id}'.` });
  return envelope(ds, { finding: presentFinding(f, { full: true }) });
}

/** check_decree: every provision a penalty decree cites, checked on the violation date. */
export function toolCheckDecree(ds: Dataset, text: string, date: string | undefined, today: string) {
  return envelope(ds, { result: checkDecree(ds, text, date, today) });
}

export type CitationFlag = "ok" | "invented" | "repealed" | "act-repealed" | "ks-voided" | "pending" | "absent" | "uncovered" | "no-act" | "ambiguous" | "unchecked";

/**
 * validate_citations: flag citations in model output that lead nowhere (invented), to repealed,
 * voided or not-yet-in-force law, or to acts we do not cover. Checked on one day (default: the
 * dataset's as-of date); dates in the text are ignored.
 */
export function toolValidateCitations(ds: Dataset, text: string, date?: string) {
  const d = day(ds, date);
  const reading = readDecree(text, actNames(ds));
  if (!reading) return envelope(ds, { date: d, citations: [], problems: 0 });
  const r = checkReading(ds, { ...reading, dates: [] }, d, d);
  if (r.type !== "decree") return envelope(ds, { date: d, citations: [], problems: 0, unread: reading.unread.map((u) => u.raw) });
  const citations = r.links.map((l) => {
    const res = l.result;
    if (res.type === "verdict") {
      const flag: CitationFlag = res.verdict === "dangling" ? "invented" : res.verdict;
      return {
        citation: res.label,
        flag,
        ...(res.kernel?.agrees ? { theorem: res.kernel.theorem } : {}),
        ...(res.finding ? { finding: res.finding.id, tier: res.finding.tier } : {}),
        ...(res.text ? { textOnDate: hasTable(res.text) ? plainBars(cutText(versionText(res)!, 0, 400).text) : res.text.slice(0, 400) } : {}),
        url: `${SITE_URL}${res.href}`,
      };
    }
    if (res.type === "before-seed") return { citation: res.label, flag: "unchecked" as const, knownFrom: res.knownFrom, ...(res.reason ? { reason: res.reason } : {}) };
    if (res.type === "after-data") return { citation: res.label, flag: "unchecked" as const, reason: "after-data" as const, asOf: res.asOf };
    const flag: CitationFlag = res.type === "uncovered" ? "uncovered" : res.type === "ambiguous" ? "ambiguous" : "no-act";
    return { citation: l.citation.raw, flag, ...(l.citation.actText ? { act: l.citation.actText } : {}), ...(res.type === "uncovered" && res.eu ? { eu: res.eu } : {}) };
  });
  return envelope(ds, {
    date: d,
    citations,
    problems: citations.filter((c) => c.flag !== "ok" && c.flag !== "uncovered" && c.flag !== "unchecked").length,
    ...(r.unread.length ? { unread: r.unread.map((u) => u.raw) } : {}),
    // the EU acts cited, from the EU snapshot: about each act, never its article
    ...(r.eu?.length ? { euActs: r.eu.map((e) => e.answer) } : {}),
    note: "'invented': no version of the act ever had this provision. 'uncovered': the act is outside the corpus, so nothing is claimed. 'unchecked': the act is covered only from `knownFrom` (built from an official consolidated text), so nothing is claimed before that day; with reason 'unknown-unit', the act's earliest text is not available and no amendment names the provision, so nothing is claimed about it; with reason 'after-data', the day is after the data's. Only existence and force on the date are checked, not whether the provision says what the text claims.",
  });
}
