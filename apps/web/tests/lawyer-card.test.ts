// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// the request context the server code reads, and a registry that knows one card holder
const jar = new Map<string, string>();
// a new address per request, unless a test fixes one (the rate limits)
let n = 0;
let ip: string | undefined;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": `6.6.6.6, ${ip ?? `10.0.${Math.floor(++n / 250)}.${n % 250}`}` }),
}));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw Object.assign(new Error("redirect"), { url: u }); } }));
const SECRET = "test-secret-test-secret-test-secret-0000";
const GSECRET = "gateway-secret-gateway-secret-00000000";
const { lawyerId, personKey } = await import("@/lib/lawyer-crypto");
const RETURNING = lawyerId("advocate", "1100055555", SECRET);
const HOLDER = personKey("PNOBG-1234567890", "Anna Petrova Ivanova", SECRET);
const registry: Record<string, unknown> = {};
vi.mock("@/lib/lawyer-data", () => ({
  REGISTRY: registry,
  VERDICTS: [],
}));
vi.mock("@/lib/data", () => ({
  getFinding: (id: string) => (id === "f-1" ? { id: "f-1", kind: "repealed", tgt: { act: "a", slug: "s" }, src: { act: "a", slug: "s" }, asOf: "2026-01-01" } : undefined),
  getAct: () => undefined,
}));
let listed: "listed" | "not-listed" = "listed";
// GitHub, down for one kind of issue when a test says so
let down: string | undefined;
vi.mock("@/lib/lawyer-transport", async (orig) => {
  const m = await orig<typeof import("@/lib/lawyer-transport")>();
  return {
    ...m,
    fileIssue: async (draft: Parameters<typeof m.fileIssue>[0], token: string | undefined) => {
      if (down && draft.labels.includes(down)) throw new Error("GitHub 503");
      return m.fileIssue(draft, token);
    },
  };
});
vi.mock("@/lib/lawyer-register", () => ({
  lookupRoute: (r: string) => r === "advocate" || r === "notary",
  registerLookup: async () => listed,
}));
// the gateway's OCSP request: the fixture certificate is „good“
vi.mock("@/lib/kep-cert", async (orig) => {
  const m = await orig<typeof import("@/lib/kep-cert")>();
  return { ...m, checkClientCert: (leaf: never, pool: never, o: Parameters<typeof m.checkClientCert>[2]) => m.checkClientCert(leaf, pool, { ...o, now: new Date("2026-12-24T10:00:00Z"), revocation: async () => "good" }) };
});

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "kep");
const trusted = JSON.parse(readFileSync(path.join(fixtures, "trusted-list.json"), "utf8"));
const signerPem = readFileSync(path.join(fixtures, "signer.pem"), "utf8").trim();
const signerDer = Buffer.from(signerPem.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, ""), "base64");
const XFCC = `Hash=${createHash("sha256").update(signerDer).digest("hex")};Cert="${encodeURIComponent(signerPem)}";`;

const dir = mkdtempSync(path.join(tmpdir(), "kn-card-"));
beforeAll(() => {
  process.env.LAWYER_SECRET = SECRET;
  process.env.KEP_GATEWAY_SECRET = GSECRET;
  process.env.KEP_GATEWAY_URL = "https://kep.example.invalid";
  process.env.LAWYER_DRY_RUN = dir;
  process.env.WEBAUTHN_ORIGIN = "http://localhost:3020";
  process.env.REVIEW_NOTIFY_TO = "team@example.invalid";
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => jar.clear());

const files = (kind: string) =>
  readdirSync(dir)
    .filter((f) => f.endsWith(`-${kind}.json`))
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));

const identity = { name: "Анна Петрова Иванова", route: "advocate" as const, number: "1100012345", publicName: false, consent: true as const };
const verdict = { finding: "f-1", verdict: "confirm" as const, note: undefined, conflict: false };

/** Step 1 and the gateway's step 2: what the gateway's page posts back. */
async function throughGateway(id: typeof identity | undefined, xfcc: string | undefined = XFCC, from: { finding?: string; attempt?: string } = {}): Promise<{ s: string; a: string }> {
  const { startCardKep } = await import("@/lib/lawyer-flow");
  const { gateway } = await import("@/lib/kep-tls");
  const started = await startCardKep(id, id ? verdict : undefined, from);
  if (!("url" in started)) throw new Error(started.status);
  const url = new URL(started.url);
  expect(url.origin).toBe("https://kep.example.invalid");
  const page = await gateway({ method: "GET", url: url.pathname + url.search, xfcc, client: "x" }, { secret: GSECRET, main: "https://zakon.example.invalid", trusted, allow: () => true });
  return { s: /name="s" value="([^"]+)"/.exec(page.body)![1]!, a: /name="a" value="([^"]+)"/.exec(page.body)![1]! };
}

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};

