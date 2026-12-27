// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * docs/PEERS.md B, C and F on the site: the timing case of a finding in plain words, the
 * headline counts (each range once, signals apart), and the deliberate references, which are
 * counted and listed but never findings. Pure over the export.
 */

import type { Act, ActSummary, Deliberate, DeliberateRule, Finding, Index, TimingCase } from "@murtvi/schema";
import { formatDate } from "./format";
import type { Lang } from "./trust";

/** The signals of a list of findings, one per range (a signal outside a range counts alone). */
export function signalRanges(findings: Finding[]): number {
  return new Set(findings.filter((f) => f.tier === "signal").map((f) => f.range ?? f.id)).size;
}

/** The signal findings, one per range: the first member of each, by id. */
export function onePerRange(findings: Finding[]): Finding[] {
  const seen = new Map<string, Finding>();
  for (const f of [...findings].filter((x) => x.tier === "signal").sort((a, b) => a.id.localeCompare(b.id))) {
    const k = f.range ?? f.id;
    if (!seen.has(k)) seen.set(k, f);
  }
  return [...seen.values()];
}

/** An act's headline: its findings that are not signals, and its ranges with a signal. */
export function actHeadline(s: ActSummary): { defects: number; signals: number; deliberate: number } {
  const f = s.health.findings;
  return { defects: f.proven + f.probable, signals: s.coverage?.signalRanges ?? f.signal, deliberate: s.coverage?.deliberate ?? 0 };
}

/** The corpus headline, from the index totals (each range once once the export says so). */
export function indexHeadline(index: Index): { defects: number; signals: number; deliberate: number } {
  return totalsHeadline(index.totals);
}

/** The same headline over any totals (the automatic acts' line on /pokritie). */
export function totalsHeadline(t: Index["totals"]): { defects: number; signals: number; deliberate: number } {
  return { defects: t.proven + t.probable, signals: t.signalRanges ?? t.signal, deliberate: t.deliberate ?? 0 };
}

/** True for every kind: „работила“ says nothing about why, so it fits a renumbered and a doubled number too. */
const TIMING: Record<TimingCase, { bg: string; en: string }> = {
  "ended-after-source": {
    bg: "Препратката е работила при приемането на текста{since}. Спряла е по-късно.",
    en: "Broke after the citing text was enacted{since}: when the words were written, the reference worked.",
  },
  "born-broken": {
    bg: "Препратката не е работила още при приемането или изменението на текста{since}. Често това е пропуск при изготвянето.",
    en: "Born broken: the reference did not work when the citing text was enacted or restated{since}. Often a drafting slip, but still a defect.",
  },
  "before-coverage": {
    bg: "Разпоредбата не е действала още в най-стария текст, с който разполагаме. Не знаем дали препратката е работила при приемането на текста{since}.",
    en: "The target ended before the history of it that we rebuild begins (the official consolidated text already shows it gone), so we cannot tell whether it was broken when the citing text was enacted{since}.",
  },
  undetermined: {
    bg: "Не знаем дали препратката е спряла да работи преди или след приемането на текста.",
    en: "Whether the reference broke before or after the citing text was enacted cannot be told from the data.",
  },
};

const NEVER = {
  bg: "Не намираме такава разпоредба в нито една редакция, с която разполагаме. Не знаем дали препратката е работила при приемането на текста{since}.",
  en: "We find no such provision in any version we hold, so we cannot tell whether the reference worked when the citing text was enacted{since}.",
};

/** A provision that never existed did not end: the two general sentences that say so are false for it. */
const TIMING_BY_KIND: Partial<Record<Finding["kind"], Partial<Record<TimingCase, { bg: string; en: string }>>>> = {
  dangling: { "ended-after-source": NEVER, "before-coverage": NEVER },
};

/** The timing case of a finding in one plain sentence, or null when the export has none. */
export function timingText(f: Finding, lang: Lang): string | null {
  if (!f.timing) return null;
  const since = f.timing.enacted ? (lang === "bg" ? ` (в сила от ${formatDate(f.timing.enacted, lang)})` : ` (in force from ${formatDate(f.timing.enacted, lang)})`) : "";
  return (TIMING_BY_KIND[f.kind]?.[f.timing.case] ?? TIMING[f.timing.case])[lang].replace("{since}", since);
}

/** A short label of the timing case. */
export const TIMING_LABEL: Record<TimingCase, { bg: string; en: string }> = {
  "ended-after-source": { bg: "спряла да работи по-късно", en: "ended after the source" },
  "born-broken": { bg: "сгрешена от самото начало", en: "born broken" },
  "before-coverage": { bg: "не знаем: няма толкова стар текст", en: "before coverage" },
  undetermined: { bg: "не знаем", en: "undetermined" },
};

/** Why a deliberate reference is kept, by its rule, in a few words. */
export const DELIBERATE_RULE: Record<DeliberateRule, { bg: string; en: string }> = {
  "named-repealed": { bg: "текстът сам казва, че разпоредбата е отменена", en: "„по отменения …“ (named as repealed)" },
  "transitional-after-break": { bg: "преходна разпоредба, приета след отмяната", en: "transitional provision enacted after the break" },
  "repealed-together": { bg: "отменена със същия закон, който създава или изменя текста с препратката", en: "repealed by the act that amends or wrote the citing text" },
  "recreated-together": { bg: "създадена отново със същия закон, който изменя текста с препратката", en: "re-created by the same act" },
  "predecessor-act": { bg: "сочи към предишния закон със същото име", en: "names the act's predecessor" },
  "no-overlap": { bg: "текстът с препратката отпада, преди разпоредбата да влезе в сила", en: "the citing text ends before the target starts" },
  "range-gap": { bg: "вътре в диапазон, написан след отпадането ѝ", en: "inside a range written after it ceased" },
  "deferred-together": { bg: "приета със същия закон, но влиза в сила по-късно", en: "same law, in force later" },
  "moved-within-range": { bg: "преномерирана, но остава в същия диапазон", en: "renumbered within the cited range" },
  "moved-together": { bg: "преномерирана със същия закон, който изменя текста с препратката", en: "moved by the act that amends the citing text" },
};

/** Every act's deliberate references, with the act they belong to. */
export function allDeliberate(acts: Pick<Act, "summary" | "deliberate">[]): (Deliberate & { act: string; short: string })[] {
  return acts.flatMap((a) => (a.deliberate ?? []).map((d) => ({ ...d, act: a.summary.slug, short: a.summary.short })));
}
