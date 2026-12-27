// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { IconName } from "@/components/ui/icon";
import { formatDate } from "@/lib/format";
import { inWords } from "@/lib/legal/text-table";
import type { UiState } from "@/lib/ui/state";
import { issueHref, lawHref } from "./address";
import { hitState } from "./state";
import type { InstantResult } from "./use-search";
import type { Say } from "./use-search-box";

/** Two lines of a row have no place for a table: it is told in words. */
function oneLine(text: string, marks?: [number, number][]): Pick<SearchOption, "detail" | "marks"> {
  const said = inWords(text, marks);
  return { detail: said.text, ...(marks ? { marks: said.marks } : {}) };
}

export type OptionGroup = "recent" | "jump" | "near" | "which" | "issue" | "acts" | "findings" | "texts" | "also" | "pages" | "all";

export interface SearchOption {
  id: string;
  group: OptionGroup;
  icon: IconName;
  /** A name, or a citation (its long form is shown with „Без съкращения“). */
  title: string | { label: string; short: string };
  /** After the name, on its line. */
  heading?: string;
  /** Under the name: the text. */
  detail?: string;
  /** „ал. 2“: whose text `detail` is, when it is not the row's own. */
  part?: string;
  /** `[start, end)` of the searched words in `detail`. */
  marks?: [number, number][];
  /** Drawn large: the one thing the query names. */
  lead?: boolean;
  state?: UiState;
  tier?: "proven" | "probable" | "signal";
  badge?: string;
  /** „В текста към 01.02.2012“: the words are only in an old text. */
  note?: string;
  /** The name is what was typed. */
  exact?: boolean;
  /** Where choosing it goes; without one, choosing it puts `fill` into the field. */
  href?: string;
  fill?: string;
}

/** The options for an answer, exact things first (docs/SEARCH.md „Interface“). */
export function optionsOf(r: InstantResult | null, t: Say): SearchOption[] {
  if (!r) return [];
  const out: SearchOption[] = [];
  const { jump, day } = r;
  const provision = (p: InstantResult["provisions"][number], group: OptionGroup): SearchOption => {
    // the status is today's: on another day it would mislead
    const state = day ? undefined : hitState(p.status);
    return { id: `p:${p.act}/${p.slug}`, group, icon: "doc", title: { label: p.label, short: p.short }, href: lawHref(p.act, p.slug, day), ...(p.heading ? { heading: p.heading } : {}), ...(p.text ? oneLine(p.text) : {}), ...(p.part ? { part: p.part } : {}), ...(state ? { state } : {}) };
  };
  if (jump) {
    const at = r.provisions.find((p) => p.act === jump.act && p.slug === jump.slug);
    if (at) out.push({ ...provision(at, "jump"), lead: true, ...(day || at.status ? {} : { state: "live" as const }) });
    // the act has nothing close to it: only the act can be opened
    else if (!jump.exact) out.push({ id: `a:${jump.act}`, group: "jump", icon: "book", title: t("openAct", { short: jump.label.split(" от ").pop()! }), href: lawHref(jump.act, undefined, day) });
    else out.push({ id: `p:${jump.act}/${jump.slug}`, group: "jump", icon: "doc", title: jump.label, lead: true, href: lawHref(jump.act, jump.slug, day), ...(jump.heading ? { heading: jump.heading } : {}) });
    out.push(...r.provisions.filter((p) => p !== at).slice(0, 4).map((p) => provision(p, "near")));
  } else out.push(...r.provisions.slice(0, 5).map((p) => provision(p, "which")));
  if (r.issue) for (const a of r.issue.acts.slice(0, 5)) out.push({ id: `i:${a.slug}`, group: "issue", icon: "calendar", title: a.short, heading: a.title, href: issueHref(a.slug, r.issue) });
  r.acts.slice(0, 5).forEach((a, i) => out.push({ id: `a:${a.slug}`, group: "acts", icon: "book", title: a.short, heading: a.title, href: lawHref(a.slug, undefined, day), ...(i === 0 && r.top === "act" ? { lead: true } : {}), ...(a.automatic ? { badge: t("automatic") } : {}) }));
  for (const f of r.findings.slice(0, 3)) out.push({ id: `f:${f.id}`, group: "findings", icon: "warn", title: f.label, tier: f.tier, href: `/nahodka/${f.id}` });
  const hit = (h: InstantResult["hits"][number], group: OptionGroup): SearchOption => {
    const state = day ? undefined : hitState(h.status);
    return {
      id: `${group}:${h.act}/${h.slug}`,
      group,
      icon: "quote",
      title: { label: h.label, short: h.short },
      href: lawHref(h.act, h.slug, h.day ?? day),
      ...(h.heading ? { heading: h.heading } : {}),
      ...(h.snippet ? oneLine(h.snippet, h.marks) : {}),
      ...(h.part ? { part: h.part } : {}),
      ...(state ? { state } : {}),
      ...(h.historic && h.day && !day ? { note: t("oldText", { day: formatDate(h.day, "bg") }) } : h.via && group === "texts" ? { note: t("via", { words: h.via }) } : {}),
    };
  };
  const also = (r.alsoHits ?? []).slice(0, 3);
  const apart = new Set(also.map((h) => `${h.act}/${h.slug}`));
  out.push(...r.hits.filter((h) => !apart.has(`${h.act}/${h.slug}`)).slice(0, 5).map((h) => hit(h, "texts")), ...also.map((h) => hit(h, "also")));
  return out;
}

export const isNothing = (r: InstantResult | null): boolean =>
  Boolean(r && !r.jump && !r.provisions.length && !r.acts.length && !r.findings.length && !r.hits.length && !r.issue && !r.outside?.length);