describe("the card route, first time: the gateway's answer, the register, the waiting answer", () => {
  it("signs in, files the registry record and the answer", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { s, a } = await throughGateway(identity);
    expect(jar.has("kn_kep")).toBe(true);
    const r = await submitCardKep(form({ s, a }));
    expect(r).toMatchObject({ status: "filed", id: lawyerId("advocate", "1100012345", SECRET), verified: true });
    expect(jar.has("kn_session")).toBe(true);
    expect(jar.has("kn_kep")).toBe(false);
    const issues = files("issue");
    expect(issues.some((i) => i.labels.includes("lawyer-registry") && i.body.includes('"by": "kep"'))).toBe(true);
    expect(issues.some((i) => i.labels.includes("lawyer-verdict"))).toBe(true);
    // the personal number never reaches anything written
    for (const i of issues) expect(JSON.stringify(i)).not.toContain("1234567890");
  });

  it("a replayed answer: refused, even with the browser's cookie put back", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { s, a } = await throughGateway(identity);
    const bind = jar.get("kn_kep")!;
    expect((await submitCardKep(form({ s, a }))).status).toBe("filed");
    jar.clear();
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "expired" });
    jar.set("kn_kep", bind);
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "refused", reason: "replay" });
    expect(jar.has("kn_session")).toBe(false);
  });

  it("another browser (no cookie, or another code's): refused, nothing filed", async () => {
    const { submitCardKep, startCardKep } = await import("@/lib/lawyer-flow");
    const before = files("issue").length;
    const { s, a } = await throughGateway(identity);
    jar.clear();
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "expired" });
    await startCardKep(identity, verdict); // this browser asked for another code
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "expired" });
    expect(files("issue")).toHaveLength(before);
  });

  it("an answer for another code, a forged answer, a swapped token: refused", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { seal } = await import("@/lib/seal");
    const one = await throughGateway(identity);
    const two = await throughGateway(identity);
    expect(await submitCardKep(form({ s: two.s, a: one.a }))).toEqual({ status: "expired" });
    const nonce = (await import("@/lib/seal")).unseal<{ nonce: string }>(two.s, "kep-tls-state", SECRET)!.nonce;
    // sealed with the lawyer secret, or for another purpose: not the gateway's
    for (const a of [
      seal({ v: 1, nonce, ok: true, name: "Anna Petrova Ivanova", tsp: "x", serial: "PNOBG-1234567890" }, "kep-tls", SECRET, 60_000),
      seal({ v: 1, nonce, ok: true, name: "Anna Petrova Ivanova", tsp: "x" }, "kep-tls-req", GSECRET, 60_000),
      "",
    ]) {
      expect(await submitCardKep(form({ s: two.s, a }))).toEqual({ status: "expired" });
    }
    expect(await submitCardKep(form({ s: two.a, a: two.a }))).toEqual({ status: "expired" });
    expect(jar.has("kn_session")).toBe(false);
  });

  it("no certificate at the gateway: the reason, no session", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { s, a } = await throughGateway(identity, "");
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "refused", reason: "no-certificate" });
    expect(jar.has("kn_session")).toBe(false);
  });

  it("a name that is not the certificate's: refused", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { s, a } = await throughGateway({ ...identity, name: "Борис Иванов Петров" });
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "refused", reason: "name-mismatch", kepName: "Anna Petrova Ivanova", typedName: "Борис Иванов Петров" });
    expect(jar.has("kn_session")).toBe(false);
  });

  it("not configured: no gateway secret, or the same as the lawyer secret", async () => {
    const { startCardKep } = await import("@/lib/lawyer-flow");
    process.env.KEP_GATEWAY_SECRET = SECRET;
    expect(await startCardKep(identity, verdict)).toEqual({ status: "not-configured" });
    delete process.env.KEP_GATEWAY_SECRET;
    expect(await startCardKep(identity, verdict)).toEqual({ status: "not-configured" });
    process.env.KEP_GATEWAY_SECRET = GSECRET;
  });
});

