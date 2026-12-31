// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { indexHeadline } from "@/lib/buckets";
import { getIndex } from "@/lib/data";
import { inHeadline } from "@/lib/curation";
import { coveredRow, denominatorRow, denominatorTotals, heldBackRows, lawsCovered } from "@/lib/coverage";
import { demoDataset } from "./helpers";

const ds = demoDataset();

describe("coverage", () => {
  it("the rows of the acts the headline counts add up to it; those of the hand-written recipes to the index's totals", () => {
    const index = getIndex();
    const head = indexHeadline(index);
    const counted = denominatorTotals(index.acts.filter(inHeadline).map(denominatorRow));
    expect({ defects: counted.defects, signals: counted.signals, deliberate: counted.deliberate }).toEqual({ defects: head.defects, signals: head.signals, deliberate: head.deliberate });
    const hand = denominatorTotals(index.acts.filter((a) => a.curation !== "automatic").map(denominatorRow));
    for (const k of ["extracted", "inScope", "checked", "outside", "wholeAct", "steps", "failedSteps"] as const) if (index.totals[k] !== undefined) expect(hand[k], k).toBe(index.totals[k]);
  });

  it("an act rebuilt from ДВ names its promulgation; a seeded one names its publisher and last issue", () => {
    const s = ds.index.acts[0]!;
    const dv = coveredRow(s, { act: s.slug, asOf: "2026-01-01", complete: { through: "2025-12-01" }, steps: 3 });
    expect(dv).toMatchObject({ source: "dv", completeThrough: "2025-12-01", steps: 3 });
    const seeded = coveredRow(s, { act: s.slug, asOf: "2026-01-01", seed: { publisher: "НАП", through: { year: 2020, number: 105 }, original: "https://nra.bg/x" }, steps: 0 });
    expect(seeded).toMatchObject({ source: "seed", seed: { publisher: "НАП", through: { year: 2020, number: 105 }, url: "https://nra.bg/x" }, steps: 0 });
  });

  it("says how many amendments are missing, and which acts a program put together", () => {
    const s = { ...ds.index.acts[0]!, slug: "no-such-act", curation: "automatic" as const, consolidation: "partial" as const, coverage: { extracted: 1, inScope: 1, outside: 0, wholeAct: 0, steps: 40, failedSteps: 3, failedAnnexSteps: 0, signalRanges: 0, deliberate: 0 } };
    expect(coveredRow(s, undefined)).toMatchObject({ history: "automatic", complete: false, steps: 40, failedSteps: 3 });
  });

  it("every held-back law is a row with a reason in words, a reason we do not know yet too", () => {
    const rows = heldBackRows([
      { slug: "zpk", short: "ЗПК", title: "Закон за потребителския кредит", reason: "failed-steps", steps: 560, failedSteps: 312 },
      { slug: "zm", short: "ЗМ", title: "Закон за меридиана", reason: "build-error", detail: "2 units under a § outside any zone" },
      { short: "ЗС", title: "Закон за собствеността", reason: "no-html-base", detail: "no PDF" },
      { short: "ЗХ", title: "Закон за х", reason: "no-base" },
      { short: "ЗЯ", title: "Закон за я", reason: "a-new-word" as never },
    ]);
    expect(rows.map((r) => r.short)).toEqual(["ЗМ", "ЗПК", "ЗС", "ЗХ", "ЗЯ"]);
    expect(rows.find((r) => r.short === "ЗПК")!.reason).toContain("55,7 %");
    // the pipeline's own notes are in English and never reach the page
    for (const r of rows) expect(r.reason).toMatch(/^[^A-Za-z]+\.$/);
    expect(heldBackRows(undefined)).toEqual([]);
  });

  it("counts the laws shown out of the laws known, other acts apart", () => {
    const act = ds.index.acts[0]!;
    const acts = [
      { ...act, kind: "zakon" as const, status: "in-force" as const },
      { ...act, kind: "kodeks" as const, status: "in-force" as const },
      { ...act, kind: "zakon" as const, status: "repealed" as const },
      { ...act, kind: "pravilnik" as const, status: "in-force" as const },
    ];
    expect(lawsCovered({ acts, heldBack: [{ short: "ЗС", title: "Закон за собствеността", reason: "no-base" }] })).toEqual({ shown: 2, known: 3, other: 1 });
  });
});
