// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import type Stripe from "stripe";
import { accountKey, isAccountId, relyingParty } from "./account-id";
import type { Account } from "./accounts";
import { accountsById } from "./entitlement";
import { fullAccess } from "./plans";
import { store, StoreConflict, update } from "./store";
import { stripeClient } from "./stripe-donate";

/**
 * A subscription gives an account access while it is paid (docs/BILLING.md). The browser is sent to Stripe's
 * own pages to pay and to manage; nothing it brings back is believed. Whatever happened, `syncBilling` asks
 * Stripe for the customer's subscriptions and writes what follows on the account, so an event that comes
 * twice, late or out of order changes nothing.
 *
 * New subscriptions are taken from the day BILLING_FROM (Sofia time) on, at STRIPE_PRICE_PRO; without them,
 * none. Those already made go on either way.
 */
export interface BillingRecord {
  customer: string;
  /** Stripe no longer has the customer: the next subscription makes a new one. */
  gone?: true;
  /** The one that is still alive, paid or not. */
  subscription?: string;
  /** Whether it is paid. */
  on?: boolean;
  /** The end of what is paid (plans.ts `accessBy`). */
  until?: string;
  /** Stopped by its holder: the last day. */
  ends?: string;
}

export const PURPOSE = "koigonapisa-pro";

const setting = (name: string) => (process.env[name] ?? "").trim();
export function proPrice(): string | undefined {
  const p = setting("STRIPE_PRICE_PRO");
  return /^price_\w+$/.test(p) ? p : undefined;
}
/** The settings of Stripe's portal: named, because the account's default may let people change plans. */
const portalSettings = (): string | undefined => (/^bpc_\w+$/.test(setting("STRIPE_PORTAL_CONFIG")) ? setting("STRIPE_PORTAL_CONFIG") : undefined);

/** Whether new subscriptions are taken. */
export function billingOpen(now = new Date()): boolean {
  return begun(now) && proPrice() !== undefined && portalSettings() !== undefined && stripeClient() !== null;
}
/** BILLING_FROM has come. */
function begun(now: Date): boolean {
  const from = setting("BILLING_FROM");
  return /^\d{4}-\d{2}-\d{2}$/.test(from) && new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(now) >= from;
}

/** The first day of subscriptions, once it has come: /usloviya and /poveritelnost speak of them from then on, also when no new ones are taken (no price). */
export const billingSince = (now = new Date()): string | undefined => (begun(now) ? setting("BILLING_FROM") : undefined);

/** Whether this account may start a subscription. */
export const maySubscribe = (a: Account): boolean => !fullAccess(a) && !a.access?.blocked && billingOpen();
/** Whether the page has anything to show this account. */
export const hasBilling = (a: Account | undefined): boolean => Boolean(a && (a.billing?.subscription || maySubscribe(a)));

function client(): Stripe {
  const s = stripeClient();
  if (!s) throw new Error("billing: no key");
  return s;
}

type Metadata = Record<string, string> | null | undefined;
/** Several sites may share an account at Stripe (staging and the tests do): each minds its own. */
const site = () => new URL(relyingParty().origin).host;
const mine = (m: Metadata): boolean => m?.purpose === PURPOSE && m.site === site();
const tag = (account: string) => ({ purpose: PURPOSE, site: site(), account });

const missing = (e: unknown) => (e as { code?: string }).code === "resource_missing";
/** Undefined when Stripe has no such thing (any more). */
const orGone = <T>(p: Promise<T>): Promise<T | undefined> =>
  p.catch((e: unknown) => {
    if (missing(e)) return undefined;
    throw e;
  });

const over = (s: Stripe.Subscription) => s.status === "canceled" || s.status === "incomplete_expired";
/** `past_due`: the period that was paid for is over and the next one is not paid. */
const paid = (s: Stripe.Subscription) => s.status === "active" || s.status === "trialing";
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

/**
 * An account's customer; undefined when it was deleted. Stripe says so of a deleted one; one it has never heard of
 * means another account or mode of Stripe's (the key was changed). Then nothing is known of a subscription we have
 * written down: it throws, and what is written stays.
 */
async function customerAt(stripe: Stripe, b: BillingRecord): Promise<Stripe.Customer | undefined> {
  const c = await orGone(stripe.customers.retrieve(b.customer));
  if (c) return c.deleted ? undefined : c;
  if (b.gone) return undefined;
  console.error(`billing: Stripe does not know ${b.customer}${b.subscription ? ` with ${b.subscription}` : ""}: is STRIPE_SECRET_KEY of another account or mode?`);
  if (b.subscription) throw new Error("billing: unknown customer");
  return undefined;
}

