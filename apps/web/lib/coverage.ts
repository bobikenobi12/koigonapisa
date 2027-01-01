// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * „Какво проверяваме“ (#52): which acts the checkers can vouch for, where the text of each comes from,
 * and which acts in force are not here yet. All of it comes from the export.
 */

import type { ActSummary, HeldBack, Index, StepLogEntry } from "@murtvi/schema";
import { actHeadline } from "./buckets";
import { isAutomatic, isChecked } from "./curation";

/** The parts of `consolidation/<act>.json` the coverage page shows. */
export interface ConsolidationFile {
  act: string;
  asOf: string;
  complete?: { through?: string; evidence?: string };
  seed?: { publisher?: string; original?: string; url?: string; through?: { year: number; number: number } };
  baseInForce?: string;
  /** The act's earliest text is not available: rebuilt from this ДВ issue on (ЗАНН, #138). */
  unknownBase?: {
    from?: { year: number; number: number };
    /** The consolidated text that gives the words no ДВ issue prints whole. */
    words?: ConsolidationFile["seed"];
  };
  /** "not-modelled": the act's annexes are not consolidated (ППЗДДС, #28). */
  annexes?: string;
  /** The step log; `by: "ai"` and `superseded` mark provenance (docs/AI-STEPS.md). */
  steps?: (StepLogEntry | unknown)[];
}

/**
 * What the site reads of `consolidation/<act>.json`, the step log reduced to its length: kept in
 * the store's catalog (lib/data.ts), so no page reads a whole step log per request.
 */
export interface ConsolidationSummary extends Omit<ConsolidationFile, "steps"> {
  steps: number;
}

export function summarizeConsolidation(c: ConsolidationFile): ConsolidationSummary {
  return {
    act: c.act,
    asOf: c.asOf,
    ...(c.complete ? { complete: c.complete } : {}),
    ...(c.seed ? { seed: c.seed } : {}),
    ...(c.baseInForce ? { baseInForce: c.baseInForce } : {}),
    ...(c.unknownBase ? { unknownBase: c.unknownBase } : {}),
    ...(c.annexes ? { annexes: c.annexes } : {}),
    steps: c.steps?.length ?? 0,
  };
}

export interface CoveredRow {
  slug: string;
  short: string;
  title: string;
  /**
   * "dv": rebuilt from the promulgated text in ДВ; "seed": from an official consolidated text, then
   * ДВ; "unknown": from its amendments in ДВ alone, its earliest text not available (#138).
   */
  source: "dv" | "seed" | "unknown";
  unknownFrom?: { year: number; number: number };
  promulgated?: { year: number; number: number };
  seed?: { publisher?: string; through?: { year: number; number: number }; url?: string };
  completeThrough?: string;
  /** The act's annexes (forms, tables, file layouts) are not consolidated. */
  annexesNotModelled?: boolean;
  /** „Проверена“: passes the curation checklist; „automatic“: built by a program only; else neither yet. */
  history: "checked" | "automatic" | "unchecked";
  /** Every amendment we know of is in the text. */
  complete: boolean;
  /** Amendments we read, and those of them that are not in the text. */
  steps: number;
  failedSteps: number;
}

export function coveredRow(s: ActSummary, c: ConsolidationSummary | undefined): CoveredRow {
  return {
    slug: s.slug,
    short: s.short,
    title: s.title,
    source: c?.seed ? "seed" : c?.unknownBase ? "unknown" : "dv",
    ...(c?.unknownBase?.from ? { unknownFrom: { year: c.unknownBase.from.year, number: c.unknownBase.from.number } } : {}),
    ...(s.promulgated ? { promulgated: { year: s.promulgated.year, number: s.promulgated.number } } : {}),
    ...(c?.seed ? { seed: { publisher: c.seed.publisher, through: c.seed.through, url: c.seed.original ?? c.seed.url } } : {}),
    ...(c?.complete?.through ? { completeThrough: c.complete.through } : {}),
    ...(c?.annexes === "not-modelled" ? { annexesNotModelled: true } : {}),
    history: isChecked(s.slug) ? "checked" : isAutomatic(s) ? "automatic" : "unchecked",
    complete: s.consolidation === "complete",
    steps: s.coverage?.steps ?? c?.steps ?? 0,
    failedSteps: s.coverage?.failedSteps ?? 0,
  };
}

