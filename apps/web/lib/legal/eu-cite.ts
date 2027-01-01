// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * EU acts as Bulgarian texts cite them: „Регламент (ЕС) 2016/679“, „Директива 95/46/ЕО“,
 * „Регламент (ЕО) № 1/2003“, „Регламент (ЕИО) № 2137/85“, „Решение № 1673/2006/ЕО“, and lists
 * under one noun („директиви 97/7/ЕО, 98/27/ЕО и 2002/65/ЕО“). Each gives the act's kind, year
 * and number, and the CELEX number they make (docs/EU.md).
 *
 * Which of the two numbers is the year is a rule of the EU's own numbering:
 *   - a directive, and a decision written „2005/909/ЕО“, is year/number;
 *   - a regulation up to 2014 is „№ number/year“; from 2015 every act is „(ЕС) year/number“;
 *   - years before 1999 are written with two digits.
 * When only one of the numbers can be a year, it is the year, whatever the order. When both
 * can, the reading that fits the numbering of its time wins; when both fit („Решение № 87/95/ЕИО“
 * is Decision 87/95/EEC), the form decides and the other reading is kept in `alt`: the table of
 * acts settles it.
 *
 * Pure, and it runs where the document is read: nothing is looked up here. The cases are
 * data/citation-cases/eu.json, shared with the Python reader (pipeline, legal/eucite.py), which
 * is a separate reader and stays one.
 */

/** CELEX type: regulation, directive, decision, framework decision. */
export type EuKind = "R" | "L" | "D" | "F";

export interface EuCitation {
  kind: EuKind;
  year: number;
  number: number;
  /** Sector 3, year, type, number in four digits: „32016R0679“. */
  celex: string;
  /** The other reading, when both numbers could be the year. */
  alt?: string;
  /** The act as written, under its own noun: „Директива 98/27/ЕО“ for an item of a list. */
  label: string;
  /** Where the item is in the text. */
  start: number;
  end: number;
}

// Е, О, С are often typed in Latin: „(EC)“, „95/12/EО“.
const E = "[ЕE]";
const DOMAIN = `(?:${E}ИО|${E}[СC]|${E}[ОO]|${E}вратом|${E}ВРАТОМ|${E}ОВС|ПВР|ОВППС)`;
const DOMAINS = `\\(\\s*${DOMAIN}(?:\\s*,\\s*${DOMAIN})*\\s*\\)`;
const NOUNS: { kind: EuKind; one: string; re: string }[] = [
  { kind: "F", one: "Рамково решение", re: "рамков(?:о(?:то)?|и(?:те)?)\\s+решени(?:е(?:то)?|я(?:та)?)" },
  { kind: "R", one: "Регламент", re: "регламент(?:а|ът|и(?:те)?)?" },
  { kind: "L", one: "Директива", re: "директив(?:а(?:та)?|и(?:те)?)" },
  { kind: "D", one: "Решение", re: "решени(?:е(?:то)?|я(?:та)?)" },
];
// „Регламент за изпълнение (ЕС) …“, „Делегиран регламент на Комисията (EC) …“
const AFTER_NOUN = "(?:\\s+за\\s+изпълнение|\\s+делегиран[аои]?)?(?:\\s+на\\s+(?:Комисията|Съвета|Европейския\\s+парламент\\s+и\\s+на\\s+Съвета))?";
const HEAD = new RegExp(`(?<![\\p{L}\\d])(?:${NOUNS.map((n) => `(${n.re})`).join("|")})(?![\\p{L}])${AFTER_NOUN}\\s+(?=[(№\\d])`, "giu");
// One act of a list: „(ЕО) № 999/2001“, „2013/36/ЕС“, „(ЕС) 2019/1937“, „№ 1896/2006“.
const ITEM = new RegExp(`(${DOMAINS}\\s*)?(№\\s*)?(\\d{1,4})/(\\d{1,4})(?:/(${DOMAIN}))?(?![\\p{L}\\d]|/\\d)`, "uy");
const NEXT = /\s*,\s*(?:и\s+)?|\s+и(?:ли)?\s+/uy;

