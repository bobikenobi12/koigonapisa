// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The letters of codes a person types: 32, none that looks like another (no I, O, 0, 1). */
export const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Typed on a Bulgarian keyboard, these look the same. */
const CYRILLIC: Record<string, string> = { А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", Р: "P", С: "C", Т: "T", У: "Y", Х: "X" };

/** The code as it is compared: capitals, no dashes or spaces; undefined when it cannot be one of ours. */
export function plainCode(typed: string, length: number): string | undefined {
  if (typed.length > 60) return undefined;
  const s = [...typed.toUpperCase()].map((c) => CYRILLIC[c] ?? c).filter((c) => !/[\s\-–—]/.test(c));
  return s.length === length && s.every((c) => ALPHABET.includes(c)) ? s.join("") : undefined;
}

/** The code an application shows is half as long as an invite code (lib/invites.ts). */
export const APP_CODE_LENGTH = 8;
/** What was typed has the shape of the code an application shows: then it, in fours. */
export function appCode(typed: string): string | undefined {
  const code = plainCode(typed, APP_CODE_LENGTH);
  return code && inFours(code);
}

/** In fours: `ABCD-EFGH`. */
export const inFours = (code: string) => code.match(/.{1,4}/g)!.join("-");