/** The denominators of one act (docs/PEERS.md F): undefined where the export has none. */
export interface DenominatorRow {
  slug: string;
  short: string;
  extracted?: number;
  inScope?: number;
  /** Kernel-checked on the data date (the act's kernel summary). */
  checked?: number;
  outside?: number;
  wholeAct?: number;
  /** In a § that only amended another act and has done its work: kept, not judged. */
  spent?: number;
  steps?: number;
  failedSteps?: number;
  /** Findings that are not signals. */
  defects: number;
  /** Ranges with a signal, each once. */
  signals: number;
  deliberate: number;
}

export function denominatorRow(s: ActSummary): DenominatorRow {
  const c = s.coverage;
  const h = actHeadline(s);
  return {
    slug: s.slug,
    short: s.short,
    ...(c ? { extracted: c.extracted, inScope: c.inScope, outside: c.outside, wholeAct: c.wholeAct, spent: c.spent ?? 0, steps: c.steps, failedSteps: c.failedSteps } : {}),
    ...(s.kernel ? { checked: s.kernel.checked } : {}),
    defects: h.defects,
    signals: h.signals,
    deliberate: h.deliberate,
  };
}

const SUMS = ["extracted", "inScope", "checked", "outside", "wholeAct", "spent", "steps", "failedSteps", "defects", "signals", "deliberate"] as const;

/** The rows added up. */
export function denominatorTotals(rows: readonly DenominatorRow[]): Record<(typeof SUMS)[number], number> {
  return Object.fromEntries(SUMS.map((k) => [k, rows.reduce((n, r) => n + (r[k] ?? 0), 0)])) as Record<(typeof SUMS)[number], number>;
}

/** An act we know of and do not show, with why, in the reader's words. */
export interface HeldBackRow {
  short: string;
  title: string;
  reason: string;
}

/** Comma decimal, one place: 55,7. */
const pct = (failed: number, steps: number) => ((100 * failed) / steps).toFixed(1).replace(".", ",");

/**
 * Every act of `index.heldBack` with its reason. The export's `detail` is the pipeline's own note, in
 * English, so the sentence is built here. A reason this list does not know yet is said in general
 * words: an act must not drop out of the page because the export learnt a new word.
 */
export function heldBackRows(held: HeldBack[] | undefined): HeldBackRow[] {
  return (held ?? []).map((h) => ({ short: h.short, title: h.title, reason: heldReason(h) })).sort((x, y) => x.short.localeCompare(y.short, "bg"));
}

function heldReason(h: HeldBack): string {
  switch (h.reason) {
    case "failed-steps":
      return h.steps ? `Не успяхме да нанесем ${pct(h.failedSteps ?? 0, h.steps)} % от промените в него.` : "Не успяхме да нанесем много от промените в него.";
    case "no-html-base":
      return "Обнародван е преди 2003 г. Първият му текст още не е достъпен онлайн в четим вид.";
    case "no-base":
      return "Не намерихме първата му публикация в ДВ.";
    default:
      return "Не успяхме да сглобим текста му.";
  }
}

const LAWS = new Set<ActSummary["kind"]>(["konstitutsiya", "kodeks", "zakon"]);

/**
 * How much of the law in force is here: the laws and codes shown, out of those we know to be in force
 * (shown and held back; the census lists only laws), and beside them the правилници and наредби shown.
 */
export function lawsCovered(index: Pick<Index, "acts" | "heldBack">): { shown: number; known: number; other: number } {
  const live = index.acts.filter((a) => a.status !== "repealed" && a.status !== "pending");
  const shown = live.filter((a) => LAWS.has(a.kind)).length;
  return { shown, known: shown + (index.heldBack?.length ?? 0), other: live.length - shown };
}