/** The customer's own subscriptions that are not over, a paid one first. */
async function subscriptions(stripe: Stripe, customer: string): Promise<Stripe.Subscription[]> {
  const { data } = await stripe.subscriptions.list({ customer, status: "all", limit: 100, expand: ["data.latest_invoice"] });
  return data.filter((s) => mine(s.metadata) && !over(s) && s.status !== "incomplete").sort((a, b) => Number(paid(b)) - Number(paid(a)));
}

/** What a subscription makes of the record. A period counts once its invoice is paid, not when it begins. */
export function recordOf(was: BillingRecord, s: Stripe.Subscription | undefined): BillingRecord {
  if (!s) return { customer: was.customer };
  const invoice = s.latest_invoice;
  const settled = s.status === "trialing" || (typeof invoice === "object" && invoice?.status === "paid");
  const end = Math.max(0, ...s.items.data.map((i) => i.current_period_end));
  const begun = iso(Math.max(0, ...s.items.data.map((i) => i.current_period_start)));
  const known = was.subscription === s.id && was.until && was.until > begun ? was.until : begun;
  const stop = s.cancel_at ?? (s.cancel_at_period_end ? end : undefined);
  return { customer: was.customer, subscription: s.id, on: paid(s), until: settled ? iso(end) : known, ...(paid(s) && stop ? { ends: iso(stop) } : {}) };
}

/** A deletion takes seconds. */
const STALE = 60 * 60_000;

/**
 * Brings the account to what Stripe says now. It ends only on a look that changes nothing, at a version
 * that is still the last one: so neither an answer of Stripe's from before a change nor a write from
 * elsewhere is left standing. `no-account`: deleted. `other`: it has another customer.
 */
export async function syncBilling(id: string, customer?: string): Promise<"done" | "no-account" | "other"> {
  const s = store();
  if (!s || !isAccountId(id)) throw new Error("billing: no store");
  for (let i = 0; i < 8; i++) {
    const cur = await s.get<Account>(accountKey(id));
    if (!cur) return "no-account";
    const was = cur.data.billing;
    if (!was) return customer ? "other" : "done";
    if (customer && customer !== was.customer) return "other";
    const c = await customerAt(client(), was);
    const subs = c && (await subscriptions(client(), c.id));
    const billing: BillingRecord = subs ? recordOf(was, subs[0]) : { customer: was.customer, gone: true };
    if (JSON.stringify(billing) === JSON.stringify(was)) {
      if ((await s.get(accountKey(id)))?.sha !== cur.sha) continue;
      // a deletion that failed left its mark on a customer whose account stays (`endBilling`)
      if (c?.metadata.closed && Date.parse(c.metadata.closed) < Date.now() - STALE) await client().customers.update(c.id, { metadata: { closed: "" } });
      const twice = (subs ?? []).filter(paid);
      if (twice.length > 1) console.error(`billing: ${id} pays for ${twice.length} subscriptions: ${twice.map((x) => x.id).join(" ")}`);
      return "done";
    }
    try {
      await s.put(accountKey(id), { ...cur.data, billing }, cur.sha, "billing");
      accountsById.forget(id);
    } catch (e) {
      if (!(e instanceof StoreConflict)) throw e;
    }
  }
  throw new StoreConflict();
}

interface EventObject {
  id: string;
  object: string;
  customer?: string | { id: string } | null;
  metadata?: Metadata;
  parent?: { subscription_details?: { metadata?: Metadata } | null } | null;
  subscription_details?: { metadata?: Metadata } | null;
}

/** What Stripe tells: only whose it is about is read from the event. False: not ours, and nobody was asked. */
export async function billingEvent(event: Stripe.Event): Promise<boolean> {
  if (!/^(checkout\.session\.|customer\.subscription\.|customer\.deleted$|invoice\.(paid|payment_failed)$)/.test(event.type)) return false;
  const o = event.data.object as unknown as EventObject;
  // an invoice carries the metadata of its subscription (in older versions of the API, in another place)
  const { account } = [o.metadata, o.parent?.subscription_details?.metadata, o.subscription_details?.metadata].find(mine) ?? {};
  const customer = o.object === "customer" ? o.id : typeof o.customer === "string" ? o.customer : o.customer?.id;
  if (!isAccountId(account) || !customer) return false;
  const found = await syncBilling(account, customer);
  if (found !== "done") await stray(account, customer);
  return true;
}

/** Money for nobody: ended when its account was deleted here; else only told, because an account that cannot be found may still exist. */
async function stray(account: string, customer: string): Promise<void> {
  const stripe = client();
  const c = await orGone(stripe.customers.retrieve(customer));
  if (!c || c.deleted) return;
  if (c.metadata.closed) {
    const ended = await stop(stripe, customer);
    if (ended.length) console.error(`billing: ${account} was deleted and then paid; ended ${ended.join(" ")}, to be refunded by hand`);
    return;
  }
  const live = await subscriptions(stripe, customer);
  if (live.length) console.error(`billing: no account ${account} with customer ${customer} for ${live.map((s) => s.id).join(" ")}`);
}

