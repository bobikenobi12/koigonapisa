// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import { call, callAction, waitMinutes } from "@/lib/api-client";
import { Once } from "@/lib/once";

const on = { online: () => true };
const reply = (body: string, init?: ResponseInit) => async () => new Response(body, init);

describe("a request to our own API (lib/api-client.ts)", () => {
  it("gives back our JSON whatever the status, with Retry-After", async () => {
    expect(await call("/x", {}, { ...on, fetcher: reply('{"ok":true}') })).toEqual({ ok: true, status: 200, data: { ok: true } });
    expect(await call("/x", {}, { ...on, fetcher: reply('{"reason":"rate-limited"}', { status: 429, headers: { "Retry-After": "90" } }) })).toEqual({
      ok: true,
      status: 429,
      data: { reason: "rate-limited" },
      retryAfter: 90,
    });
  });

  it("a proxy's page is not an answer", async () => {
    expect(await call("/x", {}, { ...on, fetcher: reply("<html>", { status: 502 }) })).toEqual({ ok: false, reason: "server" });
    expect(await call("/x", {}, { ...on, fetcher: reply("slow down", { status: 429, headers: { "Retry-After": "5" } }) })).toEqual({ ok: false, reason: "rate-limited", retryAfter: 5 });
  });

  it("tells no connection, a broken one and a slow one apart", async () => {
    const fetcher = vi.fn();
    expect(await call("/x", {}, { online: () => false, fetcher })).toEqual({ ok: false, reason: "offline" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(await call("/x", {}, { ...on, fetcher: async () => { throw new TypeError("fetch failed"); } })).toEqual({ ok: false, reason: "network" });
    const hang: typeof fetch = (_u, init) => new Promise((_ok, fail) => init!.signal!.addEventListener("abort", () => fail(init!.signal!.reason)));
    expect(await call("/x", {}, { ...on, fetcher: hang, timeoutMs: 10 })).toEqual({ ok: false, reason: "timeout" });
  });

  it("a server action: its result, a lost reply, one that never comes", async () => {
    expect(await callAction(async () => 7, on)).toEqual({ ok: true, status: 200, data: 7 });
    expect(await callAction(async () => { throw new Error("fetch failed"); }, on)).toEqual({ ok: false, reason: "network" });
    expect(await callAction(() => new Promise(() => {}), { ...on, timeoutMs: 10 })).toEqual({ ok: false, reason: "timeout" });
    expect(await callAction(async () => 7, { online: () => false })).toEqual({ ok: false, reason: "offline" });
  });

  it("waits are told in whole minutes, never zero", () => {
    expect([1, 60, 61, 3600].map((s) => waitMinutes(s, 10))).toEqual([1, 1, 2, 60]);
    expect(waitMinutes(undefined, 10)).toBe(10);
  });
});

describe("doing a thing once (lib/once.ts)", () => {
  it("repeats give the first result; other content, or none to tell by, runs again", async () => {
    const once = new Once();
    let n = 0;
    const fn = async () => ++n;
    expect(await Promise.all([once.run("k", 1, fn), once.run("k", 1, fn)])).toEqual([1, 1]);
    expect(await once.run("k", 2, fn)).toBe(2);
    // back to the first content: a new decision, not a repeat
    expect(await once.run("k", 1, fn)).toBe(3);
    expect(await once.run(undefined, 1, fn)).toBe(4);
  });

  it("a failure is forgotten, and so is an old success", async () => {
    let t = 0;
    const once = new Once(1000, () => t);
    await expect(once.run("k", 1, async () => { throw new Error("down"); })).rejects.toThrow("down");
    expect(await once.run("k", 1, async () => "a")).toBe("a");
    t = 999;
    expect(await once.run("k", 1, async () => "b")).toBe("a");
    t = 1000;
    expect(await once.run("k", 1, async () => "b")).toBe("b");
  });
});
