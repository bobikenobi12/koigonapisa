// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { MouseEvent, ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { Icon, type IconName } from "@/components/ui/icon";
import { Badge, StateMark, TierMark } from "@/components/ui/marks";
import { formatDate } from "@/lib/format";
import { UI_STATES, type UiState } from "@/lib/ui/state";
import { issueHref, lawHref } from "./address";
import { HitName, Marked } from "./marked";
import { plainClick } from "./search-frame";
import type { Hit, InstantResult } from "./use-search";
import type { Say } from "./use-search-box";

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

/** The state of a provision that is not in force today; a word nobody knows is not shown. */
export const hitState = (status?: string): UiState | undefined => UI_STATES.find((s) => s === status && s !== "live");

/** The options for an answer, exact things first (docs/SEARCH.md „Interface“). */
export function optionsOf(r: InstantResult | null, t: Say): SearchOption[] {
  if (!r) return [];
  const out: SearchOption[] = [];
  const { jump, day } = r;
  const provision = (p: InstantResult["provisions"][number], group: OptionGroup): SearchOption => {
    // the status is today's: on another day it would mislead
    const state = day ? undefined : hitState(p.status);
    return { id: `p:${p.act}/${p.slug}`, group, icon: "doc", title: { label: p.label, short: p.short }, href: lawHref(p.act, p.slug, day), ...(p.heading ? { heading: p.heading } : {}), ...(p.text ? { detail: p.text } : {}), ...(state ? { state } : {}) };
  };
  if (jump) {
    const at = r.provisions.find((p) => p.act === jump.act && p.slug === jump.slug);
    if (at) out.push({ ...provision(at, "jump"), lead: true, ...(day || at.status ? {} : { state: "live" as const }) });
    // the act has nothing close to it: only the act can be opened
    else if (!jump.exact) out.push({ id: `a:${jump.act}`, group: "jump", icon: "book", title: t("openAct"), detail: t("missing", { label: jump.label }), href: lawHref(jump.act, undefined, day) });
    else out.push({ id: `p:${jump.act}/${jump.slug}`, group: "jump", icon: "doc", title: jump.label, lead: true, href: lawHref(jump.act, jump.slug, day), ...(jump.heading ? { heading: jump.heading } : {}) });
    out.push(...r.provisions.filter((p) => p !== at).slice(0, 4).map((p) => provision(p, "near")));
  } else out.push(...r.provisions.slice(0, 5).map((p) => provision(p, "which")));
  if (r.issue) for (const a of r.issue.acts.slice(0, 5)) out.push({ id: `i:${a.slug}`, group: "issue", icon: "calendar", title: a.short, heading: a.title, href: issueHref(a.slug, r.issue) });
  r.acts.slice(0, 5).forEach((a, i) => out.push({ id: `a:${a.slug}`, group: "acts", icon: "book", title: a.short, heading: a.title, href: lawHref(a.slug, undefined, day), ...(i === 0 && r.top === "act" ? { lead: true } : {}), ...(a.automatic ? { badge: t("automatic") } : {}) }));
  for (const f of r.findings.slice(0, 3)) out.push({ id: `f:${f.id}`, group: "findings", icon: "warn", title: f.label, tier: f.tier, href: `/nahodka/${f.id}` });
  const hit = (h: Hit, group: OptionGroup): SearchOption => {
    const state = day ? undefined : hitState(h.status);
    return {
      id: `${group}:${h.act}/${h.slug}`,
      group,
      icon: "quote",
      title: { label: h.label, short: h.short },
      href: lawHref(h.act, h.slug, h.day ?? day),
      ...(h.heading ? { heading: h.heading } : {}),
      ...(h.snippet ? { detail: h.snippet, marks: h.marks } : {}),
      ...(state ? { state } : {}),
      ...(h.historic && h.day ? { note: t("oldText", { day: formatDate(h.day, "bg") }) } : {}),
    };
  };
  const also = (r.alsoHits ?? []).slice(0, 3);
  const apart = new Set(also.map((h) => `${h.act}/${h.slug}`));
  out.push(...r.hits.filter((h) => !apart.has(`${h.act}/${h.slug}`)).slice(0, 5).map((h) => hit(h, "texts")), ...also.map((h) => hit(h, "also")));
  return out;
}

