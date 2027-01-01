// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { SITE_URL } from "./format";
import { hasPass } from "./page-pass";

/**
 * Rate limits of the API and /mcp (#58), and who may use what (docs/ACCESS.md). Without a credential each
 * client (by IP) gets a budget per minute per endpoint, and a budget per day for the files that hold a whole act or the whole graph.
 * Sliding window over the current and previous minute (or day), kept in memory per server instance:
 * a deploy or a second replica starts from zero, so this slows copying down and does not prevent it.
 * Responses carry the IETF `RateLimit-*` headers; a refusal is 429 with `Retry-After`.
 * A credential (lib/credential.ts) has the budget of its account instead.
 *
 * RATE_LIMIT_<NAME>=<per minute>[/<per day>] on the server replaces a budget, e.g.
 * RATE_LIMIT_ACT_FILE=20/500; without the second number there is no budget per day. A value that
 * does not read as such is ignored.
 */

export interface Limit {
  /** Name shown in errors and used as part of the key. */
  name: string;
  /** Requests allowed per minute per client. */
  perMinute: number;
  /** Requests allowed per day per client; none: only the minute counts. */
  perDay?: number;
  /** Only for a request with a credential (lib/credential.ts). */
  keyOnly?: true;
  /** Not for an account that has only the applications (lib/plans.ts `free`). */
  fullOnly?: true;
  /** Without a credential only for the site's own page (lib/page-pass.ts). */
  ownPage?: true;
  /** The route looks at the credential itself, if at all: here only the address counts. */
  byAddress?: true;
}

/** Budgets per endpoint; documented in the OpenAPI description and on /danni#limiti. */
export const LIMITS = {
  // free on /proveri: above what a person checks by hand, below what a program that checks documents needs
  check: { name: "check", perMinute: 40, perDay: 400, ownPage: true },
  checkDecree: { name: "check-decree", perMinute: 10, perDay: 50, ownPage: true },
  pagePass: { name: "page-pass", perMinute: 30 },
  // an application that links itself to an account (lib/devices.ts); an office may share an address
  deviceStart: { name: "device-start", perMinute: 20, perDay: 300, byAddress: true },
  deviceToken: { name: "device-token", perMinute: 240, byAddress: true },
  deviceEnd: { name: "device-end", perMinute: 20, byAddress: true },
  me: { name: "me", perMinute: 120, keyOnly: true },
  search: { name: "search", perMinute: 120 },
  list: { name: "list", perMinute: 120 },
  mcp: { name: "mcp", perMinute: 60, keyOnly: true, fullOnly: true },
  finding: { name: "finding", perMinute: 60 },
  // whole files, prebuilt: counted in proxy.ts (lib/file-budget.ts)
  index: { name: "index", perMinute: 10, perDay: 200 },
  actFile: { name: "act-file", perMinute: 10, perDay: 200 },
  graph: { name: "graph", perMinute: 2, perDay: 10 },
  // the acts' own pages (lib/page-budget.ts): far above what a person opens, also from an office behind
  // one address; the 320 000 pages of provisions and changes take one address months
  actPage: { name: "act-page", perMinute: 60, perDay: 500 },
  // the whole text of an act on one page: there are some four hundred, and nobody reads forty a day
  wholeAct: { name: "whole-act", perMinute: 6, perDay: 40 },
  provisionPage: { name: "provision-page", perMinute: 120, perDay: 2000 },
  // the site's own panel beside a text (app/api/inspect): one per citation pressed
  inspect: { name: "inspect", perMinute: 120 },
  // the card form (app/api/donate/intent): a person needs a few tries at most
  donate: { name: "donate", perMinute: 10 },
  // stopping a monthly donation (app/api/donate/cancel): asking for the link, and using it
  donateCancel: { name: "donate-cancel", perMinute: 3 },
  donateCancelConfirm: { name: "donate-cancel-confirm", perMinute: 10 },
} as const satisfies Record<string, Limit>;

/** The budget per minute of a key without an account (it may carry its own); an account's is its plan's (lib/plans.ts). */
const KEYED: Limit = { name: "key", perMinute: 600 };

