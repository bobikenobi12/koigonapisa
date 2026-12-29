// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it, vi } from "vitest";
import { mayReadBulk } from "@/lib/bulk-access";
import { bulk, fileBudget } from "@/lib/file-budget";
import { own, pageBudget, tooMany } from "@/lib/page-budget";
import { TRAINING_CRAWLERS, trainingCrawler } from "@/lib/crawlers";
import { verifiedSearchBot, type Dns } from "@/lib/search-bots";
import { clientKey, inForce, ingressClient, keyToken, LIMITS, limited, limiters, LIMITS_URL, RateLimiter } from "@/lib/rate-limit";

vi.mock("server-only", () => ({}));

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
    for (const p of ["acts", "findings", "search", "check", "check-decree", "digest", "me", "device/start", "device/token"]) expect(fileBudget(`/api/v1/${p}`), p).toBeUndefined();
  });

  it("whatever is sent as a key or a token is taken for one, to be refused if it is not", () => {
    expect(keyToken(new Headers({ authorization: "Bearer kn_x" }))).toBe("kn_x");
    expect(keyToken(new Headers({ "x-api-key": "kn_y" }))).toBe("kn_y");
    expect(keyToken(new Headers({ authorization: "Bearer someone-elses" }))).toBe("someone-elses");
    expect(keyToken(new Headers({ "x-api-key": "bogus" }))).toBe("bogus");
    expect(keyToken(new Headers({ authorization: "Basic eDp5" }))).toBeUndefined();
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
    const { error } = (await res.json()) as { error: string };
    expect(error).toContain("Try again in 72 s");
    expect(error).toContain(LIMITS_URL);
    expect(res.headers.get("RateLimit-Limit")).toBe("5");
    expect((await h(req("5.6.7.8"))).headers.get("RateLimit-Remaining")).toBe("4");
  });

  it("keys on the address the ingress appended, not on one the client sent", () => {
    expect(clientKey(req("9.9.9.9"))).toBe("9.9.9.9");
    expect(clientKey(new Request("https://x", { headers: { "x-forwarded-for": "6.6.6.6, 9.9.9.9" } }))).toBe("9.9.9.9");
    expect(clientKey(new Request("https://x"))).toBe("unknown");
  });
});

describe("the data in bulk, and the budget of the pages", () => {
  it("the whole files and the Markdown of an act's texts, however written; a problem's own stay open", () => {
    for (const p of ["/api/v1/index.json", "/api/v1/graph.json", "/api/v1/acts/zpp.json", "/api/v1/%61cts/zpp%2Ejson", "/akt/zpp.md", "/akt/zpp/chl-5/al-1.md", "/en/akt/zpp.md", "/akt/zpp%2Emd", "/AKT/zpp.MD", "/md/bg/akt/zpp", "/llms-full.txt"]) expect(bulk(p), p).toBe(true);
    for (const p of ["/api/v1/acts", "/api/v1/check", "/api/v1/findings/x.json", "/nahodka/x--r1.md", "/md/bg/nahodka/x--r1", "/akt/zpp", "/llms.txt", "/%E0%A4%A"]) expect(bulk(p), p).toBe(false);
  });

  it("is for nobody without a key", async () => {
    expect(await mayReadBulk(new Request("https://x/"))).toBe(false);
    expect(await mayReadBulk(new Request("https://x/", { headers: { "x-api-key": "made up" } }))).toBe(false);
  });

  it("an act's text and a provision have their own budgets, the rest of the site none", () => {
    for (const p of ["/akt/zpp", "/akt/zpp/", "/en/akt/zpp", "/akt/zpp/den/2015-01-01", "/akt/zpp/chast/3", "/%61kt/zpp", "/akt/zpp/tekst"]) expect(pageBudget(p), p).toBe(LIMITS.actPage);
    for (const p of ["/akt/zpp/chl-5", "/akt/zpp/chl-5/al-1", "/akt/zpp/izmenenia/2020-5", "/akt/zpp/den/2015-01-01/chl-5"]) expect(pageBudget(p), p).toBe(LIMITS.provisionPage);
    for (const p of ["/", "/aktove", "/nahodka/x--r1", "/akt/zpp/opengraph-image"]) expect(pageBudget(p), p).toBeUndefined();
    for (const a of ["unknown", "::1", "127.0.0.1", "::ffff:127.0.0.1", "172.17.0.1"]) expect(own(a), a).toBe(true);
    for (const a of ["84.40.1.2", "172.32.0.1", "2a01::1"]) expect(own(a), a).toBe(false);
    // the whole text on one page, by every address that leads to it
    const whole = new URLSearchParams("den=2015-01-01&chast=vsichki");
    for (const p of ["/akt/zpp", "/akt/zpp/", "/bg/akt/zpp", "/%61kt/zpp", "/akt/zpp/tekst", "/akt/zpp/den/2015-01-01"]) expect(pageBudget(p, whole), p).toBe(LIMITS.wholeAct);
    for (const p of ["/akt/zpp/chast/vsichki", "/bg/akt/zpp/den/2015-01-01/chast/vsichki"]) expect(pageBudget(p), p).toBe(LIMITS.wholeAct);
    expect(pageBudget("/akt/zpp", new URLSearchParams("chast=3"))).toBe(LIMITS.actPage);
    expect(LIMITS.wholeAct).toMatchObject({ perMinute: 6, perDay: 40 });
    expect(tooMany(61)).toContain("след 2 мин");
    expect(tooMany(7300)).toContain("след 3 ч");
  });

  it("training crawlers by their own names; search engines, assistants and browsers are none", () => {
    for (const n of TRAINING_CRAWLERS) expect(trainingCrawler(`Mozilla/5.0 (compatible; ${n}/1.2; +https://example.org)`), n).toBe(true);
    for (const ua of ["Mozilla/5.0 (compatible; Googlebot/2.1)", "Mozilla/5.0 (compatible; bingbot/2.0)", "ChatGPT-User/1.0", "Claude-User/1.0", "OAI-SearchBot/1.0", "Mozilla/5.0 (Macintosh) Safari/605.1.15 (Applebot/0.1)", null]) expect(trainingCrawler(ua), String(ua)).toBe(false);
  });

  it("a search engine is the one its DNS says, not the one it calls itself", async () => {
    const dns = (name: string, address: string): Dns => ({ reverse: async () => [name], forward: async () => [address] });
    const google = "Mozilla/5.0 (compatible; Googlebot/2.1)";
    expect(await verifiedSearchBot(google, "66.249.66.1", dns("crawl-66-249-66-1.googlebot.com", "66.249.66.1"))).toBe(true);
    expect(await verifiedSearchBot(google, "203.0.113.1", dns("host.example.org", "203.0.113.1"))).toBe(false);
    expect(await verifiedSearchBot(google, "203.0.113.2", dns("crawl.googlebot.com", "66.249.66.1"))).toBe(false);
    expect(await verifiedSearchBot(google, "203.0.113.3", dns("googlebot.com.example.org", "203.0.113.3"))).toBe(false);
    expect(await verifiedSearchBot("curl/8", "66.249.66.2", dns("x.googlebot.com", "66.249.66.2"))).toBe(false);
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
