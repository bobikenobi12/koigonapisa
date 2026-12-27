// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { looksLikeDocument, MAX_CITATION_CHARS } from "./legal/document-guard";

/** What makes a document's words somebody's: „ЕГН 80…“, „АУАН № 12“, „наказателно постановление 23-4332-…“. */
const SOMEBODYS = /ЕГН[\s:№.-]*\d|(?:АУАН|наказателно\s+постановление)[^\d№]{0,12}(?:№|\d{2,}[-/]\d{3,}|\d{5,})|(?<![\p{L}\d])НП\s*№/iu;

/**
 * Whether a search field must keep to itself what is in it: a query goes to the server and into the
 * address. The rule of the citation field (lib/legal/document-guard.ts) but for two things, which here are
 * questions of law and name nobody: the bare words „наказателно постановление“, „АУАН“ and „ЕГН“, and
 * several articles in one query. Pure: the fields and the log ask the same.
 */
export function documentInSearch(text: string): boolean {
  if (!looksLikeDocument(text)) return false;
  const s = text.trim();
  return s.length >= MAX_CITATION_CHARS || s.split(/\r?\n/).filter((l) => l.trim()).length > 2 || /\d{10}/.test(s) || SOMEBODYS.test(s);
}
