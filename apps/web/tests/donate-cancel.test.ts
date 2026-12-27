// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SITE_URL } from "@/lib/format";
import { seal } from "@/lib/seal";

/** Stripe and SES stand-ins: a few customers and subscriptions, every call and mail recorded. */
const h = vi.hoisted(() => ({
  calls: [] as { op: string; arg: unknown; params?: unknown }[],
  customers: {} as Record<string, { id: string; metadata: Record<string, string> }[]>,
  subs: {} as Record<string, { id: string; customer: string; status: string; metadata: Record<string, string>; cancel_at_period_end: boolean; cancel_at: number | null; start_date?: number; items?: { data: { current_period_end: number; quantity: number; price: { unit_amount: number } }[] } }>,
  mails: [] as { to: string[]; subject: string; text: string }[],
  mail: true,
  pending: [] as Promise<unknown>[],
  fail: false,
  mailFail: false,
  open: [] as string[],
  voidFail: false,
}));

vi.mock("server-only", () => ({}));
// `after` runs the work once the answer is out; here the test awaits it.
vi.mock("next/server", () => ({ after: (fn: () => unknown) => void h.pending.push(Promise.resolve().then(fn)) }));
vi.mock("@/lib/lawyer-transport", () => ({
  mailConfigured: () => h.mail,
  sendMail: async (m: { to: string[]; subject: string; text: string }) => {
    if (h.mailFail) throw new Error("ses");
    h.mails.push(m);
  },
}));
vi.mock("stripe", () => {
  class StripeError extends Error {
    type = "StripeAPIError";
    code = "api_error";
  }
  class Stripe {
    static errors = { StripeError };
    customers = {
      list: async (p: { email: string }) => {
        h.calls.push({ op: "customers.list", arg: p.email });
        if (h.fail) throw new StripeError("boom ivan@example.bg");
        return { data: h.customers[p.email] ?? [] };
      },
    };
    invoices = {
      list: async (p: { subscription: string; status: string }) => {
        h.calls.push({ op: "invoices.list", arg: p.subscription });
        return { data: h.open.map((id) => ({ id, status: p.status })) };
      },
      voidInvoice: async (id: string) => {
        h.calls.push({ op: "invoices.void", arg: id });
        if (h.voidFail) throw new StripeError("boom");
        h.open = h.open.filter((i) => i !== id);
      },
    };
    subscriptions = {
      list: async (p: { customer: string }) => {
        h.calls.push({ op: "subs.list", arg: p.customer });
        return { data: Object.values(h.subs).filter((s) => s.customer === p.customer) };
      },
      retrieve: async (id: string) => {
        h.calls.push({ op: "subs.get", arg: id });
        return h.subs[id];
      },
      update: async (id: string, params: { cancel_at_period_end?: boolean }) => {
        h.calls.push({ op: "subs.update", arg: id, params });
        Object.assign(h.subs[id]!, params);
        return h.subs[id];
      },
      cancel: async (id: string) => {
        h.calls.push({ op: "subs.cancel", arg: id });
        h.subs[id]!.status = "canceled";
        return h.subs[id];
      },
    };
  }
  return { default: Stripe };
});

const SECRET = "c".repeat(40);
const ours = { purpose: "koigonapisa-donation" };
let ip = 0;

async function ask(body: unknown, headers: Record<string, string> = {}) {
  const { POST } = await import("@/app/api/donate/cancel/route");
  const r = await POST(
    new Request(`${SITE_URL}/api/donate/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SITE_URL, "x-forwarded-for": `10.1.${ip >> 8}.${ip++ & 255}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
  await Promise.all(h.pending.splice(0));
  return r;
}

async function confirm(token: unknown, headers: Record<string, string> = {}) {
  const { POST } = await import("@/app/api/donate/cancel/confirm/route");
  return POST(
    new Request(`${SITE_URL}/api/donate/cancel/confirm`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: SITE_URL, "x-forwarded-for": `10.2.${ip >> 8}.${ip++ & 255}`, ...headers },
      body: JSON.stringify({ token }),
    }),
  );
}

const tokenOf = (text: string) => decodeURIComponent(/\/podkrepa\/sprete\?t=(\S+)/.exec(text)![1]!);

