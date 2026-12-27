// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Text helpers of the search engine (docs/SEARCH.md): case and diacritic folding, Latin →
 * Cyrillic transliteration of what people type on a Latin keyboard („zdvp“, „zakon za
 * dvizhenieto“, „chl 45 zzd“), and a bounded edit distance for typo tolerance. Pure.
 */

/** Lower case, „ѝ“ → „и“, „ѐ“/„ё“ → „е“, accents off Latin letters; „й“ stays itself. */
export function fold(s: string): string {
  return s
    .toLocaleLowerCase("bg")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, (m, at: number, all: string) => (m === "̆" && (all[at - 1] === "и" || all[at - 1] === "у") ? m : ""))
    .normalize("NFC");
}

const CYR = /[а-яѐѝё]/iu;
const LAT = /[a-z]/i;

// Longest first: the Bulgarian streamlined system (2009) read backwards, plus the usual informal
// spellings („dvijenie“, „4“ for ч, „6“ for ш, „w“ for в, „q“ for я).
const DIGRAPHS: [string, string][] = [
  ["sht", "щ"], ["6t", "щ"], ["sh", "ш"], ["ch", "ч"], ["zh", "ж"], ["ts", "ц"], ["tz", "ц"], ["yu", "ю"], ["ju", "ю"], ["iu", "ю"],
  ["ya", "я"], ["ja", "я"], ["ia", "я"], ["yo", "йо"], ["kh", "х"],
];
const SINGLE: Record<string, string> = {
  a: "а", b: "б", c: "ц", d: "д", e: "е", f: "ф", g: "г", h: "х", i: "и", j: "ж", k: "к", l: "л", m: "м", n: "н", o: "о",
  p: "п", q: "я", r: "р", s: "с", t: "т", u: "у", v: "в", w: "в", x: "х", y: "ъ", z: "з",
};

/** A Latin word in Cyrillic, by the streamlined system read backwards. Digits inside stay. */
function translitWord(w: string): string {
  let out = "";
  for (let i = 0; i < w.length; ) {
    const d = DIGRAPHS.find(([l]) => w.startsWith(l, i));
    if (d) {
      out += d[1];
      i += d[0].length;
      continue;
    }
    const c = w[i]!;
    // „y“ before a vowel or at the start is й („yordan“), otherwise ъ („pytya“).
    if (c === "y") out += i === 0 || /[aeiou]/.test(w[i + 1] ?? "") || /[aeou]/.test(w[i - 1] ?? "") ? "й" : "ъ";
    // „4“ and „6“ inside a word are ч and ш („samora4no zave6tanie“).
    else if (c === "4") out += "ч";
    else if (c === "6") out += "ш";
    else out += SINGLE[c] ?? c;
    i++;
  }
  return out;
}

/**
 * The query as Cyrillic: every word written only in Latin letters is transliterated. Words in
 * Cyrillic, digits and punctuation stay. A word that is a number with a Latin letter suffix
 * („189z“, „45a“) gets the Cyrillic letter, as citations write it. Returns the input unchanged
 * when it has no Latin word.
 */
export function toCyrillic(q: string): string {
  return q.replace(/[a-z0-9]+/giu, (w) => {
    const lower = w.toLowerCase();
    if (!LAT.test(lower)) return w;
    const num = /^(\d+)([a-z]{1,3})(\d*)$/.exec(lower);
    if (num) return num[1] + translitWord(num[2]!) + num[3];
    if (/\d/.test(lower) && !/^[a-z46]*(?:[a-z][46]|[46][a-z])[a-z46]*[a-z]$/.test(lower)) return w;
    return translitWord(lower);
  });
}

/** Whether the text has a word in Latin letters (and so a transliterated reading). */
export const hasLatin = (q: string) => /(^|[^a-z])[a-z]{2,}/i.test(q) || /\d[a-z](?![a-z])/i.test(q);
export const hasCyrillic = (q: string) => CYR.test(q);

/** Letter pairs a transliterated word may confuse at no cost: „a“ is а or ъ, „u“ у or ъ, „j“ ж or й. */
const CHEAP = new Set(["аъ", "ъа", "уъ", "ъу", "жй", "йж", "ий", "йи", "ъй", "йъ", "цс", "сц", "юу", "ую"]);

/**
 * Damerau-Levenshtein distance (adjacent transposition counts one), or `max + 1` as soon as it
 * must exceed `max`. With `cheap`, the transliteration pairs above cost nothing.
 */
export function editDistance(a: string, b: string, max: number, cheap = false): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2 = new Array<number>(lb + 1).fill(0);
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  let cur = new Array<number>(lb + 1).fill(0);
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = i;
    const ca = a[i - 1]!;
    for (let j = 1; j <= lb; j++) {
      const cb = b[j - 1]!;
      const sub = ca === cb || (cheap && CHEAP.has(ca + cb)) ? 0 : 1;
      let v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + sub);
      if (i > 1 && j > 1 && ca === b[j - 2] && a[i - 2] === cb) v = Math.min(v, prev2[j - 2]! + 1);
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    [prev2, prev, cur] = [prev, cur, prev2];
  }
  return prev[lb]!;
}

