// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Amounts in leva in a text that applies after the euro came. чл. 11, ал. 2 ЗВЕРБ: „стойностите, посочени в
 * левове в съществуващите правни инструменти, се считат за стойности в евро при прилагане на официалния
 * валутен курс“. So only texts from before that day, and the sentence is shown only where we have that law.
 *
 * Pure. Tested in tests/leva.test.ts.
 */

import type { Unit, Version } from "@murtvi/schema";
import { versionAt } from "./timeline";

export const EURO_DAY = "2026-01-01";
export const EURO_RULE = { act: "zverb", label: "чл. 11, ал. 2 от ЗВЕРБ", href: "/akt/zverb/chl-11/al-2" } as const;

const NUMBER = String.raw`\d|хил(?:\.|яди|яда)|мил(?:иона?|иони|иарда?)|млн\.?|млрд\.?|един|два|три|четири|пет|шест|седем|осем|девет|десет|сет|ста|сто|стотин|двеста|триста`;
const AMOUNT = new RegExp(String.raw`(?:${NUMBER})\)?[\s\u00a0]*(?:лв|лева)(?![а-я])`, "iu");
/** The rate itself is not an amount to convert. */
const RATE = /1,95583[\s\u00a0]*(?:лв\.|лева)/gu;

export const hasLeva = (text: string | undefined): boolean => Boolean(text && AMOUNT.test(text.replace(RATE, "")));

const written = (v: Version) => v.cause.dv?.date ?? v.published ?? v.span.from;

/** Whether the text in force on `day`, of a provision and its parts, has an amount in leva that is read in euro. */
export function readInEuro(units: readonly Unit[], day: string): boolean {
  if (day < EURO_DAY) return false;
  return units.some((u) => {
    const now = versionAt(u, day);
    if (now?.status !== "live" || !hasLeva(now.text)) return false;
    return u.versions.some((v) => written(v) < EURO_DAY && v.span.from <= now.span.from && hasLeva(v.text));
  });
}
