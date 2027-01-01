// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LIVE_TTL, REQUEST_TTL, emptyLive, prune, registryNow, requestOf, verdictsNow, type LiveFile, type LiveLawyer, type LiveVerdict } from "@/lib/lawyer-overlay";
import type { StoredLawyer } from "@/lib/lawyer";

// the whole channel with a private store: approvals, answers and letters, nothing sent anywhere
const jar = new Map<string, string>();
let n = 0;
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
    delete: (k: string) => void jar.delete(k),
  }),
  headers: async () => new Headers({ "x-forwarded-for": `10.9.${Math.floor(++n / 250)}.${n % 250}` }),
}));
const registry: Record<string, StoredLawyer> = {};
vi.mock("@/lib/lawyer-data", () => ({ REGISTRY: registry, VERDICTS: [] }));
const F1 = { id: "f-1", act: "a", kind: "repealed", tgt: { act: "a", slug: "s", label: "чл. 2 от А" }, src: { act: "a", slug: "s", label: "чл. 1 от А" }, asOf: "2026-01-01" };
vi.mock("@/lib/data", () => ({ getFinding: (id: string) => (id === "f-1" ? F1 : id === "f-2" ? { ...F1, id } : undefined), getAct: () => undefined }));
let listed: "listed" | "not-listed" = "listed";
vi.mock("@/lib/lawyer-register", () => ({ lookupRoute: (r: string) => r === "advocate" || r === "notary", registerLookup: async () => listed }));
let mailDown = false;
vi.mock("@/lib/lawyer-transport", async (orig) => {
  const m = await orig<typeof import("@/lib/lawyer-transport")>();
  return {
    ...m,
    sendMail: async (mail: Parameters<typeof m.sendMail>[0]) => {
      if (mailDown) throw new Error("SES down");
      return m.sendMail(mail);
    },
  };
});

const SECRET = "test-secret-test-secret-test-secret-0000";
const ORIGIN = "https://koigonapisa.bg";
const dry = mkdtempSync(path.join(tmpdir(), "kn-live-dry-"));
const accounts = mkdtempSync(path.join(tmpdir(), "kn-live-acc-"));
beforeAll(() => {
  process.env.LAWYER_SECRET = SECRET;
  process.env.LAWYER_DRY_RUN = dry;
  process.env.WEBAUTHN_ORIGIN = "http://localhost:3020";
  process.env.ACCOUNTS_DIR = accounts;
  process.env.REVIEW_NOTIFY_TO = "team@example.invalid";
});
afterAll(() => {
  delete process.env.ACCOUNTS_DIR;
  for (const d of [dry, accounts]) rmSync(d, { recursive: true, force: true });
});
beforeEach(() => {
  jar.clear();
  listed = "listed";
  mailDown = false;
  for (const k of Object.keys(registry)) delete registry[k];
});

const files = (kind: string) =>
  readdirSync(dry)
    .filter((f) => f.endsWith(`-${kind}.json`))
    .sort()
    .map((f) => JSON.parse(readFileSync(path.join(dry, f), "utf8")));
const mailsTo = (to: string) => files("mail").filter((m) => m.to.includes(to));
const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const actions = () => import("@/app/[locale]/za-yuristi/actions");
const live = async () => (await import("@/lib/lawyer-live")).readLive({ fresh: true });

/** A КЕП accepted a moment ago in this browser. */
async function kep(person: string, nonce: string) {
  const { seal } = await import("@/lib/seal");
  jar.set("kn_kep_ok", seal({ v: 1, nonce, name: "Анна Петрова Иванова", tsp: "Test", person }, "kep-proven", SECRET, 60_000));
}
const who = (number: string, o: Record<string, string> = {}) => ({ name: "Анна Петрова Иванова", route: "advocate", number, consent: "on", ...o });
const tokenOf = (mail: { text: string }) => new URL(mail.text.match(/https:\S+odobri\S+/)![0]).searchParams.get("t")!;
async function ask(person: string, number: string, email?: string) {
  listed = "not-listed";
  await kep(person, `nonce-${number}`);
  const sent = form({ ...who(number, email ? { email } : {}), finding: "f-1", verdict: "confirm", as: "proven", attempt: `attempt-${number}` });
  const r = await (await actions()).submitVerdict(sent);
  if (r.status !== "pending") throw new Error(JSON.stringify(r));
  return { ref: r.ref, mail: r.mail, t: tokenOf(mailsTo("team@example.invalid").at(-1)), sent };
}

