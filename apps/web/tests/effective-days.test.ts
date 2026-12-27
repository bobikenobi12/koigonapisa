// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { actSlugs, getAct } from "@/lib/data";
import { effectiveDays } from "@/lib/effective-days";

describe("the day each issue of ДВ took effect", () => {
  for (const slug of actSlugs()) {
    it(`${slug}`, () => {
      const act = getAct(slug)!;
      // the per-issue computation, over every unit
      const eff = effectiveDays(act);
      for (const e of act.timeline) {
        const old = act.units
          .flatMap((u) => u.versions)
          .filter((v) => v.cause.dv?.year === e.dv.year && v.cause.dv.number === e.dv.number && v.span.from >= e.dv.date)
          .map((v) => v.span.from)
          .sort()[0];
        expect(eff[`${e.dv.year}-${e.dv.number}`]).toBe(old);
      }
    });
  }
});
