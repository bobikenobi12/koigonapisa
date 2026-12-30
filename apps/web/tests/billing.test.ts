// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const dir = mkdtempSync(path.join(tmpdir(), "billing-"));
process.env.ACCOUNTS_DIR = dir;
process.env.LAWYER_SECRET = "unit-only-not-a-secret-0000000000000000";
process.env.WEBAUTHN_ORIGIN = "http://localhost:3020";

const PRICE = "price_unit";
const HOOK = "whsec_unit";
interface Sub { id: string; customer: string; status: string; metadata: Record<string, string>; cancel_at: number | null; cancel_at_period_end: boolean; items: { data: { current_period_end: number }[] } }

/** Stripe, as far as billing asks it. The signatures are checked by the real library. */
const at = vi.hoisted(() => ({
  subs: [] as unknown[],
  customers: {} as Record<string, { id: string; metadata: Record<string, string> }>,
  sessions: [] as { id: string; url: string; status: string; customer: string; metadata: Record<string, string> }[],
  created: [] as Record<string, unknown>[],
  down: false,
  meanwhile: undefined as (() => void) | undefined,
  account: undefined as unknown,
}));
const subs = at.subs as Sub[];
vi.mock("@/lib/stripe-donate", async (original) => {
  const real = await original<typeof import("@/lib/stripe-donate")>();
  const { default: S } = await import("stripe");
  const api = {
    webhooks: new S("sk_test_unit").webhooks,
    customers: {
      create: async (p: { metadata: Record<string, string> }) => {
        const id = `cus_${p.metadata.account!.slice(2)}`;
        return (at.customers[id] ??= { id, metadata: p.metadata });
      },
      retrieve: async (id: string) => at.customers[id] ?? { id, deleted: true },
    },
    subscriptions: {
      list: async ({ customer }: { customer: string }) => {
        if (at.down) throw new Error("down");
        const data = structuredClone((at.subs as Sub[]).filter((s) => s.customer === customer));
        const f = at.meanwhile;
        at.meanwhile = undefined;
        f?.();
        return { data };
      },
      cancel: async (id: string) => void ((at.subs as Sub[]).find((s) => s.id === id)!.status = "canceled"),
    },
    checkout: {
      sessions: {
        list: async ({ customer }: { customer: string }) => ({ data: at.sessions.filter((s) => s.customer === customer && s.status === "open") }),
        expire: async (id: string) => void (at.sessions.find((s) => s.id === id)!.status = "expired"),
        create: async (p: { customer: string; metadata: Record<string, string> }) => {
          at.created.push(p);
          const n = at.sessions.length + 1;
          const s = { id: `cs_${n}`, url: `https://checkout.stripe.com/c/${n}`, status: "open", customer: p.customer, metadata: p.metadata };
          at.sessions.push(s);
          return s;
        },
      },
    },
    billingPortal: { sessions: { create: async ({ customer }: { customer: string }) => ({ url: `https://billing.stripe.com/p/${customer}` }) } },
    prices: { retrieve: async () => ({ active: true, unit_amount: 1234, currency: "eur", recurring: { interval: "month", interval_count: 1 } }) },
  };
  return { ...real, stripeClient: () => (process.env.STRIPE_SECRET_KEY ? (api as unknown as Stripe) : null) };
});
vi.mock("@/lib/accounts", async () => ({ presentAccount: async () => at.account, relyingParty: () => ({ origin: "http://localhost:3020", rpId: "localhost" }) }));
vi.mock("@/lib/lawyer-flow", () => ({ clientIp: async () => `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }));

import { GET as words, POST as ask } from "@/app/api/billing/route";
import { POST as hook } from "@/app/api/stripe/webhook/route";
import type { Account } from "@/lib/accounts";
import { accountView } from "@/lib/account-view";
import { billingOpen, billingSince, endBilling, hasBilling, PURPOSE, subscribeUrl } from "@/lib/billing";
import { entitlement, entitlementOf } from "@/lib/entitlement";
import { TERMS_FROM, termsFrom } from "@/lib/terms";

const file = (id: string) => path.join(dir, `accounts/${id}.json`);
const read = (id: string) => JSON.parse(readFileSync(file(id), "utf8")) as Account;
const write = (a: Account) => {
  mkdirSync(path.dirname(file(a.id)), { recursive: true });
  writeFileSync(file(a.id), JSON.stringify(a));
};
let n = 0;
const person = (more: Partial<Account> = {}): string => {
  const id = `U-${(++n).toString(16).padStart(10, "0")}`;
  write({ v: 1, id, created: "2026-12-30", passkeys: [], ...more });
  return id;
};
const DAY = 86_400;
const now = () => Math.floor(Date.now() / 1000);

/** The account pays on Stripe's page. */
async function pay(id: string, status = "active"): Promise<Sub> {
  await subscribeUrl(read(id));
  const customer = read(id).billing!.customer;
  for (const c of at.sessions) if (c.customer === customer) c.status = "complete";
  const s: Sub = { id: `sub_${++n}`, customer, status, metadata: { purpose: PURPOSE, account: id }, cancel_at: null, cancel_at_period_end: false, items: { data: [{ current_period_end: now() + 30 * DAY }] } };
  subs.push(s);
  return s;
}
async function tell(type: string, object: object, secret = HOOK): Promise<number> {
  const payload = JSON.stringify({ id: `evt_${++n}`, object: "event", type, data: { object } });
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  return (await hook(new Request("http://localhost:3020/api/stripe/webhook", { method: "POST", headers: { "stripe-signature": signature }, body: payload }))).status;
}
const updated = (s: Sub) => tell("customer.subscription.updated", { id: s.id, customer: s.customer });

beforeEach(() => {
  subs.length = at.sessions.length = at.created.length = 0;
  at.down = false;
  at.account = undefined;
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", HOOK);
  vi.stubEnv("STRIPE_PRICE_PRO", PRICE);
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
  it("is off without a day, without a price, without a key, and before the day in Sofia", () => {
    expect(billingOpen()).toBe(true);
    for (const [k, v] of [["BILLING_FROM", ""], ["BILLING_FROM", "soon"], ["BILLING_FROM", "2027-01-11"], ["STRIPE_PRICE_PRO", ""], ["STRIPE_SECRET_KEY", ""]] as const) {
      vi.stubEnv("BILLING_FROM", "2026-12-01");
      vi.stubEnv(k, v);
      expect(billingOpen(), `${k}=${v}`).toBe(false);
      vi.stubEnv("STRIPE_PRICE_PRO", PRICE);
      vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
    }
    vi.stubEnv("BILLING_FROM", "2027-01-11");
    expect(billingOpen(new Date("2027-01-10T21:59:00Z"))).toBe(false);
    expect(billingOpen(new Date("2027-01-10T22:01:00Z"))).toBe(true);
  });

  it("the terms and the privacy page speak of it only while it is on, and are dated by it", () => {
    vi.stubEnv("BILLING_FROM", "2027-01-05");
    expect(termsFrom(billingSince())).toBe("2027-01-05");
    vi.stubEnv("BILLING_FROM", "2027-01-11");
    expect(billingSince()).toBeUndefined();
    expect(termsFrom(undefined)).toBe(TERMS_FROM);
    vi.stubEnv("BILLING_FROM", "2026-12-01");
    expect(termsFrom(billingSince())).toBe(TERMS_FROM);
  });

  it("off: the page is told nothing, and nothing can be started", async () => {
    vi.stubEnv("BILLING_FROM", "");
    const a = read(person());
    at.account = a;
    expect(hasBilling(a)).toBe(false);
    expect(accountView({ a: a.id }, a, { configured: true, forum: false, billing: hasBilling(a) })).not.toHaveProperty("billing");
    expect((await words()).status).toBe(404);
    expect((await op("subscribe")).status).toBe(404);
    expect(at.created).toEqual([]);
  });

  it("off again: whoever subscribed can still manage it, and still loses access at the end", async () => {
    const id = person();
    const s = await pay(id);
    await updated(s);
    vi.stubEnv("BILLING_FROM", "");
    at.account = read(id);
    expect(await (await words()).json()).toEqual({ op: "manage", label: "Управление на абонамента" });
    s.status = "canceled";
    expect(await tell("customer.subscription.deleted", { id: s.id, customer: s.customer })).toBe(200);
    expect(await entitlement(id)).toMatchObject({ access: false });
  });
});

const op = (name: string, origin = "http://localhost:3020") => ask(new Request("http://localhost:3020/api/billing", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ op: name }) }));

describe("from Stripe's word to access", () => {
  it("paid: access with the plan `pro`; the same news twice writes nothing new", async () => {
    const id = person();
    const s = await pay(id);
    expect(await entitlement(id)).toMatchObject({ access: false });
    expect(await tell("checkout.session.completed", { id: "cs_1", customer: s.customer })).toBe(200);
    expect(await entitlement(id)).toMatchObject({ access: true, plan: "pro", source: s.id, limits: { perMinute: 600, perDay: 20_000, follows: 200 } });
    const before = readFileSync(file(id), "utf8");
    vi.setSystemTime(Date.now() + 5000);
    expect(await updated(s)).toBe(200);
    expect(readFileSync(file(id), "utf8")).toBe(before);
  });

  it("an unsigned or wrongly signed event, or one with the switch's price gone, does nothing", async () => {
    const id = person();
    const s = await pay(id);
    expect(await tell("customer.subscription.updated", { id: s.id, customer: s.customer }, "whsec_other")).toBe(400);
    expect((await hook(new Request("http://localhost:3020/api/stripe/webhook", { method: "POST", body: "{}" }))).status).toBe(400);
    vi.stubEnv("STRIPE_PRICE_PRO", "");
    expect(await updated(s)).toBe(200);
    expect(read(id).access).toBeUndefined();
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect(await updated(s)).toBe(404);
  });

  it("stopped by its holder: access to the last day, then none; an old event after that brings nothing back", async () => {
    const id = person();
    const s = await pay(id);
    await updated(s);
    s.cancel_at_period_end = true;
    await updated(s);
    expect(await entitlement(id)).toMatchObject({ access: true });
    at.account = read(id);
    expect(await (await words()).json()).toEqual({ op: "manage", label: "Управление на абонамента", ends: "До 09.02.2027" });
    s.status = "canceled";
    await tell("customer.subscription.deleted", { id: s.id, customer: s.customer });
    expect(await entitlement(id)).toMatchObject({ access: false });
    expect(read(id).access).toMatchObject({ on: false, source: s.id, revoked_at: expect.any(String) });
    // late, and still saying „active“ inside
    expect(await tell("customer.subscription.updated", { id: s.id, customer: s.customer, status: "active" })).toBe(200);
    expect(await entitlement(id)).toMatchObject({ access: false });
    // and it can be bought again
    const again = await pay(id);
    await updated(again);
    expect(await entitlement(id)).toMatchObject({ access: true, source: again.id });
  });

  it("stopped with a date instead of the flag, as Stripe's newer subscriptions are", async () => {
    const id = person();
    const s = await pay(id);
    s.cancel_at = now() + 10 * DAY;
    await updated(s);
    expect(read(id).billing!.ends).toBe("2027-01-20T10:00:00.000Z");
  });

  it("a renewal that is not paid ends access; paid after all, access is back", async () => {
    const id = person();
    const s = await pay(id);
    await updated(s);
    s.status = "past_due";
    await tell("invoice.payment_failed", { id: "in_1", customer: s.customer });
    expect(await entitlement(id)).toMatchObject({ access: false });
    at.account = read(id);
    expect(await (await words()).json()).toMatchObject({ op: "manage" });
    s.status = "active";
    await tell("invoice.paid", { id: "in_1", customer: s.customer });
    expect(await entitlement(id)).toMatchObject({ access: true });
  });

  it("a first payment that is not finished gives nothing", async () => {
    const id = person();
    await updated(await pay(id, "incomplete"));
    expect(read(id).access).toBeUndefined();
  });

  it("no news at all: access ends by itself three days after what was paid for", async () => {
    const id = person();
    await updated(await pay(id));
    const a = read(id);
    vi.setSystemTime(Date.now() + 32 * DAY * 1000);
    expect(entitlementOf(a).access).toBe(true);
    vi.setSystemTime(Date.now() + 2 * DAY * 1000);
    expect(entitlementOf(a).access).toBe(false);
  });

  it("an invite's access is not touched by a subscription, and what a maintainer took away does not come back", async () => {
    const invite = { on: true, plan: "invite", granted_at: "2027-01-01T00:00:00.000Z", source: "c941b243" };
    const a = person();
    const s = await pay(a);
    write({ ...read(a), access: invite });
    await updated(s);
    s.status = "canceled";
    await updated(s);
    expect(read(a).access).toEqual(invite);

    const b = person();
    const t = await pay(b);
    await updated(t);
    write({ ...read(b), access: { ...read(b).access!, on: false } });
    t.items.data[0]!.current_period_end += 30 * DAY;
    await updated(t);
    expect(read(b).access!.on).toBe(false);
  });

  it("Stripe or the store does not answer: 500, so that Stripe tells it again", async () => {
    const id = person();
    const s = await pay(id);
    at.down = true;
    expect(await updated(s)).toBe(500);
    at.down = false;
    expect(await updated(s)).toBe(200);
    expect(read(id).access?.on).toBe(true);
  });

  it("two at once: what was read from Stripe before the other wrote is not written over it", async () => {
    const id = person();
    const s = await pay(id);
    await updated(s);
    s.items.data[0]!.current_period_end += DAY;
    at.meanwhile = () => {
      s.status = "canceled";
      write({ ...read(id), name: "междувременно" });
    };
    await updated(s);
    expect(read(id).access!.on).toBe(false);
    expect(read(id).name).toBe("междувременно");
  });

  it("customers that are not ours, and accounts that are gone, are left alone", async () => {
    at.customers.cus_other = { id: "cus_other", metadata: { purpose: "koigonapisa-donation" } };
    expect(await tell("customer.subscription.updated", { id: "sub_x", customer: "cus_other" })).toBe(200);
    at.customers.cus_gone = { id: "cus_gone", metadata: { purpose: PURPOSE, account: "U-ffffffffff" } };
    expect(await tell("customer.subscription.updated", { id: "sub_y", customer: "cus_gone" })).toBe(200);
    // one account's customer cannot name another
    const id = person({ billing: { customer: "cus_mine" } });
    at.customers.cus_thief = { id: "cus_thief", metadata: { purpose: PURPOSE, account: id } };
    subs.push({ id: "sub_z", customer: "cus_thief", status: "active", metadata: { purpose: PURPOSE }, cancel_at: null, cancel_at_period_end: false, items: { data: [{ current_period_end: now() + DAY }] } });
    await tell("customer.subscription.updated", { id: "sub_z", customer: "cus_thief" });
    expect(read(id).access).toBeUndefined();
  });
});

describe("/api/billing", () => {
  it("shows the amount Stripe has, and leads to one page to pay on however often it is asked", async () => {
    const id = person();
    at.account = read(id);
    const w = (await (await words()).json()) as { op: string; label: string };
    expect(w.op).toBe("subscribe");
    expect(w.label.replace(/\s/g, " ")).toBe("Абонамент: 12,34 € на месец");
    const first = await (await op("subscribe")).json();
    at.account = read(id);
    expect(await (await op("subscribe")).json()).toEqual(first);
    expect(at.created).toHaveLength(1);
    expect(at.created[0]).toMatchObject({ mode: "subscription", client_reference_id: id, line_items: [{ price: PRICE, quantity: 1 }], subscription_data: { metadata: { purpose: PURPOSE, account: id } } });
    // the price changed: the old page is closed
    vi.stubEnv("STRIPE_PRICE_PRO", "price_new");
    expect(await (await op("subscribe")).json()).not.toEqual(first);
    expect(at.sessions.map((s) => s.status)).toEqual(["expired", "open"]);
  });

  it("whoever has paid already is led to manage it, not to pay twice", async () => {
    const id = person();
    await pay(id);
    at.account = read(id); // the webhook is late
    expect(await (await op("subscribe")).json()).toMatchObject({ url: expect.stringContaining("billing.stripe.com") });
    expect(read(id).access?.on).toBe(true);
  });

  it("back from Stripe: only what Stripe says counts", async () => {
    const id = person();
    await subscribeUrl(read(id));
    at.account = read(id);
    expect((await op("check")).status).toBe(200);
    expect(read(id).access).toBeUndefined();
    await pay(id);
    await op("check");
    expect(read(id).access).toMatchObject({ on: true, plan: "pro" });
  });

  it("refuses other origins, unknown requests, strangers, and whoever has access already", async () => {
    expect((await op("subscribe", "https://evil.example")).status).toBe(403);
    expect((await op("buy")).status).toBe(400);
    expect((await op("subscribe")).status).toBe(401);
    expect((await words()).status).toBe(404);
    at.account = read(person({ access: { on: true, plan: "invite", granted_at: "2027-01-01T00:00:00.000Z", source: "script" } }));
    expect((await op("subscribe")).status).toBe(404);
    expect((await op("manage")).status).toBe(404);
  });

  it("Stripe does not answer: 502, and nothing of the reason goes out", async () => {
    const id = person();
    await subscribeUrl(read(id));
    at.account = read(id);
    at.down = true;
    const r = await op("check");
    expect([r.status, await r.json()]).toEqual([502, { ok: false, reason: "upstream-error" }]);
  });

  it("an account that is deleted stops paying first", async () => {
    const id = person();
    const s = await pay(id);
    at.sessions.push({ id: "cs_open", url: "https://checkout.stripe.com/x", status: "open", customer: s.customer, metadata: {} });
    await endBilling(read(id));
    expect(s.status).toBe("canceled");
    expect(at.sessions.at(-1)!.status).toBe("expired");
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    await expect(endBilling(read(id))).rejects.toThrow();
    await endBilling(read(person()));
  });
});