describe("what happened since the last collection (lawyer-overlay.ts)", () => {
  const T = 1_800_000_000_000;
  const lawyer = (o: Partial<LiveLawyer> = {}): LiveLawyer => ({ route: "advocate", verified: "2027-01-01", by: "maintainer", holder: "H-1", at: T, issue: 7, url: "u", ...o });
  const line = (issue: number, o: Partial<LiveVerdict> = {}): LiveVerdict => ({ issue, finding: "f", reviewer: "L-a", verdict: "confirm", at: T, ...o });
  const file = (o: Partial<LiveFile>): LiveFile => ({ ...emptyLive(), ...o });

  it("an approval counts at once, for a week without the collection's word", () => {
    expect(registryNow({}, file({ lawyers: { "L-a": lawyer() } }), T)["L-a"]).toEqual({ route: "advocate", verified: "2027-01-01", by: "maintainer", holder: "H-1" });
    expect(registryNow({}, file({ lawyers: { "L-a": lawyer() } }), T + LIVE_TTL)).toEqual({});
  });

  it("a revocation in the public registry always wins", () => {
    const revoked: StoredLawyer = { route: "advocate", verified: "2026-01-01", by: "kep", holder: "H-0", revoked: true };
    expect(registryNow({ "L-a": revoked }, file({ lawyers: { "L-a": lawyer() } }), T)["L-a"]).toEqual(revoked);
  });

  it("only a maintainer changes whose КЕП a known lawyer's is", () => {
    const known: StoredLawyer = { route: "advocate", verified: "2026-01-01", by: "kep", holder: "H-0" };
    expect(registryNow({ "L-a": known }, file({ lawyers: { "L-a": lawyer({ by: "kep" }) } }), T)["L-a"]!.holder).toBe("H-0");
    expect(registryNow({ "L-a": known }, file({ lawyers: { "L-a": lawyer() } }), T)["L-a"]!.holder).toBe("H-1");
  });

  it("an answer is there once, whichever side it comes from; what is collected or old is dropped", () => {
    const l = file({ verdicts: [line(3), line(4)], requests: { "KN-1": { id: "L-a", route: "advocate", at: T, state: "waiting" } }, mails: { x: T }, sending: { y: T } });
    expect(verdictsNow([line(3)], l, T).map((v) => v.issue)).toEqual([3, 4]);
    expect(prune(l, { registry: {}, verdicts: [line(3)] }, T).verdicts.map((v) => v.issue)).toEqual([4]);
    const later = prune(l, { registry: {}, verdicts: [] }, T + REQUEST_TTL);
    expect([later.verdicts, later.requests, later.mails, later.sending]).toEqual([[], {}, {}, {}]);
  });

  it("the request a holder has open is the latest, unless it was approved", () => {
    const l = file({ requests: { "KN-1": { id: "L-a", route: "advocate", holder: "H-1", at: T, state: "declined" }, "KN-2": { id: "L-a", route: "advocate", holder: "H-1", at: T + 1, state: "waiting" } } });
    expect(requestOf(l, "H-1")?.ref).toBe("KN-2");
    expect(requestOf(l, "H-2")).toBeUndefined();
    l.requests["KN-2"]!.state = "approved";
    expect(requestOf(l, "H-1")).toBeUndefined();
  });
});