/** Ends everything of the customer's at once, and what is still owed: Stripe may try an open invoice again even after the end (donate-cancel.ts). */
async function stop(stripe: Stripe, customer: string): Promise<string[]> {
  const { data } = await stripe.subscriptions.list({ customer, status: "all", limit: 100 });
  const live = data.filter((s) => mine(s.metadata) && !over(s));
  for (const s of live) await stripe.subscriptions.cancel(s.id);
  for (const i of (await stripe.invoices.list({ customer, status: "draft", limit: 100 })).data) await stripe.invoices.update(i.id!, { auto_advance: false });
  for (const i of (await stripe.invoices.list({ customer, status: "open", limit: 100 })).data) await stripe.invoices.voidInvoice(i.id!);
  return live.map((s) => s.id);
}

/** The account's customer, made when there is none (any more), and its subscriptions. */
async function customerOf(stripe: Stripe, account: Account): Promise<{ customer: string; subs: Stripe.Subscription[] }> {
  const had = account.billing?.customer;
  if (had && (await customerAt(stripe, account.billing!))) return { customer: had, subs: await subscriptions(stripe, had) };
  // no address and no name: Checkout asks for what it needs, and it stays at Stripe
  const made = await stripe.customers.create({ metadata: tag(account.id) }, { idempotencyKey: `${PURPOSE}-customer-${site()}-${account.id}-${had ?? "first"}` });
  const a = await update<Account>(store()!, accountKey(account.id), (cur) => (cur && cur.billing?.customer === had ? { ...cur, billing: { customer: made.id } } : undefined), "billing: customer");
  if (!a?.billing) throw new Error("billing: no account");
  return { customer: a.billing.customer, subs: [] };
}

/** Where Stripe sends the browser back; the page then asks for a look (POST /api/billing `check`). */
const back = () => `${relyingParty().origin}/dostup?obnovi=1`;

/** The address of Stripe's page to pay on, or, for whoever already has a subscription, to manage it on. */
export async function subscribeUrl(account: Account): Promise<string> {
  const stripe = client();
  const price = proPrice()!;
  const { customer, subs } = await customerOf(stripe, account);
  if (subs.length) {
    await syncBilling(account.id);
    return portalUrl(customer);
  }
  // one page to pay on at a time: two tabs must not become two subscriptions
  const { data } = await stripe.checkout.sessions.list({ customer, limit: 100 });
  const open = data.filter((s) => s.status === "open");
  const same = open.find((s) => s.url && s.metadata?.price === price);
  for (const s of open) if (s !== same) await stripe.checkout.sessions.expire(s.id);
  if (same) return same.url!;
  const session = await stripe.checkout.sessions.create(
    {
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
      metadata: { ...tag(account.id), price },
      subscription_data: { metadata: tag(account.id) },
    },
    // two requests at once saw the same last page, and get one new one between them
    { idempotencyKey: `${PURPOSE}-checkout-${customer}-${price}-${data[0]?.id ?? "first"}` },
  );
  if (!session.url) throw new Error("billing: no address");
  // deleted meanwhile
  if (!(await store()!.get(accountKey(account.id)))) {
    await stripe.checkout.sessions.expire(session.id);
    throw new Error("billing: no account");
  }
  return session.url;
}

/** Stripe's page with the card, the invoices and the way to stop. */
async function portalUrl(customer: string): Promise<string> {
  const configuration = portalSettings();
  if (!configuration) throw new Error("billing: STRIPE_PORTAL_CONFIG");
  return (await client().billingPortal.sessions.create({ customer, locale: "bg", return_url: back(), configuration })).url;
}

/** Undefined: there is nothing to manage (any more). */
export async function manageUrl(a: Account): Promise<string | undefined> {
  if (!a.billing?.subscription) return undefined;
  const url = await orGone(portalUrl(a.billing.customer));
  if (!url) await syncBilling(a.id);
  return url;
}

/**
 * Before an account is deleted (accounts.ts `deleteAccount`): its subscription stops at once. Throws when Stripe
 * does not answer or does not know the customer, and then nothing is deleted. The customer is marked first, so what is
 * paid after that is ended too. The mark counts only once the account is gone (`stray`): a deletion that fails halfway
 * leaves the account with what Stripe says of its subscription, to be managed or deleted again.
 */
export async function endBilling(account: Account): Promise<void> {
  if (!account.billing) return;
  const stripe = client();
  const { customer } = account.billing;
  if (!(await customerAt(stripe, account.billing))) return;
  await stripe.customers.update(customer, { metadata: { closed: new Date().toISOString() } });
  for (const s of (await stripe.checkout.sessions.list({ customer, status: "open", limit: 100 })).data) await stripe.checkout.sessions.expire(s.id);
  await stop(stripe, customer);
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
