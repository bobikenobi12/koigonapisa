// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Act, ActSummary, Index, Unit, Version } from "@murtvi/schema";
import { BASE_URL, LOCAL, withKey } from "./env.ts";

/**
 * The example parameters of the tests, chosen from the site's own API before the run. Nothing is
 * hard-coded: the data freeze may add or remove any act, problem or provision.
 */

export interface FindingItem {
  id: string;
  act: string;
  src: string;
  tgt: string;
  kind: string;
  tier: "proven" | "probable" | "signal";
  brokenSince: { date: string; cause?: { dv?: { year: number; number: number; date: string } } } | null;
}

export interface SiteData {
  asOf: string;
  /** The sums over the acts the site's figures count (`?vid=kurirani`), as in `index.totals`, which is of other acts. */
  totals: Index["totals"];
  /** A curated act with a few problems and a middling size. */
  act: ActSummary;
  /** The `den` before the act's last change, when it was already in force. */
  actDay: string;
  /** Its newest ДВ issue, as /izmenenia writes it. */
  issue: string;
  automatic: string;
  largest: string;
  /** A provision whose text changed, and one day in each of two versions. */
  provision: { act: string; short: string; slug: string; label: string; now: { day: string; text: string }; then: { day: string; text: string } };
  /** A provision with a problem in it: its citation opens the panel. */
  citing: { act: string; slug: string; finding: string };
  /** A provision with at least three texts, so any two can be compared. */
  versions: { act: string; slug: string } | null;
  /** A repealed or voided provision, and the day it was. */
  struck: { act: string; slug: string; status: "repealed" | "voided" } | null;
  /** An article without words of its own whose алинеи have them, and some of those words. */
  hollow: { act: string; slug: string; text: string } | null;
  /** An article that an issue of ДВ changed within the last year, and that issue. */
  recent: { act: string; slug: string; label: string; short: string; issue: string } | null;
  /** A provision that references stopped leading to within the last year, and the issue. */
  broken: { act: string; slug: string; issue: string } | null;
  /** An act an issue of that year rid of references to something repealed. */
  solved: string | null;
  /** An article no issue has changed within the last year. */
  quiet: { act: string; slug: string } | null;
  probable: FindingItem[];
  signal: FindingItem[];
  proven: FindingItem[];
  /** Old act slug → the slug it has now. */
  former: [string, string] | null;
  /** Pages that exist only when switched on (docs/runbook-staging.md). */
  features: { forum: boolean; support: boolean; stop: boolean };
}

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), ".out", "site.json");

async function get(p: string): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(BASE_URL + p, { redirect: "manual", signal: AbortSignal.timeout(60_000), headers: { "User-Agent": "koigonapisa-e2e", ...withKey() } });
      if (res.status !== 429 && res.status < 500) return res;
      last = new Error(`${p}: ${res.status}`);
    } catch (e) {
      last = e;
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw last;
}
const json = async <T>(p: string): Promise<T> => {
  const res = await get(p);
  if (!res.ok) throw new Error(`GET ${p}: ${res.status}`);
  return (await res.json()) as T;
};

/** Letters and digits only, so markup, spacing and Latin look-alikes in between do not matter. */
export const squash = (s: string) => s.normalize("NFC").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

const live = (v: Version) => v.status === "live" && Boolean(v.text);

/** The first stretch of `a` that `b` does not have, squashed: what tells two versions apart. */
export function distinct(a: string, b: string, size = 30): string | null {
  const x = squash(a);
  const y = squash(b);
  // Latin letters that look Cyrillic are drawn as they are meant (lib/homoglyph): stay clear of them
  for (let i = 0; i + size <= x.length; i += 5) {
    const s = x.slice(i, i + size);
    if (!y.includes(s) && !/[a-z]/.test(s)) return s;
  }
  return null;
}

function changedProvision(act: Act, asOf: string): SiteData["provision"] | null {
  const candidates = act.units.filter((u: Unit) => u.path.at(-1)?.t === "art" || u.path.at(-1)?.t === "para");
  for (const u of candidates) {
    if (u.parallel?.length) continue;
    const now = u.versions.find((v) => v.span.from <= asOf && (!v.span.to || asOf < v.span.to));
    if (!now || !live(now)) continue;
    const then = [...u.versions].reverse().find((v) => v !== now && live(v) && v.span.to && v.span.to <= now.span.from);
    if (!then) continue;
    const a = distinct(now.text!, then.text!);
    const b = distinct(then.text!, now.text!);
    if (!a || !b) continue;
    return { act: act.summary.slug, short: act.summary.short, slug: u.slug, label: u.label, now: { day: asOf, text: a }, then: { day: then.span.from, text: b } };
  }
  return null;
}

