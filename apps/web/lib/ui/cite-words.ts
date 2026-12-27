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

/** The label without the act at its end: the data writes „чл. 45 от ЗЗД“ as well as „чл. 45“. */
export function bareLabel(label: string, short: string): string {
  return [` от ${short}`, ` ${short}`].reduce((s, end) => (s.endsWith(end) ? s.slice(0, -end.length) : s), label);
}

/** „чл. 45 ЗЗД“ in words, with the act's full title. */
export function fullCitation(label: string, act: { short: string; title: string }): string {
  return `${citeWords(bareLabel(label, act.short))} от ${definiteTitle(act.title)}`;
}