/** The budget in force: the server's own setting, else the one above. */
export function inForce(limit: Limit, env: Record<string, string | undefined> = process.env): Limit {
  const m = /^(\d{1,6})(?:\/(\d{1,7}))?$/.exec(env[`RATE_LIMIT_${limit.name.toUpperCase().replaceAll("-", "_")}`] ?? "");
  const [perMinute, perDay] = [Number(m?.[1] ?? 0), Number(m?.[2] ?? 0)];
  return perMinute > 0 ? { name: limit.name, perMinute, ...(perDay > 0 ? { perDay } : {}), ...(limit.keyOnly ? { keyOnly: true } : {}), ...(limit.ownPage ? { ownPage: true } : {}), ...(limit.byAddress ? { byAddress: true } : {}) } : limit;
}

/** The limits, and how to ask for a key. */
export const LIMITS_URL = `${SITE_URL}/danni#limiti`;

const WINDOW = 60_000;
const DAY = 24 * 60 * WINDOW;
const MAX_KEYS = 50_000;

interface Bucket {
  /** Start of the current window (ms). */
  start: number;
  current: number;
  previous: number;
}

export class RateLimiter {
  private buckets = new Map<string, Bucket>();

  constructor(private now: () => number = Date.now, private window = WINDOW) {}

  /** Count one request for `key`; says whether it is allowed, what remains and, refused, in how many seconds one is allowed again. */
  take(key: string, max: number): { ok: boolean; remaining: number; reset: number } {
    const w = this.window;
    const t = this.now();
    const start = t - (t % w);
    let b = this.buckets.get(key);
    if (!b) {
      if (this.buckets.size >= MAX_KEYS) this.prune(start);
      b = { start, current: 0, previous: 0 };
      this.buckets.set(key, b);
    } else if (b.start !== start) {
      b.previous = start - b.start === w ? b.current : 0;
      b.current = 0;
      b.start = start;
    }
    // Sliding estimate: the previous window's count weighted by how much of it still overlaps.
    const used = b.previous * (1 - (t - start) / w) + b.current;
    if (used + 1 > max) {
      // When enough of the older window has slid out: in this window, or, when this one is full by
      // itself, in the next, where it is the older one.
      const free = max - 1 - b.current;
      const at = free >= 0 ? start + w * (1 - free / b.previous) : start + w + w * (1 - (max - 1) / b.current);
      return { ok: false, remaining: 0, reset: Math.max(1, Math.ceil((at - t) / 1000)) };
    }
    b.current++;
    return { ok: true, remaining: Math.max(0, Math.floor(max - used - 1)), reset: Math.ceil((start + w - t) / 1000) };
  }

  private prune(start: number) {
    for (const [k, b] of this.buckets) if (start - b.start > this.window) this.buckets.delete(k);
    // Still full (a flood of distinct clients): drop the oldest half rather than grow without bound.
    if (this.buckets.size >= MAX_KEYS) {
      let n = 0;
      for (const k of this.buckets.keys()) {
        if (n++ >= MAX_KEYS / 2) break;
        this.buckets.delete(k);
      }
    }
  }
}

export interface Limiters {
  minute: RateLimiter;
  day: RateLimiter;
}
export const limiters = (now?: () => number): Limiters => ({ minute: new RateLimiter(now), day: new RateLimiter(now, DAY) });
// one for the process: the proxy and the routes are separate bundles, and an account has one budget over all of them
const everywhere = globalThis as unknown as { knLimiters?: Limiters };
const shared = (everywhere.knLimiters ??= limiters());

/**
 * The client's address as the Azure ingress saw it: the ingress (Envoy) appends the address
 * that connected to it to X-Forwarded-For, so the last entry is the one nobody upstream could
 * write. For limits that must hold against someone sending their own X-Forwarded-For (the
 * lawyers' sign-in): the first entry is whatever the client claims.
 */
