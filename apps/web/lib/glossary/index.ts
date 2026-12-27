// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The dictionary readers see: legal and project terms, each with one plain sentence, an optional second one for lawyers and its
 * legal basis. Drives the inline explanations and the glossary page. style.json, next to it, is for whoever writes the copy.
 */
import data from "./terms.json";

export interface Basis {
  cite: string;
  href?: string;
  /** false when the provision's text could not be read from an open source; true or absent otherwise. */
  checked?: boolean;
}

export interface Term {
  id: string;
  term: string;
  group: string;
  /** Other word forms of the term, matched regardless of case. */
  forms: string[];
  /** Abbreviations, matched with their exact case. */
  abbr: string[];
  /** Whether the term may be explained automatically where it appears in the site's own text. */
  auto: boolean;
  short: string;
  legal?: string;
  basis?: Basis[];
  example?: { text: string; href?: string };
  sources: string[];
  related: string[];
}

export interface Glossary {
  sources: Record<string, { title: string; url: string; use: string }>;
  groups: { id: string; title: string }[];
  terms: Term[];
}

export const glossary = data as Glossary;

const byId = new Map(glossary.terms.map((t) => [t.id, t]));

export function getTerm(id: string): Term | undefined {
  return byId.get(id);
}

/** The term as it reads in a sentence: "наказателно постановление (НП)" without the bracket. */
export function plainName(t: Term): string {
  return t.term.replace(/\s*\([^)]*\)$/, "");
}

const words = new Map<string, string>();
const abbreviations = new Map<string, string>();
for (const t of glossary.terms) {
  if (!t.auto) continue;
  for (const f of [plainName(t), ...t.forms]) if (!t.abbr.includes(f)) words.set(f.toLowerCase(), t.id);
  for (const a of t.abbr) abbreviations.set(a, t.id);
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const pattern = [...words.keys(), ...abbreviations.keys()].sort((a, b) => b.length - a.length).map(escape).join("|");

export interface Match {
  id: string;
  start: number;
  end: number;
}

/**
 * Where to explain a term in a piece of the site's own text: the longest form wins, and each term only the first time.
 * Pass the same `seen` for every text on a page to keep it to once per page. Not for the text of laws: a word there can mean something else.
 */
export function findTerms(text: string, seen: Set<string> = new Set()): Match[] {
  const out: Match[] = [];
  for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "giu"))) {
    const id = abbreviations.get(m[0]) ?? words.get(m[0].toLowerCase());
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, start: m.index, end: m.index + m[0].length });
  }
  return out;
}
