// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps the plain fields of a FilterBar (the words, the years) equal to the address when it changes by
 * itself: a chip's ×, „Изчистете“, Back. The fields are not controlled and are not drawn anew, so the
 * focus stays where it is; words typed while the list was loading are left alone.
 */
export function FilterSync({ values }: { values: Record<string, string> }) {
  const at = useRef<HTMLSpanElement>(null);
  const before = useRef(values);
  const now = JSON.stringify(values);
  useEffect(() => {
    const form = at.current?.closest("form");
    const next = JSON.parse(now) as Record<string, string>;
    for (const [name, value] of Object.entries(next)) {
      const f = form?.elements.namedItem(name);
      if (!(f instanceof HTMLInputElement || f instanceof HTMLSelectElement) || f.value === value) continue;
      const typing = f === document.activeElement && f instanceof HTMLInputElement && f.value !== (before.current[name] ?? "");
      if (!typing) f.value = value;
    }
    before.current = next;
  }, [now]);
  return <span ref={at} hidden />;
}
