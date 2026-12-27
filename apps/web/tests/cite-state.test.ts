// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { splitRuns } from "@/lib/legal/highlight";
import { citeState, worstFirst } from "@/lib/legal/cite-state";

describe("how a citation is drawn", () => {
  it("only a judged reference is drawn as working or not", () => {
    expect(citeState("ok")).toBe("live");
    expect(citeState("defect", { kind: "repealed" })).toBe("repealed");
    expect(citeState("defect", { kind: "ks-voided" })).toBe("voided");
    for (const m of ["scope", "unchecked", "deliberate"] as const) expect(citeState(m), m).toBeUndefined();
  });
  it("„За проверка“ is never drawn as not working", () => {
    expect(citeState("signal", { kind: "repealed" })).toBe("unknown");
  });
  it("words that name several provisions are drawn as the one that does not work", () => {
    const quote = "чл. 189, ал. 1 – 3 и ал. 13 – 16";
    const marks = worstFirst([{ mark: "ok" as const, n: 1 }, { mark: "signal" as const, n: 2 }, { mark: "defect" as const, n: 13 }, { mark: "ok" as const, n: 14 }]);
    expect(marks.map((m) => m.n)).toEqual([13, 2, 1, 14]);
    const runs = splitRuns(`по ${quote}.`, marks.map((mark) => ({ quote, mark })));
    expect(runs.filter((r) => r.mark).map((r) => r.mark!.n)).toEqual([13]);
  });
});