beforeEach(async () => {
  h.calls.length = 0;
  h.mails.length = 0;
  h.mail = true;
  h.fail = false;
  h.mailFail = false;
  h.open = [];
  h.voidFail = false;
  h.customers = {
    "ivan@example.bg": [
      { id: "cus_a", metadata: ours },
      { id: "cus_other", metadata: {} },
    ],
  };
  h.subs = {
    sub_live: { id: "sub_live", customer: "cus_a", status: "active", metadata: ours, cancel_at_period_end: false, cancel_at: null },
    sub_gone: { id: "sub_gone", customer: "cus_a", status: "canceled", metadata: ours, cancel_at_period_end: false, cancel_at: null },
    sub_unpaid: { id: "sub_unpaid", customer: "cus_a", status: "incomplete", metadata: ours, cancel_at_period_end: false, cancel_at: null },
    sub_foreign: { id: "sub_foreign", customer: "cus_other", status: "active", metadata: {}, cancel_at_period_end: false, cancel_at: null },
  };
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder");
  vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_test_placeholder");
  vi.stubEnv("SUPPORT_STRIPE_FROM", "");
  vi.stubEnv("DONATE_CANCEL_SECRET", SECRET);
  vi.stubEnv("LAWYER_SECRET", "");
  (await import("@/lib/donate-cancel")).resetCancelThrottle();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("stopping a monthly donation: asking for the link", () => {
  it("stays on when the card form is taken down: whoever gives every month can still stop", async () => {
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "");
    vi.stubEnv("SUPPORT_STRIPE_FROM", "2999-01-01");
    const { cancelEnabled } = await import("@/lib/donate-cancel");
    const { cardEnabled } = await import("@/lib/support");
    expect(cardEnabled()).toBe(false);
    expect(cancelEnabled()).toBe(true);
    expect((await ask({ email: "ivan@example.bg" })).status).toBe(202);
    expect(h.mails).toHaveLength(1);
    expect((await confirm(tokenOf(h.mails[0]!.text))).status).toBe(200);
    expect(h.subs.sub_live!.cancel_at_period_end).toBe(true);
  });

  it("is off without a Stripe key, mail or a secret, and calls nobody", async () => {
    const { cancelEnabled } = await import("@/lib/donate-cancel");
    expect(cancelEnabled()).toBe(true);
    for (const off of [
      () => vi.stubEnv("STRIPE_SECRET_KEY", ""),
      () => vi.stubEnv("DONATE_CANCEL_SECRET", "short"),
      () => (h.mail = false),
    ]) {
      off();
      expect(cancelEnabled()).toBe(false);
      expect((await ask({ email: "ivan@example.bg" })).status).toBe(404);
      expect((await confirm("x")).status).toBe(404);
      vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder");
      vi.stubEnv("DONATE_CANCEL_SECRET", SECRET);
      h.mail = true;
    }
    expect(h.calls).toEqual([]);
    // LAWYER_SECRET stands in when there is no own secret
    vi.stubEnv("DONATE_CANCEL_SECRET", "");
    vi.stubEnv("LAWYER_SECRET", "l".repeat(40));
    expect(cancelEnabled()).toBe(true);
  });

  it("lets the address ask again at once when the mail did not go out", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.mailFail = true;
    await ask({ email: "ivan@example.bg" });
    expect(h.mails).toEqual([]);
    h.mailFail = false;
    await ask({ email: "ivan@example.bg" });
    expect(h.mails).toHaveLength(1);
  });

  it("refuses other origins and bad addresses", async () => {
    expect((await ask({ email: "ivan@example.bg" }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await ask({ email: "nope" })).status).toBe(400);
    expect((await ask("not json")).status).toBe(400);
    expect((await ask("x".repeat(2000))).status).toBe(413);
    expect(h.calls).toEqual([]);
  });

  it("answers the same whether or not the address has a monthly donation, and mails only when it has", async () => {
    const yes = await ask({ email: "ivan@example.bg" });
    const no = await ask({ email: "nobody@example.bg" });
    expect([yes.status, no.status]).toEqual([202, 202]);
    expect(await yes.json()).toEqual(await no.json());
    expect(yes.headers.get("cache-control")).toBe("no-store");
    expect(h.mails).toHaveLength(1);
    const mail = h.mails[0]!;
    expect(mail.to).toEqual(["ivan@example.bg"]);
    expect(mail.subject).toBe("Спиране на месечното дарение");
    expect(mail.text).toContain(`${SITE_URL}/podkrepa/sprete?t=`);
    // the token is sealed: no subscription id or address in the clear
    const token = tokenOf(mail.text);
    expect(token).not.toMatch(/sub_|ivan/);
    const { readCancelToken } = await import("@/lib/donate-cancel");
    expect(readCancelToken(token)).toEqual(["sub_live"]);
  });

  it("looks the address up as typed and in lower case, and finds only live donations of ours", async () => {
    h.customers["Ivan@Example.bg"] = [];
    await ask({ email: "Ivan@Example.bg" });
    expect(h.calls.filter((c) => c.op === "customers.list").map((c) => c.arg)).toEqual(["Ivan@Example.bg", "ivan@example.bg"]);
    // the customer without our purpose is never listed
    expect(h.calls.filter((c) => c.op === "subs.list").map((c) => c.arg)).toEqual(["cus_a"]);
    expect(h.mails).toHaveLength(1);
  });

  it("mails an address at most once in ten minutes", async () => {
    await ask({ email: "ivan@example.bg" });
    await ask({ email: "ivan@example.bg" });
    expect(h.mails).toHaveLength(1);
  });

  it("does not mail when every donation is already ending", async () => {
    h.subs.sub_live!.cancel_at_period_end = true;
    await ask({ email: "ivan@example.bg" });
    expect(h.mails).toEqual([]);
  });

  it("still answers 202 when Stripe fails, and logs neither the address nor Stripe's message", async () => {
    h.fail = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await ask({ email: "ivan@example.bg" })).status).toBe(202);
    const logged = log.mock.calls.flat().join(" ");
    expect(logged).toContain("donate cancel");
    expect(logged).not.toContain("ivan@example.bg");
  });

  it("is rate limited per client", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await ask({ email: "x" }, { "x-forwarded-for": "10.250.0.1" })).status);
    expect(statuses).toEqual([400, 400, 400, 429]);
  });
});

