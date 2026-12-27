// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Citations as people type them into a search box, not as a court writes them: „чл. 189з ЗДвП“,
 * „189з здвп“, „ЗДвП 189з ал. 2“, „здвп чл 189з, ал 2, т 1“, „§ 5 ПЗР ЗППЦК“, „chl 45 zzd“,
 * „чл. 45 от Закона за задълженията“. Each is rewritten into the form lib/legal/citation.ts reads
 * („чл. 189з, ал. 2 от ЗДвП“) and parsed with it; the act words go through the act matcher
 * (lib/search-acts.ts), so nicknames and typos in the abbreviation work too. Pure.
 */

import { parsePathPrefix, parseZone } from "./legal/citation";
import type { Seg } from "./legal/path";
import { resolveAct, type ActEntry } from "./search-acts";
import { toCyrillic } from "./search-text";

export interface LooseCitation {
  act: ActEntry;
  path: Seg[];
}

const ZONE_WORD = /^(пзр|дзр|пдр|др|пр|зр)(?![а-я])/iu;

const ORDINALS = ["първ", "втор", "трет", "четвърт", "пет", "шест", "седм", "осм", "девет", "десет"];

/**
 * Spelling a search box gets that the strict parser does not read: „чл189з“, „ал2“, „пар. 5“,
 * „чл.45ззд“, „чл. 45 (1)“, „алинея първа“, „343 „б““, „З.А.Н.Н.“, „ал. 1 на чл. 45“,
 * „чл. 110-112“, „чл. 49 във вр. с чл. 45“, „чл. 45 и сл.“, „т. 1 и 3“, „78/3 ГПК“, „пр. 1“.
 */
