// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The two checks promise different things: a citation goes to the server and into the address, a
 * decree never leaves the browser. A field that sends what is typed into it asks here first, before
 * any request, whether somebody has pasted a document into it: a decree names a person, an ЕГН and
 * an address. Rather too often than once too few: a refused citation costs one click.
 */

/** The longest text that can be one citation; a field that sends itself takes no more. */
export const MAX_CITATION_CHARS = 200;

const DOCUMENT = /ЕГН|АУАН|наказателно\s+постановление|(?<![\p{L}\d])НП\s*№/iu;

export function looksLikeDocument(text: string): boolean {
  const s = text.trim();
  if (s.length >= MAX_CITATION_CHARS) return true;
  if (s.split(/\r?\n/).filter((l) => l.trim()).length > 2) return true;
  // ten digits in a row: an ЕГН, a document's or a telephone's number; no citation has them
  if (/\d{10}/.test(s) || DOCUMENT.test(s)) return true;
  return (s.match(/(?<![\p{L}])чл\.?\s*\d/giu) ?? []).length > 2;
}