const fourDigitYear = (n: number, digits: number): number | undefined => {
  if (digits === 4) return n >= 1952 && n <= 2099 ? n : undefined;
  // two digits: 1958–1998 only; from 1999 the year is written in full
  if (digits === 2) return n >= 58 && n <= 99 ? 1900 + n : undefined;
  return undefined;
};

export const celexOf = (kind: EuKind, year: number, number: number): string => `3${year}${kind}${String(number).padStart(4, "0")}`;

function readItem(kind: EuKind, m: RegExpExecArray): Pick<EuCitation, "year" | "number" | "celex" | "alt"> | null {
  const prefix = m[1];
  const sign = m[2];
  const a = m[3]!;
  const b = m[4]!;
  const suffix = m[5];
  const first = { n: Number(a), year: fourDigitYear(Number(a), a.length) };
  const second = { n: Number(b), year: fourDigitYear(Number(b), b.length) };
  // „Решение № 5/2010“ is a Bulgarian decision unless it says whose it is
  if ((kind === "D" || kind === "F") && !prefix && !suffix) return null;
  // a bare „Регламент 1/2003“ needs its „№“; a bare „Директива 2006/112“ needs a full year
  if (!prefix && !suffix && !(kind === "R" ? sign : a.length === 4)) return null;
  type Reading = { year: number; number: number; ofItsTime: boolean };
  // year/number: always for directives and decisions; for regulations from 2015
  const yearFirst: Reading | null = first.year && second.n > 0 ? { year: first.year, number: second.n, ofItsTime: kind !== "R" || first.year >= 2015 } : null;
  // number/year: until 2014
  const numberFirst: Reading | null = kind !== "L" && second.year && first.n > 0 ? { year: second.year, number: first.n, ofItsTime: second.year <= 2014 } : null;
  // the form says which: „№“ goes with number/year
  const byForm = (kind === "L" || !sign ? [yearFirst, numberFirst] : [numberFirst, yearFirst]).filter((r): r is Reading => r !== null);
  const main = byForm.find((r) => r.ofItsTime) ?? byForm[0];
  if (!main) return null;
  const other = byForm.find((r) => r !== main && r.ofItsTime && main.ofItsTime);
  const celex = celexOf(kind, main.year, main.number);
  const alt = other ? celexOf(kind, other.year, other.number) : undefined;
  return { year: main.year, number: main.number, celex, ...(alt && alt !== celex ? { alt } : {}) };
}

const tidy = (s: string): string => s.replace(/\s+/g, " ").replace(/\(\s+/g, "(").replace(/\s+\)/g, ")").replace(/№\s*/g, "№ ").trim();

/** Every EU act cited in `text`, in order. A list under one noun gives one citation per act. */
export function findEuCitations(text: string): EuCitation[] {
  const out: EuCitation[] = [];
  HEAD.lastIndex = 0;
  for (let head = HEAD.exec(text); head; head = HEAD.exec(text)) {
    const noun = NOUNS[head.slice(1).findIndex((g) => g !== undefined)]!;
    let at = head.index + head[0].length;
    let done = at;
    for (let first = true; ; first = false) {
      ITEM.lastIndex = at;
      const m = ITEM.exec(text);
      if (!m) break;
      // after the first, an item must say whose act it is: „… и 5/2010“ is not one
      if (!first && !m[1] && !m[5]) break;
      const read = readItem(noun.kind, m);
      if (read) out.push({ kind: noun.kind, ...read, label: `${noun.one} ${tidy(m[0])}`, start: m.index, end: m.index + m[0].length });
      else if (first) break;
      at = done = m.index + m[0].length;
      NEXT.lastIndex = at;
      const sep = NEXT.exec(text);
      if (!sep) break;
      at += sep[0].length;
    }
    HEAD.lastIndex = Math.max(HEAD.lastIndex, done);
  }
  return out;
}

/** The EU act `text` starts with, or null: for a citation's act part („… от Регламент (ЕС) 2016/679“). */
export function parseEuAct(text: string): EuCitation | null {
  const lead = /^[\s„"“«]*/u.exec(text)![0].length;
  const found = findEuCitations(text.slice(lead))[0];
  if (!found) return null;
  const head = new RegExp(HEAD.source, "iu").exec(text.slice(lead));
  return head?.index === 0 ? { ...found, start: found.start + lead, end: found.end + lead } : null;
}
