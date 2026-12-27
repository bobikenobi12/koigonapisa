// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { Words } from "@/components/ui/cite";
import { LawText } from "@/components/ui/law-text";
import { hasTable, type Marks } from "@/lib/legal/text-table";
import { bareLabel, citeWords, fullCitation, partOf, shortCitation } from "@/lib/ui/cite-words";

/** A text with the words that were searched marked: a yellow ground and a heavier letter. */
export function Marked({ text, marks }: { text: string; marks?: [number, number][] }): ReactNode {
  if (!marks?.length) return text;
  const out: ReactNode[] = [];
  let at = 0;
  for (const [a, b] of marks) {
    if (a < at) continue;
    if (a > at) out.push(text.slice(at, a));
    out.push(<mark key={a} className="font-semibold">{text.slice(a, b)}</mark>);
    at = b;
  }
  out.push(text.slice(at));
  return out;
}

/** The words of the law under a result; a row of a table stands under its column names. */
export function Found({ text, marks, part, label }: { text: string; marks?: Marks; /** „ал. 2“ before a text that is of a part of what is named. */ part?: ReactNode; /** The provision, for the name of the table. */ label: string }) {
  const draw = (a: number, b: number) => <Marked text={text.slice(a, b)} marks={(marks ?? []).filter(([x, y]) => x >= a && y <= b).map(([x, y]) => [x - a, y - a])} />;
  const P = hasTable(text) ? "div" : "p";
  return <P className="mt-1 max-w-[42em] font-serif text-law-sm">{part}<LawText text={text} draw={draw} label={label} /></P>;
}

/**
 * „чл. 45 ЗЗД“ in a result. Where the act's title is not at hand (the answers to the search box do
 * not carry it) the words are spelled out and the act stays „ЗЗД“.
 */
export function HitName({ label, short, title }: { label: string; short: string; title?: string | undefined }) {
  const bare = bareLabel(label, short);
  return <Words short={shortCitation(label, short)} full={title ? fullCitation(label, { short, title }) : `${citeWords(bare)} ${partOf(bare)} ${short}`} />;
}
