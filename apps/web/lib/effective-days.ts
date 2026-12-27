// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** Per ДВ issue of an act, the day its changes took effect. */

import type { Act } from "@murtvi/schema";

const effective = new WeakMap<Act, Record<string, string>>();

/** Per ДВ issue ("year-number"), the first day one of its changes took effect. */
export function effectiveDays(act: Act): Record<string, string> {
  let days = effective.get(act);
  if (!days) effective.set(act, (days = effectiveDaysOf(act)));
  return days;
}

function effectiveDaysOf(act: Act): Record<string, string> {
  const out: Record<string, string> = {};
  for (const u of act.units)
    for (const v of u.versions) {
      const dv = v.cause.dv;
      if (!dv || v.span.from < dv.date) continue;
      const k = `${dv.year}-${dv.number}`;
      if (!out[k] || v.span.from < out[k]) out[k] = v.span.from;
    }
  return out;
}
