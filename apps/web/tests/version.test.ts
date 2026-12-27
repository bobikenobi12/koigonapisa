// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/version/route";

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/version", () => {
  it("names the commit of the image, never kept by a cache", async () => {
    const rev = "819ec749153d17830ffdf742caf957375dbaa0b6";
    vi.stubEnv("SOURCE_REV", rev);
    const res = GET();
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ rev });
  });
  it("says null when the build did not say, and shows nothing else that was put there", async () => {
    vi.stubEnv("SOURCE_REV", undefined);
    expect(await GET().json()).toEqual({ rev: null });
    vi.stubEnv("SOURCE_REV", "not a commit");
    expect(await GET().json()).toEqual({ rev: null });
  });
});
