// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPO } from "./helpers";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/lawyer-data", () => ({ REGISTRY: {}, VERDICTS: [] }));
const dir = mkdtempSync(path.join(tmpdir(), "billing-"));
const SECRET = "unit-only-not-a-secret-0000000000000000";
const ORIGIN = "http://localhost:3020";
process.env.ACCOUNTS_DIR = dir;
process.env.LAWYER_SECRET = SECRET;
process.env.WEBAUTHN_ORIGIN = ORIGIN;

const PRICE = "price_unit";
const HOOK = "whsec_unit";
interface Sub { id: string; customer: string; status: string; metadata: Record<string, string>; cancel_at: number | null; cancel_at_period_end: boolean; items: { data: { current_period_start: number; current_period_end: number }[] }; latest_invoice: { status: string } }
interface Customer { id: string; metadata: Record<string, string>; deleted?: true }
interface Session { id: string; url: string; status: string; customer: string; metadata: Record<string, string> }

/** Stripe, as far as billing asks it. The signatures are checked by the real library. */
const at = vi.hoisted(() => ({
  subs: [] as unknown[],
  customers: {} as Record<string, unknown>,
  invoices: [] as { id: string; customer: string; status: string; auto_advance: boolean }[],
  sessions: [] as unknown[],
  /** By idempotency key, as Stripe keeps them. */
  keys: {} as Record<string, unknown>,
  created: [] as Record<string, unknown>[],
  calls: [] as string[],
  /** How often a client was asked for. */
  clients: 0,
  down: false,
  /** The one call Stripe does not answer. */
  broken: "",
  /** Done once, after Stripe has answered about the subscriptions and before the answer arrives. */
  meanwhile: undefined as (() => void | Promise<void>) | undefined,
  /** Done once, before the next write to the store. */
  beforePut: undefined as (() => void) | undefined,
  /** The same, before the next deletion. */
  beforeDel: undefined as (() => void) | undefined,
  jar: new Map<string, string>(),
  n: 0,
}));
const subs = at.subs as Sub[];
const sessions = at.sessions as Session[];
const customers = at.customers as Record<string, Customer>;

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (k: string) => (at.jar.has(k) ? { value: at.jar.get(k)! } : undefined), set: (k: string, v: string) => void at.jar.set(k, v), delete: (k: string) => void at.jar.delete(k) }),
  headers: async () => new Headers({ "x-forwarded-for": `10.1.${Math.floor(++at.n / 250)}.${at.n % 250}` }),
}));
vi.mock("@/lib/store", async (original) => {
  const real = await original<typeof import("@/lib/store")>();
  type Store = NonNullable<ReturnType<typeof real.store>>;
  const s: Store = {
    get: (k) => real.store()!.get(k),
    async del(...a) {
      const f = at.beforeDel;
      at.beforeDel = undefined;
      f?.();
      return real.store()!.del(...a);
    },
    async put(...a) {
      const f = at.beforePut;
      at.beforePut = undefined;
      f?.();
      return real.store()!.put(...a);
    },
  };
  return { ...real, store: () => s };
});
vi.mock("@/lib/stripe-donate", async (original) => {
  const real = await original<typeof import("@/lib/stripe-donate")>();
  const { default: S } = await import("stripe");
  const none = () => Object.assign(new Error("no such thing"), { code: "resource_missing" });
  const call = (name: string) => {
    at.calls.push(name);
    if (at.down || at.broken === name) throw new Error("down");
  };
  const customer = (id: string) => {
    const c = (at.customers as Record<string, Customer>)[id];
    if (!c) throw none();
    return c;
  };
  const once = <T,>(o: { idempotencyKey?: string } | undefined, make: () => T): T => structuredClone((o?.idempotencyKey ? (at.keys[o.idempotencyKey] ??= make()) : make()) as T);
  const api = {
    webhooks: new S("sk_test_unit").webhooks,
    customers: {
      create: async (p: { metadata: Record<string, string> }, o?: { idempotencyKey?: string }) => {
        call("customers.create");
        return once(o, () => {
          const id = `cus_${++at.n}`;
          return (at.customers[id] = { id, object: "customer", metadata: { ...p.metadata } });
        });
      },
      retrieve: async (id: string) => {
        call("customers.retrieve");
        return structuredClone(customer(id));
      },
      update: async (id: string, p: { metadata: Record<string, string> }) => {
        call("customers.update");
        const c = customer(id);
        if (c.deleted) throw none();
        for (const [k, v] of Object.entries(p.metadata)) if (v) c.metadata[k] = v; else delete c.metadata[k];
        return c;
      },
    },
    subscriptions: {
      list: async (p: { customer: string }) => {
        call("subscriptions.list");
        const data = structuredClone((at.subs as Sub[]).filter((s) => s.customer === p.customer));
        const f = at.meanwhile;
        at.meanwhile = undefined;
        await f?.();
        return { data };
      },
      cancel: async (id: string) => {
        call("subscriptions.cancel");
        (at.subs as Sub[]).find((s) => s.id === id)!.status = "canceled";
      },
    },
    invoices: {
      list: async (p: { customer: string; status: string }) => ({ data: at.invoices.filter((i) => i.customer === p.customer && i.status === p.status) }),
      voidInvoice: async (id: string) => void (at.invoices.find((i) => i.id === id)!.status = "void"),
      update: async (id: string, p: object) => void Object.assign(at.invoices.find((i) => i.id === id)!, p),
    },
    checkout: {
      sessions: {
        list: async (p: { customer: string; status?: string }) => {
          call("sessions.list");
          return { data: (at.sessions as Session[]).filter((s) => s.customer === p.customer && (!p.status || s.status === p.status)).reverse() };
        },
        expire: async (id: string) => void ((at.sessions as Session[]).find((s) => s.id === id)!.status = "expired"),
        create: async (p: { customer: string; metadata: Record<string, string> }, o?: { idempotencyKey?: string }) => {
          call("sessions.create");
          return once(o, () => {
            at.created.push(p);
            const id = ++at.n;
            const s = { id: `cs_${id}`, url: `https://checkout.stripe.com/c/${id}`, status: "open", customer: p.customer, metadata: p.metadata };
            at.sessions.push(s);
            return s;
          });
        },
      },
    },
    billingPortal: {
      sessions: {
        create: async (p: { customer: string; configuration?: string }) => {
          call("portal");
          if (customer(p.customer).deleted) throw none();
          return { url: `https://billing.stripe.com/p/${p.customer}/${p.configuration}` };
        },
      },
    },
    prices: { retrieve: async () => ({ active: true, unit_amount: 1234, currency: "eur", recurring: { interval: "month", interval_count: 1 } }) },
  };
  return {
    ...real,
    stripeClient: () => {
      at.clients++;
      return process.env.STRIPE_SECRET_KEY ? (api as unknown as Stripe) : null;
    },
  };
});