const ORDER: OptionGroup[] = ["recent", "jump", "near", "which", "issue", "acts", "findings", "texts", "also", "pages", "all"];

function Row({ item, active }: { item: SearchOption; active: boolean }): ReactNode {
  const marks = item.state || item.tier || item.badge || item.note;
  return (
    <>
      <Icon name={item.icon} className={cx("mt-1 !size-4.5 text-ink-3", item.lead && "!mt-1.5")} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2.5">
          <span className={item.lead ? "font-serif text-item" : item.group === "all" || item.group === "recent" ? "break-words" : "font-semibold"}>
            {typeof item.title === "string" ? item.title : <HitName {...item.title} />}
          </span>
          {item.heading ? <span className="line-clamp-1 min-w-0 text-small text-ink-2">{item.heading}</span> : null}
        </span>
        {item.detail ? (
          <span className="mt-0.5 line-clamp-2 font-serif text-small text-ink-2">
            <Marked text={item.detail} {...(item.marks ? { marks: item.marks } : {})} />
          </span>
        ) : null}
        {marks ? (
          <span className="mt-1 flex flex-wrap items-center gap-x-3.5 gap-y-0.5 text-small text-ink-2">
            {item.tier ? <TierMark tier={item.tier} /> : null}
            {item.state ? <StateMark state={item.state} /> : null}
            {item.badge ? <Badge>{item.badge}</Badge> : null}
            {item.note ? <span>{item.note}</span> : null}
          </span>
        ) : null}
      </span>
      {active ? <Icon name="arrow" className="mt-1 !size-4.5 shrink-0 text-blue max-sm:hidden" /> : null}
    </>
  );
}

/**
 * The listbox under a search field (the palette, the page's own box). Rows are links with
 * `role="option"` and ids `${id}-${i}`, so that ⌘ + click opens one in a new tab; the field keeps
 * the focus and points at the chosen row with aria-activedescendant.
 */
export function OptionList({ id, label, items, active, onPick, onHover, heading, className }: { id: string; label: string; items: SearchOption[]; active: number; onPick: (item: SearchOption) => void; onHover: (i: number | null) => void; /** The name of a group; "" for none. */ heading: (g: OptionGroup) => string; className?: string }) {
  return (
    <div id={id} role="listbox" aria-label={label} className={className} onMouseLeave={() => onHover(null)}>
      {ORDER.map((g) => {
        const mine = items.map((it, i) => [it, i] as const).filter(([it]) => it.group === g);
        if (!mine.length) return null;
        const title = heading(g);
        return (
          <div key={g} role="group" aria-label={title || label} className="border-t border-rule py-1.5 first:border-t-0">
            {title ? <div aria-hidden="true" className="px-4 pt-1.5 pb-1 text-small text-ink-2 sm:px-5">{title}</div> : null}
            {mine.map(([it, i]) => {
              const props = {
                id: `${id}-${i}`,
                role: "option",
                "aria-selected": i === active,
                tabIndex: -1,
                onMouseMove: () => {
                  if (i !== active) onHover(i);
                },
                // the field keeps the focus
                onMouseDown: (e: MouseEvent) => e.preventDefault(),
                className: cx("flex min-h-11 cursor-pointer items-start gap-3 border-l-[3px] px-[calc(1rem-3px)] py-2.5 sm:px-[calc(1.25rem-3px)]", i === active ? "border-blue bg-news" : "border-transparent"),
              };
              const row = <Row item={it} active={i === active} />;
              return it.href ? (
                <a
                  key={it.id}
                  {...props}
                  href={it.href}
                  onClick={(e) => {
                    if (!plainClick(e)) return;
                    e.preventDefault();
                    onPick(it);
                  }}
                >
                  {row}
                </a>
              ) : (
                <div key={it.id} {...props} onClick={() => onPick(it)}>{row}</div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
