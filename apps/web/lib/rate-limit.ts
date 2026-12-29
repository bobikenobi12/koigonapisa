// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { SITE_URL } from "./format";

/**
 * Rate limits of the API and of the acts' pages (#58): each client (by IP) gets a budget per minute per
 * endpoint, and for the pages also one per day. What hands out the data in bulk (`keyOnly`: a whole act
 * or the whole graph as a file, the Markdown of an act's texts, /mcp) needs a key.
 * Sliding window over the current and previous minute (or day), kept in memory per server instance:
 * a deploy or another replica (production runs one to four) starts from zero, and one person may have
 * many addresses, so this slows copying down and does not prevent it.
 * Responses carry the IETF `RateLimit-*` headers; a refusal is 429 with `Retry-After`.
 * A key (lib/api-keys.ts, docs/USING.md) lifts the budgets.
 *
 * RATE_LIMIT_<NAME>=<per minute>[/<per day>] on the server replaces a budget, e.g.
 * RATE_LIMIT_ACT_PAGE=60/500; without the second number there is no budget per day. A value that
 * does not read as such is ignored.
 */

export interface Limit {
  /** Name shown in errors and used as part of the key. */
  name: string;
  /** Requests allowed per minute per client. */
  perMinute: number;
  /** Requests allowed per day per client; none: only the minute counts. */
  perDay?: number;
  /** Only for a request with a key. */
  keyOnly?: true;
}

/** Budgets per endpoint; documented in the OpenAPI description and on /danni#limiti. */
export const LIMITS = {
  check: { name: "check", perMinute: 60 },
  checkDecree: { name: "check-decree", perMinute: 20 },
  search: { name: "search", perMinute: 120 },
  list: { name: "list", perMinute: 120 },
  mcp: { name: "mcp", perMinute: 60, keyOnly: true },
  finding: { name: "finding", perMinute: 60 },
  // whole files, prebuilt, and the texts as Markdown: counted in proxy.ts (lib/file-budget.ts)
  index: { name: "index", perMinute: 10, keyOnly: true },
  actFile: { name: "act-file", perMinute: 10, keyOnly: true },
  graph: { name: "graph", perMinute: 2, keyOnly: true },
  markdown: { name: "markdown", perMinute: 10, keyOnly: true },
  // the acts' own pages (lib/page-budget.ts): far above what a person opens, also from an office behind
  // one address; all 320 000 provision pages take one address months
  actPage: { name: "act-page", perMinute: 60, perDay: 500 },
  provisionPage: { name: "provision-page", perMinute: 120, perDay: 2000 },
  // the site's own panel beside a text (app/api/inspect): one per citation pressed
  inspect: { name: "inspect", perMinute: 120 },
  // the card form (app/api/donate/intent): a person needs a few tries at most
  donate: { name: "donate", perMinute: 10 },
  // stopping a monthly donation (app/api/donate/cancel): asking for the link, and using it
  donateCancel: { name: "donate-cancel", perMinute: 3 },
  donateCancelConfirm: { name: "donate-cancel-confirm", perMinute: 10 },
} as const satisfies Record<string, Limit>;

/** A key's budget per minute for each endpoint (a key may carry its own); no budget per day. */
const KEYED: Limit = { name: "key", perMinute: 600 };

/** The budget in force: the server's own setting, else the one above. */
export function inForce(limit: Limit, env: Record<string, string | undefined> = process.env): Limit {
  const m = /^(\d{1,6})(?:\/(\d{1,7}))?$/.exec(env[`RATE_LIMIT_${limit.name.toUpperCase().replaceAll("-", "_")}`] ?? "");
  const [perMinute, perDay] = [Number(m?.[1] ?? 0), Number(m?.[2] ?? 0)];
  return perMinute > 0 ? { name: limit.name, perMinute, ...(perDay > 0 ? { perDay } : {}), ...(limit.keyOnly ? { keyOnly: true } : {}) } : limit;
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
const shared = limiters();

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

/** The key a request carries, if it has the look of one of ours; any other token is not for us and is ignored. */
export function keyToken(headers: Headers): string | undefined {
  const t = headers.get("x-api-key")?.trim() || /^Bearer\s+(\S+)$/i.exec(headers.get("authorization")?.trim() ?? "")?.[1];
  return t?.startsWith("kn_") ? t : undefined;
}

const refuse = (status: number, error: string, headers: Record<string, string>) =>
  Response.json({ error }, { status, headers: { ...headers, "Cache-Control": "no-store" } });

/** Count one request against its budget: the headers of the answer and, when it is refused, the answer. */
export async function spend(limit: Limit, req: Request, by: Limiters = shared): Promise<{ headers: Record<string, string>; refusal?: Response }> {
  const token = keyToken(req.headers);
  let budget = inForce(limit);
  let who = clientKey(req);
  if (token) {
    // only a request with a key loads the store
    const { findKey } = await import("./api-keys");
    const found = await findKey(token);
    if (found === "unknown") {
      return { headers: {}, refusal: refuse(401, "This API key is not valid: unknown, expired or revoked. Without a key the ordinary limits apply. Write to inquiry@koigonapisa.bg.", { "WWW-Authenticate": 'Bearer error="invalid_token"' }) };
    }
    // "unavailable" (the store does not answer): the ordinary budget, never an error; what needs a key waits
    if (found === "unavailable") {
      if (limit.keyOnly) return { headers: {}, refusal: refuse(503, "Keys cannot be checked at the moment. Try again in a minute.", { "Retry-After": "60" }) };
    } else {
      who = `key:${found.id}`;
      budget = { name: limit.name, perMinute: Math.max(budget.perMinute, found.perMinute ?? inForce(KEYED).perMinute) };
    }
  } else if (limit.keyOnly) {
    return { headers: {}, refusal: refuse(401, `This address needs an API key: ask inquiry@koigonapisa.bg, and say what it is for. Single checks and search need none: ${LIMITS_URL}`, { "WWW-Authenticate": "Bearer" }) };
  }
  const key = `${limit.name}:${who}`;
  const minute = by.minute.take(key, budget.perMinute);
  const headers = { "RateLimit-Limit": String(budget.perMinute), "RateLimit-Remaining": String(minute.remaining), "RateLimit-Reset": String(minute.reset) };
  const day = minute.ok && budget.perDay ? by.day.take(key, budget.perDay) : undefined;
  if (minute.ok && day?.ok !== false) return { headers };
  const wait = day ? day.reset : minute.reset;
  return {
    headers,
    refusal: refuse(
      429,
      `Rate limit: at most ${day ? `${budget.perDay} requests a day` : `${budget.perMinute} requests a minute`} to ${limit.name}. Try again in ${wait} s. For more, ask for a key: inquiry@koigonapisa.bg. Limits: ${LIMITS_URL}`,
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