describe("stopping a monthly donation: using the link", () => {
  it("cancels the named donations at the end of the paid month, once", async () => {
    await ask({ email: "ivan@example.bg" });
    const token = tokenOf(h.mails[0]!.text);
    h.calls.length = 0;
    const r = await confirm(token);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(h.calls.filter((c) => c.op === "subs.update")).toEqual([
      { op: "subs.update", arg: "sub_live", params: { cancel_at_period_end: true, metadata: { purpose: "koigonapisa-donation", stopped: "on-site" } } },
    ]);
    // used again: nothing left to stop, nothing changed
    h.calls.length = 0;
    expect((await confirm(token)).status).toBe(200);
    expect(h.calls.filter((c) => c.op === "subs.update")).toEqual([]);
  });

  it("ends a donation whose payment failed at once, so its open invoice is not retried, and calls no month paid", async () => {
    const { donationsToStop } = await import("@/lib/donate-cancel");
    const { stripeClient } = await import("@/lib/stripe-donate");
    for (const status of ["past_due", "unpaid"]) {
      Object.assign(h.subs.sub_live!, { status, items: { data: [{ current_period_end: Date.UTC(2027, 0, 26) / 1000, quantity: 1, price: { unit_amount: 500 } }] } });
      expect(await donationsToStop(stripeClient()!, ["sub_live"])).toEqual([{ cents: 500 }]);
      h.calls.length = 0;
      h.open = ["in_failed"];
      const r = await confirm(seal({ s: ["sub_live"] }, "donate-cancel", SECRET, 60_000));
      expect(await r.json()).toEqual({ ok: true });
      expect(h.calls.map((c) => c.op)).toEqual(["subs.get", "invoices.list", "invoices.void", "subs.cancel"]);
      expect(h.open).toEqual([]);
    }
  });

  it("does not say „done“ while a failed payment may still be tried, and the same link tries again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.subs.sub_live!.status = "past_due";
    h.open = ["in_failed"];
    h.voidFail = true;
    const token = seal({ s: ["sub_live"] }, "donate-cancel", SECRET, 60_000);
    expect((await confirm(token)).status).toBe(502);
    expect(h.subs.sub_live!.status).toBe("canceled");
    h.voidFail = false;
    expect((await confirm(token)).status).toBe(200);
    expect(h.open).toEqual([]);
  });

  it("says what is about to stop and until when it is paid", async () => {
    const period = Date.UTC(2027, 0, 26) / 1000;
    Object.assign(h.subs.sub_live!, { start_date: Date.UTC(2026, 11, 26) / 1000, items: { data: [{ current_period_end: period, quantity: 1, price: { unit_amount: 1250 } }] } });
    const { donationsToStop } = await import("@/lib/donate-cancel");
    const { stripeClient } = await import("@/lib/stripe-donate");
    expect(await donationsToStop(stripeClient()!, ["sub_live", "sub_gone"])).toEqual([{ cents: 1250, since: "2026-12-26", until: "2027-01-26" }]);
    const token = seal({ s: ["sub_live"] }, "donate-cancel", SECRET, 60_000);
    expect(await (await confirm(token)).json()).toEqual({ ok: true, until: "2027-01-26" });
    expect(await donationsToStop(stripeClient()!, ["sub_live"])).toEqual([]);
    // an id Stripe does not know: no details, and no error on the page
    expect(await donationsToStop(stripeClient()!, ["sub_nobody"])).toBeNull();
  });

  it("never touches a subscription that is not a donation of ours, even when a valid token names it", async () => {
    const token = seal({ s: ["sub_foreign", "sub_gone"] }, "donate-cancel", SECRET, 60_000);
    expect((await confirm(token)).status).toBe(200);
    expect(h.calls.filter((c) => c.op === "subs.update")).toEqual([]);
  });

  it("refuses forged, expired, other-purpose and malformed tokens", async () => {
    const expired = seal({ s: ["sub_live"] }, "donate-cancel", SECRET, 1_000, Date.now() - 10_000);
    const otherKey = seal({ s: ["sub_live"] }, "donate-cancel", "o".repeat(40), 60_000);
    const otherPurpose = seal({ s: ["sub_live"] }, "approve", SECRET, 60_000);
    const badIds = seal({ s: ["cus_a"] }, "donate-cancel", SECRET, 60_000);
    for (const t of [expired, otherKey, otherPurpose, badIds, "garbage", 42, null]) {
      const r = await confirm(t);
      expect(r.status).toBe(400);
      expect(await r.json()).toEqual({ error: "token" });
    }
    expect(h.calls).toEqual([]);
  });

  it("refuses other origins", async () => {
    const token = seal({ s: ["sub_live"] }, "donate-cancel", SECRET, 60_000);
    expect((await confirm(token, { origin: "https://evil.example" })).status).toBe(403);
    expect(h.calls).toEqual([]);
  });
});
