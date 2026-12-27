// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The filters of a search, read from the address (address.ts writes them). Pure. */

import { isIsoDate } from "@/lib/legal/timeline";
import { ACT_KINDS, many, one, type RawQuery } from "@/lib/list-query";
import { STATUSES, type SearchFilters } from "./address";

/** The filters of an address; a value nobody knows is as if it were not there. */
export function parseFilters(raw: RawQuery, isAct: (slug: string) => boolean): SearchFilters {
  const status = STATUSES.find((s) => s === one(raw.status));
  const den = one(raw.den);
  return {
    act: many(raw.act, isAct),
    kind: many(raw.kind, ACT_KINDS),
    ...(status ? { status } : {}),
    problems: one(raw.problems) === "1",
    ...(isIsoDate(den) ? { den } : {}),
  };
}

