// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import status from "../../../data/curation/status.json";
import { actFacts } from "@/lib/act-facets";
import { checkedCount, isAutomatic, isChecked } from "@/lib/curation";
import { getIndex } from "@/lib/data";
import { filterActsBy, parseActFilter } from "@/lib/list-query";

describe("„проверена история“", () => {
  const byAct = Object.entries(status.byAct as Record<string, { curated: boolean }>);

  it("is the acts status.json calls curated, whatever their recipe", () => {
    expect(byAct.filter(([slug]) => isChecked(slug)).length).toBe(status.curated);
    expect(checkedCount(byAct.map(([slug]) => ({ slug })))).toBe(status.curated);
    expect(isChecked("no-such-act")).toBe(false);
  });

  it("takes the label „автоматично“ off an act that passes", () => {
    const passes = byAct.find(([, a]) => a.curated)![0];
    expect(isAutomatic({ slug: passes, curation: "automatic" })).toBe(false);
    expect(isAutomatic({ slug: "no-such-act", curation: "automatic" })).toBe(true);
    expect(isAutomatic({ slug: "no-such-act" })).toBe(false);
  });

  it("is what ?vid=provereni lists", () => {
    const { acts } = getIndex();
    expect(filterActsBy(acts, parseActFilter({ vid: "provereni" }), actFacts())).toHaveLength(checkedCount(acts));
  });
});
