// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The page footer of a commercial database's print („Източник: Правно-информационни системи „Сиела“
 * 18/11/2025 г.“), which came into the text of ЗА (1988) with its seed. It is not the law's wording, so
 * it goes when an act is read (lib/data.ts), before any page, search, API or MCP answer sees it. The
 * footer stood wherever a page ended, often in the middle of a sentence: only the footer is cut, the
 * words after it stay, and the places of the citations after it move with them.
 *
 * `textSha256` stays that of the exported text. Not needed once the export is made without the footer.
 */

import type { Act } from "@murtvi/schema";
import { inSecond } from "./second-unit";

const FOOTER = `Източник:\\s*Правно-информационни\\s+системи\\s*["„“”«]?\\s*(?:Сиела|Апис|Лакорда)\\s*["“”»]?(?:\\s*\\d{1,2}[./]\\d{1,2}[./]\\d{4}(?:\\s*г\\.)?)?`;
/** A line of its own goes with its line break; inside a line one space is left. */
const LINE = new RegExp(`(?:^[ \\t]*${FOOTER}[ \\t]*(?:\\n|$)|\\n[ \\t]*${FOOTER}[ \\t]*(?=\\n|$))`, "gi");
const INSIDE = new RegExp(`[ \\t]*${FOOTER}[ \\t]*`, "gi");

/** Whether the act's JSON can hold one: a cheap look before anything is walked. */
export const mayHavePrintFooter = (raw: string): boolean => /Правно-информационни\s+системи/i.test(raw);

/** The text without the footers, and where a place in the old text is in the new one. */
export function cutPrintFooters(text: string, keepLines = false): { text: string; at: (i: number) => number } {
  const cuts: { from: number; to: number; put: string }[] = [];
  if (!keepLines) for (const m of text.matchAll(LINE)) cuts.push({ from: m.index, to: m.index + m[0].length, put: "" });
  for (const m of text.matchAll(INSIDE)) {
    const from = m.index;
    const to = from + m[0].length;
    if (cuts.some((c) => from < c.to && to > c.from)) continue;
    const before = text.slice(0, from);
    const edge = !before || before.endsWith("\n") || to === text.length || text[to] === "\n";
    // „в 7-“ + „дневен срок“: the page ended inside a word
    cuts.push({ from, to, put: edge || /\d-$/.test(before) ? "" : " " });
  }
  if (!cuts.length) return { text, at: (i) => i };
  cuts.sort((a, b) => a.from - b.from);
  let out = "";
  let pos = 0;
  for (const c of cuts) {
    out += text.slice(pos, c.from) + c.put;
    pos = c.to;
  }
  return {
    text: out + text.slice(pos),
    at: (i) => cuts.reduce((n, c) => (i >= c.to ? n - (c.to - c.from) + c.put.length : n), i),
  };
}

/** The act with the footers cut from its provisions' texts, in place. */
export function withoutPrintFooters(act: Act): Act {
  const moved = new Map<string, { was: string; at: (i: number) => number }[]>();
  // the second unit under a number has the same slug and words of its own
  const key = (slug: string, second?: boolean) => (second ? `${slug}|2` : slug);
  for (const u of act.units)
    for (const [v, second] of [...u.versions.map((x) => [x, false] as const), ...(u.parallel ?? []).map((x) => [x, true] as const)]) {
      if (!v.text) continue;
      // a listed table is found by its line's number: no line is taken out before it
      const cut = cutPrintFooters(v.text, !!v.tables);
      if (cut.text === v.text) continue;
      moved.set(key(u.slug, second), [...(moved.get(key(u.slug, second)) ?? []), { was: v.text, at: cut.at }]);
      v.text = cut.text;
    }
  for (const r of act.references) {
    if (r.start === undefined || r.end === undefined) continue;
    const cut = moved.get(key(r.src.slug, inSecond(r)))?.find((c) => c.was.slice(r.start, r.end) === r.quote);
    if (cut) [r.start, r.end] = [cut.at(r.start), cut.at(r.end)];
  }
  return act;
}
