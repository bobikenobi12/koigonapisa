// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What a query says besides its words (docs/SEARCH.md): cleaning of whatever was pasted, a day
 * („здвп към 1.7.2015“), an issue of Държавен вестник („ДВ бр. 55/2026“), a link or an id of this
 * site, what is asked about („проблеми в ЗДвП“), and the readings of a query typed with the
 * keyboard on the wrong layout („h.f/d“ is „глоба“). Pure.
 */

import { fold, toCyrillic, WORD } from "./search-text";

/** Longest query searched. */
export const QUERY_MAX = 200;

const LOOKALIKE: Record<string, string> = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у" };
/** A Latin letter inside a Cyrillic word is its Cyrillic twin: „клеветa“, „зaкон“. */
const oneScript = (q: string) => q.replace(/[\p{L}]+/gu, (w) => (/[а-я]/iu.test(w) && /[a-z]/i.test(w) ? w.replace(/[a-z]/gi, (c) => LOOKALIKE[c.toLowerCase()] ?? c) : w));

/** HTML out, control and invisible characters out, spaces to one, at most {@link QUERY_MAX} characters. */
export function cleanQuery(raw: string): string {
  const text = raw
    .slice(0, 4000)
    .normalize("NFC")
    .replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\ufff9-\uffff]/g, "")
    .replace(/<\/?[a-z][^<>]{0,200}>/gi, " ")
    // As the acts write them.
    .replace(/\s*%(?=\s|$|[,.;)“"])/g, " на сто")
    .replace(/\s*‰/g, " на хиляда")
    .replace(/(?<![\d./-])(\d{2,3})(000)(?![\d./-])/g, "$1 $2")
     
    .replace(/[\u0000-\u001f\u007f-\u009f\s]+/g, " ")
    .replace(/^ /, "")
    .slice(0, QUERY_MAX);
  return oneScript(text);
}

// --- links and ids ------------------------------------------------------------------------------

export interface SiteLink {
  finding?: string;
  act?: string;
  slug?: string;
}

/** A pasted address of this site: `…/nahodka/<id>`, `…/akt/<act>/<unit…>`. */
export function siteLink(q: string): SiteLink | undefined {
  const f = /(?:^|\/)nahodka\/([a-z0-9-]+--[a-z0-9-]+)/i.exec(q);
  if (f) return { finding: f[1]!.toLowerCase() };
  const a = /(?:^|\/)akt\/([a-z0-9]+)((?:\/[a-z]+(?:-[a-z0-9_]+)?)*)/i.exec(q);
  if (a) return { act: a[1]!.toLowerCase(), ...(a[2] ? { slug: a[2].slice(1).toLowerCase() } : {}) };
  return undefined;
}

// --- a day --------------------------------------------------------------------------------------

const MONTHS = ["януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври", "ноември", "декември"];
const MONTH = MONTHS.join("|");
const LEAD = "(?:(?<![\\p{L}\\d])(?:(?:в\\s+сила\\s+)?(?:към|на|през|от)(?:\\s+дата)?|в\\s+редакция(?:та)?(?:\\s+(?:към|от|на))?|редакция(?:та)?(?:\\s+(?:към|от|на))?)\\s+)";
const TAIL = "(?:\\s*г(?:\\.|од(?:ина|\\.)?)?)?(?![\\p{L}\\d])";

const pad = (n: number) => String(n).padStart(2, "0");
function iso(y: number, m: number, d: number): string | undefined {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : undefined;
}
const lastOf = (y: number, m: number) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

/**
 * The day a query names and the query without it. A month or a year alone means its last day, so
 * „към 2015“ has everything that changed in 2015. A bare year needs „към“, „през“ or „на“ before
 * it, or to stand at the very end; the caller keeps it only when the rest names an act. `asOf`:
 * said so that it can only be the day of the text („към“, „в сила към“, „в редакция от“).
 */
export function takeDay(q: string): { day: string; rest: string; explicit: boolean; asOf: boolean } | undefined {
  const forms: [RegExp, (m: RegExpExecArray) => string | undefined, boolean][] = [
    [new RegExp(`${LEAD}?(?<![\\d./-])(\\d{1,2})[./-](\\d{1,2})[./-](\\d{4})${TAIL}`, "iu"), (m) => iso(+m[3]!, +m[2]!, +m[1]!), true],
    [new RegExp(`${LEAD}?(?<![\\d./-])(\\d{4})-(\\d{2})-(\\d{2})(?!\\d)`, "iu"), (m) => iso(+m[1]!, +m[2]!, +m[3]!), true],
    [new RegExp(`${LEAD}?(?<!\\d)(\\d{1,2})\\s+(${MONTH})\\s+(\\d{4})${TAIL}`, "iu"), (m) => iso(+m[3]!, MONTHS.indexOf(m[2]!.toLowerCase()) + 1, +m[1]!), true],
    [new RegExp(`${LEAD}(${MONTH})\\s+(\\d{4})${TAIL}`, "iu"), (m) => lastOf(+m[2]!, MONTHS.indexOf(m[1]!.toLowerCase()) + 1), true],
    [new RegExp(`${LEAD}((?:18|19|20)\\d{2})${TAIL}`, "iu"), (m) => `${m[1]}-12-31`, true],
    [new RegExp(`(?<=[\\p{L}\\d.]\\s)((?:19|20)\\d{2})${TAIL}\\s*$`, "iu"), (m) => `${m[1]}-12-31`, false],
  ];
  for (const [re, day, explicit] of forms) {
    const m = re.exec(q);
    const d = m && day(m);
    if (m && d && d >= "1879-01-01") return { day: d, rest: `${q.slice(0, m.index)} ${q.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").replace(/^[\s,]+|[\s,]+$/g, ""), explicit, asOf: /^\s*(?:към|в\s+сила|(?:в\s+)?редакц)/iu.test(m[0]) };
  }
  return undefined;
}

// --- an issue of Държавен вестник ---------------------------------------------------------------

const DV = "(?:държавен\\s+вестник|д\\.?\\s?в\\.?)";
const YEAR = "((?:18|19|20)\\d{2})";
const ISSUE = [
  new RegExp(`(?:(?:обн|изм|доп|попр)\\.?[\\s,]*)*(?<!\\p{L})${DV}?[\\s,.]*(?:бр\\.?|брой)\\s*(\\d{1,3})\\s*(?:/|,|от)?\\s*(?:(?:от\\s+)?\\d{1,2}\\s+\\p{L}+\\s+)?(?:от\\s+)?${YEAR}${TAIL}`, "iu"),
  new RegExp(`(?<!\\p{L})${DV}?[\\s,.]*(?:бр\\.?|брой)\\s*(\\d{1,3})\\s*(?:/|,|от)?\\s*(?:от\\s+)?\\d{1,2}[./]\\d{1,2}[./]${YEAR}${TAIL}`, "iu"),
  new RegExp(`(?<!\\p{L})${DV}[\\s,.]*(\\d{1,3})\\s*(?:/|,|от|\\s)\\s*${YEAR}${TAIL}`, "iu"),
];

/** „ДВ, бр. 55 от 2026 г.“, „бр. 55/2026“, „дв 55/2026“: the issue and the query without it. */
export function takeIssue(q: string): { year: number; number: number; rest: string } | undefined {
  const c = /[a-z]/i.test(q) ? toCyrillic(q) : q;
  for (const re of ISSUE) {
    const m = re.exec(c);
    if (m) return { number: Number(m[1]), year: Number(m[2]), rest: `${c.slice(0, m.index)} ${c.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").replace(/^[\s,.]+|[\s,]+$/g, "") };
  }
  return undefined;
}

// --- quotes and operators -----------------------------------------------------------------------

export interface Syntax {
  /** The words to rank on, without operators and without what is excluded. */
  text: string;
  /** Each must be in a provision word for word; of the ways of one, any. Words, folded. */
  phrases: string[][][];
  /** Words from quotes: only themselves, no synonym, completion or spelling. */
  exact: Set<string>;
  /** Words joined by ИЛИ: any of a group will do. */
  either: string[][];
  /** Words an article must not have. */
  not: string[];
}

const wordsOf = (s: string) => fold(s).match(WORD) ?? [];

/**
 * What a query says with quotes and operators: „"неустойка" -аванс“, „наем ИЛИ аренда“,
 * „кражба NOT взлом“, „цесия AND длъжник“. The operators are capitals, so that „или“, „не“ and „и“
 * in a sentence stay words; „-“ counts only before a word and after a space.
 */
export function readSyntax(q: string): Syntax {
  const out: Syntax = { text: q, phrases: [], exact: new Set(), either: [], not: [] };
  // A text all in capitals has no operators in it.
  const shouted = q === q.toUpperCase() && !/(?:^|\s)(?:AND|OR|NOT)(?:\s|$)|["„“«|]/.test(q);
  const tokens = [...q.matchAll(/[„“"”«]([^„“"”«»]+)[“"”»]|[^\s„“"”«»|&]+|\|/gu)].map((m) => ({ raw: m[0], quoted: m[1], at: m.index! }));
  const rows: { words: string[]; quoted: boolean; not: boolean; or: boolean }[] = [];
  let or = false;
  let not = false;
  let and = false;
  for (const t of tokens) {
    if (t.quoted === undefined && !shouted) {
      if (/^(?:ИЛИ|OR|\|)$/u.test(t.raw)) {
        or = rows.length > 0;
        continue;
      }
      if (/^(?:И|AND|\+)$/u.test(t.raw)) {
        and = true;
        continue;
      }
      if (/^(?:НЕ|NOT)$/u.test(t.raw)) {
        not = true;
        continue;
      }
      if (/^[-−–]$/u.test(t.raw) && tokens.some((x) => x.quoted !== undefined && x.at === t.at + 1)) {
        not = t.at > 0;
        continue;
      }
    }
    const minus = t.quoted === undefined && t.at > 0 && /^[-−]\p{L}{2}/u.test(t.raw);
    const words = wordsOf(t.quoted ?? t.raw);
    if (!words.length) continue;
    rows.push({ words, quoted: t.quoted !== undefined, not: (not || minus) && rows.length > 0, or });
    or = not = false;
  }
  if (!and && !rows.some((r) => r.quoted || r.not || r.or)) return out;
  const kept: string[] = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.not) {
      out.not.push(...r.words.filter((w) => w.length > 1));
      continue;
    }
    const group = [r];
    while (rows[i + 1]?.or && !rows[i + 1]!.not) group.push(rows[++i]!);
    for (const g of group) kept.push(...g.words);
    if (group.length > 1) out.either.push([...new Set(group.flatMap((g) => g.words))]);
    if (group.some((g) => g.quoted)) out.phrases.push(group.map((g) => g.words));
    for (const g of group) if (g.quoted) for (const w of g.words) out.exact.add(w);
  }
  out.text = kept.join(" ");
  return out;
}

// --- what is asked for --------------------------------------------------------------------------

const ABOUT = /(?<!\p{L})(?:неработещи(?:те)?\s+препратки(?:те)?|проблеми(?:те)?|грешки(?:те)?|дефекти(?:те)?|счупени(?:те)?\s+препратки)(?!\p{L})(?:\s+(?:в|на|от|със?|по|за))?/iu;

/** „проблеми в ЗДвП“, „неработещи препратки ЗППЦК“: the query without the words that ask for problems. */
export function takeProblems(q: string): string | undefined {
  const m = ABOUT.exec(q);
  if (!m) return undefined;
  const rest = `${q.slice(0, m.index)} ${q.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").trim();
  return rest || undefined;
}

// --- the keyboard on the wrong layout -----------------------------------------------------------

const LATIN_KEYS = "qwertyuiop[]asdfghjkl;'zxcvbnm,./`\\";
/** БДС 5237 („уеишщ“), key by key as in {@link LATIN_KEYS}. */
const BDS_KEYS = ",уеишщксдзц;ьяаожгтнвмчюйъэфхпрлб(\"";
/** Phonetic („явертъ“): the traditional one, and the one of БДС 5237:2006 („чшертъ“). */
const PHONETIC_KEYS = "явертъуиопшщасдфгхйкл;'зьцжбнм,./чю";
const PHONETIC_2006_KEYS = "чшертъуиопящасдфгхйкл;'зжцвбнм,./юь";

const mapOf = (from: string, to: string) => new Map([...from].map((k, i) => [k, [...to][i]!]));
const BDS = mapOf(LATIN_KEYS, BDS_KEYS);
const PHONETIC = mapOf(LATIN_KEYS, PHONETIC_KEYS);
const PHONETIC_2006 = mapOf(LATIN_KEYS, PHONETIC_2006_KEYS);
const BDS_FROM_PHONETIC = new Map([...LATIN_KEYS].map((k) => [PHONETIC.get(k)!, BDS.get(k)!]));
const PHONETIC_FROM_BDS = new Map([...LATIN_KEYS].map((k) => [BDS.get(k)!, PHONETIC.get(k)!]));

const retype = (q: string, m: Map<string, string>) => [...q.toLowerCase()].map((c) => m.get(c) ?? c).join("");

/** The query as if typed with another layout on: only readings that differ from the query. */
export function layoutReadings(q: string): string[] {
  const latin = /[a-z]/i.test(q);
  const cyrillic = /[а-я]/iu.test(q);
  if (latin === cyrillic) return []; // both or neither: not a layout mistake
  const maps = latin ? [BDS, PHONETIC, PHONETIC_2006] : [BDS_FROM_PHONETIC, PHONETIC_FROM_BDS];
  return [...new Set(maps.map((m) => retype(q, m)))].filter((r) => r !== q.toLowerCase());
}
