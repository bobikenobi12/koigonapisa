// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_EUR, MIN_EUR, formatEur, parseCents, parseDonation, validEmail } from "@/lib/donation";
import { SITE_URL } from "@/lib/format";

/** A stand-in for the Stripe SDK: records every call, answers like the API would. */
const h = vi.hoisted(() => ({
  calls: [] as { op: string; params: Record<string, unknown>; opts?: { idempotencyKey?: string } }[],
  product: false,
  fail: false,
}));

vi.mock("server-only", () => ({}));
vi.mock("stripe", () => {
  class StripeError extends Error {
    type = "StripeInvalidRequestError";
    code?: string;
    statusCode?: number;
    requestId?: string;
    constructor(o: { code?: string; statusCode?: number; message?: string } = {}) {
      super(o.message ?? "stripe error");
      Object.assign(this, o);
    }
  }
  const rec = (op: string, answer: (p: Record<string, unknown>) => unknown) => async (params: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
    h.calls.push({ op, params, opts });
    if (h.fail) throw new StripeError({ code: "api_key_expired", statusCode: 401, message: "secret detail someone@example.com" });
    return answer(params);
  };
  class Stripe {
    static errors = { StripeError };
    paymentIntents = { create: rec("pi", () => ({ id: "pi_1", client_secret: "pi_1_secret_a" })), update: async (id: string, params: Record<string, unknown>) => void h.calls.push({ op: "pi.update", params: { id, ...params } }) };
    customers = { create: rec("cus", () => ({ id: "cus_1" })) };
    subscriptions = {
      create: rec("sub", () => ({ id: "sub_1", latest_invoice: { id: "in_1", confirmation_secret: { client_secret: "pi_2_secret_b", type: "payment_intent" } } })),
    };
    products = {
      retrieve: async (id: string) => {
        h.calls.push({ op: "product.get", params: { id } });
        if (!h.product) throw new StripeError({ statusCode: 404, code: "resource_missing" });
        return { id };
      },
      create: rec("product.create", (p) => {
        h.product = true;
        return { id: p.id };
      }),
    };
    webhooks = {
      constructEvent: (payload: string, sig: string, secret: string) => {
        if (sig !== `ok:${secret}`) throw new StripeError({ message: "bad signature" });
        return JSON.parse(payload);
      },
    };
  }
  return { default: Stripe };
});

describe("donation input", () => {
  it("reads euro amounts as cents, within the limits", () => {
    expect(parseCents("25")).toBe(2500);
    expect(parseCents(" 12,5 ")).toBe(1250);
    expect(parseCents("12.05")).toBe(1205);
    expect(parseCents(7.5)).toBe(750);
    expect(parseCents(MIN_EUR)).toBe(100);
    expect(parseCents(MAX_EUR)).toBe(500_000);
    for (const bad of [0, 0.99, "0,5", MAX_EUR + 0.01, "1.234", "-5", "1e3", "", "abc", null, undefined, {}, [], Number.NaN, Infinity]) {
      expect(parseCents(bad)).toBeNull();
    }
  });

  it("formats amounts the Bulgarian way", () => {
    expect(formatEur(2500)).toBe("25 €");
    expect(formatEur(1250)).toBe("12,50 €");
    expect(formatEur(105)).toBe("1,05 €");
  });

  it("checks the e-mail loosely", () => {
    expect(validEmail("ivan@example.bg")).toBe(true);
    for (const bad of ["", "ivan", "ivan@", "@example.bg", "ivan@example", "a b@example.bg", `${"a".repeat(250)}@example.bg`, 5]) {
      expect(validEmail(bad)).toBe(false);
    }
  });

  it("parses the request body", () => {
    expect(parseDonation({ plan: "monthly", amount: "10", email: " ivan@example.bg ", attempt: "abcdef12-3456" })).toEqual({
      ok: true,
      value: { plan: "monthly", cents: 1000, email: "ivan@example.bg", attempt: "abcdef12-3456" },
    });
    expect(parseDonation({ plan: "once", amount: 5, email: "ivan@example.bg", attempt: "<script>" })).toMatchObject({ ok: true, value: { attempt: null } });
    expect(parseDonation(null)).toEqual({ ok: false, error: "body" });
    expect(parseDonation([1])).toEqual({ ok: false, error: "body" });
    expect(parseDonation({ plan: "yearly", amount: 5, email: "ivan@example.bg" })).toEqual({ ok: false, error: "plan" });
    expect(parseDonation({ plan: "once", amount: 10_000, email: "ivan@example.bg" })).toEqual({ ok: false, error: "amount" });
    expect(parseDonation({ plan: "once", amount: 5, email: "nope" })).toEqual({ ok: false, error: "email" });
  });
});

