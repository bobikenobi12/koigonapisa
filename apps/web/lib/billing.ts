// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import type Stripe from "stripe";
import { accountKey, isAccountId, relyingParty } from "./account-id";
import type { Account } from "./accounts";
import { accountsById, entitlementOf, type AccessRecord } from "./entitlement";
import { PRO_PLAN } from "./plans";
import { store, StoreConflict, update } from "./store";
import { stripeClient } from "./stripe-donate";

/**
 * A subscription gives an account access (docs/BILLING.md). The browser is sent to Stripe's own pages to
 * pay and to manage; nothing it brings back is believed. Whatever happened, `syncBilling` asks Stripe for
 * the customer's subscriptions and writes what follows on the account, so an event that comes twice, late
 * or out of order changes nothing.
 *
 * STRIPE_PRICE_PRO is what is sold; without it there is no billing here at all. New subscriptions are
 * taken from the day BILLING_FROM (Sofia time) on; without a day, none. Those already made go on either way.
 */
export interface BillingRecord {
  customer: string;
  /** The one that is still alive, paid or not. */
  subscription?: string;
  /** What the subscription said last: a change of this gives or takes access. */
  on?: boolean;
  /** Stopped by its holder: the last day. */
  ends?: string;
}

export const PURPOSE = "koigonapisa-pro";

export function proPrice(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const p = (env.STRIPE_PRICE_PRO ?? "").trim();
  return /^price_\w+$/.test(p) ? p : undefined;
}

/** Whether new subscriptions are taken. */
export function billingOpen(now = new Date(), env: NodeJS.ProcessEnv = process.env): boolean {
  const from = (env.BILLING_FROM ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !proPrice(env) || !stripeClient()) return false;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(now) >= from;
}

/** The day from which subscriptions are taken, once it has come: /usloviya and /poveritelnost speak of them only then. */
export const billingSince = (): string | undefined => (billingOpen() ? process.env.BILLING_FROM!.trim() : undefined);

/** Whether the page has anything to show this account. */
export const hasBilling = (a: Account | undefined): boolean => Boolean(a && proPrice() && (a.billing?.subscription || (billingOpen() && !entitlementOf(a).access)));

function client(): Stripe {
  const s = stripeClient();
  if (!s) throw new Error("billing: no key");
  return s;
}

const alive = (s: Stripe.Subscription) => !["canceled", "incomplete", "incomplete_expired"].includes(s.status);
/** `past_due`: the period that was paid for is over and the next one is not paid. */
const paid = (s: Stripe.Subscription) => s.status === "active" || s.status === "trialing";
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/** The account's own subscriptions that are not over, a paid one first. */
async function subscriptions(stripe: Stripe, customer: string): Promise<Stripe.Subscription[]> {
  const { data } = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
  return data.filter((s) => s.metadata?.purpose === PURPOSE && alive(s)).sort((a, b) => Number(paid(b)) - Number(paid(a)));
}

/** The account as this subscription leaves it. The same object when nothing changes. */
export function applySubscription(a: Account & { billing: BillingRecord }, s: Stripe.Subscription | undefined, now = new Date()): Account {
  const on = s ? paid(s) : false;
  const until = s ? Math.max(0, ...s.items.data.map((i) => i.current_period_end)) : 0;
  const stop = s?.cancel_at ?? (s?.cancel_at_period_end ? until : undefined);
  const billing: BillingRecord = { customer: a.billing.customer, ...(s ? { subscription: s.id } : {}), on, ...(on && stop ? { ends: iso(stop) } : {}) };
  let access: AccessRecord | undefined = a.access;
  const before = a.billing.on === true;
  // the access this subscription gave; an invite's, or a maintainer's, is not touched
  const mine = access !== undefined && (access.source === a.billing.subscription || access.source === s?.id);
  if (on && !before) {
    if (mine || !entitlementOf(a).access) access = { on: true, plan: PRO_PLAN, granted_at: now.toISOString(), source: s!.id, until: iso(until) };
  } else if (on && mine && access!.on) {
    access = { ...access!, source: s!.id, until: iso(until) };
  } else if (!on && mine && access!.on) {
    const { until: _until, ...rest } = access!;
    void _until;
    access = { ...rest, on: false, revoked_at: now.toISOString() };
  }
  const next: Account = { ...a, billing, ...(access ? { access } : {}) };
  return JSON.stringify([next.billing, next.access]) === JSON.stringify([a.billing, a.access]) ? a : next;
}

