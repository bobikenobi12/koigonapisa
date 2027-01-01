// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeAuthenticator } from "./fake-authenticator";
import { REPO } from "./helpers";

const jar = new Map<string, string>();
let address = "10.9.0.1";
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

const SECRET = "unit-only-not-a-secret-0000000000000000";
const ORIGIN = "http://localhost:3020";
const dir = mkdtempSync(path.join(tmpdir(), "kn-email-"));
const [STORE, LETTERS] = [path.join(dir, "store"), path.join(dir, "letters")];
Object.assign(process.env, { LAWYER_SECRET: SECRET, ACCOUNTS_DIR: STORE, LAWYER_DRY_RUN: LETTERS, WEBAUTHN_ORIGIN: ORIGIN });

const PASSWORD = "вярна парола 42";
const OTHER = "съвсем друга 77";
let n = 0;
const someone = () => `proba${++n}@example.invalid`;

const E = () => import("@/lib/email-login");
const A = () => import("@/lib/accounts");
const P = () => import("@/lib/password");
const post = async (body: object, headers: Record<string, string> = {}) => {
  const { POST } = await import("@/app/api/account/email/route");
  later = [];
  const res = await POST(new Request(`${ORIGIN}/api/account/email`, { method: "POST", headers: { origin: ORIGIN, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }));
  const out = { status: res.status, body: await res.text(), cookie: jar.get("kn_code")?.length };
  for (const f of later) await f();
  return out;
};
const letters = (to: string) =>
  (existsSync(LETTERS) ? readdirSync(LETTERS) : [])
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(LETTERS, f), "utf8")) as { to: string[]; subject: string; text: string })
    .filter((m) => m.to.includes(to));
const codeTo = (to: string) => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/m.exec(letters(to).at(-1)!.text)![0];
const wrong = (code: string) => (code.startsWith("A") ? "B" : "A") + code.slice(1);
const ok = { status: 200, body: '{"ok":true}' };
const no = (reason: string, status = 400) => ({ status, body: JSON.stringify({ ok: false, reason }) });
/** Another server of ours: the same store and secret, nothing remembered. */
const anotherServer = () => void delete (globalThis as { knLogin?: unknown }).knLogin;
const files = (folder: string) => (existsSync(path.join(STORE, folder)) ? readdirSync(path.join(STORE, folder)) : []);
const everything = () => ["accounts", "logins"].flatMap((d) => files(d).map((f) => f + readFileSync(path.join(STORE, d, f), "utf8"))).join("\n");

async function member(email = someone(), password = PASSWORD): Promise<{ email: string; id: string }> {
  expect(await post({ step: "sign-up", email, password })).toMatchObject(ok);
  expect(await post({ step: "confirm", code: codeTo(email) })).toMatchObject(ok);
  const id = (await (await A()).currentAccount())!.id;
  return { email, id };
}

