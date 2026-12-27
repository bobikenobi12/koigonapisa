// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { citeState } from "@/lib/legal/cite-state";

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
});
