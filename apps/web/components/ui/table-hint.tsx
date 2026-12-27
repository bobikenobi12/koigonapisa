// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, useRef } from "react";

/** Says on a `.k-lawt` whether its table is wider than its box, for as long as it is on the page. The styles guess it until then (ui.css). */
function watch(tables: Iterable<HTMLElement>): () => void {
  const seen = new ResizeObserver((entries) => {
    for (const box of new Set(entries.map((e) => e.target.closest<HTMLElement>(".k-lawt__box")!))) {
      const over = box.scrollWidth > box.clientWidth + 1;
      box.parentElement!.dataset.over = String(over);
      // what scrolls must be reached with the keyboard too
      if (over && !box.hasAttribute("tabindex")) {
        box.tabIndex = 0;
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", box.querySelector("caption")?.textContent ?? "");
      }
    }
  });
  for (const t of tables) for (const e of t.querySelectorAll(".k-lawt__box, .k-lawt__box > table")) seen.observe(e);
  return () => seen.disconnect();
}

/** The line over a law's table that is moved sideways. */
export function TableHint({ children }: { children: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => watch([line.current!.parentElement!]), []);
  return <p ref={line} className="k-lawt__hint" aria-hidden="true">{children}</p>;
}

/** The same for the tables of a text written as a string (lib/reader-html.ts): of the element before it. `of` changes with the text. */
export function TableHints({ of }: { of: string }) {
  const here = useRef<HTMLSpanElement>(null);
  useEffect(() => watch(here.current!.previousElementSibling!.querySelectorAll<HTMLElement>(".k-lawt")), [of]);
  return <span ref={here} hidden />;
}