beforeEach(() => {
  jar.clear();
  address = `10.9.${Math.floor(++n / 250)}.${n % 250}`;
  process.env.SIGNUP_OPEN = "2027-01-01";
  delete process.env.SIGNUP_ALLOW;
  anotherServer();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-10T10:00:00Z"));
});
afterEach(() => void vi.useRealTimers());
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const pass = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe("a new profile", () => {
  it("nothing is written before the code; then a profile on the plan `free`, signed in", async () => {
    const email = someone();
    const before = everything();
    expect(await post({ step: "sign-up", email: ` ${email.toUpperCase()} `, password: PASSWORD })).toMatchObject(ok);
    expect(everything()).toBe(before);
    expect(letters(email)[0]!.subject).not.toMatch(/\d/);
    const code = codeTo(email);
    expect(await post({ step: "confirm", code })).toMatchObject(ok);
    const a = (await (await A()).currentAccount())!;
    expect(a.access).toMatchObject({ on: true, plan: "free" });
    jar.clear();
    expect(await post({ step: "sign-in", email, password: PASSWORD })).toMatchObject(ok);
    expect((await (await A()).currentAccount())?.id).toBe(a.id);
  });

  it("neither the address, the password nor the code is in the store or in a log", async () => {
    const said: string[] = [];
    const spies = (["log", "info", "warn", "error"] as const).map((k) => vi.spyOn(console, k).mockImplementation((...x: unknown[]) => void said.push(x.map(String).join(" "))));
    const { email } = await member();
    const code = codeTo(email);
    await post({ step: "sign-in", email, password: "не е тази парола" });
    await post({ step: "reset", email });
    await post({ step: "new-password", code: codeTo(email), password: OTHER });
    for (const s of spies) s.mockRestore();
    for (const text of [everything(), said.join("\n")]) for (const x of [email, email.split("@")[0]!, PASSWORD, OTHER, code]) expect(text.includes(x), x).toBe(false);
    expect(said.length).toBeGreaterThan(0);
  });

  it("a used code makes no second profile, on this server or another", async () => {
    const email = someone();
    await post({ step: "sign-up", email, password: PASSWORD });
    const cookie = jar.get("kn_code")!;
    const code = codeTo(email);
    expect(await post({ step: "confirm", code })).toMatchObject(ok);
    const count = files("accounts").length;
    jar.set("kn_code", cookie);
    expect(await post({ step: "confirm", code })).toMatchObject(no("expired"));
    anotherServer();
    jar.set("kn_code", cookie);
    expect(await post({ step: "confirm", code })).toMatchObject(no("expired"));
    expect(files("accounts").length).toBe(count);
  });

  it("closed: nobody, except an address on the list; and not once it was closed meanwhile", async () => {
    for (const day of [undefined, "", "1", "2027-02-01"]) {
      if (day === undefined) delete process.env.SIGNUP_OPEN;
      else process.env.SIGNUP_OPEN = day;
      expect(await post({ step: "sign-up", email: someone(), password: PASSWORD }), String(day)).toMatchObject(no("closed"));
    }
    const listed = someone();
    const { emailKey } = await P();
    process.env.SIGNUP_ALLOW = `${"0".repeat(32)}, ${emailKey(listed, SECRET)}`;
    await member(listed);
    // who is on the list is not told: the same answer, and no letter
    const other = someone();
    jar.clear();
    const theirs = await post({ step: "sign-up", email: other, password: PASSWORD });
    const next = someone();
    process.env.SIGNUP_ALLOW = emailKey(next, SECRET);
    jar.clear();
    expect(await post({ step: "sign-up", email: next, password: PASSWORD })).toEqual(theirs);
    expect([letters(other).length, letters(next).length]).toEqual([0, 1]);
    const late = someone();
    process.env.SIGNUP_ALLOW = emailKey(late, SECRET);
    await post({ step: "sign-up", email: late, password: PASSWORD });
    delete process.env.SIGNUP_ALLOW;
    expect(await post({ step: "confirm", code: codeTo(late) })).toMatchObject(no("closed"));
  });

  it("a weak password and a bad address are refused before anything is sent", async () => {
    const email = someone();
    for (const [password, reason] of [["единадесет1", "short"], ["я".repeat(201), "long"], ["аааааааааааааа", "simple"], [email, "simple"]] as const) expect(await post({ step: "sign-up", email, password })).toMatchObject(no(reason));
    for (const bad of ["", "a", "a@b", "a b@example.invalid", "a@example.invalid,b@example.invalid", "a@example.invalid\nBcc: b@example.invalid", "<a@example.invalid>"]) expect(await post({ step: "sign-up", email: bad, password: PASSWORD }), bad).toMatchObject(no("email"));
    expect(letters(email)).toEqual([]);
  });
});

describe("the code", () => {
  it("is for one purpose", async () => {
    const { email } = await member();
    jar.clear();
    await post({ step: "reset", email });
    expect(await post({ step: "confirm", code: codeTo(email) })).toMatchObject(no("expired"));
    const fresh = someone();
    await post({ step: "sign-up", email: fresh, password: PASSWORD });
    expect(await post({ step: "new-password", code: codeTo(fresh), password: OTHER })).toMatchObject(no("expired"));
  });

  it("lives fifteen minutes, and a wrong try does not prolong it", async () => {
    const email = someone();
    await post({ step: "sign-up", email, password: PASSWORD });
    const code = codeTo(email);
    pass(14 * 60_000);
    expect(await post({ step: "confirm", code: wrong(code) })).toMatchObject(no("bad-code"));
    pass(2 * 60_000);
    expect(await post({ step: "confirm", code })).toMatchObject(no("expired"));
  });

  it("five wrong tries end it: counted here, and in the cookie for another server", async () => {
    const email = someone();
    await post({ step: "sign-up", email, password: PASSWORD });
    const first = jar.get("kn_code")!;
    const code = codeTo(email);
    for (let i = 1; i <= 4; i++) expect(await post({ step: "confirm", code: wrong(code) })).toMatchObject(no("bad-code"));
    expect(await post({ step: "confirm", code: wrong(code) })).toMatchObject(no("expired"));
    expect(await post({ step: "confirm", code })).toMatchObject(no("expired"));
    // the first cookie again: this server remembers
    const last = jar.get("kn_code")!;
    jar.set("kn_code", first);
    expect(await post({ step: "confirm", code })).toMatchObject(no("expired"));
    // another server: the counter in the cookie
    anotherServer();
    jar.set("kn_code", last);
    expect(await post({ step: "confirm", code })).toMatchObject(no("expired"));
  });

  it("many wrong tries at once do not get more than five", async () => {
    const email = someone();
    await post({ step: "sign-up", email, password: PASSWORD });
    const code = codeTo(email);
    const { finishSignUp } = await E();
    await Promise.all(Array.from({ length: 8 }, () => finishSignUp(wrong(code))));
    expect(await finishSignUp(code)).toMatchObject({ ok: false, reason: "expired" });
  });
});

