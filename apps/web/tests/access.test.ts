// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPO } from "./helpers";

vi.mock("server-only", () => ({}));
// before the modules read them
const dir = mkdtempSync(path.join(tmpdir(), "access-"));
const SECRET = "unit-only-not-a-secret-0000000000000000";
process.env.ACCOUNTS_DIR = dir;
process.env.LAWYER_SECRET = SECRET;
process.env.WEBAUTHN_ORIGIN = "http://localhost:3020";

import { GET as me } from "@/app/api/v1/me/route";
import { POST as start } from "@/app/api/v1/device/start/route";
import { DELETE as end, POST as take } from "@/app/api/v1/device/token/route";
import { POST as hook } from "@/app/api/test/[op]/route";
import type { Account } from "@/lib/accounts";
import { appCode } from "@/lib/codes";
import { checkCredential } from "@/lib/credential";
import { approveDevice, CODE_TTL, deviceList, newUserCode, readUserCode, revokeDevice, startDevice, takeToken, TOKEN_TTL } from "@/lib/devices";
import { accountsById, entitlement } from "@/lib/entitlement";
import { INVITES_FILE, redeemInvite } from "@/lib/invites";
import { drawsCheck } from "@/lib/page-budget";
import { fromThisSite, givePass, hasPass } from "@/lib/page-pass";
import { LIMITS, limited, limiters } from "@/lib/rate-limit";
import { StoreConflict, type Store } from "@/lib/store";
import { testHookSecret } from "@/lib/test-hook";
import { usageCounter } from "@/lib/usage";

const file = (id: string) => path.join(dir, `accounts/${id}.json`);
const read = (id: string) => JSON.parse(readFileSync(file(id), "utf8")) as Account;
let n = 0;
function person(access: boolean): string {
  const id = `U-${(++n).toString(16).padStart(10, "0")}`;
  mkdirSync(path.dirname(file(id)), { recursive: true });
  const a: Account = { v: 1, id, created: "2026-12-29", passkeys: [], name: `проба${n}`, ...(access ? { access: { on: true, plan: "invite", granted_at: "2026-12-29T00:00:00.000Z", source: "test" } } : {}) };
  writeFileSync(file(id), JSON.stringify(a));
  return id;
}
const script = (name: string, ...args: string[]) => execFileSync("node", [path.join(REPO, `scripts/${name}.mjs`), ...args], { encoding: "utf8", env: { ...process.env, ACCOUNTS_DIR: dir }, stdio: ["ignore", "pipe", "ignore"] }).trim();

