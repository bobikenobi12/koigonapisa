// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import status from "../../../data/curation/status.json";
import { inHeadline, isAutomatic, isChecked } from "@/lib/curation";
import { getIndex } from "@/lib/data";
import { filterActsBy, parseActFilter } from "@/lib/list-query";

describe("„проверена история“", () => {
  const byAct = Object.entries(status.byAct as Record<string, { curated: boolean }>);

  it("is the acts status.json calls curated, whatever their recipe", () => {
    expect(byAct.filter(([slug]) => isChecked(slug)).length).toBe(status.curated);
    expect(byAct.filter(([slug]) => inHeadline({ slug, curation: "curated" })).length).toBe(status.curated);
    expect(isChecked("no-such-act")).toBe(false);
  });

  it("takes the label „автоматично“ off an act that passes", () => {
    const passes = byAct.find(([, a]) => a.curated)![0];
    expect(isAutomatic({ slug: passes, curation: "automatic" })).toBe(false);
    expect(isAutomatic({ slug: "no-such-act", curation: "automatic" })).toBe(true);
    expect(isAutomatic({ slug: "no-such-act" })).toBe(false);
  });

  it("counts an act the status file does not know by its recipe", () => {
    expect(inHeadline({ slug: "no-such-act", curation: "curated" })).toBe(true);
    expect(inHeadline({ slug: "no-such-act", curation: "automatic" })).toBe(false);
  });

  it("is what ?vid=kurirani lists, and ?vid=provereni", () => {
    const { acts } = getIndex();
    for (const vid of ["kurirani", "provereni", "provereni,kurirani"]) expect(filterActsBy(acts, parseActFilter({ vid }))).toEqual(acts.filter(inHeadline));
  });
});