describe("whether an address has a profile is not told", () => {
  it("signing in, a new profile and a new password answer the same, with a cookie of the same length", async () => {
    const { email } = await member();
    const stranger = someone().padStart(email.length, "x").slice(-email.length);
    const both = async (step: object) => {
      const got = [];
      for (const e of [email, stranger]) {
        jar.clear();
        got.push(await post({ ...step, email: e }));
      }
      return got;
    };
    for (const step of [{ step: "sign-in", password: OTHER }, { step: "sign-up", password: OTHER }, { step: "reset" }]) {
      const [a, b] = await both(step);
      expect(a, step.step).toEqual(b);
    }
    // the difference is in the mailbox
    expect(letters(email).at(-2)!.text).not.toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/m);
    expect(letters(stranger)).toHaveLength(1);
  });

  it("the password is worked on for an address without a profile too", async () => {
    const { checkPassword, hashPassword } = await P();
    const time = async (f: () => Promise<unknown>) => {
      const t = performance.now();
      await f();
      return performance.now() - t;
    };
    const kept = await hashPassword(PASSWORD, SECRET);
    const known = await time(() => checkPassword(OTHER, kept, SECRET));
    const unknown = await time(() => checkPassword(OTHER, undefined, SECRET));
    expect(unknown).toBeGreaterThan(known / 4);
    expect(await checkPassword("", undefined, SECRET)).toBe(false);
  });
});

describe("a new password", () => {
  it("replaces the old one, ends the other sessions, and its code dies with it", async () => {
    const { email, id } = await member();
    const old = jar.get("kn_session")!;
    jar.clear();
    await post({ step: "reset", email });
    const cookie = jar.get("kn_code")!;
    const code = codeTo(email);
    expect(await post({ step: "new-password", code, password: "къса" })).toMatchObject(no("short"));
    expect(await post({ step: "new-password", code, password: OTHER })).toMatchObject(ok);
    const { currentAccount, deleteAccount, passkeyOptions, registerPasskey, setDisplayName } = await A();
    expect((await currentAccount())?.id).toBe(id);

    jar.clear();
    expect(await post({ step: "sign-in", email, password: PASSWORD })).toMatchObject(no("bad-login"));
    jar.set("kn_session", old);
    expect(await currentAccount()).toBeUndefined();
    expect(await setDisplayName("Чужд")).toBe(false);
    expect(await deleteAccount()).toBe(false);
    await passkeyOptions("add");
    expect(await registerPasskey("add", { id: "x", clientDataJSON: "", attestationObject: "" })).toEqual({ ok: false, reason: "unknown" });

    jar.clear();
    anotherServer();
    jar.set("kn_code", cookie);
    expect(await post({ step: "new-password", code, password: PASSWORD })).toMatchObject(no("expired"));
    expect(await post({ step: "sign-in", email, password: OTHER })).toMatchObject(ok);
  });

  it("is not the address", async () => {
    const { email } = await member();
    await post({ step: "reset", email });
    expect(await post({ step: "new-password", code: codeTo(email), password: ` ${email.toUpperCase()}` })).toMatchObject(no("simple"));
    expect(await post({ step: "new-password", code: codeTo(email).toLowerCase().replace("-", " "), password: OTHER })).toMatchObject(ok);
  });

  it("an older code is no good once the password was changed with another", async () => {
    const { email } = await member();
    await post({ step: "reset", email });
    const [cookie, code] = [jar.get("kn_code")!, codeTo(email)];
    await post({ step: "reset", email });
    expect(await post({ step: "new-password", code: codeTo(email), password: OTHER })).toMatchObject(ok);
    jar.set("kn_code", cookie);
    expect(await post({ step: "new-password", code, password: PASSWORD })).toMatchObject(no("expired"));
  });
});