describe("the card route, returning: „Вход с КЕП“ with no form", () => {
  it("a holder the registry knows: signed in under their number", async () => {
    registry[RETURNING] = { route: "advocate", verified: "2026-12-20", by: "kep", holder: HOLDER };
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { s, a } = await throughGateway(undefined);
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "filed", id: RETURNING, verified: true });
    expect(jar.has("kn_session")).toBe(true);
    delete registry[RETURNING];
  });

  it("a revoked entry, or a holder nobody verified: no session", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    registry[RETURNING] = { route: "advocate", verified: "2026-12-20", by: "kep", holder: HOLDER, revoked: true };
    let t = await throughGateway(undefined);
    expect(await submitCardKep(form(t))).toEqual({ status: "unknown", kepName: "Anna Petrova Ivanova" });
    delete registry[RETURNING];
    t = await throughGateway(undefined);
    expect(await submitCardKep(form(t))).toEqual({ status: "unknown", kepName: "Anna Petrova Ivanova" });
    expect(jar.has("kn_session")).toBe(false);
  });
});

describe("the main site's return route", () => {
  const post = async (body: string, headers: Record<string, string>) => {
    const { POST } = await import("@/app/api/lawyer/kep-tls/route");
    return POST(new Request("https://zakon.example.invalid/api/lawyer/kep-tls", { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded", ...headers } }));
  };

  it("only from the gateway's origin; anyone else lands on the outcome page, signed in to nothing", async () => {
    const { s, a } = await throughGateway(identity);
    const body = new URLSearchParams({ s, a }).toString();
    for (const headers of [{}, { origin: "https://zakon.example.invalid" }, { origin: "https://evil.example.invalid" }] as Record<string, string>[]) {
      const res = await post(body, headers);
      expect(res.status).toBe(303);
      expect(res.headers.get("location")).toBe("/za-yuristi/vhod?e=forbidden");
      expect(jar.has("kn_session")).toBe(false);
      expect(jar.has("kn_kep_ok")).toBe(false);
    }
    const ok = await post(body, { origin: "https://kep.example.invalid" });
    expect(ok.status).toBe(303);
    expect(ok.headers.get("location")).toMatch(/^\/za-yuristi\/vhod\?k=/);
    expect(jar.has("kn_session")).toBe(true);
  });

  it("an X-Forwarded-Client-Cert header sent to the main site counts for nothing", async () => {
    const { lawyerSecret, unseal } = await import("@/lib/lawyer-crypto");
    const { s } = await throughGateway(identity);
    const res = await post(new URLSearchParams({ s }).toString(), { origin: "https://kep.example.invalid", "x-forwarded-client-cert": XFCC });
    expect(res.status).toBe(303);
    const k = new URL(res.headers.get("location")!, "https://x.invalid").searchParams.get("k")!;
    expect(unseal(k, "kep-result", lawyerSecret()!)).toEqual({ status: "expired", finding: "f-1" });
    expect(jar.has("kn_session")).toBe(false);
  });

  it("too large, or not a form: refused before parsing, on the outcome page and not as bare text", async () => {
    expect((await post("s=" + "a".repeat(40_000), { origin: "https://kep.example.invalid" })).headers.get("location")).toBe("/za-yuristi/vhod?e=expired");
    const { POST } = await import("@/app/api/lawyer/kep-tls/route");
    const res = await POST(new Request("https://zakon.example.invalid/api/lawyer/kep-tls", { method: "POST", body: "{}", headers: { origin: "https://kep.example.invalid", "content-type": "application/json" } }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/za-yuristi/vhod?e=expired");
  });
});

describe("rate limits", () => {
  it("starting a card sign-in: a few an hour per address", async () => {
    const { startCardKep } = await import("@/lib/lawyer-flow");
    ip = "7.7.7.7";
    const seen = [];
    for (let i = 0; i < 7; i++) seen.push("url" in (await startCardKep(identity, verdict)) ? "ok" : "limited");
    expect(seen.slice(0, 5)).toEqual(["ok", "ok", "ok", "ok", "ok"]);
    expect(seen.at(-1)).toBe("limited");
    ip = undefined;
  });
});

describe("one КЕП is enough: what fails after it is put right without another", () => {
  const actions = () => import("@/app/[locale]/za-yuristi/actions");
  const fields = { name: "Анна Петрова Иванова", route: "advocate", consent: "on" };
  const answer = { finding: "f-1", verdict: "confirm", as: "proven" };
  const about = (id: string) => files("issue").filter((i) => i.body.includes(id)).map((i) => i.labels[0]);

  it("a typo in the name: both names are shown, the corrected form is filed", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { submitVerdict } = await actions();
    const number = "1100070001";
    const { s, a } = await throughGateway({ ...identity, number, name: "Анна Петрова Ивнова" });
    expect(await submitCardKep(form({ s, a }))).toMatchObject({ status: "refused", reason: "name-mismatch", kepName: "Anna Petrova Ivanova", typedName: "Анна Петрова Ивнова" });
    // still wrong: still no session, and still no need to sign
    expect(await submitVerdict(form({ ...answer, ...fields, number, name: "Анна Ивнова" }))).toMatchObject({ reason: "name-mismatch" });
    expect(jar.has("kn_session")).toBe(false);
    const r = await submitVerdict(form({ ...answer, ...fields, number }));
    expect(r).toMatchObject({ status: "filed", number: expect.any(Number) });
    expect(about(lawyerId("advocate", number, SECRET))).toEqual(["lawyer-registry", "lawyer-verdict"]);
    expect(jar.has("kn_session")).toBe(true);
    // used up
    expect(jar.has("kn_kep_ok")).toBe(false);
  });

  it("GitHub down for the registry record: no session yet, and the retry files both, once", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { submitVerdict } = await actions();
    const number = "1100070002";
    const { s, a } = await throughGateway({ ...identity, number }, XFCC, { attempt: "attempt-card-2" });
    down = "lawyer-registry";
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "upstream-error", kepName: "Anna Petrova Ivanova" });
    expect(jar.has("kn_session")).toBe(false);
    down = undefined;
    expect((await submitVerdict(form({ ...answer, ...fields, number, attempt: "attempt-card-2" }))).status).toBe("filed");
    expect(about(lawyerId("advocate", number, SECRET))).toEqual(["lawyer-registry", "lawyer-verdict"]);
  });

  it("GitHub down for the answer: signed in, told so, and the retry needs only the answer", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { submitVerdict } = await actions();
    const number = "1100070003";
    const id = lawyerId("advocate", number, SECRET);
    const { s, a } = await throughGateway({ ...identity, number }, XFCC, { attempt: "attempt-card-3" });
    down = "lawyer-verdict";
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "upstream-error", signedIn: id });
    expect(jar.has("kn_session")).toBe(true);
    down = undefined;
    expect((await submitVerdict(form({ finding: "f-1", verdict: "confirm", as: "lawyer", attempt: "attempt-card-3" }))).status).toBe("filed");
    expect(about(id)).toEqual(["lawyer-registry", "lawyer-verdict"]);
  });

  it("a newcomer who tapped „Вход с КЕП“: registers with the КЕП just given, no second one", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { registerLawyer } = await actions();
    const number = "1100070004";
    const { s, a } = await throughGateway(undefined);
    expect(await submitCardKep(form({ s, a }))).toEqual({ status: "unknown", kepName: "Anna Petrova Ivanova" });
    expect(await registerLawyer(form({ ...fields, consent: "", number }))).toMatchObject({ status: "invalid", errors: { consent: expect.any(String) } });
    const r = await registerLawyer(form({ ...fields, number }));
    expect(r).toEqual({ status: "filed", id: lawyerId("advocate", number, SECRET), verified: true });
    expect(about(lawyerId("advocate", number, SECRET))).toEqual(["lawyer-registry"]);
    expect(jar.has("kn_session")).toBe(true);
    // and without an accepted КЕП nobody registers
    jar.clear();
    expect(await registerLawyer(form({ ...fields, number }))).toEqual({ status: "session-expired", was: "proven" });
  });

  it("the accepted КЕП proves only its holder: another person's name or number gives no session", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { registerLawyer, forgetKep } = await actions();
    const { s, a } = await throughGateway(undefined);
    await submitCardKep(form({ s, a }));
    expect(await registerLawyer(form({ ...fields, name: "Борис Иванов Петров", number: "1100070005" }))).toMatchObject({ reason: "name-mismatch" });
    listed = "not-listed";
    expect(await registerLawyer(form({ ...fields, number: "1100070005" }))).toEqual({ status: "pending", mail: "none", ref: expect.stringMatching(/^KN-[A-Z0-9]{6}$/) });
    listed = "listed";
    expect(jar.has("kn_session")).toBe(false);
    // sent again: the КЕП is used up, and the request it made is there
    expect(await registerLawyer(form({ ...fields, number: "1100070005" }))).toEqual({ status: "waiting", ref: expect.stringMatching(/^KN-/) });
    // a forged or another purpose's cookie is no КЕП
    jar.clear();
    const { seal } = await import("@/lib/seal");
    jar.set("kn_kep_ok", seal({ v: 1, nonce: "x", name: "Anna Petrova Ivanova", tsp: "x" }, "kep-result", SECRET, 60_000));
    expect((await registerLawyer(form({ ...fields, number: "1100070005" }))).status).toBe("session-expired");
    // „Друг КЕП“ and signing out forget it
    const t = await throughGateway(undefined);
    await submitCardKep(form(t));
    expect(jar.has("kn_kep_ok")).toBe(true);
    await forgetKep();
    expect(jar.has("kn_kep_ok")).toBe(false);
  });

  it("the personal number is not in the cookie that remembers the КЕП", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { unseal } = await import("@/lib/seal");
    await submitCardKep(form(await throughGateway(undefined)));
    const grant = unseal(jar.get("kn_kep_ok")!, "kep-proven", SECRET);
    expect(Object.keys(grant!).sort()).toEqual(["name", "nonce", "person", "tsp", "v"]);
    expect(JSON.stringify(grant)).not.toContain("1234567890");
  });
});

