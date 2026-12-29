// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/v1/check-decree/route";
import { MAX_DECREE_CHARS, readDecree, strippedReading } from "@/lib/legal/decree";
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

describe("`reading`, what the Word pane, the extension and the Docs add-on send (docs/ACCESS.md)", () => {
  const send = (body: object) => POST(new Request("http://x/api/v1/check-decree", { method: "POST", headers: { "Content-Type": "application/json", "X-Api-Key": "k" }, body: JSON.stringify(body) }));

  it("gets the answer the text gets", async () => {
    const reading = strippedReading(readDecree("На 01.03.2023 г. нарушил чл. 21, ал. 1 от ЗДвП", [])!);
    const res = await send({ reading });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { result: { type: string } }).result.type).toBe("decree");
  });

  it("in its smallest documented form too; a malformed one is 400", async () => {
    const path = [{ t: "art", n: 45 }];
    expect((await send({ reading: { citations: [{ raw: "чл. 45 от ЗЗД", path, actText: "ЗЗД" }], dates: [] }, date: "2024-01-01" })).status).toBe(200);
    for (const reading of [null, {}, { citations: [] }, { citations: [{ raw: "x", path: [] }], dates: [] }]) expect((await send({ reading })).status).toBe(400);
  });
});