describe("a mailbox is no proof of a lawyer", () => {
  const rp = { origin: ORIGIN, rpId: "localhost" };
  const challenge = async (kind: "add" | "login") => {
    const r = await (await A()).passkeyOptions(kind);
    if (!r.ok) throw new Error(r.reason);
    return { challenge: r.options.challenge as string, exclude: (r.options.excludeCredentials as { id: string }[] | undefined)?.map((x) => x.id) };
  };
  const add = async (key: FakeAuthenticator) => {
    const c = await challenge("add");
    expect(await (await A()).registerPasskey("add", key.create({ ...rp, challenge: c.challenge }))).toMatchObject({ ok: true });
    return c.exclude;
  };
  const enter = async (key: FakeAuthenticator, id: string) => {
    jar.clear();
    const { challenge: c } = await challenge("login");
    expect(await (await A()).loginPasskey({ ...key.get({ ...rp, challenge: c }), userHandle: Buffer.from(id).toString("base64url") })).toMatchObject({ ok: true });
  };
  /** What the form that files an answer does with this session. */
  const answers = async () => {
    const { POST } = await import("@/app/api/lawyer/answer/route");
    const res = await POST(new Request(`${ORIGIN}/api/lawyer/answer`, { method: "POST", headers: { origin: ORIGIN, host: "localhost:3020", "Content-Type": "application/json" }, body: JSON.stringify({ finding: "x", verdict: "confirm" }) }));
    return ((await res.json()) as { status: string }).status;
  };
  const lawyer = async () => (await import("@/lib/lawyer-session")).currentSession({ fresh: true });

  it("after a КЕП the account answers; signed in with the password, or after a new one, it does not", async () => {
    const { email, id } = await member();
    const { accountSession, signInLawyer } = await A();
    await signInLawyer({ id: "L-00000000e1", route: "advocate", holder: "H-00000000000000e1" }, SECRET, id);
    expect(await lawyer()).toEqual({ id: "L-00000000e1", route: "advocate" });
    expect(await answers()).not.toBe("session-expired");

    jar.clear();
    expect(await post({ step: "sign-in", email, password: PASSWORD })).toMatchObject(ok);
    expect((await accountSession())?.a).toBe(id);
    expect(await lawyer()).toBeUndefined();
    expect(await answers()).toBe("session-expired");

    jar.clear();
    await post({ step: "reset", email });
    expect(await post({ step: "new-password", code: codeTo(email), password: OTHER })).toMatchObject(ok);
    expect(await lawyer()).toBeUndefined();
    expect(await answers()).toBe("session-expired");
    // the КЕП itself, in this same session, gives it back
    await signInLawyer({ id: "L-00000000e1", route: "advocate", holder: "H-00000000000000e1" }, SECRET, id);
    expect(await lawyer()).toEqual({ id: "L-00000000e1", route: "advocate" });
  });

  it("nor by way of a passkey added in such a session, before the КЕП or after it", async () => {
    const { email, id } = await member();
    const { removePasskey, signInLawyer } = await A();
    const [early, late, own] = [new FakeAuthenticator(), new FakeAuthenticator(), new FakeAuthenticator()];
    await add(early);
    const link = { id: "L-00000000e2", route: "advocate", holder: "H-00000000000000e2" } as const;
    await signInLawyer(link, SECRET, id);
    await enter(early, id);
    expect(await lawyer()).toBeUndefined();

    jar.clear();
    await post({ step: "sign-in", email, password: PASSWORD });
    await add(late);
    expect(await lawyer()).toBeUndefined();
    await enter(late, id);
    expect(await lawyer()).toBeUndefined();
    const { currentAccount } = await A();
    // removing one opens the session anew: not as more than it was
    expect(await removePasskey((await currentAccount())!.passkeys[1]!.id)).toEqual({ ok: true });
    expect(await lawyer()).toBeUndefined();

    // added after the КЕП it carries the link, and the same device may be used again for that
    await signInLawyer(link, SECRET, id);
    expect(await add(own)).toEqual([]);
    await enter(own, id);
    expect(await lawyer()).toEqual({ id: link.id, route: link.route });
  });
});