describe("the team can't be reached: the lawyer is told, never thanked", () => {
  const withoutMail = async <T,>(run: () => Promise<T>): Promise<T> => {
    // issues can still be filed (a token); mail and the team's address are missing
    delete process.env.LAWYER_DRY_RUN;
    delete process.env.REVIEW_NOTIFY_TO;
    process.env.GITHUB_REVIEW_TOKEN = "t";
    try {
      return await run();
    } finally {
      process.env.LAWYER_DRY_RUN = dir;
      process.env.REVIEW_NOTIFY_TO = "team@example.invalid";
      delete process.env.GITHUB_REVIEW_TOKEN;
    }
  };

  it("a number the register does not confirm: `no-team`, and the КЕП stays good for a retry", async () => {
    const { submitCardKep } = await import("@/lib/lawyer-flow");
    const { submitVerdict } = await import("@/app/[locale]/za-yuristi/actions");
    const number = "1100080001";
    const sent = { finding: "f-1", verdict: "confirm", as: "proven", name: identity.name, route: "advocate", number, consent: "on" };
    const t = await throughGateway({ ...identity, number });
    listed = "not-listed";
    expect(await withoutMail(() => submitCardKep(form(t)))).toEqual({ status: "no-team", kepName: "Anna Petrova Ivanova" });
    const mails = files("mail").length;
    expect(await submitVerdict(form(sent))).toEqual({ status: "pending", mail: "none", ref: expect.stringMatching(/^KN-[A-Z0-9]{6}$/) });
    listed = "listed";
    expect(files("mail")).toHaveLength(mails + 1);
    expect(files("mail").pop().text).toContain(number);
  });

  it("a register nobody can look in automatically: told before the PIN, not after", async () => {
    const { submitVerdict } = await import("@/app/[locale]/za-yuristi/actions");
    const sent = { finding: "f-1", verdict: "confirm", name: identity.name, route: "magistrate", number: "12", email: "a@example.invalid", consent: "on" };
    for (const how of ["card", "kep"]) expect(await withoutMail(() => submitVerdict(form({ ...sent, how })))).toEqual({ status: "no-team" });
    expect((await submitVerdict(form({ ...sent, how: "card" }))).status).toBe("card");
  });
});

describe("the way back to the problem", () => {
  it("the outcome names the problem the lawyer came from, for an answer and for a sign-in", async () => {
    const { cardFinding } = await import("@/lib/lawyer-flow");
    expect(cardFinding(form({ s: (await throughGateway(identity)).s }))).toBe("f-1");
    expect(cardFinding(form({ s: (await throughGateway(undefined, XFCC, { finding: "f-1" })).s }))).toBe("f-1");
    expect(cardFinding(form({ s: (await throughGateway(undefined)).s }))).toBeUndefined();
    expect(cardFinding(form({ s: "nonsense" }))).toBeUndefined();
  });
});

describe("the sign-in button", () => {
  it("goes to the gateway", async () => {
    const { cardSignIn } = await import("@/app/[locale]/za-yuristi/actions");
    const e = await cardSignIn().catch((x: { url: string }) => x);
    expect((e as { url: string }).url).toMatch(/^https:\/\/kep\.example\.invalid\/\?r=[\w-]+&s=[\w-]+$/);
  });
});