/** Provisions of `act` for the tests of the provision's page. */
function shapes(act: Act, asOf: string): Pick<SiteData, "versions" | "struck" | "hollow"> {
  const slug = act.summary.slug;
  const on = (u: Unit) => u.versions.find((v) => v.span.from <= asOf && (!v.span.to || asOf < v.span.to));
  const top = act.units.filter((u) => u.path.length === 1 && u.path[0]!.t === "art");
  const many = top.find((u) => new Set(u.versions.filter((v) => live(v) && v.span.from <= asOf).map((v) => v.span.from)).size >= 3);
  const gone = act.units.find((u) => u.path[0]?.t === "art" && ["repealed", "voided"].includes(on(u)?.status ?? ""));
  let hollow: SiteData["hollow"] = null;
  for (const u of top) {
    if (on(u)?.status !== "live" || on(u)?.text) continue;
    const part = act.units.find((x) => x.parent === u.slug && on(x)?.status === "live" && (on(x)!.text ?? "").length > 40);
    const text = part && /^[а-я0-9]{12,}/i.exec(squash(on(part)!.text!))?.[0].slice(0, 30);
    if (text) {
      hollow = { act: slug, slug: u.slug, text };
      break;
    }
  }
  return {
    versions: many ? { act: slug, slug: many.slug } : null,
    struck: gone ? { act: slug, slug: gone.slug, status: on(gone)!.status as "repealed" | "voided" } : null,
    hollow,
  };
}

function changedLately(act: Act, asOf: string): SiteData["recent"] {
  const from = `${Number(asOf.slice(0, 4)) - 1}${asOf.slice(4)}`;
  for (const u of act.units) {
    if (u.path.length !== 1 || u.path[0]!.t !== "art") continue;
    const v = u.versions.at(-1);
    const before = u.versions.at(-2);
    if (!v?.cause.dv || v.cause.type !== "amended" || v.cause.dv.date < from || v.span.from > asOf || !live(v) || !before || !live(before) || !distinct(v.text!, before.text!)) continue;
    return { act: act.summary.slug, slug: u.slug, label: u.label, short: act.summary.short, issue: `${v.cause.dv.year}-${v.cause.dv.number}` };
  }
  return null;
}

function sums(acts: ActSummary[]): Index["totals"] {
  const add = (f: (a: ActSummary) => number | undefined) => acts.reduce((n, a) => n + (f(a) ?? 0), 0);
  return {
    acts: acts.length,
    references: add((a) => a.health.references),
    proven: add((a) => a.health.findings.proven),
    probable: add((a) => a.health.findings.probable),
    signal: add((a) => a.health.findings.signal),
    extracted: add((a) => a.coverage?.extracted),
    inScope: add((a) => a.coverage?.inScope),
    checked: add((a) => a.kernel?.checked),
    outside: add((a) => a.coverage?.outside),
    wholeAct: add((a) => a.coverage?.wholeAct),
    spent: add((a) => a.coverage?.spent),
    steps: add((a) => a.coverage?.steps),
    failedSteps: add((a) => a.coverage?.failedSteps),
    signalRanges: add((a) => a.coverage?.signalRanges ?? a.health.findings.signal),
    deliberate: add((a) => a.coverage?.deliberate),
  };
}

