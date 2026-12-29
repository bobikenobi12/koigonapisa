// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/check-decree/route";
import { MAX_DECREE_CHARS, readDecree } from "@/lib/legal/decree";
import { openApi } from "@/lib/openapi";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/credential", () => ({ checkCredential: async () => ({ who: "U-0000000001", plan: "invite", limits: { perMinute: 600 } }) }));

const post = (text: string) =>
  POST(new Request("http://x/api/v1/check-decree", { method: "POST", headers: { "Content-Type": "application/json", "X-Api-Key": "k" }, body: JSON.stringify({ text }) }));

describe("one length limit for a decree", () => {
  it("the reader says when it stopped at the limit", () => {
    expect(readDecree("чл. 5 ".padEnd(MAX_DECREE_CHARS, "а"), [])!.truncated).toBe(false);
    expect(readDecree("чл. 5 ".padEnd(MAX_DECREE_CHARS + 1, "а"), [])!.truncated).toBe(true);
  });

  it("the API refuses a longer text instead of cutting it, and documents the same number", async () => {
    expect((await post("а".repeat(MAX_DECREE_CHARS))).status).toBe(200);
    expect((await post("а".repeat(MAX_DECREE_CHARS + 1))).status).toBe(413);
    expect(JSON.stringify(openApi("http://x", false))).toContain(`"maxLength":${MAX_DECREE_CHARS}`);
  });
});