import { POST as account } from "@/app/api/account/route";
import { GET as words, POST as ask } from "@/app/api/billing/route";
import { POST as hook } from "@/app/api/stripe/webhook/route";
import type { Account } from "@/lib/accounts";
import { accountView } from "@/lib/account-view";
import { billingOpen, billingSince, hasBilling, PURPOSE, subscribeUrl } from "@/lib/billing";
import { entitlement, entitlementOf } from "@/lib/entitlement";
import { redeemInvite } from "@/lib/invites";
import { seal } from "@/lib/seal";
import { TERMS_FROM, termsFrom } from "@/lib/terms";

const file = (id: string) => path.join(dir, `accounts/${id}.json`);
const read = (id: string) => JSON.parse(readFileSync(file(id), "utf8")) as Account;
const write = (a: Account) => {
  mkdirSync(path.dirname(file(a.id)), { recursive: true });
  writeFileSync(file(a.id), JSON.stringify(a));
};
const id = () => ++at.n;
const person = (more: Partial<Account> = {}): string => {
  const who = `U-${id().toString(16).padStart(10, "0")}`;
  write({ v: 1, id: who, created: "2026-12-30", passkeys: [], ...more });
  return who;
};
const signIn = (who: string) => void at.jar.set("kn_session", seal({ a: who, g: 0 }, "account-v1", SECRET, 3_600_000));
const script = (name: string, ...args: string[]) => execFileSync("node", [path.join(REPO, `scripts/${name}.mjs`), ...args], { encoding: "utf8", env: { ...process.env, ACCOUNTS_DIR: dir }, stdio: ["ignore", "pipe", "ignore"] }).trim();
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);
const INVITE = { on: true, plan: "invite", granted_at: "2027-01-01T00:00:00.000Z", source: "c941b243" };