export async function collect(): Promise<SiteData> {
  const index = await json<Index>("/api/v1/index.json");
  const list = async (tier: string) => (await json<{ findings: FindingItem[] }>(`/api/v1/findings?vid=kurirani&problemi=${tier}&limit=500`)).findings;
  const [probable, signal, proven] = [await list("veroyatno"), await list("za-proverka"), await list("yurist")];
  const yearAgo = `${Number(index.asOf.slice(0, 4)) - 1}${index.asOf.slice(4)}`;
  let broken: SiteData["broken"] = null;
  const newest = probable.filter((f) => (f.brokenSince?.cause?.dv?.date ?? "") > yearAgo && f.brokenSince!.date >= f.brokenSince!.cause!.dv!.date).sort((x, y) => y.brokenSince!.date.localeCompare(x.brokenSince!.date) || x.id.localeCompare(y.id))[0];
  if (newest) {
    const { tgt } = (await json<{ finding: { tgt: { act: string; slug: string } } }>(`/api/v1/findings/${newest.id}.json`)).finding;
    const dv = newest.brokenSince!.cause!.dv!;
    broken = { act: tgt.act, slug: tgt.slug, issue: `${dv.year}-${dv.number}` };
  }
  const counted = new Set((await json<{ acts: { slug: string }[] }>("/api/v1/acts?vid=kurirani&limit=500")).acts.map((a) => a.slug));
  const curated = index.acts.filter((a) => a.curation !== "automatic");
  const size = (a: ActSummary) => a.health.references;
  const few = curated.filter((a) => a.health.findings.probable >= 1 && a.health.findings.probable <= 8 && a.status === "in-force").sort((a, b) => size(a) - size(b));
  // from the middle outwards: the first act that also has a provision whose text changed
  const order = few.map((a, i) => ({ a, d: Math.abs(i - few.length / 2) })).sort((x, y) => x.d - y.d).map((x) => x.a);
  let act: Act | undefined;
  let provision: SiteData["provision"] | null = null;
  for (const a of order.slice(0, 8)) {
    const full = await json<Act>(`/api/v1/acts/${a.slug}.json`);
    provision = changedProvision(full, index.asOf);
    if (provision && full.timeline.some((e) => e.dv.number)) {
      act = full;
      break;
    }
  }
  if (!act || !provision) throw new Error("no curated act with a problem and a changed provision: the site has no usable data");
  let recent: SiteData["recent"] = null;
  for (const a of curated.filter((x) => x.lastAmended.date <= index.asOf).sort((x, y) => y.lastAmended.date.localeCompare(x.lastAmended.date) || size(x) - size(y)).slice(0, 10))
    if ((recent = changedLately(await json<Act>(`/api/v1/acts/${a.slug}.json`), index.asOf))) break;
  const problem = act.findings.find((f) => f.tier === "probable")!;
  const issues = act.timeline.filter((e) => e.dv.number && e.dv.date <= index.asOf);
  const issue = issues.at(-1)!.dv;
  // one the site labels so: an act made by a program that passed the checklist since is counted and not labelled
  const automatic = index.acts.filter((a) => a.curation === "automatic" && !counted.has(a.slug)).sort((a, b) => b.health.findings.probable - a.health.findings.probable)[0];
  const within = (slug: string, base: string) => slug === base || slug.startsWith(`${base}/`);
  const still = act.units.find((u) => u.path.length === 1 && u.path[0]!.t === "art"
    && act.units.every((x) => !within(x.slug, u.slug) || x.versions.every((v) => v.span.from < yearAgo && (v.cause.dv?.date ?? "") < yearAgo))
    && !act.findings.some((f) => [f.src, f.tgt].some((e) => e.act === act.summary.slug && within(e.slug, u.slug))));
  const former = Object.entries(index.formerSlugs ?? {})[0] ?? null;
  const on = async (p: string) => (await get(p)).status === 200;
  const features = { forum: await on("/forum"), support: await on("/podkrepa"), stop: await on("/podkrepa/sprete") };
  if (LOCAL && !(features.forum && features.support && features.stop)) {
    throw new Error(`the local site must run with every feature on (e2e/scripts/serve.sh): ${JSON.stringify(features)}`);
  }
  return {
    asOf: index.asOf,
    totals: sums(index.acts.filter((a) => counted.has(a.slug))),
    act: act.summary,
    actDay: provision.then.day,
    issue: `${issue.year}-${issue.number}`,
    automatic: (automatic ?? curated[0]!).slug,
    largest: [...curated].sort((a, b) => size(b) - size(a))[0]!.slug,
    provision,
    citing: { act: act.summary.slug, slug: problem.src.slug, finding: problem.id },
    ...shapes(act, index.asOf),
    recent,
    broken,
    // ДВ, бр. 116 от 2026 г. took чл. 97 and 104 of ЗДДС, repealed since January, out of ППЗДДС
    solved: index.asOf >= "2026-12-23" && index.asOf < "2027-12-23" && index.acts.some((a) => a.slug === "ppzdds") ? "ppzdds" : null,
    quiet: still ? { act: act.summary.slug, slug: still.slug } : null,
    probable,
    signal,
    proven,
    former,
    features,
  };
}

export function save(d: SiteData): void {
  mkdirSync(path.dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(d));
}

export const load = () => JSON.parse(readFileSync(FILE, "utf8")) as SiteData;
