// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { Act } from "@murtvi/schema";
import { actSlugs, getAct } from "@/lib/data";
import { inOrder } from "@/lib/legal/doc-order";

const unit = (slug: string, parent?: string) => ({ slug, path: [{ t: "art", n: 1 }], label: slug, versions: [], ...(parent ? { parent } : {}) });

describe("the order of an act's text", () => {
  it("puts a part listed late after what it is a part of", () => {
    const act = { units: [unit("glava-1"), unit("chl-1", "glava-1"), unit("chl-1/al-1", "chl-1"), unit("chl-2", "glava-1"), unit("pzr/par-1"), unit("chl-1/t-1", "chl-1")] } as unknown as Act;
    expect(inOrder(act).map((u) => u.slug)).toEqual(["glava-1", "chl-1", "chl-1/al-1", "chl-1/t-1", "chl-2", "pzr/par-1"]);
  });

  it("keeps every provision of every act, once", () => {
    for (const slug of actSlugs()) {
      const act = getAct(slug)!;
      const got = inOrder(act).map((u) => u.slug);
      expect(got.length).toBe(act.units.filter((u) => u.path.length > 0).length);
      expect(new Set(got).size).toBe(got.length);
    }
  });
});