function subscription(who: string, customer: string, status = "active"): Sub {
  const s: Sub = { id: `sub_${id()}`, customer, status, metadata: { purpose: PURPOSE, site: "localhost:3020", account: who }, cancel_at: null, cancel_at_period_end: false, items: { data: [{ current_period_start: now(), current_period_end: now() + 30 * DAY }] }, latest_invoice: { status: "paid" } };
  subs.push(s);
  return s;
}
/** The account pays on Stripe's page. */
async function pay(who: string, status = "active"): Promise<Sub> {
  await subscribeUrl(read(who));
  const { customer } = read(who).billing!;
  for (const c of sessions) if (c.customer === customer && c.status === "open") c.status = "complete";
  return subscription(who, customer, status);
}
async function tell(type: string, object: object, secret = HOOK): Promise<number> {
  const payload = JSON.stringify({ id: `evt_${id()}`, object: "event", type, data: { object } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  return (await hook(new Request(`${ORIGIN}/api/stripe/webhook`, { method: "POST", headers: { "stripe-signature": signature }, body: payload }))).status;
}
const updated = (s: Sub, more: object = {}) => tell("customer.subscription.updated", { id: s.id, object: "subscription", customer: s.customer, metadata: s.metadata, ...more });
const invoice = (type: "paid" | "payment_failed", s: Sub) => tell(`invoice.${type}`, { id: "in_1", object: "invoice", customer: s.customer, metadata: {}, parent: { subscription_details: { metadata: s.metadata } } });
const post = (to: typeof ask, where: string, body: object, origin = ORIGIN) => to(new Request(`${ORIGIN}${where}`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) }));
const op = (name: string, origin?: string) => post(ask, "/api/billing", { op: name }, origin);
const remove = () => post(account, "/api/account", { op: "delete", confirm: true });
const errors = () => vi.mocked(console.error).mock.calls.flat().join("\n");

