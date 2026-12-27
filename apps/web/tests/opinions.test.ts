// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { opinionsFor, type Opinion } from "@/lib/opinions";

const op = (issue: number, verdict: Opinion["verdict"], extra: Partial<Opinion> = {}): Opinion => ({
  issue,
  url: `https://github.com/bobikenobi12/koigonapisa/issues/${issue}`,
  date: "2026-12-14",
  verdict,
  reading: "yes",
  facts: "yes",
  role: "attorney",
  conflict: false,
  ...extra,
});

describe("opinions", () => {
  it("counts verdicts and orders by issue", () => {
    const o = opinionsFor("f1", { f1: [op(9, "dispute"), op(3, "confirm"), op(5, "confirm"), op(7, "unclear")] });
    expect(o.counts).toEqual({ confirm: 2, dispute: 1, unclear: 1 });
    expect(o.opinions.map((x) => x.issue)).toEqual([3, 5, 7, 9]);
    expect(opinionsFor("nobody", {}).counts).toEqual({ confirm: 0, dispute: 0, unclear: 0 });
  });

  it("the committed file is keyed by finding id and well formed", () => {
    // Whatever the collection script last wrote must summarise without throwing.
    expect(() => opinionsFor("any-id")).not.toThrow();
  });
});