/** Brings the account to what Stripe says now. The version written over is the one read before Stripe was asked. */
export async function syncBilling(id: string, customer?: string): Promise<void> {
  const s = store();
  if (!s || !isAccountId(id)) throw new Error("billing: no account");
  for (let i = 0; i < 5; i++) {
    const cur = await s.get<Account>(accountKey(id));
    const billing = cur?.data.billing;
    // deleted, or the event is about a customer that is not this account's
    if (!cur || !billing || (customer && customer !== billing.customer)) return;
    const a = { ...cur.data, billing };
    const next = applySubscription(a, (await subscriptions(client(), billing.customer))[0]);
    if (next === a) return;
    try {
      await s.put(accountKey(id), next, cur.sha, "billing");
      accountsById.forget(id);
      return;
    } catch (e) {
      if (!(e instanceof StoreConflict)) throw e;
    }
  }
  throw new StoreConflict();
}

/** What Stripe tells: only whose it is about is read from the event. False: not ours. */
export async function billingEvent(event: Stripe.Event): Promise<boolean> {
  if (!proPrice() || !/^(checkout\.session\.|customer\.subscription\.|invoice\.(paid|payment_failed)$)/.test(event.type)) return false;
  const { customer } = event.data.object as { customer?: string | { id: string } | null };
  const cid = typeof customer === "string" ? customer : customer?.id;
  if (!cid) return false;
  const c = await client().customers.retrieve(cid);
  if (c.deleted || c.metadata.purpose !== PURPOSE || !isAccountId(c.metadata.account)) return false;
  await syncBilling(c.metadata.account, cid);
  return true;
}

async function customerOf(stripe: Stripe, account: Account): Promise<string> {
  if (account.billing) return account.billing.customer;
  // no address and no name: Checkout asks for what it needs, and it stays at Stripe
  const made = await stripe.customers.create({ metadata: { purpose: PURPOSE, account: account.id } }, { idempotencyKey: `${PURPOSE}-customer-${account.id}` });
  const a = await update<Account>(store()!, accountKey(account.id), (cur) => (cur && !cur.billing ? { ...cur, billing: { customer: made.id } } : undefined), "billing: customer");
  if (!a?.billing) throw new Error("billing: no account");
  return a.billing.customer;
}

/** Where Stripe sends the browser back; the page then asks for a look (POST /api/billing `check`). */
const back = () => `${relyingParty().origin}/dostup?obnovi=1`;

/** The address of Stripe's page to pay on, or, for whoever already has a subscription, to manage it on. */
export async function subscribeUrl(account: Account): Promise<string> {
  const stripe = client();
  const price = proPrice()!;
  const customer = await customerOf(stripe, account);
  if ((await subscriptions(stripe, customer)).length) {
    await syncBilling(account.id);
    return portalUrl(customer);
  }
  // one page to pay on at a time: two tabs must not become two subscriptions
  for (const s of (await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 })).data) {
    if (s.url && s.metadata?.price === price) return s.url;
    await stripe.checkout.sessions.expire(s.id);
  }
  const metadata = { purpose: PURPOSE, account: account.id };
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    client_reference_id: account.id,
    line_items: [{ price, quantity: 1 }],
    allowed_payment_method_types: ["card"],
    // the amount on our page is the amount on Stripe's, wherever the browser is
    adaptive_pricing: { enabled: false },
    locale: "bg",
    success_url: back(),
    cancel_url: `${relyingParty().origin}/dostup`,
    metadata: { ...metadata, price },
    subscription_data: { metadata },
  });
  if (!session.url) throw new Error("billing: no address");
  return session.url;
}

/** Stripe's page with the card, the invoices and the way to stop. */
export async function portalUrl(customer: string): Promise<string> {
  const configuration = (process.env.STRIPE_PORTAL_CONFIG ?? "").trim();
  return (await client().billingPortal.sessions.create({ customer, locale: "bg", return_url: back(), ...(configuration ? { configuration } : {}) })).url;
}

/** Before an account is deleted: its subscription stops at once. Throws when Stripe does not answer. */
export async function endBilling(account: Account | undefined): Promise<void> {
  if (!account?.billing) return;
  const stripe = client();
  const { customer } = account.billing;
  for (const s of (await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 })).data) await stripe.checkout.sessions.expire(s.id);
  for (const s of await subscriptions(stripe, customer)) await stripe.subscriptions.cancel(s.id);
}

let kept: { id: string; at: number; price: Stripe.Price } | undefined;

/** The amount as Stripe has it, read again every five minutes. */
export async function price(): Promise<{ amount: string; interval: string }> {
  const id = proPrice()!;
  if (kept?.id !== id || Date.now() - kept.at > 5 * 60_000) kept = { id, at: Date.now(), price: await client().prices.retrieve(id) };
  const { unit_amount, currency, recurring, active } = kept.price;
  if (!active || unit_amount === null || !recurring || recurring.interval_count !== 1 || !["month", "year"].includes(recurring.interval)) throw new Error("billing: price");
  return { amount: new Intl.NumberFormat("bg-BG", { style: "currency", currency }).format(unit_amount / 100), interval: recurring.interval };
}