describe("a lawyer the register does not confirm", () => {
  it("asks once, gets one letter with the number, and is in force the moment a maintainer approves", async () => {
    const P = "H-aaaaaaaaaaaaaaaa";
    const a = await ask(P, "1200000001", "anna@example.invalid");
    expect(a.mail).toBe("sent");
    // the reply was lost, the same sending again: the same number, no second letter to anyone
    await kep(P, "nonce-1200000001");
    expect(await (await actions()).submitVerdict(a.sent)).toEqual({ status: "pending", mail: "sent", ref: a.ref });
    const [received, ...more] = mailsTo("anna@example.invalid");
    expect(more).toEqual([]);
    expect(received.subject).toContain(a.ref);
    expect(received.text).toContain("чл. 1 от А");
    expect(mailsTo("team@example.invalid").filter((m) => m.subject.includes(a.ref))).toHaveLength(1);
    // no name, number or email in the store
    const kept = readFileSync(path.join(accounts, "lawyers", "live.json"), "utf8");
    expect(kept).not.toMatch(/anna@|Анна|1200000001/);

    // the same КЕП before the check: told so, with the number
    const { signInKnown } = await import("@/lib/lawyer-flow");
    const grant = { v: 1 as const, nonce: "x", name: "Анна Петрова Иванова", tsp: "Test", person: P };
    expect(await signInKnown(grant, SECRET)).toEqual({ status: "waiting", ref: a.ref });

    const { approveLawyer, declineLawyer } = await actions();
    const done = await approveLawyer(form({ t: a.t }));
    expect(done).toMatchObject({ status: "approved", now: true, mail: "sent" });
    expect(await approveLawyer(form({ t: a.t }))).toEqual(done);
    expect(await declineLawyer(form({ t: a.t, reason: "not-found" }))).toEqual({ status: "already-approved" });
    const letters = mailsTo("anna@example.invalid");
    expect(letters).toHaveLength(2);
    expect(letters[1].text).toContain("вече се зачитат");

    // public and auditable: one registry issue and the answer that waited; and it counts now
    const id = (done as { id: string }).id;
    expect(files("issue").filter((i) => i.body.includes(id)).map((i) => i.labels[0])).toEqual(["lawyer-registry", "lawyer-verdict"]);
    const { decisionNow } = await import("@/lib/lawyer-queue");
    expect(decisionNow(await live(), F1 as never).confirm).toEqual([id]);
    // and the same КЕП signs in, without a deploy
    expect(await signInKnown(grant, SECRET)).toEqual({ status: "filed", id, verified: true });
    expect(jar.has("kn_session")).toBe(true);
  });

  it("not approved: the reason by letter and at the next КЕП; nothing is made public", async () => {
    const P = "H-bbbbbbbbbbbbbbbb";
    const before = files("issue").length;
    const a = await ask(P, "1200000002", "boris@example.invalid");
    const { declineLawyer } = await actions();
    expect(await declineLawyer(form({ t: a.t }))).toEqual({ status: "no-reason" });
    expect(await declineLawyer(form({ t: a.t, reason: "other" }))).toEqual({ status: "no-reason" });
    const said = { t: a.t, reason: "other-name", note: "Номерът е на Б. Петров." };
    expect(await declineLawyer(form(said))).toMatchObject({ status: "declined", mail: "sent" });
    expect(await declineLawyer(form(said))).toMatchObject({ status: "declined", mail: "sent" });
    const letters = mailsTo("boris@example.invalid");
    expect(letters).toHaveLength(2);
    expect(letters[1].text).toContain("на друго име");
    expect(letters[1].text).toContain("Номерът е на Б. Петров.");
    expect(files("issue")).toHaveLength(before);
    const { signInKnown } = await import("@/lib/lawyer-flow");
    expect(await signInKnown({ v: 1, nonce: "y", name: "Анна Петрова Иванова", tsp: "Test", person: P }, SECRET)).toMatchObject({ status: "unknown", declined: "other-name" });
  });

  it("no address: no letter, and the page does not promise one", async () => {
    const before = files("mail").length;
    expect((await ask("H-cccccccccccccccc", "1200000003")).mail).toBe("none");
    expect(files("mail")).toHaveLength(before + 1);
  });

  it("mail down: the lawyer is told that nothing was sent, and the retry sends each letter once", async () => {
    mailDown = true;
    await expect(ask("H-dddddddddddddddd", "1200000004", "vera@example.invalid")).rejects.toThrow("upstream-error");
    mailDown = false;
    expect((await ask("H-dddddddddddddddd", "1200000004", "vera@example.invalid")).mail).toBe("sent");
    expect(mailsTo("vera@example.invalid")).toHaveLength(1);
  });
});