beforeEach(() => {
  subs.length = sessions.length = at.created.length = at.invoices.length = at.calls.length = at.clients = 0;
  at.down = false;
  at.broken = "";
  at.meanwhile = at.beforePut = at.beforeDel = undefined;
  at.jar.clear();
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", HOOK);
  vi.stubEnv("STRIPE_PRICE_PRO", PRICE);
  vi.stubEnv("STRIPE_PORTAL_CONFIG", "bpc_unit");
  vi.stubEnv("BILLING_FROM", "2026-12-01");
  for (const m of ["info", "warn", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-10T10:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the switch", () => {
  it("is off without a day, a price, the portal's settings or a key, and before the day in Sofia", () => {
    expect(billingOpen()).toBe(true);
    for (const [k, v] of [["BILLING_FROM", ""], ["BILLING_FROM", "soon"], ["BILLING_FROM", "2027-01-11"], ["STRIPE_PRICE_PRO", ""], ["STRIPE_PORTAL_CONFIG", ""], ["STRIPE_SECRET_KEY", ""]] as const) {
      const before = process.env[k]!;
      vi.stubEnv(k, v);
      expect(billingOpen(), `${k}=${v}`).toBe(false);
      vi.stubEnv(k, before);
    }
    vi.stubEnv("BILLING_FROM", "2027-01-11");
    expect(billingOpen(new Date("2027-01-10T21:59:00Z"))).toBe(false);
    expect(billingOpen(new Date("2027-01-10T22:01:00Z"))).toBe(true);
  });

  it("the terms and the privacy page speak of it only while it is on, and are dated by it", () => {
    vi.stubEnv("BILLING_FROM", "2027-01-05");
    expect(termsFrom(billingSince())).toBe("2027-01-05");
    // no new ones are taken, and those there are go on
    vi.stubEnv("STRIPE_PRICE_PRO", "");
    expect(billingOpen()).toBe(false);
    expect(billingSince()).toBe("2027-01-05");
    vi.stubEnv("BILLING_FROM", "2027-01-11");
    expect(billingSince()).toBeUndefined();
    expect(termsFrom(undefined)).toBe(TERMS_FROM);
    vi.stubEnv("BILLING_FROM", "2026-12-01");
    expect(termsFrom(billingSince())).toBe(TERMS_FROM);
  });

  it("as on production, with a key and neither a day nor a price: nothing to see, an account can be deleted, and no client is made for Stripe", async () => {
    vi.stubEnv("BILLING_FROM", undefined);
    vi.stubEnv("STRIPE_PRICE_PRO", undefined);
    vi.stubEnv("STRIPE_PORTAL_CONFIG", undefined);
    const who = person();
    signIn(who);
    const a = read(who);
    expect(hasBilling(a)).toBe(false);
    expect(accountView({ a: who }, a, { configured: true, forum: false, billing: hasBilling(a) })).not.toHaveProperty("billing");
    expect((await words()).status).toBe(404);
    for (const o of ["subscribe", "manage"]) expect((await op(o)).status).toBe(404);
    expect((await op("check")).status).toBe(200);
    expect(billingSince()).toBeUndefined();
    expect((await remove()).status).toBe(200);
    expect(existsSync(file(who))).toBe(false);
    expect([at.clients, at.calls]).toEqual([0, []]);
  });

  it("the webhook, with neither a day nor a price: signatures are checked, others' events ask nothing, one of ours is followed", async () => {
    const who = person();
    const s = await pay(who);
    vi.stubEnv("BILLING_FROM", undefined);
    vi.stubEnv("STRIPE_PRICE_PRO", undefined);
    at.calls.length = 0;
    expect(await tell("customer.subscription.updated", { id: "sub_x", object: "subscription", customer: "cus_x", metadata: {} })).toBe(200);
    expect(await tell("customer.subscription.updated", { id: s.id, customer: s.customer, metadata: s.metadata }, "whsec_other")).toBe(400);
    expect(at.calls).toEqual([]);
    expect(await updated(s)).toBe(200);
    expect(entitlementOf(read(who)).access).toBe(true);
  });

  it("other people's events ask Stripe nothing", async () => {
    for (const m of [{}, { purpose: "koigonapisa-donation" }, { purpose: PURPOSE, site: "elsewhere.example", account: "U-0000000001" }])
      expect(await tell("customer.subscription.updated", { id: "sub_x", object: "subscription", customer: "cus_x", metadata: m })).toBe(200);
    expect(at.calls).toEqual([]);
  });

  it("off again, the price gone as well: whoever subscribed still manages it, renews it and loses access at the end", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    vi.stubEnv("BILLING_FROM", "");
    vi.stubEnv("STRIPE_PRICE_PRO", "");
    signIn(who);
    expect(await (await words()).json()).toEqual({ op: "manage", label: "Управление на абонамента" });
    expect(await (await op("manage")).json()).toMatchObject({ ok: true, url: expect.stringContaining("bpc_unit") });
    s.status = "canceled";
    expect(await tell("customer.subscription.deleted", { id: s.id, object: "subscription", customer: s.customer, metadata: s.metadata })).toBe(200);
    expect(await entitlement(who)).toMatchObject({ access: false });
  });
});

describe("from Stripe's word to access", () => {
  it("paid: access with the plan `pro`; the same news twice writes nothing new", async () => {
    const who = person();
    const s = await pay(who);
    expect(await entitlement(who)).toMatchObject({ access: false });
    expect(await tell("checkout.session.completed", { id: "cs_1", object: "checkout.session", customer: s.customer, metadata: s.metadata })).toBe(200);
    expect(await entitlement(who)).toMatchObject({ access: true, plan: "pro", source: s.id, limits: { perMinute: 600, perDay: 20_000, follows: 200 } });
    const before = readFileSync(file(who), "utf8");
    vi.setSystemTime(Date.now() + 5000);
    expect(await updated(s)).toBe(200);
    expect(readFileSync(file(who), "utf8")).toBe(before);
  });

  it("an unsigned or wrongly signed event does nothing", async () => {
    const who = person();
    const s = await pay(who);
    expect(await tell("customer.subscription.updated", { id: s.id, customer: s.customer, metadata: s.metadata }, "whsec_other")).toBe(400);
    expect((await hook(new Request(`${ORIGIN}/api/stripe/webhook`, { method: "POST", body: "{}" }))).status).toBe(400);
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect(await updated(s)).toBe(404);
    expect(await entitlement(who)).toMatchObject({ access: false });
  });

  it("stopped by its holder: access to the last day, then none; an old event after that brings nothing back", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    s.cancel_at_period_end = true;
    await updated(s);
    expect(await entitlement(who)).toMatchObject({ access: true });
    signIn(who);
    expect(await (await words()).json()).toEqual({ op: "manage", label: "Управление на абонамента", ends: "До 09.02.2027" });
    s.status = "canceled";
    await updated(s);
    expect(await entitlement(who)).toMatchObject({ access: false });
    // late, and still saying „active“ inside
    expect(await updated(s, { status: "active" })).toBe(200);
    expect(await entitlement(who)).toMatchObject({ access: false });
    // and it can be bought again
    const again = await pay(who);
    await updated(again);
    expect(await entitlement(who)).toMatchObject({ access: true, source: again.id });
  });

  it("stopped with a date instead of the flag, as Stripe's newer subscriptions are", async () => {
    const who = person();
    const s = await pay(who);
    s.cancel_at = now() + 10 * DAY;
    await updated(s);
    expect(read(who).billing!.ends).toBe("2027-01-20T10:00:00.000Z");
  });

  it("a renewal that is not paid ends access; paid after all, access is back", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    s.status = "past_due";
    s.latest_invoice.status = "open";
    await invoice("payment_failed", s);
    expect(await entitlement(who)).toMatchObject({ access: false });
    signIn(who);
    expect(await (await words()).json()).toMatchObject({ op: "manage" });
    s.status = "active";
    s.latest_invoice.status = "paid";
    await invoice("paid", s);
    expect(await entitlement(who)).toMatchObject({ access: true });
  });

  it("a period counts from its paid invoice: a renewal whose failure is never told gives three days, not a month", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    const first = read(who).billing!.until!;
    vi.setSystemTime(Date.now() + 30 * DAY * 1000);
    s.items.data = [{ current_period_start: now(), current_period_end: now() + 30 * DAY }];
    s.latest_invoice.status = "draft";
    await updated(s);
    expect(read(who).billing).toMatchObject({ on: true, until: first });
    expect(entitlementOf(read(who)).access).toBe(true);
    // no more news
    vi.setSystemTime(Date.now() + 4 * DAY * 1000);
    expect(entitlementOf(read(who)).access).toBe(false);
    s.latest_invoice.status = "paid";
    await invoice("paid", s);
    expect(entitlementOf(read(who)).access).toBe(true);
    vi.setSystemTime(Date.now() + 27 * DAY * 1000);
    expect(entitlementOf(read(who)).access).toBe(true);
  });

  it("a first payment that is not finished gives nothing", async () => {
    const who = person();
    await updated(await pay(who, "incomplete"));
    expect(await entitlement(who)).toMatchObject({ access: false });
  });

  it("Stripe or the store does not answer: 500, so that Stripe tells it again", async () => {
    const who = person();
    const s = await pay(who);
    at.down = true;
    expect(await updated(s)).toBe(500);
    at.down = false;
    at.beforePut = () => {
      throw new Error("store: GitHub 502");
    };
    expect(await updated(s)).toBe(500);
    expect(await updated(s)).toBe(200);
    expect(entitlementOf(read(who)).access).toBe(true);
  });

  it("an answer of Stripe's from before the end, written after it, does not stay", async () => {
    const who = person();
    const s = await pay(who);
    // „active“ is on its way to be written; meanwhile it ends, and that news finds nothing to change
    at.meanwhile = async () => {
      s.status = "canceled";
      expect(await updated(s)).toBe(200);
    };
    await updated(s);
    expect(entitlementOf(read(who)).access).toBe(false);
  });

  it("nothing to change, but the account was changed while Stripe was asked: it looks again", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    s.status = "canceled";
    await updated(s);
    at.meanwhile = () => write({ ...read(who), name: "междувременно", billing: { customer: s.customer, subscription: s.id, on: true, until: "2027-02-09T10:00:00.000Z" } });
    await updated(s);
    expect(read(who).name).toBe("междувременно");
    expect(read(who).billing!.on ?? false).toBe(false);
    expect(entitlementOf(read(who)).access).toBe(false);
  });

  it("two paid subscriptions at once: access, and an error that names both", async () => {
    const who = person();
    const s = await pay(who);
    const t = subscription(who, s.customer);
    await updated(t);
    expect(entitlementOf(read(who)).access).toBe(true);
    expect(errors()).toContain(`${who} pays for 2 subscriptions: ${s.id} ${t.id}`);
    // the end of one leaves the other
    s.status = "canceled";
    await updated(s);
    expect(await entitlement(who)).toMatchObject({ access: true, source: t.id });
  });

  it("an account that is not found is told of, not ended; one account's customer cannot name another", async () => {
    customers.cus_lost = { id: "cus_lost", metadata: {} };
    const s = subscription("U-ffffffffff", "cus_lost");
    expect(await updated(s)).toBe(200);
    expect(s.status).toBe("active");
    expect(errors()).toContain(s.id);
    const who = person({ billing: { customer: "cus_mine" } });
    customers.cus_thief = { id: "cus_thief", metadata: {} };
    await updated(subscription(who, "cus_thief"));
    expect(entitlementOf(read(who)).access).toBe(false);
  });
});

