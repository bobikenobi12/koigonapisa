// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/**
 * Tabs without an address, for a dialog or a tool whose state is not worth a link. On a page use
 * TabLinks. Arrow keys, Home and End move between them.
 */
export function Tabs({ label, items, initial }: { label: string; items: { key: string; label: ReactNode; content: ReactNode }[]; initial?: string }) {
  const id = useId();
  const [on, setOn] = useState(initial ?? items[0]?.key);
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const at = items.findIndex((i) => i.key === on);
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? items.length - 1 : undefined;
    if (to === undefined) return;
    e.preventDefault();
    const n = (to + items.length) % items.length;
    setOn(items[n]!.key);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[n]?.focus();
  };
  return (
    <div>
      <div ref={list} role="tablist" aria-label={label} className="k-tabs" onKeyDown={onKeyDown}>
        {items.map((i) => (
          <button key={i.key} type="button" role="tab" id={`${id}-${i.key}`} aria-controls={`${id}-${i.key}-p`} aria-selected={i.key === on} tabIndex={i.key === on ? 0 : -1} onClick={() => setOn(i.key)}>
            {i.label}
          </button>
        ))}
      </div>
      {items.map((i) => (
        <div key={i.key} role="tabpanel" id={`${id}-${i.key}-p`} aria-labelledby={`${id}-${i.key}`} hidden={i.key !== on} className="pt-4">
          {i.content}
        </div>
      ))}
    </div>
  );
}