describe("POST /api/donate/intent", () => {
  let ip = 0;
  const post = async (body: unknown, headers: Record<string, string> = {}) => {
    const { POST } = await import("@/app/api/donate/intent/route");
    return POST(
      new Request(`${SITE_URL}/api/donate/intent`, {
        method: "POST",
        // a fresh client per request, so the rate limit stays out of the way
        headers: { "content-type": "application/json", origin: SITE_URL, "x-forwarded-for": `10.0.${ip >> 8}.${ip++ & 255}`, ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
  };
  const ok = { plan: "once", amount: "25", email: "ivan@example.bg", attempt: "try-0001-abcd" };

  beforeEach(() => {
    h.calls.length = 0;
    h.product = false;
    h.fail = false;
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder");
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_test_placeholder");
    vi.stubEnv("SUPPORT_STRIPE_FROM", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("answers not-configured without keys, or before the day, and calls nobody", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    let r = await post(ok);
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: "not-configured" });
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder");
    vi.stubEnv("SUPPORT_STRIPE_FROM", "2999-01-01");
    r = await post(ok);
    expect(r.status).toBe(503);
    expect(h.calls).toEqual([]);
  });

  it("refuses other origins and requests without one", async () => {
    expect((await post(ok, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(ok, { origin: "null" })).status).toBe(403);
    const { POST } = await import("@/app/api/donate/intent/route");
    const bare = await POST(new Request(`${SITE_URL}/api/donate/intent`, { method: "POST", headers: { "x-forwarded-for": "10.9.9.9" }, body: JSON.stringify(ok) }));
    expect(bare.status).toBe(403);
    expect(h.calls).toEqual([]);
  });

  it("refuses bad input before Stripe sees it", async () => {
    expect((await post("not json")).status).toBe(400);
    expect((await post("x".repeat(5000))).status).toBe(413);
    const r = await post({ ...ok, amount: "0,50" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: "amount" });
    expect(await (await post({ ...ok, email: "x" })).json()).toEqual({ error: "email" });
    expect(h.calls).toEqual([]);
  });

  it("creates a PaymentIntent for a one-time gift, the amount from the server's own reading", async () => {
    const r = await post({ ...ok, amount: "12,50" });
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ kind: "payment", clientSecret: "pi_1_secret_a" });
    expect(h.calls).toHaveLength(1);
    const { params, opts } = h.calls[0]!;
    expect(params).toMatchObject({
      amount: 1250,
      currency: "eur",
      allowed_payment_method_types: ["card"],
      receipt_email: "ivan@example.bg",
      metadata: { purpose: "koigonapisa-donation" },
    });
    expect(opts?.idempotencyKey).toMatch(/^[0-9a-f]{48}$/);
  });

  it("gives the same idempotency key to the same try, another to a changed amount", async () => {
    await post(ok);
    await post(ok);
    await post({ ...ok, amount: "26" });
    const keys = h.calls.map((c) => c.opts?.idempotencyKey);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[2]).not.toBe(keys[0]);
  });

  it("keeps the monthly donor's address in lower case, so the stop link finds it", async () => {
    await post({ ...ok, plan: "monthly", email: "Ivan@Example.bg" });
    expect(h.calls.find((c) => c.op === "cus")!.params).toMatchObject({ email: "ivan@example.bg" });
  });

  it("creates the product once, then a customer and an incomplete monthly subscription", async () => {
    const r = await post({ ...ok, plan: "monthly", amount: "10" });
    expect(await r.json()).toEqual({ kind: "subscription", clientSecret: "pi_2_secret_b" });
    expect(h.calls.map((c) => c.op)).toEqual(["product.get", "product.create", "cus", "sub", "pi.update"]);
    // the first month's receipt goes to the donor whatever the account's e-mail switches say
    expect(h.calls[4]!.params).toEqual({ id: "pi_2", receipt_email: "ivan@example.bg" });
    expect(h.calls[1]!.params).toMatchObject({ id: "koigonapisa-donation-monthly" });
    expect(h.calls[2]!.params).toMatchObject({ email: "ivan@example.bg" });
    expect(h.calls[3]!.params).toMatchObject({
      customer: "cus_1",
      items: [{ price_data: { currency: "eur", product: "koigonapisa-donation-monthly", unit_amount: 1000, recurring: { interval: "month" } } }],
      payment_behavior: "default_incomplete",
      payment_settings: { save_default_payment_method: "on_subscription", payment_method_types: ["card"] },
      expand: ["latest_invoice.confirmation_secret"],
    });
    h.calls.length = 0;
    await post({ ...ok, plan: "monthly", amount: "10" });
    expect(h.calls.map((c) => c.op)).toEqual(["product.get", "cus", "sub", "pi.update"]);
  });

  it("answers 502 when Stripe fails, and logs neither the e-mail nor Stripe's message", async () => {
    h.fail = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await post(ok);
    expect(r.status).toBe(502);
    expect(await r.json()).toEqual({ error: "stripe" });
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("api_key_expired");
    expect(logged).not.toContain("ivan@example.bg");
    expect(logged).not.toContain("someone@example.com");
    expect(logged).not.toContain("sk_test");
  });

  it("is rate limited per client", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) statuses.push((await post({ ...ok, amount: "x" }, { "x-forwarded-for": "10.200.0.1" })).status);
    expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe("POST /api/donate/webhook", () => {
  const hook = async (body: string, sig?: string) => {
    const { POST } = await import("@/app/api/donate/webhook/route");
    return POST(new Request(`${SITE_URL}/api/donate/webhook`, { method: "POST", headers: sig ? { "stripe-signature": sig } : {}, body }));
  };
  const event = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded", data: { object: { id: "pi_1", receipt_email: "ivan@example.bg" } } });

  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder");
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_test_placeholder");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_placeholder");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("is off without a webhook secret", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    expect((await hook(event, "ok:whsec_placeholder")).status).toBe(404);
  });

  it("still reads events after the card form is taken down", async () => {
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "");
    vi.spyOn(console, "info").mockImplementation(() => {});
    expect((await hook(event, "ok:whsec_placeholder")).status).toBe(200);
  });

  it("reads only signed events, and logs ids only", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await hook(event)).status).toBe(400);
    expect((await hook(event, "forged")).status).toBe(400);
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const r = await hook(event, "ok:whsec_placeholder");
    expect(r.status).toBe(200);
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("payment_intent.succeeded pi_1");
    expect(logged).not.toContain("ivan@example.bg");
  });
});
