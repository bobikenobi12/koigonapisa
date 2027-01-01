// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
let address = "10.8.0.1";
let later: (() => Promise<void>)[] = [];
vi.mock("server-only", () => ({}));
vi.mock("@/lib/lawyer-data", () => ({ REGISTRY: {}, VERDICTS: [] }));
vi.mock("next/server", () => ({ after: (f: () => Promise<void>) => void later.push(f) }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": address }),
}));

const ORIGIN = "http://localhost:3020";
const CLIENT = "unit.apps.googleusercontent.invalid";
const dir = mkdtempSync(path.join(tmpdir(), "kn-google-"));
const [STORE, LETTERS] = [path.join(dir, "store"), path.join(dir, "letters")];
Object.assign(process.env, { LAWYER_SECRET: "unit-only-not-a-secret-0000000000000000", ACCOUNTS_DIR: STORE, LAWYER_DRY_RUN: LETTERS, WEBAUTHN_ORIGIN: ORIGIN });

// ---- Google, as far as we speak with it
const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const [google, stranger] = [pair(), pair()];
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
type Claims = Record<string, unknown>;
const jwt = (claims: Claims, head: object = { alg: "RS256", kid: "k1" }, key = google.privateKey) => {
  const body = `${b64(head)}.${b64(claims)}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
};
let token: (nonce: string) => string;
let asked: URLSearchParams | undefined;
let keysAsked = 0;
const claims = (nonce: string, o: Claims = {}): Claims => {
  const s = Math.floor(Date.now() / 1000);
  return { iss: "https://accounts.google.com", aud: CLIENT, azp: CLIENT, sub: "1001", email: "someone@gmail.com", email_verified: true, nonce, iat: s, exp: s + 3600, ...o };
};
vi.stubGlobal("fetch", async (url: string, init?: { body?: URLSearchParams }) => {
  if (url === "https://www.googleapis.com/oauth2/v3/certs") {
    keysAsked++;
    return Response.json({ keys: [{ ...google.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" }] }, { headers: { "Cache-Control": "public, max-age=3600" } });
  }
  if (url !== "https://oauth2.googleapis.com/token") throw new Error(`not expected: ${url}`);
  asked = init!.body;
  return Response.json({ access_token: "google-access-token", id_token: token(sentNonce) });
});

let sentNonce = "";
const start = async (back?: string) => {
  const { POST } = await import("@/app/api/account/google/route");
  const res = await POST(new Request(`${ORIGIN}/api/account/google`, { method: "POST", headers: { origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify({ back }) }));
  const data = (await res.json()) as { url?: string };
  const q = data.url ? new URL(data.url).searchParams : new URLSearchParams();
  sentNonce = q.get("nonce") ?? "";
  return { status: res.status, url: data.url, q };
};
const land = async (q: Record<string, string>) => {
  const { GET } = await import("@/app/api/account/google/callback/route");
  const res = await GET(new Request(`${ORIGIN}/api/account/google/callback?${new URLSearchParams(q)}`));
  return { status: res.status, to: res.headers.get("location")!.replace(ORIGIN, "") };
};
/** The whole way, with what Google says of the person. */
const through = async (o: Claims = {}, back?: string) => {
  token = (nonce) => jwt(claims(nonce, o));
  const { q } = await start(back);
  return (await land({ code: "code-1", state: q.get("state")! })).to;
};
const me = async () => (await (await import("@/lib/accounts")).currentAccount())?.id;
const mail = async (body: object) => {
  const { POST } = await import("@/app/api/account/email/route");
  later = [];
  const res = await POST(new Request(`${ORIGIN}/api/account/email`, { method: "POST", headers: { origin: ORIGIN, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  for (const f of later) await f();
  return res.status;
};
const codeTo = (to: string) => {
  const all = readdirSync(LETTERS).sort().map((f) => JSON.parse(readFileSync(path.join(LETTERS, f), "utf8")) as { to: string[]; text: string });
  return /^[A-Z2-9]{4}-[A-Z2-9]{4}$/m.exec(all.filter((m) => m.to.includes(to)).at(-1)!.text)![0];
};
const files = (folder: string) => (existsSync(path.join(STORE, folder)) ? readdirSync(path.join(STORE, folder)) : []);
const everything = () => ["accounts", "logins"].flatMap((d) => files(d).map((f) => f + readFileSync(path.join(STORE, d, f), "utf8"))).join("\n");
const PASSWORD = "вярна парола 42";
const member = async (email: string) => {
  await mail({ step: "sign-up", email, password: PASSWORD });
  await mail({ step: "confirm", code: codeTo(email) });
  const id = await me();
  jar.clear();
  return id;
};

let n = 0;
beforeEach(() => {
  jar.clear();
  address = `10.8.0.${++n}`;
  rmSync(STORE, { recursive: true, force: true });
  Object.assign(process.env, { SIGNUP_OPEN: "2026-12-01", GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: "unit-only-not-a-secret" });
  delete process.env.SIGNUP_ALLOW;
  delete (globalThis as { knLogin?: unknown }).knLogin;
  asked = undefined;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the way to Google", () => {
  it("asks who it is and nothing more, with state, nonce and PKCE", async () => {
    const { url, q } = await start();
    expect(url).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    expect(q.get("scope")).toBe("openid email");
    expect(q.get("redirect_uri")).toBe(`${ORIGIN}/api/account/google/callback`);
    expect(q.get("code_challenge_method")).toBe("S256");
    for (const k of ["state", "nonce", "code_challenge"]) expect(q.get(k)).toMatch(/^[\w-]{43}$/);
    token = (nonce) => jwt(claims(nonce));
    await land({ code: "code-1", state: q.get("state")! });
    expect(createHash("sha256").update(asked!.get("code_verifier")!).digest("base64url")).toBe(q.get("code_challenge"));
  });

  it("is not there without the client's id and secret", async () => {
    delete process.env.GOOGLE_CLIENT_SECRET;
    expect((await start()).status).toBe(404);
    const { loginOffer } = await import("@/lib/email-login");
    expect(loginOffer().google).toBe(false);
  });

  it("only from our own pages", async () => {
    const { POST } = await import("@/app/api/account/google/route");
    const res = await POST(new Request(`${ORIGIN}/api/account/google`, { method: "POST", headers: { origin: "https://example.invalid", "Content-Type": "application/json" }, body: "{}" }));
    expect(res.status).toBe(403);
  });
});

describe("back from Google", () => {
  it("a new profile on the plan `free`; the same one the next time; then on to where the person was going", async () => {
    expect(await through({}, "/svurzhi?code=ABCD-EFGH")).toMatch(/^\/svurzhi\?code=/);
    const id = await me();
    expect(id).toBeTruthy();
    expect(JSON.parse(readFileSync(path.join(STORE, "accounts", files("accounts")[0]!), "utf8"))).toMatchObject({ access: { on: true, plan: "free" } });
    jar.clear();
    expect(await through({}, "https://example.invalid/")).toBe("/vlizane");
    expect(await me()).toBe(id);
    expect(files("accounts")).toHaveLength(1);
  });

  it("keeps no address, no number of Google's and no token", async () => {
    await through();
    expect(everything()).not.toMatch(/gmail|someone|1001|google-access-token|eyJ/);
  });

  it("another state, no cookie, a second use: nobody is signed in", async () => {
    token = (nonce) => jwt(claims(nonce));
    const { q } = await start();
    const cookie = jar.get("kn_google")!;
    expect((await land({ code: "c", state: "x".repeat(43) })).to).toBe("/vlizane?google=failed");
    expect((await land({ code: "c", state: q.get("state")! })).to).toBe("/vlizane?google=failed");
    jar.set("kn_google", `${cookie.slice(0, -2)}xx`);
    expect((await land({ code: "c", state: q.get("state")! })).to).toBe("/vlizane?google=failed");
    expect(await me()).toBeUndefined();
    expect(asked).toBeUndefined();
  });

  it("the person said no: that is not an error", async () => {
    const { q } = await start("/dostup");
    expect((await land({ error: "access_denied", state: q.get("state")! })).to).toBe("/vlizane?kam=%2Fdostup&google=cancelled");
  });

  const hour = 3600;
  const bad: [string, (nonce: string) => string][] = [
    ["another nonce", () => jwt(claims("y".repeat(43)))],
    ["for another client", (x) => jwt(claims(x, { aud: "other" }))],
    ["given to another client", (x) => jwt(claims(x, { azp: "other" }))],
    ["from another issuer", (x) => jwt(claims(x, { iss: "https://accounts.example.invalid" }))],
    ["expired", (x) => jwt(claims(x, { iat: Date.now() / 1000 - 2 * hour, exp: Date.now() / 1000 - hour }))],
    ["an address Google has not checked", (x) => jwt(claims(x, { email_verified: false }))],
    ["no word whether it was checked", (x) => jwt(claims(x, { email_verified: undefined }))],
    ["no address", (x) => jwt(claims(x, { email: undefined }))],
    ["signed by somebody else", (x) => jwt(claims(x), undefined, stranger.privateKey)],
    ["a key Google does not have", (x) => jwt(claims(x), { alg: "RS256", kid: "k2" })],
    ["not signed", (x) => `${b64({ alg: "none", kid: "k1" })}.${b64(claims(x))}.`],
    ["signed with the public key as a password", (x) => jwt(claims(x), { alg: "HS256", kid: "k1" })],
    ["changed after it was signed", (x) => { const [h, , s] = jwt(claims(x)).split("."); return `${h}.${b64(claims(x, { email: "other@gmail.com" }))}.${s}`; }],
    ["not a token", () => "x"],
  ];
  it.each(bad)("refuses a token: %s", async (_, make) => {
    token = make;
    const { q } = await start();
    expect((await land({ code: "c", state: q.get("state")! })).to).toBe("/vlizane?google=failed");
    expect(await me()).toBeUndefined();
    expect(files("accounts")).toHaveLength(0);
  });

  it("a key nobody has does not make us ask Google each time", async () => {
    await through();
    const before = keysAsked;
    for (let i = 0; i < 3; i++) {
      token = (nonce) => jwt(claims(nonce), { alg: "RS256", kid: "k3" });
      const { q } = await start();
      await land({ code: "c", state: q.get("state")! });
    }
    expect(keysAsked - before).toBeLessThanOrEqual(1);
  });
});

describe("one person, one profile", () => {
  it("an address of Google's own opens the profile made with a password, and the password goes on working", async () => {
    const id = await member("ivan@gmail.com");
    expect(await through({ email: "Ivan@gmail.com", sub: "7" })).toBe("/vlizane");
    expect(await me()).toBe(id);
    jar.clear();
    expect(await mail({ step: "sign-in", email: "ivan@gmail.com", password: PASSWORD })).toBe(200);
    expect(await me()).toBe(id);
  });

  it("does not make anyone a lawyer, also when the account is one", async () => {
    await through();
    const id = (await me())!;
    const { signInLawyer } = await import("@/lib/accounts");
    const { currentSession } = await import("@/lib/lawyer-session");
    await signInLawyer({ id: "L-00000000f1", route: "advocate", holder: "H-00000000000000f1" }, process.env.LAWYER_SECRET!, id);
    expect(await currentSession({ fresh: true })).toBeTruthy();
    jar.clear();
    await through();
    expect(await me()).toBe(id);
    expect(await currentSession({ fresh: true })).toBeUndefined();
  });

  it("an address Google does not give out does not open a profile that has a password", async () => {
    await member("ivan@firma.invalid");
    expect(await through({ email: "ivan@firma.invalid", sub: "8" })).toBe("/vlizane?google=password");
    expect(await me()).toBeUndefined();
    // of a firm that has its mail at Google
    expect(await through({ email: "ivan@firma.invalid", sub: "8", hd: "firma.invalid" })).toBe("/vlizane");
  });

  it("the address was given to another person at Google: the old profile stays shut", async () => {
    await through({ email: "sluzhba@firma.invalid", sub: "9", hd: "firma.invalid" });
    jar.clear();
    expect(await through({ email: "sluzhba@firma.invalid", sub: "10", hd: "firma.invalid" })).toBe("/vlizane?google=password");
    expect(await me()).toBeUndefined();
  });

  it("whoever holds the mailbox sets a password, and the one from Google before them is out", async () => {
    await through({ email: "nov@firma.invalid", sub: "11" });
    const id = await me();
    const old = new Map(jar);
    jar.clear();
    expect(await mail({ step: "sign-in", email: "nov@firma.invalid", password: PASSWORD })).toBe(400);
    await mail({ step: "reset", email: "nov@firma.invalid" });
    expect(await mail({ step: "new-password", code: codeTo("nov@firma.invalid"), password: PASSWORD })).toBe(200);
    expect(await me()).toBe(id);
    jar.clear();
    for (const [k, v] of old) jar.set(k, v);
    expect(await me()).toBeUndefined();
    jar.clear();
    expect(await through({ email: "nov@firma.invalid", sub: "11" })).toBe("/vlizane?google=password");
  });
});

describe("closed sign-up", () => {
  it("nobody new, except an address that was let in; whoever has a profile goes on", async () => {
    await through();
    const id = await me();
    jar.clear();
    delete process.env.SIGNUP_OPEN;
    expect(await through({ email: "drug@gmail.com", sub: "12" })).toBe("/vlizane?google=closed");
    expect(files("accounts")).toHaveLength(1);
    const { emailKey } = await import("@/lib/password");
    process.env.SIGNUP_ALLOW = emailKey("drug@gmail.com", process.env.LAWYER_SECRET!);
    expect(await through({ email: "drug@gmail.com", sub: "12" })).toBe("/vlizane");
    jar.clear();
    expect(await through()).toBe("/vlizane");
    expect(await me()).toBe(id);
  });
});