describe("a subscription beside an invite and a maintainer", () => {
  it("an invite taken away with --given leaves whoever pays; the end of the subscription leaves the invite", async () => {
    const who = person();
    const s = await pay(who);
    write({ ...read(who), access: INVITE });
    await updated(s);
    expect(await entitlement(who)).toMatchObject({ access: true, plan: "invite" });
    script("access", "revoke", who, "--given");
    expect(entitlementOf(read(who))).toMatchObject({ access: true, plan: "pro" });
    s.status = "canceled";
    write({ ...read(who), access: INVITE });
    await updated(s);
    expect(entitlementOf(read(who))).toMatchObject({ access: true, plan: "invite" });
  });

  it("a maintainer's revoke holds through every change of the subscription, until „unblock“ or „grant“", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    script("access", "revoke", who);
    for (const status of ["past_due", "active"]) {
      s.status = status;
      await updated(s);
      expect(entitlementOf(read(who)).access, status).toBe(false);
    }
    expect(script("access", "list")).toContain(`${who}\tblocked`);
    // it can still be stopped, and no other one started
    signIn(who);
    expect(await (await words()).json()).toMatchObject({ op: "manage" });
    script("access", "unblock", who);
    expect(entitlementOf(read(who))).toMatchObject({ access: true, plan: "pro" });
    script("access", "revoke", who);
    s.status = "canceled";
    await updated(s);
    // no code lifts it, and the code stays unused
    const code = script("invite", "mint", "--label", "Спрян");
    expect(await redeemInvite(read(who), code)).toBe("bad-code");
    expect(entitlementOf(read(who)).access).toBe(false);
    expect(await redeemInvite(read(person()), code)).toBe("ok");
    expect(hasBilling(read(who))).toBe(false);
    expect((await op("subscribe")).status).toBe(404);
    script("access", "grant", who);
    expect(entitlementOf(read(who)).access).toBe(true);
  });

  it("a code that was used and taken back gives nothing after a paid month", async () => {
    const who = person();
    const code = script("invite", "mint", "--label", "Месец");
    expect(await redeemInvite(read(who), code)).toBe("ok");
    script("access", "revoke", who, "--given");
    const s = await pay(who);
    await updated(s);
    s.status = "canceled";
    await updated(s);
    expect(await redeemInvite(read(who), code)).toBe("bad-code");
    expect(entitlementOf(read(who)).access).toBe(false);
  });
});

