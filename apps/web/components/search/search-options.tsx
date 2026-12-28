// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { MouseEvent, ReactNode } from "react";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { Badge, StateMark, TierMark } from "@/components/ui/marks";
import { joined } from "@/lib/ui/cite-words";
import { HitName, Marked } from "./marked";
import type { OptionGroup, SearchOption } from "./options";
import { plainClick } from "./search-frame";

const ORDER: OptionGroup[] = ["recent", "jump", "near", "which", "issue", "acts", "findings", "texts", "also", "pages", "all"];

function Row({ item, active }: { item: SearchOption; active: boolean }): ReactNode {
  const marks = item.state || item.tier || item.badge || item.note;
  return (
    <>
      <Icon name={item.icon} className={cx("mt-1 !size-4.5 text-ink-3", item.lead && "!mt-1.5")} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline gap-x-2.5">
          <span className={item.lead ? "font-serif text-item" : item.group === "all" || item.group === "recent" ? "break-words" : "font-semibold"}>
            {typeof item.title === "string" ? joined(item.title) : <HitName {...item.title} />}
          </span>
          {item.heading ? <span className="line-clamp-1 min-w-0 text-small text-ink-2">{item.heading}</span> : null}
        </span>
        {item.detail ? (
          <span className="mt-0.5 line-clamp-2 font-serif text-small text-ink-2">
            {item.part ? <span className="font-sans">{item.part} </span> : null}
            <Marked text={joined(item.detail)} {...(item.marks ? { marks: item.marks } : {})} />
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
                className: cx("flex min-h-11 cursor-pointer items-start gap-3 border-l-[3px] px-[calc(1rem-3px)] py-2.5 sm:px-[calc(1.25rem-3px)]", i === active ? "border-blue bg-ink/8" : "border-transparent"),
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
