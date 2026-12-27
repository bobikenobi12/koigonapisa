// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { Words } from "@/components/ui/cite";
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

/**
 * „чл. 45 ЗЗД“ in a result. Where the act's title is not at hand (the answers to the search box do
 * not carry it) the words are spelled out and the act stays „ЗЗД“.
 */
export function HitName({ label, short, title }: { label: string; short: string; title?: string | undefined }) {
  const bare = bareLabel(label, short);
  return <Words short={shortCitation(label, short)} full={title ? fullCitation(label, { short, title }) : `${citeWords(bare)} ${partOf(bare)} ${short}`} />;
}