describe("a customer deleted at Stripe", () => {
  it("is no subscription: access ends, and the account can subscribe anew and be deleted", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    customers[s.customer]!.deleted = true;
    s.status = "canceled";
    expect(await tell("customer.deleted", { id: s.customer, object: "customer", metadata: s.metadata })).toBe(200);
    expect(await entitlement(who)).toMatchObject({ access: false });
    const again = await pay(who);
    expect(again.customer).not.toBe(s.customer);
    await updated(again);
    expect(await entitlement(who)).toMatchObject({ access: true, source: again.id });
    customers[again.customer]!.deleted = true;
    again.status = "canceled";
    signIn(who);
    expect((await op("manage")).status).toBe(404);
    expect(await entitlement(who)).toMatchObject({ access: false });
    expect((await remove()).status).toBe(200);
    expect(existsSync(file(who))).toBe(false);
  });
});

describe("a customer Stripe has never heard of: the key is of another account or mode", () => {
  it("whoever pays keeps what is written, and is not deleted; it is logged", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    const before = readFileSync(file(who), "utf8");
    const kept = customers[s.customer]!;
    delete customers[s.customer];
    signIn(who);
    for (const o of ["check", "manage"]) expect((await op(o)).status, o).toBe(502);
    expect((await remove()).status).toBe(502);
    expect(await updated(s)).toBe(500);
    expect(readFileSync(file(who), "utf8")).toBe(before);
    expect(entitlementOf(read(who)).access).toBe(true);
    expect(errors()).toContain(`Stripe does not know ${s.customer} with ${s.id}`);
    // the right key again
    customers[s.customer] = kept;
    expect((await remove()).status).toBe(200);
    expect(s.status).toBe("canceled");
  });

  it("without a subscription nothing is lost: a new customer, or a deletion", async () => {
    const who = person({ billing: { customer: "cus_unknown" } });
    signIn(who);
    expect((await op("subscribe")).status).toBe(200);
    expect(read(who).billing!.customer).not.toBe("cus_unknown");
    const other = person({ billing: { customer: "cus_unknown" } });
    signIn(other);
    expect((await remove()).status).toBe(200);
  });
});