const ask = (url: string, body?: object, headers: Record<string, string> = {}, method = body ? "POST" : "GET") =>
  new Request(`http://localhost:3020${url}`, { method, headers: { "Content-Type": "application/json", ...headers }, ...(body ? { body: JSON.stringify(body) } : {}) });
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
interface Started { device_code: string; user_code: string; verification_uri: string; verification_uri_complete: string; interval: number; expires_in: number }
const begin = async (client = "word", label = "Word на бюрото") => (await (await start(ask("/api/v1/device/start", { client, label }))).json()) as Started;
const poll = (device_code: string) => take(ask("/api/v1/device/token", { device_code }));
async function link(id: string): Promise<string> {
  const s = await begin();
  await approveDevice(readUserCode(s.user_code)!.code, id);
  return ((await (await poll(s.device_code)).json()) as { access_token: string }).access_token;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe("the two codes", () => {
  it("what an application shows is told from an invite code by its length, however it is typed", async () => {
    const s = await begin("gdocs");
    expect(appCode(` ${s.user_code.toLowerCase().replace("-", " ")} `)).toBe(s.user_code);
    for (const x of ["", "AAAA", "AAAA-AAAA-AAAA-AAAA", "AAAA-AAA0", "чл. 45"]) expect(appCode(x), x).toBeUndefined();
  });
});

describe("linking an application", () => {
  it("start, wait, confirm, take, use, end: the answers of the contract", async () => {
    const id = person(true);
    const s = await begin();
    expect(s).toMatchObject({ interval: 5, expires_in: 600, verification_uri: "http://localhost:3020/svurzhi", verification_uri_complete: `http://localhost:3020/svurzhi?code=${s.user_code}` });
    expect(s.user_code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const wait = await poll(s.device_code);
    expect([wait.status, await wait.json(), wait.headers.get("Retry-After")]).toEqual([428, { status: "pending" }, "5"]);

    expect(readUserCode(s.user_code)).toEqual({ code: s.user_code.replace("-", ""), client: "word" });
    await approveDevice(readUserCode(s.user_code)!.code, id);
    const res = await poll(s.device_code);
    const got = (await res.json()) as { access_token: string };
    expect(res.status).toBe(200);
    expect(got).toEqual({ access_token: expect.stringMatching(/^knd_/), token_type: "Bearer", expires_in: 90 * 86_400, plan: "invite" });
    expect(readFileSync(file(id), "utf8")).not.toContain(got.access_token);
    // asked again after a lost answer: the same, and still one application
    expect(await (await poll(s.device_code)).json()).toEqual(got);
    expect(deviceList(read(id))).toEqual([{ id: expect.any(String), client: "word", label: "Word на бюрото", last: new Date().toISOString().slice(0, 10) }]);

    const who = await me(ask("/api/v1/me", undefined, bearer(got.access_token)));
    expect(who.status).toBe(200);
    expect(await who.json()).toEqual({ access: true, plan: "invite", limits: { per_minute: 600, per_day: 20000 }, account: { handle: read(id).name } });

    expect((await end(ask("/api/v1/device/token", undefined, bearer(got.access_token), "DELETE"))).status).toBe(204);
    const after = await me(ask("/api/v1/me", undefined, bearer(got.access_token)));
    expect([after.status, ((await after.json()) as { error: string }).error]).toEqual([401, "invalid_token"]);
    expect((await end(ask("/api/v1/device/token", undefined, bearer(got.access_token), "DELETE"))).status).toBe(401);
    // the code cannot bring it back
    expect((await poll(s.device_code)).status).toBe(410);
  });

  it("without access: 403, until there is some", async () => {
    const id = person(false);
    const s = await begin("extension");
    await approveDevice(readUserCode(s.user_code)!.code, id);
    const no = await poll(s.device_code);
    expect([no.status, ((await no.json()) as { error: string }).error]).toEqual([403, "no_access"]);
    expect(read(id).devices).toBeUndefined();
    script("access", "grant", id);
    expect((await poll(s.device_code)).status).toBe(200);
  });

  it("a code expires, and one that is not ours is 410 as well", async () => {
    const s = await begin("gdocs");
    later(CODE_TTL + 1000);
    expect((await poll(s.device_code)).status).toBe(410);
    expect((await poll("x")).status).toBe(410);
    expect((await take(ask("/api/v1/device/token", {}))).status).toBe(400);
    later(CODE_TTL);
    expect(readUserCode(s.user_code)).toBeUndefined();
  });

  it("start takes only the three applications, and keeps a label to one short line", async () => {
    for (const body of [{}, { client: "excel" }, { client: "word", label: 5 }]) expect((await start(ask("/api/v1/device/start", body))).status).toBe(400);
    const id = person(true);
    const s = startDevice("word", `a\n\u0000b${"я".repeat(100)}`, SECRET);
    await approveDevice(readUserCode(s.user_code)!.code, id);
    await takeToken(s.device_code, SECRET);
    expect(deviceList(read(id))[0]!.label).toMatch(/^a bя+$/);
    expect(deviceList(read(id))[0]!.label!.length).toBe(60);
  });

  it("a code is read as people type it; a mistyped one is almost never another's", () => {
    const code = newUserCode("word", SECRET);
    expect(readUserCode(` ${code.slice(0, 4).toLowerCase()} – ${code.slice(4)} `)?.code).toBe(code);
    let read_ = 0;
    for (let i = 0; i < 2000; i++) if (readUserCode(Array.from({ length: 8 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join(""))) read_++;
    expect(read_).toBeLessThan(20);
  });

  it("use keeps a token alive, ninety days without use end it", async () => {
    const id = person(true);
    const t = await link(id);
    later(60 * 86_400_000);
    expect(await checkCredential(t)).toMatchObject({ who: id });
    await vi.waitFor(() => expect(Date.parse(read(id).devices![0]!.expires)).toBeGreaterThan(Date.now() + 89 * 86_400_000));
    later(60 * 86_400_000);
    expect(await checkCredential(t)).toMatchObject({ who: id });
    await vi.waitFor(() => expect(Date.parse(read(id).devices![0]!.expires)).toBeGreaterThan(Date.now() + 89 * 86_400_000));
    later(TOKEN_TTL + 1000);
    expect(await checkCredential(t)).toEqual({ status: 401, error: "invalid_token" });
  });

  it("a made-up token does not reach the store", async () => {
    const spy = vi.spyOn(accountsById, "read");
    for (const t of ["knd_", `knd_${"0".repeat(18)}${"A".repeat(65)}`]) expect(await checkCredential(t)).toEqual({ status: 401, error: "invalid_token" });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("access taken away stops within five minutes, on a server that knew the account", () => {
  it("by access.mjs: tokens and keys of the account", async () => {
    const id = person(true);
    const t = await link(id);
    const key = script("api-key", "mint", "--label", "Проба", "--account", id);
    later(6 * 60_000);
    expect(await checkCredential(t)).toMatchObject({ who: id, plan: "invite" });
    expect(await checkCredential(key)).toMatchObject({ who: id, plan: "invite" });
    script("access", "revoke", id);
    later(5 * 60_000);
    for (const c of [t, key]) expect(await checkCredential(c)).toEqual({ status: 403, error: "no_access" });
    expect(await entitlement(id)).toMatchObject({ access: false });
    script("access", "grant", id, "--per-minute", "7");
    later(5 * 60_000);
    expect(await checkCredential(t)).toMatchObject({ who: id, limits: { perMinute: 7 } });
  });

  it("one application, or all", async () => {
    const id = person(true);
    const [a, b] = [await link(id), await link(id)];
    const first = read(id).devices!.find((d) => a.includes(d.id))!.id;
    expect(await revokeDevice(id, first)).toBe(true);
    expect(await revokeDevice(id, first)).toBe(false);
    expect(await checkCredential(a)).toMatchObject({ status: 401 });
    expect(await checkCredential(b)).toMatchObject({ who: id });
    expect(await revokeDevice(id, "all")).toBe(true);
    expect(await checkCredential(b)).toMatchObject({ status: 401 });
  });

  it("an account that was deleted has nothing", async () => {
    expect(await entitlement("U-ffffffffff")).toMatchObject({ access: false });
    expect(await entitlement("../x")).toMatchObject({ access: false });
  });
});

describe("invite codes", () => {
  it("one account each; kept as a hash", async () => {
    const [x, y] = [person(false), person(false)];
    const code = script("invite", "mint", "--label", "За проба");
    expect(code).toMatch(/^([A-HJ-NP-Z2-9]{4}-){3}[A-HJ-NP-Z2-9]{4}$/);
    const kept = readFileSync(path.join(dir, INVITES_FILE), "utf8");
    expect(kept).toContain("За проба");
    for (const c of [code, code.replaceAll("-", "")]) expect(kept).not.toContain(c);
    expect(await redeemInvite(read(x), code.toLowerCase().replaceAll("-", " "))).toBe("ok");
    expect(await entitlement(x)).toMatchObject({ access: true, plan: "invite" });
    expect(await redeemInvite(read(y), code)).toBe("bad-code");
    expect(await entitlement(y)).toMatchObject({ access: false });
    expect(script("invite", "list")).toContain(`by ${x}`);
  });

  it("a wrong or a revoked one gives nothing", async () => {
    const id = person(false);
    const code = script("invite", "mint", "--label", "Отказан");
    script("invite", "revoke", script("invite", "list").split("\n").find((l) => l.includes("Отказан"))!.split("\t")[0]!);
    for (const c of [code, "", "AAAA-AAAA-AAAA-AAAA", "x".repeat(60)]) expect(await redeemInvite(read(id), c), c).toBe("bad-code");
  });

  it("two people at once with one code: one of them", async () => {
    const [x, y] = [person(false), person(false)];
    const code = script("invite", "mint", "--label", "Двама");
    const got = await Promise.all([redeemInvite(read(x), code), redeemInvite(read(y), code)]);
    expect(got.sort()).toEqual(["bad-code", "ok"]);
  });

  it("does not give back what was taken away", async () => {
    const id = person(false);
    const code = script("invite", "mint", "--label", "Назад");
    await redeemInvite(read(id), code);
    script("access", "revoke", id);
    expect(await redeemInvite(read(id), code)).toBe("bad-code");
    expect(read(id).access!.on).toBe(false);
  });

  it("does not give back what was taken away after a grant in between", async () => {
    const id = person(false);
    const code = script("invite", "mint", "--label", "Пак назад");
    await redeemInvite(read(id), code);
    script("access", "revoke", id);
    script("access", "grant", id);
    script("access", "revoke", id, "--given");
    expect(await redeemInvite(read(id), code)).toBe("bad-code");
    // a new one does
    expect(await redeemInvite(read(id), script("invite", "mint", "--label", "Нов"))).toBe("ok");
    expect(await entitlement(id)).toMatchObject({ access: true });
  });

  it("a revoke blocks also whoever has no access, or lost it before there were blocks", async () => {
    const none = person(false);
    script("access", "revoke", none);
    const lost = person(true);
    writeFileSync(file(lost), JSON.stringify({ ...read(lost), access: { ...read(lost).access, on: false, revoked_at: "2026-12-29T00:00:00.000Z" } }));
    script("access", "revoke", lost);
    for (const id of [none, lost]) {
      expect(read(id).access).toMatchObject({ on: false, blocked: true });
      const code = script("invite", "mint", "--label", "Нов");
      expect(await redeemInvite(read(id), code)).toBe("bad-code");
      script("access", "unblock", id);
      expect(await redeemInvite(read(id), code)).toBe("ok");
    }
  });

  it("finishes what was begun when the first answer was lost, once; a use from before accounts noted their codes is finished", async () => {
    const id = person(false);
    const code = script("invite", "mint", "--label", "Прекъснат");
    const all = () => JSON.parse(readFileSync(path.join(dir, INVITES_FILE), "utf8")) as { codes: Record<string, { label: string; used?: object }> };
    await redeemInvite(read(id), code);
    const { access: _access, codes: _codes, ...unfinished } = read(id);
    void _access, _codes;
    writeFileSync(file(id), JSON.stringify(unfinished));
    expect(await redeemInvite(read(id), code)).toBe("ok");
    script("access", "revoke", id);
    expect(await redeemInvite(read(id), code)).toBe("bad-code");

    const old = person(false);
    const before = script("invite", "mint", "--label", "Отпреди");
    const f = all();
    Object.values(f.codes).find((c) => c.label === "Отпреди")!.used = { account: old, at: "2026-12-29T00:00:00.000Z" };
    writeFileSync(path.join(dir, INVITES_FILE), JSON.stringify(f));
    expect(await redeemInvite(read(old), before)).toBe("bad-code");
  });
});

describe("who may use a closed endpoint", () => {
  const closed = limited({ name: "c", perMinute: 100, ownPage: true }, () => Response.json({}), limiters());
  const only = limited({ name: "k", perMinute: 100, keyOnly: true }, () => Response.json({}), limiters());
  const own = { "Sec-Fetch-Site": "same-origin" };
  const answer = async (h: typeof closed, headers: Record<string, string>) => (await h(ask("/api/v1/check", undefined, headers))).status;

  it("the site's own page, with its pass, and nobody else without a credential", async () => {
    expect(await answer(closed, { ...own, "X-Page": givePass() })).toBe(200);
    expect(await answer(closed, own)).toBe(401);
    expect(await answer(closed, { "X-Page": givePass() })).toBe(401);
    expect(await answer(closed, { "X-Page": givePass(), "Sec-Fetch-Site": "cross-site", Origin: "https://docs.google.com" })).toBe(401);
    expect(await answer(closed, {})).toBe(401);
    expect(await answer(only, { ...own, "X-Page": givePass() })).toBe(401);
  });

  it("a check drawn on the server is counted, however its address is written", () => {
    const q = new URLSearchParams("q=x");
    for (const p of ["/proveri", "/proveri/", "/bg/proveri", "/prov%65ri", "/PROVERI"]) expect(drawsCheck(p, q), p).toBe(true);
    expect(drawsCheck("/proveri", new URLSearchParams("q=&q=x"))).toBe(true);
    for (const [p, s] of [["/proveri", ""], ["/proveri", "q="], ["/proveri/np", "q=x"], ["/%E0%A4%A", "q=x"]] as const) expect(drawsCheck(p, new URLSearchParams(s)), `${p}?${s}`).toBe(false);
  });

  it("a pass ends, and cannot be made up", () => {
    const pass = givePass();
    expect(hasPass(new Headers({ ...own, "X-Page": pass }))).toBe(true);
    expect(hasPass(new Headers({ ...own, "X-Page": "x" }))).toBe(false);
    later(3 * 3_600_000);
    expect(hasPass(new Headers({ ...own, "X-Page": pass }))).toBe(false);
    expect(fromThisSite(new Headers({ "Sec-Fetch-Site": "none" }))).toBe(false);
  });

  it("a token with access, without, ended, and a made-up key", async () => {
    const id = person(true);
    const t = await link(id);
    for (const h of [closed, only]) expect(await answer(h, bearer(t))).toBe(200);
    script("access", "revoke", id);
    accountsById.forget(id);
    expect(await answer(closed, bearer(t))).toBe(403);
    // a good pass does not cover for a bad credential
    expect(await answer(closed, { ...own, "X-Page": givePass(), "X-Api-Key": "bogus" })).toBe(401);
  });

  it("a key of an account that is not there, or was not a minute ago, is good but opens nothing yet", async () => {
    const id = person(true);
    const key = script("api-key", "mint", "--label", "Рано", "--account", id);
    const kept = readFileSync(file(id), "utf8");
    rmSync(file(id));
    accountsById.forget(id);
    // past every hour an earlier test set the clock to: the keys are read anew
    later(3_600_000);
    expect(await checkCredential(key)).toEqual({ status: 403, error: "no_access" });
    writeFileSync(file(id), kept);
    later(6000);
    expect(await checkCredential(key)).toMatchObject({ who: id });
  });

  it("an address cannot get a new budget by naming another in X-Forwarded-For", async () => {
    const h = limited({ name: "x", perMinute: 3, ownPage: true }, () => Response.json({}), limiters());
    const pass = givePass();
    const got = [];
    // what the client claims comes first, the address the ingress saw last
    for (let i = 0; i < 5; i++) got.push(await answer(h, { ...own, "X-Page": pass, "X-Forwarded-For": `203.0.113.${i}, 198.51.100.${i}, 84.40.1.2`, "X-Real-IP": `203.0.113.${i}` }));
    expect(got).toEqual([200, 200, 200, 429, 429]);
    // the same through a route itself
    const from = (i: number) => start(ask("/api/v1/device/start", { client: "word" }, { "X-Forwarded-For": `203.0.113.${i}, 84.40.1.3` }));
    const codes = [];
    for (let i = 0; i <= LIMITS.deviceStart.perMinute; i++) codes.push((await from(i)).status);
    expect(codes.slice(0, -1).every((c) => c === 200)).toBe(true);
    expect(codes.at(-1)).toBe(429);
    expect((await start(ask("/api/v1/device/start", { client: "word" }, { "X-Forwarded-For": "84.40.1.4" }))).status).toBe(200);
  });

  it("the account has one budget over every endpoint", async () => {
    const id = person(false);
    script("access", "grant", id, "--per-minute", "3");
    const by = limiters();
    const [a, b] = ["a", "b"].map((name) => limited({ name, perMinute: 100, keyOnly: true }, () => Response.json({}), by));
    const t = await link(id);
    const got = [];
    for (const h of [a!, b!, a!, b!]) got.push(await answer(h, bearer(t)));
    expect(got).toEqual([200, 200, 200, 429]);
  });

  it("the check endpoints ask for it", () => {
    expect(LIMITS.check.ownPage && LIMITS.checkDecree.ownPage && LIMITS.mcp.keyOnly && LIMITS.me.keyOnly).toBe(true);
  });
});

describe("requests counted by day", () => {
  function shelf() {
    const files = new Map<string, { data: unknown; sha: string }>();
    let v = 0;
    const s = {
      get: async (k: string) => structuredClone(files.get(k)),
      put: async (k: string, data: unknown, sha?: string) => {
        if (files.get(k)?.sha !== sha) throw new StoreConflict();
        files.set(k, { data: structuredClone(data), sha: String(++v) });
        return String(v);
      },
    };
    return { files, store: s as unknown as Store };
  }

  it("two servers hold one budget once each has told the file", async () => {
    const { files, store } = shelf();
    let now = Date.parse("2026-12-29T10:00:00Z");
    const [a, b] = [usageCounter(() => store, () => now), usageCounter(() => store, () => now)];
    for (let i = 0; i < 6; i++) expect(await a.take(["U-1", "key:x"], 10)).toBe(true);
    await a.flush();
    for (let i = 0; i < 4; i++) expect(await b.take(["U-1"], 10)).toBe(true);
    expect(await b.take(["U-1"], 10)).toBe(false);
    await b.flush();
    expect(files.get("usage/2026-12-29.json")!.data).toEqual({ v: 1, counts: { "U-1": 10, "key:x": 6 } });
    now = Date.parse("2026-12-30T00:00:01Z");
    expect(await b.take(["U-1"], 10)).toBe(true);
  });

  it("a store that does not answer loses nothing and stops nobody", async () => {
    const { files, store } = shelf();
    let up = false;
    const c = usageCounter(() => (up ? store : undefined), () => Date.parse("2026-12-29T10:00:00Z"));
    expect(await c.take(["U-2"], 10)).toBe(true);
    await c.flush();
    up = true;
    await c.flush();
    expect(Object.values((files.get("usage/2026-12-29.json")!.data as { counts: object }).counts)).toEqual([1]);
  });
});

describe("the address for tests", () => {
  const S = "x".repeat(40);
  it("does not exist on production, whatever is set", () => {
    for (const env of [{}, { WEBAUTHN_ORIGIN: "https://koigonapisa.bg" }, { WEBAUTHN_ORIGIN: "https://www.koigonapisa.bg" }, { WEBAUTHN_ORIGIN: "https://staging.example", WEBAUTHN_RP_ID: "koigonapisa.bg" }]) {
      expect(testHookSecret({ TEST_HOOK_SECRET: S, ...env } as unknown as NodeJS.ProcessEnv), JSON.stringify(env)).toBeUndefined();
    }
    expect(testHookSecret({ TEST_HOOK_SECRET: S, WEBAUTHN_ORIGIN: "https://staging.example" } as unknown as NodeJS.ProcessEnv)).toBe(S);
    expect(testHookSecret({ TEST_HOOK_SECRET: "short", WEBAUTHN_ORIGIN: "https://staging.example" } as unknown as NodeJS.ProcessEnv)).toBeUndefined();
  });

  it("answers 404 there, and to a wrong secret", async () => {
    const go = (headers: Record<string, string>) => hook(ask("/api/test/access", { account: "test-with-access" }, headers), { params: Promise.resolve({ op: "access" }) });
    expect((await go({ "X-Test-Secret": S })).status).toBe(404);
    process.env.TEST_HOOK_SECRET = S;
    try {
      expect((await go({})).status).toBe(404);
      expect((await go({ "X-Test-Secret": `${S}y` })).status).toBe(404);
      expect((await go({ "X-Test-Secret": S })).status).toBe(200);
      process.env.WEBAUTHN_ORIGIN = "https://koigonapisa.bg";
      expect((await go({ "X-Test-Secret": S })).status).toBe(404);
      expect(existsSync(file("U-7e57000001"))).toBe(true);
    } finally {
      process.env.WEBAUTHN_ORIGIN = "http://localhost:3020";
      delete process.env.TEST_HOOK_SECRET;
    }
  });
});
