// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// the signed-file route from the form to the filed answer; the signature check itself is lawyer-kep.test.ts's
const jar = new Map<string, string>();
let n = 0;
let ip: string | undefined;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": ip ?? `10.3.${Math.floor(++n / 250)}.${n % 250}` }),
}));
vi.mock("@/lib/lawyer-data", () => ({ REGISTRY: {}, decisionFor: () => ({ status: "open", confirm: [], dispute: [], unclear: [], counted: [] }) }));
vi.mock("@/lib/data", () => ({
  getFinding: (id: string) => (id === "f-1" ? { id: "f-1", kind: "repealed", tgt: { act: "a", slug: "s" }, src: { act: "a", slug: "s" }, asOf: "2026-01-01" } : undefined),
  getAct: () => undefined,
}));
vi.mock("@/lib/lawyer-register", () => ({ lookupRoute: (r: string) => r === "advocate" || r === "notary", registerLookup: async () => "listed" }));
let signer: { ok: true; name: string; tsp: string; person: string } | { ok: false; reason: "revocation-unavailable" };
vi.mock("@/lib/lawyer-kep", async (orig) => ({ ...(await orig<typeof import("@/lib/lawyer-kep")>()), verifyKep: async () => signer }));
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

const ORIGIN = "https://koigonapisa.bg";
const dir = mkdtempSync(path.join(tmpdir(), "kn-file-"));
beforeAll(() => {
  process.env.LAWYER_SECRET = "test-secret-test-secret-test-secret-0000";
  process.env.LAWYER_DRY_RUN = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => {
  jar.clear();
  down = undefined;
  signer = { ok: true, name: "Анна Петрова Иванова", tsp: "Test", person: "H-0123456789abcdef" };
});

const issues = () => readdirSync(dir).filter((f) => f.endsWith("-issue.json")).map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")).labels[0] as string);
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const answer = (number: string, attempt: string) => ({ finding: "f-1", verdict: "confirm", as: "new", how: "kep", name: "Анна Петрова Иванова", route: "advocate", number, consent: "on", attempt });
const start = async (o: Record<string, string>) => {
  const r = await (await import("@/app/[locale]/za-yuristi/actions")).submitVerdict(form(o));
  if (r.status !== "kep") throw new Error(r.status);
  return r.token;
};
const upload = async (t: string, origin = ORIGIN) => {
  const { POST } = await import("@/app/api/lawyer/kep/route");
  const body = form({ t });
  body.set("file", new File(["signed"], "a.pdf", { type: "application/pdf" }));
  return POST(new Request(`${ORIGIN}/api/lawyer/kep`, { method: "POST", body, headers: { origin } }));
};

describe("the signed file (app/api/lawyer/kep)", () => {
  it("files the answer; the reply lost, the same file again finishes instead of „used“", async () => {
    const t = await start(answer("1100060001", "attempt-file-1"));
    const bind = jar.get("kn_kep")!;
    const before = issues().length;
    const first = await (await upload(t)).json();
    expect(first.status).toBe("filed");
    // the browser never saw the reply: it still has the cookie it had
    jar.clear();
    jar.set("kn_kep", bind);
    expect(await (await upload(t)).json()).toMatchObject({ status: "filed", number: first.number });
    expect(issues()).toHaveLength(before + 2);
    // without the cookie, or with another person's signature, the file opens nothing
    jar.clear();
    expect(await (await upload(t)).json()).toEqual({ status: "expired" });
    jar.set("kn_kep", bind);
    signer = { ok: true, name: "Анна Петрова Иванова", tsp: "Test", person: "H-ffffffffffffffff" };
    expect(await (await upload(t)).json()).toEqual({ status: "refused", reason: "replay" });
    expect(jar.has("kn_session")).toBe(false);
  });

  it("GitHub failed after the КЕП passed: the same file, or just the form, completes it", async () => {
    const before = issues().length;
    const t = await start(answer("1100060002", "attempt-file-2"));
    down = "lawyer-registry";
    expect(await (await upload(t)).json()).toEqual({ status: "upstream-error", kepName: "Анна Петрова Иванова" });
    expect(await (await upload(t)).json()).toMatchObject({ status: "upstream-error" });
    down = undefined;
    expect((await (await upload(t)).json()).status).toBe("filed");
    expect(issues().slice(before).sort()).toEqual(["lawyer-registry", "lawyer-verdict"]);
  });

  it("the issuer did not answer: the same file may be tried again", async () => {
    const t = await start(answer("1100060003", "attempt-file-3"));
    const good = signer;
    signer = { ok: false, reason: "revocation-unavailable" };
    expect(await (await upload(t)).json()).toEqual({ status: "refused", reason: "revocation-unavailable" });
    signer = good;
    expect((await (await upload(t)).json()).status).toBe("filed");
  });

  it("another site's page is „forbidden“, not „expired“; over the limit is 429 with the wait", async () => {
    const res = await upload("t", "https://evil.example");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ status: "forbidden" });
    ip = "10.8.8.8";
    let r = await upload("t");
    for (let i = 0; i < 30 && r.status !== 429; i++) r = await upload("t");
    ip = undefined;
    expect(r.status).toBe(429);
    expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await r.json()).toMatchObject({ status: "rate-limited" });
  });
});
