// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the search log keeps of a query (lib/search-log.ts, docs/SEARCH.md): the words with
 * everything that may point at a person taken out, or nothing at all. Pure.
 */

import type { EngineResult } from "./search-engine";
import { fold } from "./search-text";

/** Longer than this is a pasted text, not a query: only counted. */
export const LOG_CHARS = 80;
/** Different queries kept for a day; the ones after them are only counted. */
export const LOG_QUERIES = 2000;
const LOG_ANSWERS = 2000;

const NAME = "\\p{Lu}[\\p{L}-]+";
const HONORIFIC = "(?:г-н|г-жа|г-ца|господин|госпожа|госпожица|адв\\.|адвокат|д-р|проф\\.|доц\\.|инж\\.|гражданинът|гражданката)";
/** Endings of Bulgarian surnames and patronymics, also in Latin letters. */
const SURNAME = /(?:ов|ова|ев|ева|ски|ска|шки|шка|чки|чка|цки|цка|ин|ина|ян|янов|ov|ova|ev|eva|ski|ska)$/u;

const RULES: [RegExp, string][] = [
  [/[^\s@]+@[^\s@]+/gu, "[имейл]"],
  [/(?:https?:\/\/|www\.)\S+/giu, "[адрес]"],
  // A street, a block, a flat: to the end, for a name and a number follow.
  [/(?<!\p{L})(?:ул|бул|ж\.\s?к|жк|бл|вх|ап|кв|гр)\.\s*\S.*$/giu, "[адрес]"],
  [/(?<!\p{L})(?:улица|булевард)\s+\S.*$/giu, "[адрес]"],
  [/(?<!\d)\d{1,2}[./-]\d{1,2}[./-]\d{2,4}(?!\d)|(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/gu, "[дата]"],
  // A number plate, a file or an identity number with letters in it.
  [/(?<![\p{L}\d])\p{L}{1,3}[\s-]?\d{4,}[\s-]?\p{L}{0,2}(?![\p{L}\d])/gu, "[номер]"],
  // ЕГН, ЛНЧ, ЕИК, telephones, accounts: five digits or more, whatever separates them.
  [/(?<!\d)\+?\d(?:[\s().-]?\d){6,}/gu, "[число]"],
  [/\d{5,}/gu, "[число]"],
];

/**
 * The query as the log may keep it, or undefined when it may not: folded, at most
 * {@link LOG_CHARS} characters, without e-mail and web addresses, streets, dates, numbers of five digits or more,
 * names after „г-н“, names written with capitals and surnames the acts do not know.
 */
export function maskQuery(query: string, known: (word: string) => boolean): string | undefined {
  let q = query.normalize("NFC").replace(/\s+/g, " ").trim();
  if (!q || q.length > LOG_CHARS) return undefined;
  for (const [re, by] of RULES) q = q.replace(re, by);
  q = q.replace(new RegExp(`(?<!\\p{L})(${HONORIFIC})((?:\\s+(?!\\[)[\\p{L}.-]+){1,3})`, "giu"), "$1 [име]");
  // „Иван Петров“, „Мария Г. Иванова“: words with capitals one after the other, the last like a surname.
  q = q.replace(new RegExp(`(?<![\\p{L}\\[])${NAME}(?:\\s+(?:${NAME}|\\p{Lu}\\.))+`, "gu"), (m) => (SURNAME.test(m.toLowerCase()) && m.split(" ").some((w) => !known(fold(w))) ? "[име]" : m));
  q = q.replace(/(?<![\p{L}\[])[\p{L}-]{4,}/gu, (w) => (SURNAME.test(w.toLowerCase()) && !known(fold(w)) ? "[име]" : w));
  q = fold(q).replace(/(?:\[име\]\s*)+/g, "[име] ").replace(/[„“”"«»?!,;]+/g, " ").replace(/\s+/g, " ").trim();
  return /\p{L}{2}/u.test(q.replace(/\[\p{L}+\]/gu, "")) ? q : undefined;
}

/** How a search ended. */
export type Outcome = "found" | "partial" | "nothing";

export interface LogEntry {
  outcome: Outcome;
  /** The act or article that came first: `zzd` or `zzd/chl-45`. */
  answer?: string;
  /** What kind of thing came first; nothing is known of what was opened. */
  kind?: "provision" | "act" | "issue" | "problem" | "text";
  /** How many there were. */
  results: number;
  /** How long it took, in milliseconds. */
  ms?: number;
}

/** One day: counts only. */
export interface DayLog {
  found: number;
  partial: number;
  nothing: number;
  /** Queries that found nothing, or nothing with all their words: how many times each. */
  queries: Record<string, { nothing?: number; partial?: number }>;
  /** What came first in the searches that found something, how many times each. */
  answers: Record<string, number>;
  /** Searches of the first kind whose words were not kept: too long, masked whole, or one too many. */
  unkept: number;
  /** All searches by what kind of thing came first, by how many results there were and by how long they took. */
  kinds: Record<string, number>;
  results: Record<string, number>;
  ms: Record<string, number>;
}

export const emptyDay = (): DayLog => ({ found: 0, partial: 0, nothing: 0, queries: {}, answers: {}, unkept: 0, kinds: {}, results: {}, ms: {} });

/** Steps, so that a line says nothing of one search. */
const step = (n: number, limits: number[]) => {
  const i = limits.findIndex((l) => n < l);
  return i < 0 ? `${limits.at(-1)}+` : `<${limits[i]}`;
};
const RESULTS = [1, 10, 100, 1000];
const MS = [50, 100, 250, 500, 1000, 3000];
const one = (to: Record<string, number>, key: string) => (to[key] = (to[key] ?? 0) + 1);

const article = (act: string, slug: string) => `${act}/${/^(?:[a-z]+\/)?(?:chl|par)-[^/]+/.exec(slug)?.[0] ?? slug.split("/")[0]}`;

export function entryOf(r: EngineResult): LogEntry {
  const results = r.total + r.acts.length + r.provisions.length + r.findings.length;
  if (r.jump) return r.jump.exact ? { outcome: "found", kind: "provision", answer: article(r.jump.act, r.jump.slug), results } : { outcome: "partial", kind: "provision", results };
  if (r.top === "act" && r.acts[0]) return { outcome: "found", kind: "act", answer: r.acts[0].slug, results };
  if (r.issue?.acts.length || r.top === "finding") return { outcome: "found", kind: r.top === "finding" ? "problem" : "issue", results };
  if (!results) return { outcome: "nothing", results };
  const first = r.provisions[0] ?? r.hits[0];
  const kind = r.provisions[0] ? "provision" : r.hits[0] ? "text" : r.acts[0] ? "act" : "problem";
  if (r.partial || r.outside?.length) return { outcome: "partial", kind, results };
  return { outcome: "found", kind, results, ...(first ? { answer: article(first.act, first.slug) } : r.acts[0] ? { answer: r.acts[0].slug } : {}) };
}

/** Add one search. */
export function addTo(log: DayLog, e: LogEntry, query: string | undefined): void {
  log[e.outcome]++;
  if (e.kind) one(log.kinds, e.kind);
  one(log.results, step(e.results, RESULTS));
  if (e.ms !== undefined) one(log.ms, step(e.ms, MS));
  if (e.outcome === "found") {
    if (e.answer && (Object.hasOwn(log.answers, e.answer) || Object.keys(log.answers).length < LOG_ANSWERS)) log.answers[e.answer] = (log.answers[e.answer] ?? 0) + 1;
    return;
  }
  if (query === undefined || query === "__proto__" || !(Object.hasOwn(log.queries, query) || Object.keys(log.queries).length < LOG_QUERIES)) {
    log.unkept++;
    return;
  }
  const row = (log.queries[query] ??= {});
  row[e.outcome] = (row[e.outcome] ?? 0) + 1;
}

/**
 * A day as lines of JSON: its counts, then one line for each query and each answer, for a line of a log
 * has a length. What scripts/search-log-report.mjs reads.
 */
export function linesOf(day: string, { queries, answers, ...counts }: DayLog): string[] {
  const line = (o: object) => JSON.stringify({ event: "search-log", day, ...o });
  return [line(counts), ...Object.entries(queries).map(([q, n]) => line({ q, ...n })), ...Object.entries(answers).map(([answer, times]) => line({ answer, times }))];
}