function tidy(q: string): string {
  return ` ${q} `
    // „280/1/3 ГПК“, „чл. 78/3“: article, paragraph, point. Not an issue or a year („55/2026“).
    .replace(/(?<=\s)((?:чл\.?|член)?\s*\d{1,3}[а-я]?)\/(\d{1,2})(?:\/(\d{1,2}))?(?=[\s,])/iu, (_, a: string, p: string, i?: string) => `${a}, ал. ${p}${i ? `, т. ${i}` : ""}`)
    .replace(/\s+и\s+сл(?:\.|ед(?:в\.|ващ[а-я]*))?(?=[\s,])/giu, " ")
    .replace(/[“”"„«»]/g, (c) => (c === "„" ? "„" : "“"))
    // „З.А.Н.Н.“
    .replace(/(?<=\s)(?:[а-я]\.){2,}(?:[а-я](?![а-я]))?/giu, (m) => m.replace(/\./g, ""))
    .replace(/[()[\]]\s*(\d+[а-я]?)\s*[)\]]/giu, (_, n: string) => ` ал. ${n} `)
    .replace(/[()[\]]/g, " ")
    .replace(/(?<=[^\d\s])\s*[-–—]+\s+(?=(?:чл|§|ал|\d))/giu, " ")
    // „зздчл45“, „чл.45ззд“, „ал.1ззд“
    .replace(/([а-я]{2})(чл)\.?\s*(?=\d)/giu, "$1 $2. ")
    .replace(/(\d)(?=(?:чл|ал)\.?\s*\d)/giu, "$1 ")
    .replace(/(\d)([а-я]{2,})(?!\d)/giu, "$1 $2")
    .replace(/([\s,])(?:параграф|парагр\.?|пар\.?)\s*(?=\d)/giu, "$1§ ")
    .replace(/([\s,])(чл|ал|т|б)\.?\s*(?=\d|[„“][а-я])/giu, (_, sp: string, w: string) => `${sp}${w.toLowerCase()}. `)
    .replace(/([\s,])(член|алинея|точка|буква)\s+/giu, (_, sp: string, w: string) => `${sp}${w.toLowerCase()} `)
    .replace(/(алинея|ал\.|точка|т\.)\s+([а-я]+?)(?:а|я|и|о)(?=[\s,])/giu, (m, w: string, o: string) => {
      const n = ORDINALS.indexOf(o.toLowerCase()) + 1;
      return n ? `${w} ${n}` : m;
    })
    // „чл. 343 „б““, „чл. 343 б НК“; a lone „в“, „и“, „с“, „о“, „у“ is a word of its own
    .replace(/((?:чл\.|член|§|\s)\s*\d+)\s*[„“]([а-я])[“”]/giu, "$1$2")
    .replace(/((?:чл\.|член|§)\s*\d+)\s+([абгдежзйклмнпрт])(?=[\s,])/giu, "$1$2")
    .replace(/,?\s*(?:изречение|изр\.?|предложение|предл\.?|пр\.(?=\s*(?:\d|първ|втор|трет|четв|посл)))\s*(?:\d+|(?:първ|втор|трет|четвърт|пет|шест|послед)[а-я]*)(?=[\s,])/giu, " ")
    // the first of „т. 1 и 3“, „т. 1, 2 и т. 3“, „ал. 1 – 3“
    .replace(/((ал|т)\.\s*\d+[а-я]?)(?:\s*(?:,|и|или|до|[-–—])\s*(?:\2\.\s*)?\d+[а-я]?(?![\dа-я.]))+/giu, "$1")
    // only the first of „чл. 49 във вр. с чл. 45“, „чл. 110-112“, „чл. 110 и 111“
    .replace(/\s*,?\s*(?:във\s+)?(?:вр(?:ъзка)?\.?)\s*(?:с|със)?\s+(?:чл\.|член|§|ал\.)\s*\d+[а-я]?(?:\s*,?\s*(?:ал|т)\.\s*\d+)*/giu, " ")
    .replace(/((?:чл\.|член|§)\s*\d+[а-я]?)\s*(?:[-–—]|и|до)\s*(?:чл\.|член|§)?\s*\d+[а-я]?(?![\d.])/giu, "$1")
    // „ал. 1 на чл. 45“
    .replace(/((?:ал|т|б)\.\s*[„“]?[\dа-я]+[“”]?)\s+(?:на|от|в)\s+(?=(?:чл|ал|т)\.)/giu, "$1, ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s.,;:!?]+$/, "");
}

const DEPTH: Partial<Record<Seg["t"], number>> = { annex: 0, art: 1, sec: 1, para: 2, item: 3, letter: 4 };
/** „т. 1, ал. 2, чл. 5“ → „чл. 5, ал. 2, т. 1“, when each level is named once. */
function inOrder(path: Seg[]): Seg[] {
  const kinds = path.map((s) => DEPTH[s.t] ?? 9);
  if (kinds.every((k, i) => !i || k > kinds[i - 1]!) || new Set(kinds).size !== kinds.length) return path;
  return [...path].sort((a, b) => (DEPTH[a.t] ?? 9) - (DEPTH[b.t] ?? 9));
}

/** What a Latin keyboard gives for „чл.“: „chl“, „cl“, „4l“, „4len“. */
const latinArticle = (q: string) => q.replace(/(?<![a-zа-я\d])(?:chl|cl|4l)(?=[\s.\d]|$)/giu, "чл").replace(/(?<![a-zа-я\d])(?:chlen|4len|clen)(?=[\s.])/giu, "член");

/** The act whose abbreviation the text starts with („ЗДвП глоба“), or whose name it starts with. */
function leadingAct(text: string, acts: readonly ActEntry[]): ActEntry | undefined {
  const words = text.replace(/^[\s,]*(?:(?:от|на|в|по)\s+)?/iu, "").split(/[\s,]+/).filter(Boolean);
  for (let k = Math.min(words.length - 1, 14); k >= 1; k--) {
    const a = resolveAct(acts, words.slice(0, k).join(" "));
    if (a) return a;
  }
  return undefined;
}

/** Parse `rest` (after the path) as „[от] [ДР|ПЗР …] [на|от] act“: the zone and the act. */
function actPart(rest: string, acts: readonly ActEntry[]): { zone?: Seg["zone"]; act?: ActEntry } {
  let r = rest.replace(/^[\s,]+/, "");
  let zone: Seg["zone"] | undefined;
  const lead = /^(?:от|на)\s+/iu.test(r) ? r : `от ${r}`;
  const z = parseZone(lead);
  if (z) {
    zone = z.zone;
    r = z.rest;
  } else {
    const bare = ZONE_WORD.exec(r);
    if (bare) {
      zone = bare[1]!.toLowerCase() as Seg["zone"];
      r = r.slice(bare[0].length);
    }
  }
  const act = resolveAct(acts, r) ?? leadingAct(r, acts);
  return { ...(zone ? { zone } : {}), ...(act ? { act } : {}) };
}

/** The structural path at the start of `s`, a bare number read as an article („189з“ → чл. 189з). */
function pathAt(s: string): { path: Seg[]; rest: string } | null {
  // An amount, not an article: „1,2 на хиляда“, „20 на сто“, „14 дни“.
  if (/^\d[\d\s,.]*(?:на\s+(?:сто|хиляда)|лв|лев|евро|дни|дневен|дневна|месец|годин|час|км)(?![\d])/iu.test(s)) return null;
  // „78 3 ГПК“: the paragraph and the point without their words.
  const plain = /^((?:чл\.\s*)?\d{1,3}[а-я]?)\s+(\d{1,2})(?:\s+(\d{1,2}))?(?=\s|$)/iu.exec(s);
  if (plain) s = `${plain[1]}, ал. ${plain[2]}${plain[3] ? `, т. ${plain[3]}` : ""}${s.slice(plain[0].length)}`;
  const strict = parsePathPrefix(s);
  if (strict) return { ...strict, path: inOrder(strict.path) };
  const bare = /^(\d+[а-я]?(?:\d+)?)(?![\d])(?=[\s,]|$)/iu.exec(s);
  if (!bare) return null;
  return parsePathPrefix(`чл. ${s}`);
}

function withZone(path: Seg[], zone: Seg["zone"] | undefined): Seg[] {
  if (zone) for (const seg of path) if (seg.t === "sec") seg.zone = zone;
  return path;
}

/** The „чл.“ or „§“ a text has further on: „какво пише в чл. 45 от ЗЗД“ from „чл.“ on. */
function fromArticle(q: string): string | undefined {
  const at = /(?<=[\s,])(?:(?:т|ал|б)\.\s*[„“]?[\dа-я]+[“”]?[\s,]+)*(?:чл\.|член|§)\s*\d/iu.exec(q);
  return at ? q.slice(at.index) : undefined;
}

/** An amending act („ЗИД на ЗДДС“) is not an act of this site: its §§ are not the act's own. */
export const AMENDING = /(?<![а-я])(?:зид|зи|зд)(?![а-я])|закон(?:а|ът)?\s+за\s+изменение/iu;

/**
 * The citation a query reads as, if any: an act this site has and a path in it. The path may not
 * exist in the act (the caller checks the act's units).
 */
export function parseLooseCitation(query: string, acts: readonly ActEntry[]): LooseCitation | null {
  const q = tidy(toCyrillic(latinArticle(query.trim())));
  if (!q || !/\d/.test(q) || AMENDING.test(q)) return null;
  return cited(q, acts) ?? later(q, acts);
}

function later(q: string, acts: readonly ActEntry[]): LooseCitation | null {
  const at = fromArticle(q);
  return at ? cited(at, acts) : null;
}

/** The path of a citation that names no act: „чл. 189з“, „189з“ (a letter is needed without „чл.“). */
export function parseBarePath(query: string): Seg[] | null {
  const q = tidy(toCyrillic(latinArticle(query.trim())));
  if (!/^(?:чл\.|член|§|\d+[а-я]$)/iu.test(q)) return null;
  const at = pathAt(q);
  return at && !at.rest.replace(/[\s,.]+/g, "") ? at.path : null;
}

function cited(q: string, acts: readonly ActEntry[]): LooseCitation | null {
  // Path first: „чл. 189з ЗДвП“, „189з здвп“, „§ 5 ПЗР ЗППЦК“.
  const first = pathAt(q);
  if (first) {
    // „чл. 417 ГПК т. 3“: the rest of the path after the act.
    const more = /[\s,]+((?:ал|т|б)\.\s*[„“]?[\dа-я]+.*)$/iu.exec(first.rest);
    const tail = more && more.index > 0 ? parsePathPrefix(`чл. 1, ${more[1]!}`) : null;
    const { zone, act } = actPart(tail ? first.rest.slice(0, more!.index) : first.rest, acts);
    if (act) return { act, path: withZone(tail ? [...first.path, ...tail.path.slice(1)] : first.path, zone) };
  }

  // Act first: „ЗДвП 189з ал. 2“, „здвп чл 189з“, „ЗППЦК § 5 ПЗР“, „Закон за … чл. 5“.
  const tokens = q.split(" ");
  for (let k = Math.min(tokens.length - 1, 12); k >= 1; k--) {
    // „ЗППЦК § 5“ is not the act „ЗППЦК §“ and article 5.
    if (/^(?:§|чл\.?|член|ал\.?|алинея|т\.?|точка|пар\.?|от|на)$/iu.test(tokens[k - 1]!)) continue;
    const head = tokens.slice(0, k).join(" ").replace(/,$/, "");
    const tail = tokens.slice(k).join(" ");
    const after = pathAt(tail);
    if (!after) continue;
    const act = resolveAct(acts, head);
    if (!act) continue;
    const z = actPart(after.rest, acts);
    return { act, path: withZone(after.path, z.zone) };
  }
  return null;
}