describe("a letter is sent only when SES has taken it (lib/lawyer-mailer.ts)", () => {
  const letter = () => ({ subject: "s", text: "t", html: "h" });
  const send = async (key: string, to: string) => (await import("@/lib/lawyer-mailer")).sendOnce(key, to, letter);
  const put = async (o: Partial<LiveFile>) => (await import("@/lib/lawyer-live")).changeLive((l) => ({ ...l, ...o }), "test");

  it("a server that stopped between the claim and SES: the retry sends, and only then is it recorded", async () => {
    await put({ sending: { "received:KN-DEAD01": Date.now() - 60_000 } });
    expect(await send("received:KN-DEAD01", "dead@example.invalid")).toBe("sent");
    expect(mailsTo("dead@example.invalid")).toHaveLength(1);
    const l = await live();
    expect([l.mails["received:KN-DEAD01"], l.sending["received:KN-DEAD01"]]).toEqual([expect.any(Number), undefined]);
  });

  it("another server is still at it: „sent“ if it finishes, else not", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const wait = async (r: Promise<string>, then?: () => Promise<unknown>) => {
        let out: string | undefined;
        void r.then((x) => (out = x));
        for (let i = 0; out === undefined && i < 500; i++) {
          await new Promise((done) => setImmediate(done));
          if (i === 20) await then?.();
          if (i >= 20) await vi.advanceTimersByTimeAsync(1000);
        }
        return out;
      };
      await put({ sending: { "received:KN-BUSY01": Date.now(), "received:KN-BUSY02": Date.now() } });
      expect(await wait(send("received:KN-BUSY01", "busy@example.invalid"), () => put({ sending: {}, mails: { "received:KN-BUSY01": Date.now() } }))).toBe("sent");
      await put({ sending: { "received:KN-BUSY02": Date.now() } });
      expect(await wait(send("received:KN-BUSY02", "busy@example.invalid"))).toBe("failed");
      expect(mailsTo("busy@example.invalid")).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refused by SES: the claim is given back at once", async () => {
    mailDown = true;
    expect(await send("received:KN-DOWN01", "down@example.invalid")).toBe("failed");
    const l = await live();
    expect([l.mails["received:KN-DOWN01"], l.sending["received:KN-DOWN01"]]).toEqual([undefined, undefined]);
    mailDown = false;
    expect(await send("received:KN-DOWN01", "down@example.invalid")).toBe("sent");
    expect(mailsTo("down@example.invalid")).toHaveLength(1);
  });
});

describe("the request this browser sent (lib/kep-grant.ts saveAsked)", () => {
  const here = async () => (await import("@/lib/lawyer-flow")).askedHere();

  it("is known by its number alone until it is decided", async () => {
    const a = await ask("H-eeeeeeeeeeeeeeee", "1200000005");
    expect(await here()).toBe(a.ref);
    const { unseal } = await import("@/lib/seal");
    expect(unseal(jar.get("kn_kep_asked")!, "kep-result", SECRET)).toEqual({ status: "waiting", ref: a.ref });
    // the form sent again after the КЕП was used up: the request is there, no time ran out
    expect(await (await actions()).registerLawyer(form(who("1200000005")))).toEqual({ status: "waiting", ref: a.ref });
    await (await actions()).declineLawyer(form({ t: a.t, reason: "not-found" }));
    expect(await here()).toBeUndefined();
  });

  it("goes with a new КЕП, „Използвайте друг КЕП“ and a sign-in; a forged cookie is nothing", async () => {
    const { saveGrant } = await import("@/lib/kep-grant");
    await ask("H-ffffffffffffffff", "1200000006");
    await saveGrant({ v: 1, nonce: "z", name: "Борис Петров", tsp: "Test" }, SECRET);
    expect(await here()).toBeUndefined();
    await ask("H-ffffffffffffffff", "1200000007");
    await (await actions()).forgetKep();
    expect(await here()).toBeUndefined();
    jar.set("kn_kep_asked", "KN-ABCDEF");
    expect(await here()).toBeUndefined();
    await ask("H-ffffffffffffffff", "1200000008");
    listed = "listed";
    await kep("H-1111111111111111", "nonce-1200000009");
    expect((await (await actions()).registerLawyer(form(who("1200000009")))).status).toBe("filed");
    expect(await here()).toBeUndefined();
  });
});

