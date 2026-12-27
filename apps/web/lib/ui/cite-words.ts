// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Citations in words, for „Без съкращения“: „чл. 45, ал. 2 ЗЗД“ → „член 45, алинея 2 от Закона за
 * задълженията и договорите“. The short form stays the one a lawyer copies.
 */
const PARTS: [RegExp, string][] = [
  [/(?<![\p{L}])чл\.\s*/giu, "член "],
  [/(?<![\p{L}])ал\.\s*/giu, "алинея "],
  [/(?<![\p{L}])т\.\s*(?=\d)/giu, "точка "],
  [/(?<![\p{L}])б\.\s*(?=[„"\p{L}])/giu, "буква "],
  [/(?<![\p{L}])изр\.\s*/giu, "изречение "],
  [/(?<![\p{L}])пар\.\s*/giu, "параграф "],
  [/§\s*/gu, "параграф "],
  [/(?<![\p{L}])ПДР(?![\p{L}])/gu, "преходните и допълнителните разпоредби"],
  [/(?<![\p{L}])ДЗР(?![\p{L}])/gu, "допълнителните и заключителните разпоредби"],
  [/(?<![\p{L}])ПЗР(?![\p{L}])/gu, "преходните и заключителните разпоредби"],
  [/(?<![\p{L}])ПР(?![\p{L}])/gu, "преходните разпоредби"],
  [/(?<![\p{L}])ДР(?![\p{L}])/gu, "допълнителните разпоредби"],
  [/(?<![\p{L}])ЗР(?![\p{L}])/gu, "заключителните разпоредби"],
];

/** The parts of a citation in full words. */
export function citeWords(label: string): string {
  let s = label;
  for (const [re, word] of PARTS) s = s.replace(re, word);
  return s.replace(/(параграф [\d\p{L}]+) (?=(?:преходните|допълнителните|заключителните))/gu, "$1 от ");
}

/** The title of an act after „от“: „Закон за …“ → „Закона за …“, „Търговски закон“ → „Търговския закон“. */
export function definiteTitle(title: string): string {
  const [first = "", ...rest] = title.split(" ");
  const tail = rest.length ? ` ${rest.join(" ")}` : "";
  const nouns: Record<string, string> = { закон: "закона", кодекс: "кодекса", правилник: "правилника", конституция: "конституцията" };
  const low = first.toLocaleLowerCase("bg");
  const cased = (w: string) => (first === first.toLocaleUpperCase("bg") && first.length > 1 ? w.toLocaleUpperCase("bg") : first.charAt(0) + w.slice(1));
  if (nouns[low]) return cased(nouns[low]) + tail;
  // an adjective before „закон“ or „кодекс“ takes the article itself
  if (/(?:^|\s)(?:закон|кодекс|правилник)(?:\s|$)/iu.test(tail)) {
    if (low.endsWith("ски")) return cased(`${low}я`) + tail;
    if (low.endsWith("еен")) return cased(`${low.slice(0, -2)}йния`) + tail;
    if (low.endsWith("ен")) return cased(`${low.slice(0, -2)}ния`) + tail;
    if (/(?:ов|ев|ан)$/u.test(low)) return cased(`${low}ия`) + tail;
  }
  // „Наредба № 5 …“ is named by its number and takes no article
  return title;
}

/** The label without the act at its end: the data writes „чл. 45 от ЗЗД“, „§ 1 от ДР на ЗПП“ as well as „чл. 45“. */
export function bareLabel(label: string, short: string): string {
  const end = [` от ${short}`, ` на ${short}`, ` към ${short}`, ` ${short}`].find((e) => label.endsWith(e));
  return end ? label.slice(0, -end.length) : label;
}

/**
 * What stands between a part and its act: „член 45 от Закона…“, „параграф 1 от допълнителните разпоредби на
 * Закона…“ (the part of the act already took „от“), „Приложение № 1 към Закона…“.
 */
export function partOf(bare: string): "от" | "на" | "към" {
  if (/^приложени/iu.test(bare)) return "към";
  return /(?:^|\s)(?:ДР|ПР|ЗР|ПЗР|ПДР|ДЗР|ЗИД)$/u.test(bare) ? "на" : "от";
}

/** „чл. 45 ЗЗД“, „§ 5 ЗЗД“, „§ 1 от ДР на ЗПП“, „Приложение № 1 към ЗОП“, „глава втора от ЗАНН“. */
export function shortCitation(label: string, short: string): string {
  const bare = bareLabel(label, short);
  if (!bare || bare === short) return short;
  const word = partOf(bare);
  return word === "от" && /^(?:чл\.|§)/u.test(bare) ? `${bare} ${short}` : `${bare} ${word} ${short}`;
}

/** The same in words, with the act's full title. */
export function fullCitation(label: string, act: { short: string; title: string }): string {
  const bare = bareLabel(label, act.short);
  if (!bare || bare === act.short) return act.title;
  return `${citeWords(bare)} ${partOf(bare)} ${definiteTitle(act.title)}`;
}

/** What must not be parted at the end of a line: the kind of a part and its number, „бр.“ and „№“ and theirs. */
const KIND = /(?<![\p{L}])(чл\.|ал\.|т\.|б\.|изр\.|бр\.|§|№|член|алинея|точка|буква|изречение|параграф) (?=[\d„])/giu;

/** „чл. 5, ал. 2“ with fixed spaces inside „чл. 5“, „ал. 2“ and „2001 г.“: a long name wraps between them, never within. */
export const joined = (s: string): string => s.replace(KIND, "$1\u00a0").replace(/(\d{4}) г\./g, "$1\u00a0г.");