describe("/api/billing", () => {
  it("shows the amount Stripe has, and leads to one page to pay on however often it is asked", async () => {
    const who = person();
    signIn(who);
    const w = (await (await words()).json()) as { op: string; label: string };
    expect(w.op).toBe("subscribe");
    expect(w.label.replace(/\s/g, " ")).toBe("Абонамент: 12,34 € на месец");
    const first = await (await op("subscribe")).json();
    expect(await (await op("subscribe")).json()).toEqual(first);
    expect(at.created).toHaveLength(1);
    expect(at.created[0]).toMatchObject({ mode: "subscription", client_reference_id: who, line_items: [{ price: PRICE, quantity: 1 }], subscription_data: { metadata: { purpose: PURPOSE, site: "localhost:3020", account: who } } });
    // the price changed: the old page is closed
    vi.stubEnv("STRIPE_PRICE_PRO", "price_new");
    expect(await (await op("subscribe")).json()).not.toEqual(first);
    expect(sessions.map((s) => s.status)).toEqual(["expired", "open"]);
  });

  it("two requests at once get the same page, also for a second subscription later", async () => {
    const who = person();
    const both = () => Promise.all([subscribeUrl(read(who)), subscribeUrl(read(who))]);
    const [a, b] = await both();
    expect(a).toBe(b);
    expect(sessions).toHaveLength(1);
    expect(Object.values(customers).filter((c) => c.metadata.account === who)).toHaveLength(1);
    sessions[0]!.status = "expired";
    const [c, d] = await both();
    expect(c).toBe(d);
    expect(c).not.toBe(a);
    expect(sessions).toHaveLength(2);
  });

  it("the customer could not be written down: no page to pay on, and the next try has the same customer", async () => {
    const who = person();
    signIn(who);
    at.beforePut = () => {
      throw new Error("store: GitHub 502");
    };
    expect((await op("subscribe")).status).toBe(502);
    expect(sessions).toEqual([]);
    expect((await op("subscribe")).status).toBe(200);
    expect(Object.values(customers).filter((c) => c.metadata.account === who)).toHaveLength(1);
  });

  it("whoever has paid already is led to manage it, not to pay twice", async () => {
    const who = person();
    await pay(who);
    signIn(who); // the webhook is late
    expect(await (await op("subscribe")).json()).toMatchObject({ url: expect.stringContaining("billing.stripe.com") });
    expect(entitlementOf(read(who)).access).toBe(true);
  });

  it("back from Stripe: only what Stripe says counts", async () => {
    const who = person();
    await subscribeUrl(read(who));
    signIn(who);
    expect((await op("check")).status).toBe(200);
    expect(entitlementOf(read(who)).access).toBe(false);
    await pay(who);
    await op("check");
    expect(entitlementOf(read(who))).toMatchObject({ access: true, plan: "pro" });
  });

  it("refuses other origins, unknown requests, strangers, and whoever has access already", async () => {
    expect((await op("subscribe", "https://evil.example")).status).toBe(403);
    expect((await op("buy")).status).toBe(400);
    expect((await op("subscribe")).status).toBe(401);
    expect((await words()).status).toBe(404);
    signIn(person({ access: INVITE }));
    expect((await op("subscribe")).status).toBe(404);
    expect((await op("manage")).status).toBe(404);
  });

  it("Stripe does not answer: 502, and nothing of the reason goes out", async () => {
    const who = person();
    await subscribeUrl(read(who));
    signIn(who);
    at.down = true;
    const r = await op("check");
    expect([r.status, await r.json()]).toEqual([502, { ok: false, reason: "upstream-error" }]);
  });
});

