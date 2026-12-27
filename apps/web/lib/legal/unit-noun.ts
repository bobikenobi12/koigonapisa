// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Segment } from "@murtvi/schema";
import type { z } from "zod";

/**
 * The Bulgarian noun of a unit of an act and what agrees with it: „този член е отменен“, „тази
 * алинея е отменена“, „това приложение е отменено“. A sentence about a provision takes its words
 * from here, never one gender for all.
 */
export type SegmentType = z.infer<typeof Segment>["t"];
type Gender = "m" | "f" | "n";

const NOUN: Record<SegmentType, { one: string; two: string; gender: Gender }> = {
  part: { one: "част", two: "две различни части", gender: "f" },
  division: { one: "дял", two: "два различни дяла", gender: "m" },
  chapter: { one: "глава", two: "две различни глави", gender: "f" },
  section: { one: "раздел", two: "два различни раздела", gender: "m" },
  art: { one: "член", two: "два различни члена", gender: "m" },
  para: { one: "алинея", two: "две различни алинеи", gender: "f" },
  item: { one: "точка", two: "две различни точки", gender: "f" },
  letter: { one: "буква", two: "две различни букви", gender: "f" },
  sec: { one: "параграф", two: "два различни параграфа", gender: "m" },
  annex: { one: "приложение", two: "две различни приложения", gender: "n" },
  row: { one: "ред", two: "два различни реда", gender: "m" },
  col: { one: "колона", two: "две различни колони", gender: "f" },
};

/** Without a path (a whole act, or data from before paths) the sentence speaks of „разпоредба“. */
const ANY = { one: "разпоредба", two: "две различни разпоредби", gender: "f" } as const;

export interface UnitNoun {
  /** „алинея“ */
  one: string;
  /** „тази алинея“ */
  this: string;
  /** „такава алинея“ */
  such: string;
  /** „две различни алинеи“ */
  two: string;
  gender: Gender;
  /** The ending of a participle: отменен + „“, „а“, „о“. */
  end: "" | "а" | "о";
}

const THIS = { m: "този", f: "тази", n: "това" } as const;
const SUCH = { m: "такъв", f: "такава", n: "такова" } as const;
const END = { m: "", f: "а", n: "о" } as const;

/** The noun of the unit a path ends in: „чл. 5, ал. 2“ is an алинея. */
export function unitNoun(path: readonly { t: SegmentType }[]): UnitNoun {
  const last = path[path.length - 1];
  const w = last ? NOUN[last.t] : ANY;
  return { one: w.one, two: w.two, gender: w.gender, this: `${THIS[w.gender]} ${w.one}`, such: `${SUCH[w.gender]} ${w.one}`, end: END[w.gender] };
}

/** „чл. 5 …“ at the start of a sentence: „Чл. 5 …“. */
export const sentenceStart = (s: string): string => s.charAt(0).toLocaleUpperCase("bg") + s.slice(1);

/** „чл. 5“, „ал. 2“, „§ 3“, „т. 4“ never break between the word and its number. */
export const unbroken = (s: string): string => s.replace(/(?<![\p{L}])(чл\.|ал\.|т\.|б\.|бр\.|§|№) (?=\S)/giu, "$1\u00a0");
