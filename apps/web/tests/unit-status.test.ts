// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Unit } from "@murtvi/schema";
import { describe, expect, it } from "vitest";
import bg from "@/messages/bg.json";
import { struckOn, versionWords } from "@/lib/legal/unit-status";

const unit = (slug: string, versions: [from: string, status: string, to?: string][]) =>
  ({ slug, path: [], label: slug, versions: versions.map(([from, status, to]) => ({ span: { from, ...(to ? { to } : {}) }, status, cause: { type: "enacted" } })) }) as unknown as Unit;

const art = unit("chl-189", [["1999-09-01", "live"]]);
const voided = unit("chl-189/al-13", [["2011-01-01", "live", "2012-03-13"], ["2012-03-13", "voided"]]);
const point = unit("chl-189/al-13/t-1", [["2011-01-01", "live", "2012-03-13"], ["2012-03-13", "voided"]]);
const repealed = unit("chl-189/al-2", [["1999-09-01", "live", "2017-01-26"], ["2017-01-26", "repealed"]]);

describe("a provision's own state on a day", () => {
  it("a voided provision is struck from the day the decision applies, not before", () => {
    expect(struckOn([voided, point], "2026-12-19").own?.version.status).toBe("voided");
    expect(struckOn([voided, point], "2012-01-01")).toEqual({ parts: [] });
  });

  it("a live article names its struck parts, each once", () => {
    const r = struckOn([art, repealed, voided, point], "2026-12-19");
    expect(r.own).toBeUndefined();
    expect(r.parts.map((p) => p.unit.slug)).toEqual(["chl-189/al-2", "chl-189/al-13"]);
  });

  it("only a live version is worded as in force", () => {
    const words = (["live", "repealed", "voided", "pending"] as const).map((status) => versionWords({ status }));
    expect(words).toEqual(["inForce", "repealed", "voided", "pending"]);
    for (const w of words) {
      expect(bg.reader.version[w]).toBeTruthy();
      expect(bg.finding.citeOn[w]).toBeTruthy();
      if (w !== "inForce") expect(bg.reader.version[w].replace("още не е в сила", "")).not.toContain("в сила");
    }
  });
});
