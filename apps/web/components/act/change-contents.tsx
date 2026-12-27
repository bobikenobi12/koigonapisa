// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { UnitChange } from "@/lib/legal/changes";
import { articleOf, articleSlug } from "@/lib/legal/changes";
import "./act-text.css";

/**
 * The articles changed, as numbers to jump to: on this page, or on the page of the list where they
 * are. HashPage reads them too, so with more than one page they are always there.
 */
export function ChangeContents({ changes, perPage, page, href, label }: { changes: Pick<UnitChange, "unit">[]; perPage: number; page: number; href: (page: number) => string; label: string }) {
  const seen = new Set<string>();
  const items = changes.flatMap((c, i) => {
    const slug = articleSlug(c.unit);
    if (seen.has(slug)) return [];
    seen.add(slug);
    const at = Math.floor(i / perPage) + 1;
    return [{ slug, art: articleOf(c.unit), to: `${at === page ? "" : href(at)}#${slug}` }];
  });
  if (items.length < 6 && changes.length <= perPage) return null;
  return (
    <nav aria-label={label} data-contents="" className="at-arts mt-4 ml-0! print:hidden">
      {items.map((x) => <a key={x.slug} href={x.to}>{x.art}</a>)}
    </nav>
  );
}
