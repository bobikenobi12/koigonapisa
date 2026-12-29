// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { believe, loadWho, runOp, type Who } from "@/lib/account-client";
import type { AccountView } from "@/lib/account-view";
import { ceremony, creationOptions, domReason, mayHaveChanged, requestOptions } from "@/lib/passkey-client";
import bg from "@/messages/bg.json";
import { FakeAuthenticator } from "./fake-authenticator";

// the profile dialog against the real routes: what the browser does, with a software passkey
const jar = new Map<string, string>();
let n = 0;
let ip: string | undefined;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/lawyer-data", () => ({ REGISTRY: {}, VERDICTS: [] }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": ip ?? `10.2.${Math.floor(++n / 250)}.${n % 250}` }),
}));

const ORIGIN = "https://zakon.example.invalid";
const RP = "zakon.example.invalid";
const dir = mkdtempSync(path.join(tmpdir(), "kn-profile-"));
beforeAll(() => {
  process.env.LAWYER_SECRET = "test-secret-test-secret-test-secret-0000";
  process.env.ACCOUNTS_DIR = dir;
  process.env.WEBAUTHN_ORIGIN = ORIGIN;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => jar.clear());

const online = () => true;
/** The browser's fetch, answered by the route handlers themselves. */
const site: typeof fetch = async (url, init) => {
  const req = new Request(`${ORIGIN}${url}`, { ...init, signal: undefined, headers: { ...(init?.headers as Record<string, string>), origin: ORIGIN } });
  if (url === "/api/account/passkey") return (await import("@/app/api/account/passkey/route")).POST(req);
  const route = await import("@/app/api/account/route");
  return req.method === "POST" ? route.POST(req) : route.GET();
};
/** Does the work and loses the reply: the request number `at` and only it. */
const losing = (at: number): typeof fetch => {
  let i = 0;
  return async (url, init) => {
    const res = await site(url, init);
    if (++i === at) throw new TypeError("network");
    return res;
  };
};
const broken: typeof fetch = async () => {
  throw new TypeError("network");
};
const opts = { fetcher: site, online };

const buf = (s: string) => new Uint8Array(Buffer.from(s, "base64url")).buffer;
const text = (b: BufferSource) => Buffer.from(b as Uint8Array).toString("base64url");

/** navigator.credentials over the software passkey; refuses what a real browser would refuse. */
function device(auth = new FakeAuthenticator(), user = { handle: "" }) {
  const seen: { verification?: string }[] = [];
  return {
    seen,
    create: async ({ publicKey: o }: { publicKey: PublicKeyCredentialCreationOptions }) => {
      seen.push({ verification: o.authenticatorSelection?.userVerification });
      user.handle = text(o.user.id);
      const c = auth.create({ challenge: text(o.challenge), origin: ORIGIN, rpId: o.rp.id! });
      return { id: c.id, response: { clientDataJSON: buf(c.clientDataJSON), attestationObject: buf(c.attestationObject) } };
    },
    get: async ({ publicKey: o }: { publicKey: PublicKeyCredentialRequestOptions }) => {
      seen.push({ verification: o.userVerification });
      // a key with a PIN asks for it only when it is required
      const c = auth.get({ challenge: text(o.challenge), origin: ORIGIN, rpId: RP, userHandle: user.handle, flags: o.userVerification === "required" ? 0x05 : 0x01 });
      return { id: c.id, response: { clientDataJSON: buf(c.clientDataJSON), authenticatorData: buf(c.authenticatorData), signature: buf(c.signature), userHandle: buf(c.userHandle!) } };
    },
  };
}
const with_ = (d: ReturnType<typeof device>, fetcher: typeof fetch = site) => ({ credentials: d as never, supported: () => true, fetcher, online });
const viewOf = (w: Who): AccountView => {
  if (w.at !== "known") throw new Error(w.at);
  return w.view;
};
const accounts = () => {
  try {
    return readdirSync(path.join(dir, "accounts")).length;
  } catch {
    return 0;
  }
};

describe("a passkey in the browser (lib/passkey-client.ts)", () => {
  it("make a profile, sign out, sign in: user verification is asked for as the server requires it", async () => {
    const d = device();
    expect(await ceremony("create", with_(d))).toEqual({ ok: true });
    expect(viewOf(await loadWho(opts)).signedIn).toBe(true);
    expect((await runOp({ op: "sign-out" }, opts)).who).toMatchObject({ view: { signedIn: false } });
    expect(await ceremony("login", with_(d))).toEqual({ ok: true });
    expect(d.seen.map((s) => s.verification)).toEqual(["required", "required"]);
    expect(viewOf(await loadWho(opts)).signedIn).toBe(true);
  });

  it("the server's options are passed on, not rewritten", () => {
    expect(requestOptions({ challenge: "AAAA", rpId: RP, userVerification: "required", timeout: 5 })).toMatchObject({ rpId: RP, userVerification: "required", timeout: 5 });
    const c = creationOptions({ challenge: "AAAA", rp: { id: RP, name: "x" }, user: { id: "AAAA", name: "u", displayName: "u" }, pubKeyCredParams: [], authenticatorSelection: { userVerification: "required" }, excludeCredentials: [{ id: "BBBB" }] });
    expect(c.excludeCredentials).toHaveLength(1);
    expect(c.authenticatorSelection?.userVerification).toBe("required");
  });

  it("the browser's refusals are told apart, each with its text", async () => {
    const named = (name: string) => Object.assign(new Error(name), { name });
    const d = device();
    const why = async (name: string) => {
      const r = await ceremony("create", with_({ ...d, create: async () => Promise.reject(named(name)) }));
      return r.ok ? "" : r.reason;
    };
    expect(await why("NotAllowedError")).toBe("cancelled");
    expect(await why("InvalidStateError")).toBe("taken");
    expect(await why("NotSupportedError")).toBe("unsupported");
    expect(await why("ConstraintError")).toBe("verification");
    expect(await why("SecurityError")).toBe("failed");
    expect(domReason(undefined)).toBe("failed");
    for (const k of ["cancelled", "taken", "unsupported", "verification", "failed", "offline", "network", "timeout", "create-unsure", "expired", "unknown", "limit"]) expect(bg.account.errors, k).toHaveProperty(k);
    expect(await ceremony("login", { ...with_(d), supported: () => false })).toEqual({ ok: false, reason: "unsupported" });
  });

  it("offline or a broken connection is not „cancelled“", async () => {
    const d = device();
    expect(await ceremony("login", { ...with_(d), online: () => false })).toMatchObject({ reason: "offline" });
    expect(await ceremony("login", with_(d, broken))).toMatchObject({ reason: "network" });
    expect(d.seen).toEqual([]);
  });

  it("the reply to „Създайте профил“ was lost: sign in with the new key, do not make a second profile", async () => {
    const d = device();
    const before = accounts();
    const r = await ceremony("create", with_(d, losing(2)));
    expect(r).toMatchObject({ ok: false, reason: "create-unsure" });
    expect(mayHaveChanged("create-unsure")).toBe(true);
    expect(accounts()).toBe(before + 1);
    jar.clear();
    expect(await ceremony("login", with_(d))).toEqual({ ok: true });
  });

  it("over the limit: the wait comes with it", async () => {
    ip = "10.9.9.9";
    const d = device();
    let r = await ceremony("login", { ...with_(d), credentials: { get: async () => null, create: async () => null } });
    for (let i = 0; i < 40 && !r.ok && r.reason !== "rate-limited"; i++) r = await ceremony("login", { ...with_(d), credentials: { get: async () => null, create: async () => null } });
    ip = undefined;
    expect(r).toMatchObject({ reason: "rate-limited", retryAfter: expect.any(Number) });
  });

  it("adding a key after the session ended: signed out, not „no such profile“", async () => {
    expect(await ceremony("add", with_(device()))).toEqual({ ok: false, reason: "signed-out" });
  });
});

describe("the profile dialog (lib/account-client.ts)", () => {
  const known = (signedIn: boolean): Who => ({ at: "known", view: signedIn ? { signedIn: true, configured: true, id: "U-0123456789", passkeys: [], forum: false } : { signedIn: false, configured: true } });

  it("a check that failed is „unknown“, never „signed out“", async () => {
    await ceremony("create", with_(device()));
    expect(await loadWho({ ...opts, fetcher: broken })).toEqual({ at: "unknown" });
    expect(await loadWho({ online: () => false })).toEqual({ at: "unknown" });
    expect(await loadWho({ online, fetcher: async () => new Response("<html>", { status: 502 }) })).toEqual({ at: "unknown" });
    expect(await loadWho({ online, fetcher: async () => Response.json({ ok: false, reason: "upstream-error" }, { status: 503 }) })).toEqual({ at: "unknown" });
  });

  it("asked too often: „unknown“ with the seconds to wait, not „signed out“", async () => {
    const busy: typeof fetch = async () => Response.json({ ok: false }, { status: 429, headers: { "Retry-After": "30" } });
    expect(await loadWho({ online, fetcher: busy })).toEqual({ at: "unknown", retryAfter: 30 });
    expect((await runOp({ op: "sign-out" }, { online, fetcher: busy })).note).toEqual({ key: "rate", retryAfter: 30 });
    expect(await ceremony("login", { ...with_(device()), fetcher: busy })).toEqual({ ok: false, reason: "rate-limited", retryAfter: 30 });
  });

  it("keeps what it knew when a look fails, but not after a change", () => {
    expect(believe(known(true), { at: "unknown" }, false)).toEqual(known(true));
    expect(believe(known(false), { at: "unknown" }, true)).toEqual({ at: "unknown" });
    expect(believe({ at: "loading" }, { at: "unknown" }, false)).toEqual({ at: "unknown" });
    expect(believe(known(false), known(true), false)).toEqual(known(true));
  });

  it("„изтрит“ only when the account is gone", async () => {
    await ceremony("create", with_(device()));
    const op = { op: "delete", confirm: true } as const;
    // never reached the server: still there
    let i = 0;
    const once: typeof fetch = (u, init) => (++i === 1 ? broken(u, init) : site(u, init));
    expect(await runOp(op, { fetcher: once, online })).toMatchObject({ note: { key: "notDeleted" }, who: { view: { signedIn: true } } });
    expect(await runOp(op, { fetcher: broken, online })).toMatchObject({ note: { key: "deleteUnsure" }, who: { at: "unknown" } });
    expect(await runOp(op, { fetcher: site, online: () => false })).toEqual({ note: { key: "offline" } });
    // done, the reply lost: looked at again, it is gone
    const cookie = jar.get("kn_session")!;
    const lostWithCookies: typeof fetch = async (u, init) => {
      if (init?.method !== "POST") return site(u, init);
      await site(u, init);
      jar.set("kn_session", cookie);
      throw new TypeError("network");
    };
    expect(await runOp(op, { fetcher: lostWithCookies, online })).toMatchObject({ note: { key: "deleted", good: true }, who: { view: { signedIn: false } } });
    // nobody signed in: nothing was deleted, and it does not say so
    const r = await runOp(op, opts);
    expect(r.note?.key).toBe("signedOut");
  });

  it("the last passkey stays, with the reason; a second one may go", async () => {
    const d = device();
    await ceremony("create", with_(d));
    const v = viewOf(await loadWho(opts));
    const id = v.signedIn ? v.passkeys[0]!.id : "";
    expect((await runOp({ op: "drop-passkey", id }, opts)).note).toEqual({ key: "lastPasskey" });
    expect(await ceremony("add", with_(device()))).toEqual({ ok: true });
    expect((await runOp({ op: "drop-passkey", id }, opts)).note).toEqual({ key: "passkeyRemoved", good: true });
  });

  it("a lawyer is asked before the last passkey goes", async () => {
    const { signInLawyer } = await import("@/lib/accounts");
    const d = device();
    await ceremony("create", with_(d));
    const v = viewOf(await loadWho(opts));
    if (!v.signedIn) throw new Error();
    await signInLawyer({ id: "L-0000000001", route: "advocate", holder: "H-0123456789abcdef" }, process.env.LAWYER_SECRET!, v.id);
    const id = v.passkeys[0]!.id;
    const asked = await runOp({ op: "drop-passkey", id }, opts);
    expect(asked).toMatchObject({ confirmPasskey: id });
    expect(asked.note).toBeUndefined();
    expect((await runOp({ op: "drop-passkey", id, confirm: true }, opts)).note?.key).toBe("passkeyRemoved");
  });

  it("every note has its Bulgarian text", () => {
    expect(Object.keys(bg.account.note).sort()).toEqual(["badCode", "connected", "deleteUnsure", "deleted", "deviceEnded", "failed", "lastPasskey", "name", "notDeleted", "offline", "passkeyRemoved", "rate", "saved", "signedOut"]);
  });
});
