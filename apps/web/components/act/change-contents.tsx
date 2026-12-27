// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { UnitChange } from "@/lib/legal/changes";
import { articleOf } from "@/lib/legal/changes";
import "./act-text.css";

/** The articles changed, as numbers to jump to: on this page, or on the page of the list where they are. */
export function ChangeContents({ changes, perPage, page, href, label }: { changes: Pick<UnitChange, "unit">[]; perPage: number; page: number; href: (page: number) => string; label: string }) {
  const seen = new Set<string>();
  const items = changes.flatMap((c, i) => {
    const art = articleOf(c.unit);
    if (seen.has(art)) return [];
    seen.add(art);
    const at = Math.floor(i / perPage) + 1;
    return [{ art, to: `${at === page ? "" : href(at)}#${c.unit.slug}` }];
  });
  if (items.length < 6) return null;
  return (
    <nav aria-label={label} data-contents="" className="at-arts mt-4 ml-0! print:hidden">
      {items.map((x) => <a key={x.art} href={x.to}>{x.art}</a>)}
    </nav>
  );
}