export function ingressClient(forwardedFor: string | null | undefined, realIp?: string | null): string {
  const last = (forwardedFor ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .pop();
  return last || realIp?.trim() || "unknown";
}

/**
 * The client's address for the public budgets: the entry the ingress appended (see
 * {@link ingressClient}), so a client cannot get a fresh budget per request by sending its own
 * X-Forwarded-For. One shared bucket when unknown.
 */
export function clientKey(req: Request): string {
  return ingressClient(req.headers.get("x-forwarded-for"), req.headers.get("x-real-ip"));
}

/** The key or token a request carries. Whatever is sent is checked: one that is not ours is refused, never ignored. */
export function keyToken(headers: Headers): string | undefined {
  return headers.get("x-api-key")?.trim() || /^Bearer\s+(\S.*)$/i.exec(headers.get("authorization")?.trim() ?? "")?.[1];
}

const refuse = (status: number, body: { error: string; message?: string }, headers: Record<string, string>) =>
  Response.json(body, { status, headers: { ...headers, "Cache-Control": "no-store" } });

/** The answer to a missing or wrong credential (docs/ACCESS.md „Answers“): `error` is for programs, `message` for people. */
export function deny(error: "invalid_token" | "no_access" | "unavailable", sent = true): Response {
  if (error === "unavailable") return refuse(503, { error, message: "Credentials cannot be checked at the moment. Try again in a minute." }, { "Retry-After": "60" });
  if (error === "no_access") return refuse(403, { error, message: `This account has no access: ${SITE_URL}/dostup` }, {});
  return refuse(
    401,
    { error, message: sent ? "This API key or token is not valid: unknown, expired or revoked. Write to inquiry@koigonapisa.bg." : "This address needs an API key or a token: ask inquiry@koigonapisa.bg." },
    { "WWW-Authenticate": sent ? 'Bearer error="invalid_token"' : "Bearer" },
  );
}

/**
 * Count one request against its budget: the headers of the answer and, when it is refused, the answer.
 * With a credential the budget is its account's, one over every endpoint. `open`: whoever asks may, within
 * the budget of the address (a page of the site drawn on the server).
 */
export async function spend(limit: Limit, req: Request, by: Limiters = shared, open = false): Promise<{ headers: Record<string, string>; refusal?: Response }> {
  const token = limit.byAddress ? undefined : keyToken(req.headers);
  let budget = inForce(limit);
  let key = `${limit.name}:${clientKey(req)}`;
  let dayLeft = true;
  if (token) {
    // only a request with a credential loads the store
    const { checkCredential } = await import("./credential");
    const caller = await checkCredential(token);
    if ("error" in caller) return { headers: {}, refusal: deny(caller.error) };
    if (caller.free && limit.fullOnly) return { headers: {}, refusal: deny("no_access") };
    budget = { name: "account", ...(caller.limits ?? { perMinute: inForce(KEYED).perMinute }) };
    key = caller.who;
    const { usage } = await import("./usage");
    // the day of an account is counted across servers, that of an address in this one's memory
    dayLeft = await usage.take([caller.who, ...(caller.key && caller.account ? [`key:${caller.key}`] : [])], budget.perDay);
  } else if (!open && (limit.keyOnly || (limit.ownPage && !hasPass(req.headers)))) {
    return { headers: {}, refusal: deny("invalid_token", false) };
  }
  const minute = by.minute.take(key, budget.perMinute);
  const headers = { "RateLimit-Limit": String(budget.perMinute), "RateLimit-Remaining": String(minute.remaining), "RateLimit-Reset": String(minute.reset) };
  const day = minute.ok && budget.perDay && !token ? by.day.take(key, budget.perDay) : dayLeft ? undefined : { ok: false, reset: Math.ceil((DAY - (Date.now() % DAY)) / 1000) };
  if (minute.ok && day?.ok !== false) return { headers };
  const wait = day ? day.reset : minute.reset;
  return {
    headers,
    refusal: refuse(
      429,
      {
        error: `Rate limit: at most ${day ? `${budget.perDay} requests a day` : `${budget.perMinute} requests a minute`} to ${limit.name}. Try again in ${wait} s. For more, ask for a key: inquiry@koigonapisa.bg. Limits: ${LIMITS_URL}`,
      },
      { ...headers, "RateLimit-Remaining": "0", "RateLimit-Reset": String(wait), "Retry-After": String(wait) },
    ),
  };
}

/** Wrap a route handler with a per-client budget. */
export function limited<A extends unknown[]>(limit: Limit, handler: (req: Request, ...rest: A) => Promise<Response> | Response, by = shared) {
  return async (req: Request, ...rest: A): Promise<Response> => {
    const { headers, refusal } = await spend(limit, req, by);
    if (refusal) return refusal;
    const res = await handler(req, ...rest);
    // Response headers may be immutable (e.g. from fetch); copy when needed.
    try {
      for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
      return res;
    } catch {
      const copy = new Response(res.body, res);
      for (const [k, v] of Object.entries(headers)) copy.headers.set(k, v);
      return copy;
    }
  };
}
