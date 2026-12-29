// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getAct, getActsLight } from "@/lib/data";
import { follows, sendFollow } from "@/lib/watch-client";

const jar = new Map<string, string>();
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": "10.2.0.1" }),
}));

const SECRET = "test-secret-test-secret-test-secret-0000";
const ORIGIN = "https://koigonapisa.example.invalid";
const MAY = "U-00000000aa";
const NOT = "U-00000000bb";
const dir = mkdtempSync(path.join(tmpdir(), "kn-watches-"));
beforeAll(() => {
  Object.assign(process.env, { LAWYER_SECRET: SECRET, ACCOUNTS_DIR: dir, WEBAUTHN_ORIGIN: ORIGIN });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => jar.clear());

async function signIn(id: string, gen = 0) {
  const { store, update } = await import("@/lib/store");
  await update(store()!, `accounts/${id}.json`, () => ({ v: 1, id, created: "2026-12-29", passkeys: [], gen: 0, ...(id === MAY ? { access: { on: true, plan: "invite", granted_at: "2026-12-29T00:00:00.000Z", source: "test" } } : {}) }), "test");
  const { startAccountSession } = await import("@/lib/accounts");
  await startAccountSession({ a: id, g: gen }, SECRET);
}

const act = getActsLight()[0]!.summary.slug;
const unit = getAct(act)!.units.find((u) => u.path.length === 1 && u.path[0]!.t === "art")!.slug;
const post = async (body: unknown, origin = ORIGIN) => {
  const { POST } = await import("@/app/api/sledeni/route");
  const res = await POST(new Request(`${ORIGIN}/api/sledeni`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) }));
  return [res.status, await res.json()] as const;
};
const get = async () => {
  const { GET } = await import("@/app/api/sledeni/route");
  const res = await GET();
  return [res.status, await res.json()] as const;
};

describe("/api/sledeni", () => {
  it("follow, follow again, stop", async () => {
    await signIn(MAY);
    expect(await get()).toEqual([200, { ok: true, items: [] }]);
    for (let i = 0; i < 2; i++) expect(await post({ op: "follow", act, slug: unit })).toEqual([200, { ok: true }]);
    expect(await post({ op: "follow", act, slug: "" })).toEqual([200, { ok: true }]);
    expect(await get()).toEqual([200, { ok: true, items: [{ act, slug: unit }, { act, slug: "" }] }]);
    expect(await post({ op: "unfollow", act, slug: unit })).toEqual([200, { ok: true }]);
    expect(await post({ op: "unfollow", act, slug: unit })).toEqual([200, { ok: true }]);
    expect(await get()).toEqual([200, { ok: true, items: [{ act, slug: "" }] }]);
  });

  it("nobody, somebody without access, a session of before a passkey was removed", async () => {
    expect((await get())[0]).toBe(401);
    expect((await post({ op: "follow", act, slug: "" }))[0]).toBe(401);
    await signIn(NOT);
    expect((await get())[0]).toBe(403);
    expect((await post({ op: "follow", act, slug: "" }))[0]).toBe(403);
    await signIn(MAY, 1);
    expect((await get())[0]).toBe(401);
  });

  it("another origin, no such place, a place outside the store's folder", async () => {
    await signIn(MAY);
    expect((await post({ op: "follow", act, slug: "" }, "https://evil.example"))[0]).toBe(403);
    for (const slug of ["chl-99999", "glava-1"]) expect((await post({ op: "follow", act, slug }))[0]).toBe(404);
    expect((await post({ op: "follow", act: "nyama", slug: "" }))[0]).toBe(404);
    expect((await post({ op: "follow", act: "../x", slug: "" }))[0]).toBe(400);
  });

  it("the limit is of the plan, and is met only by what is new", async () => {
    await signIn(MAY);
    const file = path.join(dir, `watches/${MAY}.json`);
    writeFileSync(file, JSON.stringify({ v: 1, id: MAY, items: [{ act, slug: "", since: "2026-12-28" }, ...Array.from({ length: 199 }, (_, i) => ({ act, slug: `chl-${9000 + i}`, since: "2026-12-28" }))] }));
    expect(await post({ op: "follow", act, slug: unit })).toEqual([409, { ok: false, reason: "limit" }]);
    expect((await post({ op: "follow", act, slug: "" }))[0]).toBe(200);
    expect((await post({ op: "unfollow", act, slug: "chl-9000" }))[0]).toBe(200);
    expect((await post({ op: "follow", act, slug: unit }))[0]).toBe(200);
    expect(JSON.parse(readFileSync(file, "utf8")).items).toHaveLength(200);
  });

  it("the list goes with the account", async () => {
    await signIn(MAY);
    await post({ op: "follow", act, slug: "" });
    const { deleteAccount } = await import("@/lib/accounts");
    expect(await deleteAccount()).toBe(true);
    const { store } = await import("@/lib/store");
    expect(await store()!.get(`watches/${MAY}.json`)).toBeUndefined();
  });
});

describe("the buttons' client", () => {
  const reply = (status: number, body: object, headers = {}) => ({ fetcher: (async () => Response.json(body, { status, headers })) as typeof fetch, online: () => true });

  it("knows whether the place is followed, or that it could not ask", async () => {
    const r = reply(200, { ok: true, items: [{ act: "a", slug: "chl-1" }] });
    expect(await follows("a", "chl-1", r)).toBe(true);
    expect(await follows("a", "", r)).toBe(false);
    expect(await follows("a", "", reply(503, { ok: false, reason: "upstream-error" }))).toBeUndefined();
  });

  it("says why it did not work", async () => {
    const op = { op: "follow", act: "a", slug: "" } as const;
    expect(await sendFollow(op, reply(200, { ok: true }))).toBeUndefined();
    expect(await sendFollow(op, reply(409, { ok: false, reason: "limit" }))).toEqual({ reason: "limit" });
    expect(await sendFollow(op, reply(403, { ok: false, reason: "no-access" }))).toEqual({ reason: "signed-out" });
    expect(await sendFollow(op, reply(429, { ok: false, reason: "rate-limited" }, { "Retry-After": "30" }))).toEqual({ reason: "rate", retryAfter: 30 });
    expect(await sendFollow(op, reply(502, { ok: false, reason: "upstream-error" }))).toEqual({ reason: "failed" });
    expect(await sendFollow(op, { online: () => false })).toEqual({ reason: "offline" });
  });
});