describe("answers at one tap (app/api/lawyer/answer)", () => {
  const signIn = async (number: string) => {
    listed = "listed";
    await kep(`H-${number}`.padEnd(18, "0"), `nonce-${number}`);
    const r = await (await actions()).registerLawyer(form(who(number)));
    if (r.status !== "filed" || !r.id) throw new Error(JSON.stringify(r));
    return r.id;
  };
  const post = async (body: unknown, origin = ORIGIN) => {
    const { POST } = await import("@/app/api/lawyer/answer/route");
    return POST(new Request(`${ORIGIN}/api/lawyer/answer`, { method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } }));
  };

  it("two lawyers, two taps: each counts at once, and says what is left", async () => {
    const a = await signIn("1300000001");
    const answer = { finding: "f-2", verdict: "confirm", attempt: "attempt-tap-1", by: a };
    const first = await (await post(answer)).json();
    expect(first).toMatchObject({ status: "filed", standing: "one-left" });
    // the same sending from a page that closed: the same issue
    expect(await (await post(answer)).json()).toMatchObject({ number: first.number });
    const b = await signIn("1300000002");
    // an answer kept from the lawyer before is not filed under this one's name
    expect(await (await post({ ...answer, attempt: "attempt-tap-2" })).json()).toEqual({ status: "other-lawyer" });
    expect(await (await post({ finding: "f-2", verdict: "confirm", attempt: "attempt-tap-3", by: b })).json()).toMatchObject({ status: "filed", standing: "enough" });
  });

  it("a third lawyer settles a dispute only from a page that showed both sides", async () => {
    // f-1 has one confirmation from the approval above; this one disputes it
    const d = await signIn("1300000003");
    expect(await (await post({ finding: "f-1", verdict: "dispute", reason: "in-force", attempt: "attempt-tap-4", by: d })).json()).toMatchObject({ standing: "third" });
    const blind = await signIn("1300000004");
    expect(await (await post({ finding: "f-1", verdict: "confirm", attempt: "attempt-tap-5", by: blind })).json()).toMatchObject({ standing: "third" });
    const third = await signIn("1300000005");
    expect(await (await post({ finding: "f-1", verdict: "confirm", seen: "on", attempt: "attempt-tap-6", by: third })).json()).toMatchObject({ standing: "enough" });
    expect(files("issue").at(-1).body).toContain('"adjudicates": true');
    expect(files("issue").at(-1).body).not.toContain('"seen"');
  });

  it("another site, another body, nobody signed in: nothing is filed", async () => {
    const before = files("issue").length;
    expect((await post({ finding: "f-1", verdict: "confirm" }, "https://evil.invalid")).status).toBe(403);
    expect(await (await post("x")).json()).toEqual({ status: "session-expired", was: "lawyer" });
    expect(await (await post({ finding: "f-1", verdict: "confirm" })).json()).toEqual({ status: "session-expired", was: "lawyer" });
    expect(files("issue")).toHaveLength(before);
  });

  it("the day's list goes out once, only when asked, and its address is not kept", async () => {
    const id = await signIn("1300000006");
    const { sendReceipt } = await actions();
    expect(await sendReceipt(form({ email: "list@example.invalid" }))).toEqual({ status: "nothing" });
    await post({ finding: "f-1", verdict: "unclear", attempt: "attempt-tap-7", by: id });
    expect(await sendReceipt(form({ email: "nope" }))).toEqual({ status: "invalid" });
    for (let i = 0; i < 2; i++) expect(await sendReceipt(form({ email: "list@example.invalid" }))).toEqual({ status: "sent" });
    const letters = mailsTo("list@example.invalid");
    expect(letters).toHaveLength(1);
    expect(letters[0].text).toContain("чл. 1 от А → чл. 2 от А: не мога да преценя");
    expect(readFileSync(path.join(accounts, "lawyers", "live.json"), "utf8")).not.toContain("list@");
  });
});
