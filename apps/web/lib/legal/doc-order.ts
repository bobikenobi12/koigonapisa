// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * An act's units as they stand in the law: every part right after what it is a part of. The export
 * lists units that are only in older versions („чл. 80, т. 1“ after it became paragraphs) at the
 * end of the act, so on a past day they would stand after the final provisions.
 *
 * Pure. Kept per parsed act. Tested in tests/doc-order.test.ts.
 */

import type { Act, Unit } from "@murtvi/schema";

const orders = new WeakMap<Act["units"], Unit[]>();

export function inOrder(act: Pick<Act, "units">): Unit[] {
  const kept = orders.get(act.units);
  if (kept) return kept;
  const units = act.units.filter((u) => u.path.length > 0);
  const known = new Set(units.map((u) => u.slug));
  const kids = new Map<string, Unit[]>();
  for (const u of units) {
    const p = u.parent && known.has(u.parent) ? u.parent : "";
    const list = kids.get(p);
    if (list) list.push(u);
    else kids.set(p, [u]);
  }
  const out: Unit[] = [];
  const add = (parent: string) => {
    for (const u of kids.get(parent) ?? []) {
      out.push(u);
      add(u.slug);
    }
  };
  add("");
  orders.set(act.units, out);
  return out;
}