describe("deleting an account", () => {
  it("first everything at Stripe, unpaid and unfinished too: nothing is left that could be charged", async () => {
    const who = person();
    const s = await pay(who, "past_due");
    const t = subscription(who, s.customer, "incomplete");
    at.invoices.push({ id: "in_open", customer: s.customer, status: "open", auto_advance: true }, { id: "in_draft", customer: s.customer, status: "draft", auto_advance: true });
    sessions.push({ id: "cs_open", url: "https://checkout.stripe.com/x", status: "open", customer: s.customer, metadata: {} });
    signIn(who);
    at.meanwhile = () => expect(existsSync(file(who))).toBe(true);
    expect((await remove()).status).toBe(200);
    expect([s.status, t.status, sessions.at(-1)!.status]).toEqual(["canceled", "canceled", "expired"]);
    expect(at.invoices).toMatchObject([{ status: "void" }, { auto_advance: false }]);
    expect(existsSync(file(who))).toBe(false);
  });

  it("Stripe does not answer: 502, and the account stays, signed in", async () => {
    const who = person();
    await pay(who);
    signIn(who);
    at.down = true;
    expect((await remove()).status).toBe(502);
    expect(existsSync(file(who))).toBe(true);
    expect(at.jar.has("kn_session")).toBe(true);
    at.down = false;
    expect((await remove()).status).toBe(200);
  });

  it.each(["subscriptions.list", "subscriptions.cancel", "sessions.list"])("stops halfway, at %s, after the customer was marked: the account goes on paying, with access, and can be managed and deleted", async (step) => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    signIn(who);
    at.broken = step;
    expect((await remove()).status).toBe(502);
    at.broken = "";
    expect(customers[s.customer]!.metadata.closed).toBeTruthy();
    expect(s.status).toBe("active");
    await updated(s);
    expect(entitlementOf(read(who))).toMatchObject({ access: true, plan: "pro" });
    expect(await (await words()).json()).toMatchObject({ op: "manage" });
    // the mark does not stay for good
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    await updated(s);
    expect(customers[s.customer]!.metadata.closed).toBeUndefined();
    signIn(who);
    expect((await remove()).status).toBe(200);
    expect(s.status).toBe("canceled");
  });

  it("everything ended at Stripe, but the store does not delete: no access, no debt, and one can subscribe again", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    signIn(who);
    at.beforeDel = () => {
      throw new Error("store: GitHub 502");
    };
    expect((await remove()).status).not.toBe(200);
    await updated(s);
    expect(entitlementOf(read(who)).access).toBe(false);
    const again = await pay(who);
    await updated(again);
    expect(again.status).toBe("active");
    expect(entitlementOf(read(who)).access).toBe(true);
  });

  it("the webhook of the end writes to the account at the same moment: it is deleted all the same", async () => {
    const who = person();
    const s = await pay(who);
    await updated(s);
    signIn(who);
    at.beforeDel = () => write({ ...read(who), billing: { customer: s.customer } });
    expect((await remove()).status).toBe(200);
    expect(existsSync(file(who))).toBe(false);
  });

  it("paid on a page that was open all the while: ended, and an error for whoever gives the money back", async () => {
    const who = person();
    const first = await pay(who);
    first.status = "canceled";
    signIn(who);
    expect((await remove()).status).toBe(200);
    const late = subscription(who, first.customer);
    expect(await updated(late)).toBe(200);
    expect(late.status).toBe("canceled");
    expect(errors()).toContain(late.id);
  });

  it("a page to pay on asked for during the deletion is closed", async () => {
    const who = person();
    const a = read(who);
    signIn(who);
    const first = await pay(who);
    first.status = "canceled";
    const b = read(who);
    at.meanwhile = async () => void (await remove());
    await expect(subscribeUrl(b)).rejects.toThrow();
    expect(sessions.filter((s) => s.status === "open")).toEqual([]);
    await expect(subscribeUrl(a)).rejects.toThrow();
  });
});
