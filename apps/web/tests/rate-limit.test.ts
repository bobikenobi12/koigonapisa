// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { fileBudget } from "@/lib/file-budget";
import { clientKey, inForce, ingressClient, keyToken, LIMITS, limited, limiters, RateLimiter, TERMS_URL } from "@/lib/rate-limit";

const L = { name: "t", perMinute: 5 };

describe("RateLimiter", () => {
  it("allows the budget, then refuses until the window slides", () => {
    let now = 100_000; // window [60 s, 120 s)
    const rl = new RateLimiter(() => now);
    const got = Array.from({ length: 7 }, () => rl.take("a", 5).ok);
    expect(got).toEqual([true, true, true, true, true, false, false]);
    expect(rl.take("b", 5).ok).toBe(true); // other clients are unaffected
    now = 150_000; // next window, half elapsed: 5 * 0.5 = 2.5 of the previous still count
    expect(rl.take("a", 5).ok).toBe(true);
    expect(rl.take("a", 5).ok).toBe(true);
    expect(rl.take("a", 5).ok).toBe(false);
    now += 120_000;
    expect(rl.take("a", 5).remaining).toBe(4);
  });

  it("holds a sustained load to the budget per minute", () => {
    let now = 0;
    const rl = new RateLimiter(() => now);
    let ok = 0;
    // 10 requests a second for 10 minutes.
    for (let i = 0; i < 6000; i++) {
      now = i * 100;
      if (rl.take("x", 60).ok) ok++;
    }
    expect(ok).toBeGreaterThanOrEqual(10 * 60 - 60);
    expect(ok).toBeLessThanOrEqual(10 * 60 + 60);
  });
});

describe("Retry-After is the truth", () => {
  it.each([1, 2, 5, 60])("a client that waits as told is let in (budget %i)", (max) => {
    for (const begin of [0, 13_000, 59_000]) {
      let now = 600_000 + begin;
      const rl = new RateLimiter(() => now);
      for (let round = 0; round < 5; round++) {
        let r = rl.take("a", max);
        while (r.ok) r = rl.take("a", max);
        now += r.reset * 1000;
        expect(rl.take("a", max).ok, `budget ${max}, from ${begin}, round ${round}`).toBe(true);
      }
    }
  });
});

describe("budgets", () => {
  it("a server may set its own; what does not read as a budget is ignored", () => {
    expect(inForce(LIMITS.actFile, {})).toEqual({ name: "act-file", perMinute: 10, perDay: 200 });
    expect(inForce(LIMITS.actFile, { RATE_LIMIT_ACT_FILE: "20/500" })).toEqual({ name: "act-file", perMinute: 20, perDay: 500 });
    expect(inForce(LIMITS.actFile, { RATE_LIMIT_ACT_FILE: "600" })).toEqual({ name: "act-file", perMinute: 600 });
    for (const bad of ["", "0", "-1", "many", "0/5", "10/", "1e9"]) expect(inForce(LIMITS.actFile, { RATE_LIMIT_ACT_FILE: bad }), bad).toBe(LIMITS.actFile);
  });

  it("the day's budget holds when the minute's does not", async () => {
    let now = 0;
    const h = limited({ name: "t", perMinute: 5, perDay: 7 }, () => Response.json({}), limiters(() => now));
    const ask = () => h(new Request("https://x/api"));
    for (let i = 0; i < 5; i++) expect((await ask()).status).toBe(200);
    now = 180_000;
    for (let i = 0; i < 2; i++) expect((await ask()).status).toBe(200);
    const res = await ask();
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: string }).error).toContain("7 requests a day");
    expect(Number(res.headers.get("Retry-After"))).toBeGreaterThan(20 * 3600);
  });

  it("every prebuilt file has one, however its address is written; what counts itself is left alone", () => {
    expect(fileBudget("/api/v1/acts/zpp.json")).toBe(LIMITS.actFile);
    expect(fileBudget("/api/v1/acts/zpp%2Ejson")).toBe(LIMITS.actFile);
    expect(fileBudget("/api/v1/%61cts/zpp.json")).toBe(LIMITS.actFile);
    expect(fileBudget("/api/v1/graph.json")).toBe(LIMITS.graph);
    expect(fileBudget("/api/v1/index.json")).toBe(LIMITS.index);
    expect(fileBudget("/api/v1/findings/x--r1.json")).toBe(LIMITS.finding);
    for (const p of ["/api/v1/schema.json", "/api/v1/nothing", "/api/v1/%E0%A4%A", "/api/v1"]) expect(fileBudget(p), p).toBe(LIMITS.list);
    for (const p of ["acts", "findings", "search", "check", "check-decree", "digest"]) expect(fileBudget(`/api/v1/${p}`), p).toBeUndefined();
  });

  it("only a token of ours is a key", () => {
    expect(keyToken(new Headers({ authorization: "Bearer kn_x" }))).toBe("kn_x");
    expect(keyToken(new Headers({ "x-api-key": "kn_y" }))).toBe("kn_y");
    expect(keyToken(new Headers({ authorization: "Bearer someone-elses" }))).toBeUndefined();
    expect(keyToken(new Headers())).toBeUndefined();
  });
});

describe("limited", () => {
  // Whatever the client sent first, then the address the ingress appended (the one that counts).
  const req = (ip: string) => new Request("https://x/api", { headers: { "x-forwarded-for": `10.0.0.1, ${ip}` } });

  it("adds RateLimit headers and answers 429 with Retry-After past the budget", async () => {
    const h = limited(L, async () => Response.json({ ok: true }), limiters(() => 0));
    for (let i = 0; i < 5; i++) expect((await h(req("1.2.3.4"))).status).toBe(200);
    const res = await h(req("1.2.3.4"));
    expect(res.status).toBe(429);
    // 60 s to the next window, and 12 s more until one of the five has slid out of it
    expect(res.headers.get("Retry-After")).toBe("72");
    expect(res.headers.get("Link")).toContain(TERMS_URL);
    expect(await res.json()).toMatchObject({ terms: TERMS_URL, error: expect.stringContaining("Try again in 72 s") });
    expect(res.headers.get("RateLimit-Limit")).toBe("5");
    expect((await h(req("5.6.7.8"))).headers.get("RateLimit-Remaining")).toBe("4");
  });

  it("keys on the address the ingress appended, not on one the client sent", () => {
    expect(clientKey(req("9.9.9.9"))).toBe("9.9.9.9");
    expect(clientKey(new Request("https://x", { headers: { "x-forwarded-for": "6.6.6.6, 9.9.9.9" } }))).toBe("9.9.9.9");
    expect(clientKey(new Request("https://x"))).toBe("unknown");
  });
});

describe("ingressClient: the address the ingress appended", () => {
  it("is the last X-Forwarded-For entry, which a client can't forge", () => {
    expect(ingressClient("6.6.6.6, 9.9.9.9")).toBe("9.9.9.9");
    expect(ingressClient(" 9.9.9.9 ")).toBe("9.9.9.9");
    expect(ingressClient("", "8.8.8.8")).toBe("8.8.8.8");
    expect(ingressClient(null)).toBe("unknown");
  });
});