describe("how often", () => {
  it("passwords for one address, from any number of places, known or not", async () => {
    const { email } = await member();
    for (const e of [email, someone()]) {
      for (let i = 0; i < 10; i++) {
        address = `10.10.${n}.${i}`;
        expect(await post({ step: "sign-in", email: e, password: OTHER })).toMatchObject(no("bad-login"));
      }
      expect(await post({ step: "sign-in", email: e, password: PASSWORD })).toMatchObject(no("rate-limited", 429));
    }
  });

  it("letters to one address, and from one place", async () => {
    const email = someone();
    for (let i = 0; i < 5; i++) {
      address = `10.11.${n}.${i}`;
      expect(await post({ step: "sign-up", email, password: PASSWORD })).toMatchObject(ok);
    }
    address = `10.11.${n}.9`;
    expect(await post({ step: "reset", email })).toMatchObject(no("rate-limited", 429));
    address = `10.12.${n}.1`;
    for (let i = 0; i < 20; i++) expect(await post({ step: "reset", email: someone() })).toMatchObject(ok);
    expect(await post({ step: "reset", email: someone() })).toMatchObject(no("rate-limited", 429));
  });

  it("codes for one address in a day", async () => {
    const email = someone();
    for (let i = 0; i < 10; i++) {
      pass(61 * 60_000);
      address = `10.13.${n}.${i}`;
      expect(await post({ step: "reset", email }), String(i)).toMatchObject(ok);
    }
    pass(61 * 60_000);
    expect(await post({ step: "reset", email })).toMatchObject(no("rate-limited", 429));
  });

  it("asking for addresses without a profile does not use up the letters of everybody", async () => {
    const { email } = await member();
    for (let i = 0; i < 210; i++) {
      if (i % 20 === 0) address = `10.14.${n}.${i / 20}`;
      if (i % 100 === 0) pass(16 * 60_000);
      expect(await post({ step: "reset", email: someone() }), String(i)).toMatchObject(ok);
    }
    address = `10.15.${n}.1`;
    expect(await post({ step: "reset", email })).toMatchObject(ok);
    expect(codeTo(email)).toBeTruthy();
  });

  it("looking addresses up, known or not: then the store is not asked", async () => {
    const { email } = await member();
    for (let i = 0; i < 199; i++) {
      if (i % 20 === 0) address = `10.16.${n}.${i / 20}`;
      await post({ step: "reset", email: someone() });
    }
    address = `10.17.${n}.1`;
    for (const e of [email, someone()]) expect(await post({ step: "sign-in", email: e, password: PASSWORD })).toMatchObject(no("rate-limited", 429));
    pass(16 * 60_000);
    expect(await post({ step: "sign-in", email, password: PASSWORD })).toMatchObject(ok);
  });

  it("only from our own pages, only JSON, only what is known", async () => {
    const body = { step: "sign-in", email: "a@example.invalid", password: PASSWORD };
    expect((await post(body, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(body, { "Content-Type": "text/plain" })).status).toBe(400);
    expect((await post({ step: "confirm" })).status).toBe(400);
    expect((await post({ step: "sign-in", email: "a", password: "x".repeat(5000) })).status).toBe(413);
  });
});

describe("what is kept", () => {
  it("a key for each use, and no two alike", async () => {
    const { emailKey, hashPassword, keyedHash } = await P();
    const uses = (["email-address", "password-pepper", "mail-code"] as const).map((u) => keyedHash(u, "x", SECRET).toString("hex"));
    expect(new Set(uses).size).toBe(3);
    expect(emailKey("a@example.invalid", SECRET)).toMatch(/^[0-9a-f]{32}$/);
    expect(emailKey("a@example.invalid", SECRET)).not.toBe(emailKey("a@example.invalid", `${SECRET}1`));
    const [a, b] = [await hashPassword(PASSWORD, SECRET), await hashPassword(PASSWORD, SECRET)];
    expect(a.hash).not.toBe(b.hash);
    expect([a.n, a.r, a.p]).toEqual([32768, 8, 3]);
  });

  it("deleting the profile deletes the login, and the address is free again", async () => {
    const { email } = await member();
    const logins = files("logins").length;
    expect(await (await A()).deleteAccount()).toBe(true);
    expect(files("logins").length).toBe(logins - 1);
    jar.clear();
    await member(email);
  });
});

describe("the plan `free`", () => {
  it("has the applications and nothing else; a code of ours gives the rest", async () => {
    const { id } = await member();
    const { checkCredential } = await import("@/lib/credential");
    const { approveDevice, newUserCode, readUserCode, startDevice, takeToken } = await import("@/lib/devices");
    const { entitlement } = await import("@/lib/entitlement");
    const { LIMITS, spend } = await import("@/lib/rate-limit");
    const { watcher } = await import("@/lib/watches");
    const { PLANS } = await import("@/lib/plans");
    expect(await entitlement(id)).toMatchObject({ access: true, full: false, plan: "free", limits: PLANS.free });
    expect(readUserCode(newUserCode("outlook", SECRET))?.client).toBe("outlook");
    const s = startDevice("outlook", undefined, SECRET);
    await approveDevice(readUserCode(s.user_code)!.code, id);
    const t = await takeToken(s.device_code, SECRET);
    if (t.status !== "ok") throw new Error(t.status);
    expect(await checkCredential(t.token)).toMatchObject({ plan: "free", free: true });
    const ask = () => new Request(ORIGIN, { headers: { Authorization: `Bearer ${t.token}` } });
    expect((await spend(LIMITS.checkDecree, ask())).refusal).toBeUndefined();
    expect((await spend(LIMITS.mcp, ask())).refusal?.status).toBe(403);
    expect(await watcher()).toEqual({ ok: false, reason: "no-access" });

    const { redeemInvite } = await import("@/lib/invites");
    const code = execFileSync("node", [path.join(REPO, "scripts/invite.mjs"), "mint", "--label", "x"], { encoding: "utf8", env: { ...process.env, ACCOUNTS_DIR: STORE }, stdio: ["ignore", "pipe", "ignore"] }).trim().split(/\s+/).find((x) => /^(\w{4}-){3}\w{4}$/.test(x))!;
    expect(await redeemInvite((await (await A()).currentAccount())!, code)).toBe("ok");
    expect(await entitlement(id)).toMatchObject({ full: true, plan: "invite" });
  });
});

describe("scripts/email-account.mjs", () => {
  const run = (args: string[], env: Record<string, string>) => execFileSync("node", [path.join(REPO, "scripts/email-account.mjs"), ...args], { encoding: "utf8", env: { ...process.env, ACCOUNTS_DIR: STORE, ...env }, stdio: ["ignore", "pipe", "pipe"] });

  it("prints the hash the site compares, and not the address", async () => {
    const email = someone();
    expect(run(["hash"], { EMAIL: ` ${email.toUpperCase()}` }).trim()).toBe((await P()).emailKey(email, SECRET));
  });

  it("makes the stores' review account, with access, which cannot be deleted from the site; again: a new password", async () => {
    const email = someone();
    const out = run(["review"], { EMAIL: email, REVIEW_PASSWORD: PASSWORD });
    expect(out).not.toContain(email);
    delete process.env.SIGNUP_OPEN;
    expect(await post({ step: "sign-in", email, password: PASSWORD })).toMatchObject(ok);
    const { currentAccount, deleteAccount } = await A();
    const a = (await currentAccount())!;
    expect(out).toContain(a.id);
    expect(a).toMatchObject({ review: true, access: { on: true, plan: "invite" } });
    expect(await deleteAccount()).toBe(false);
    // nobody who was let in once stays: no passkey, and the linked applications end with the password
    const { passkeyOptions } = await A();
    expect(await passkeyOptions("add")).toEqual({ ok: false, reason: "not-configured" });
    const { approveDevice, findDevice, readUserCode, startDevice, takeToken } = await import("@/lib/devices");
    const asked = startDevice("word", undefined, SECRET);
    await approveDevice(readUserCode(asked.user_code)!.code, a.id);
    const taken = await takeToken(asked.device_code, SECRET);
    const token = taken.status === "ok" ? taken.token : "";
    expect(await findDevice(token)).toBeTruthy();
    run(["review"], { EMAIL: email, REVIEW_PASSWORD: OTHER });
    (await import("@/lib/entitlement")).accountsById.forget(a.id);
    expect(await findDevice(token)).toBeUndefined();
    expect((await takeToken(asked.device_code, SECRET)).status).toBe("expired");
    expect(await currentAccount()).toBeUndefined();
    expect(await post({ step: "sign-in", email, password: OTHER })).toMatchObject(ok);
    expect((await currentAccount())?.id).toBe(a.id);
  });

  it("does not take over the profile of a person", async () => {
    const { email } = await member();
    expect(() => run(["review"], { EMAIL: email, REVIEW_PASSWORD: OTHER })).toThrow();
    expect(await post({ step: "sign-in", email, password: PASSWORD })).toMatchObject(ok);
  });
});
