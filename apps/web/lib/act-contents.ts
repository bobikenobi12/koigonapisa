// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding, Unit } from "@murtvi/schema";
import { signalRanges } from "@/lib/buckets";
import { latinLookalikes } from "@/lib/legal/homoglyph";
import { isSecond } from "@/lib/legal/second-unit";
import { articleLabel, bareNumber, esc, partHref, zoneOf, type ReaderLayout, type Zone } from "@/lib/reader-html";

/**
 * The contents of an act on a day: its largest divisions, each opening to the smaller ones and to
 * its articles as numbers. One HTML string, as the text is and for the same reason
 * (lib/reader-html.ts): the Commerce Act has 1,012 articles.
 */
export interface ContentsNode {
  /** The anchor in the text. */
  slug: string;
  /** „глава втора“, „раздел I“; empty for a zone and for articles outside any chapter. */
  label: string;
  heading: string;
  articles: Unit[];
  kids: ContentsNode[];
  /** The provisions under it that have a problem, with their problems. */
  problems: Finding[];
}

/** Problems as the headline counts them: each signal range once. */
export const countProblems = (fs: Finding[]): number => fs.filter((f) => f.tier !== "signal").length + signalRanges(fs);

/** `zoneName`: the heading of the final provisions, which the act's units do not carry. */
export function contentsOf({ shown }: Pick<ReaderLayout, "shown">, problems: Map<string, Finding[]>, zoneName: (z: Zone) => string): ContentsNode[] {
  const roots: ContentsNode[] = [];
  const nodes = new Map<string, ContentsNode>();
  let zone = "";
  let current: ContentsNode | undefined;
  const root = (slug: string, heading: string) => {
    const n: ContentsNode = { slug, label: "", heading, articles: [], kids: [], problems: [] };
    roots.push(n);
    return n;
  };
  const parentOf = new Map<ContentsNode, ContentsNode | undefined>();
  for (const { unit: u, structure } of shown) {
    const z = zoneOf(u);
    if (z !== zone) {
      zone = z;
      current = z ? root(z === "annex" ? u.slug : z, zoneName(z)) : undefined;
    }
    if (structure) {
      const n: ContentsNode = { slug: u.slug, label: u.label.split(", ").at(-1)!, heading: latinLookalikes(u.heading ?? ""), articles: [], kids: [], problems: [] };
      const parent = u.parent ? nodes.get(u.parent) : undefined;
      nodes.set(u.slug, n);
      parentOf.set(n, parent);
      (parent ? parent.kids : roots).push(n);
      current = n;
      continue;
    }
    // articles before the first chapter
    current ??= root(u.slug, "");
    if (["art", "sec", "annex"].includes(u.path.at(-1)!.t)) current.articles.push(u);
    const mine = problems.get(u.slug);
    if (mine) for (let n: ContentsNode | undefined = current; n; n = parentOf.get(n)) n.problems.push(...mine);
  }
  return roots;
}

const firstOf = (n: ContentsNode): Unit | undefined => n.articles[0] ?? n.kids.map(firstOf).find(Boolean);
const lastOf = (n: ContentsNode): Unit | undefined => n.kids.map(lastOf).findLast(Boolean) ?? n.articles.at(-1);

/** „чл. 1 – 4“ */
export function rangeOfNode(n: ContentsNode): string {
  const name = (u: Unit | undefined) => (u && (u.path.at(-1)!.t === "annex" ? bareNumber(u.label) : articleLabel(u))) || "";
  const a = name(firstOf(n));
  const b = name(lastOf(n));
  if (a === b) return a;
  const kind = /^(чл\.|§) /u.exec(a)?.[0];
  return `${a} – ${kind && b.startsWith(kind) ? b.slice(kind.length) : b}`;
}

const CHEVRON = "<svg class='k-i' viewBox='0 0 24 24' aria-hidden='true'><path d='m9 5 7 7-7 7'/></svg>";

export interface ContentsLabels {
  problems: (count: number) => string;
  /** For articles outside any chapter. */
  articles: string;
}

export function contentsHtml(nodes: ContentsNode[], { slug, day, asOf, part, partOf, problems, labels }: { slug: string; day: string; asOf: string; /** The part on the page: its articles are here already. */ part: number | "vsichki"; partOf: Map<string, number>; problems: Map<string, Finding[]>; labels: ContentsLabels }): string {
  const broken = new Set([...problems.keys()].map((s) => /^(?:[a-z]+\/)?[^/]+/.exec(s)![0]));
  const href = (anchor: string) => {
    const at = partOf.get(anchor);
    return part === "vsichki" || !at || at === part ? `#${anchor}` : partHref(slug, { day, asOf, part: at, anchor });
  };
  const draw = (n: ContentsNode): string => {
    const name = n.heading || (n.label ? "" : labels.articles);
    const count = countProblems(n.problems);
    const arts = n.articles.map((u) => {
      const label = (u.path.at(-1)!.t === "annex" || isSecond(u.slug) ? u.label : articleLabel(u)) || u.label;
      return `<a href='${esc(href(u.slug))}'${broken.has(u.slug) ? " data-dead=''" : ""}>${esc(label)}</a>`;
    });
    return (
      `<li><details><summary>${CHEVRON}<span>${n.label ? `<small>${esc(n.label[0]!.toUpperCase() + n.label.slice(1))}, ` : "<small>"}${esc(rangeOfNode(n))}</small>${name ? `<b>${esc(name)}</b>` : ""}</span>` +
      `${count ? `<em>${esc(labels.problems(count))}</em>` : "<i></i>"}</summary>` +
      `${arts.length ? `<p class='at-arts'>${arts.join("")}</p>` : ""}${n.kids.length ? `<ol>${n.kids.map(draw).join("")}</ol>` : ""}</details></li>`
    );
  };
  return nodes.map(draw).join("");
}