/** How many typos a word of this length may carry: none up to 3 letters, one up to 7, then two. */
export const typoBudget = (len: number) => (len <= 3 ? 0 : len <= 7 ? 1 : 2);

/** Forms no suffix rule reaches, by the stem of the word they belong to. */
const IRREGULAR: Record<string, string> = { деца: "дет", децата: "дет", дете: "дет", детето: "дет", месец: "месец", месеца: "месец", месецът: "месец", месеци: "месец", месеците: "месец" };
/** The short article of an adjective („трудовия договор“, „съдебния изпълнител“), not a noun („комисия“, „условия“). */
const SHORT_ARTICLE = /(?:[бвгджзйклмнпрстфхцчшщ]ния|ския|[аеуя]щия|(?<!усл|съсл|посл)овия)$/u;

/** Light Bulgarian stemmer: strips the definite article, plural endings and a final vowel. */
export function stem(word: string): string {
  let w = word.toLowerCase().replace(/ѝ/g, "и");
  if (w.length < 4 || !/^[а-я]+$/u.test(w)) return w;
  if (Object.hasOwn(IRREGULAR, w)) return IRREGULAR[w]!;
  const ends = (s: string) => w.endsWith(s);
  const cut = (n: number) => (w = w.slice(0, -n));
  // Definite article.
  if (w.length > 6 && ends("ият")) cut(3);
  else if (w.length > 6 && SHORT_ARTICLE.test(w)) cut(2);
  else if (w.length > 5 && (ends("то") || ends("те") || ends("та"))) cut(2);
  else if (w.length > 4 && (ends("ът") || ends("ят"))) cut(2);
  // Plural. „търговци“ and „търговец“ meet in „търговк“.
  if (w.length > 6 && (ends("ове") || ends("еве"))) cut(3);
  else if (w.length > 5 && ends("ища")) cut(3);
  else if (w.length > 4 && (ends("ци") || ends("зи"))) w = w.slice(0, -2) + (ends("ци") ? "к" : "г");
  else if (w.length > 4 && ends("и")) cut(1);
  else if (w.length > 3 && ends("е")) cut(1);
  // Final vowel and the mobile ъ / е („договор“ ~ „договорът“ handled above).
  if (w.length > 3 && /[аяо]$/u.test(w)) cut(1);
  if (w.length > 5 && ends("ец")) w = w.slice(0, -2) + "к";
  if (w.length > 4 && ends("ен")) w = w.slice(0, -2) + "н";
  if (w.length > 5 && w[w.length - 2] === "ъ") w = w.slice(0, -2) + w[w.length - 1];
  return w;
}

const FAMILY = /(?:аван|яван|ават|яват|ван|ват|ени|ани|яни|ав|яв|ат|ят|ан|ян|ал|ял|ил|ащ|ящ|ещ|ам|ям|им|ем|и|н|в)$/u;

/**
 * What a verb, its participles and its nouns share, from their stems: „превиши“, „превишава“,
 * „превишена“, „превишаване“ → „превиш“. Coarser than {@link stem}: used at a lower weight.
 */
export function family(stemmed: string): string {
  const m = FAMILY.exec(stemmed);
  if (!m) return stemmed;
  const left = stemmed.length - m[0].length;
  return left >= 5 || (left === 4 && m[0].length >= 2) ? stemmed.slice(0, left) : stemmed;
}

/** Suffixes that make a noun or an adjective of another word: „клеветник“, „наемател“, „съдружничество“. */
const DERIVED = ["ничеств", "телств", "ителн", "телн", "ителк", "телк", "ничк", "ическ", "ност", "ств", "ник", "ниц", "тел", "чик", "аджи", "ск", "ар", "ач", "ист", "к", "н"];

/** The stems a word absent from the texts may be made of, the longest first; at least five letters. */
export function derivedFrom(stemmed: string): string[] {
  const out = new Set<string>();
  for (const x of DERIVED)
    if (stemmed.endsWith(x) && stemmed.length - x.length >= 5) {
      const root = stemmed.slice(0, -x.length);
      out.add(root);
      out.add(stem(root));
      const she = stem(`${root}а`); // „клевет(ник)“ is of „клевета“
      if (she.length >= 4 && root.length > 5) out.add(she);
      if (/[аеия]$/u.test(root) && root.length > 5) out.add(root.slice(0, -1));
    }
  return [...out].sort((a, b) => b.length - a.length);
}

export const WORD = /[\p{L}\d]+/gu;

/** The terms of a text: its words, folded and stemmed (single letters dropped). */
export function terms(text: string): string[] {
  return (fold(text).match(WORD) ?? []).filter((t) => t.length > 1 || /\d/.test(t)).map(stem);
}
