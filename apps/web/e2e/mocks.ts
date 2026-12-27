// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Page, Request, Route } from "@playwright/test";

/** How the network misbehaves. */
export type Mode = "500" | "429" | "offline" | "slow";

/** The `Retry-After` of a mocked 429, in seconds. The message must say it. */
export const RETRY_AFTER = 30;
/** How long a slow answer takes. */
export const SLOW_MS = 3000;

export type Match = (r: Request) => boolean;

export const api =
  (path: string, method?: string): Match =>
  (r) =>
    new URL(r.url()).pathname === path && (!method || r.method() === method);

/** A form handled by a server action: a POST to the page's own address. */
export const action: Match = (r) => r.method() === "POST" && Boolean(r.headers()["next-action"]);

/** A client-side navigation's request for a page's data (prefetches do not count). */
export const pageData =
  (path: string): Match =>
  (r) => {
    const h = r.headers();
    return new URL(r.url()).pathname === path && h.rsc === "1" && !h["next-router-prefetch"] && !h["next-router-segment-prefetch"];
  };

export interface Fault {
  /** Requests that matched, whatever became of them. */
  hits: () => number;
  /** The network works again. */
  heal: () => Promise<void>;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Makes matching requests fail or wait. `answer` is what a slow request gets in the end; without
 * it, the site answers.
 */
export async function fault(page: Page, match: Match, mode: Mode, answer?: unknown): Promise<Fault> {
  let hits = 0;
  const handler = async (route: Route, req: Request) => {
    if (!match(req)) return route.fallback();
    hits++;
    switch (mode) {
      case "500":
        return route.fulfill({ status: 500, json: { error: "e2e: internal error" } });
      case "429":
        return route.fulfill({ status: 429, headers: { "Retry-After": String(RETRY_AFTER) }, json: { ok: false, error: "e2e: too many requests" } });
      case "offline":
        return route.abort("internetdisconnected");
      case "slow":
        await wait(SLOW_MS);
        // the page may have moved on, or the test ended
        return (answer === undefined ? route.fallback() : route.fulfill({ json: answer })).catch(() => {});
    }
  };
  await page.route("**/*", handler);
  return { hits: () => hits, heal: () => page.unroute("**/*", handler) };
}

/** Counts matching requests and answers them after a moment, so that a second click has its chance. */
export async function count(page: Page, match: Match, answer?: unknown): Promise<() => number> {
  let hits = 0;
  await page.route("**/*", async (route, req) => {
    if (!match(req)) return route.fallback();
    hits++;
    await wait(800);
    return (answer === undefined ? route.fallback() : route.fulfill({ json: answer })).catch(() => {});
  });
  return () => hits;
}

/** A signed-in reader, for the dialog's other half. Nothing is written: only the answers are made up. */
export const READER = {
  signedIn: true,
  configured: true,
  id: "U-0123456789",
  name: "Проба",
  passkeys: [{ id: "abcdefghijklmnop", created: "2026-12-01" }],
  forum: true,
};
export const STRANGER = { signedIn: false, configured: true };

export async function account(page: Page, view: unknown): Promise<void> {
  await page.route("**/api/account", (route, req) => (req.method() === "GET" ? route.fulfill({ json: view }) : route.fallback()));
}

/**
 * Stripe.js, as far as the form on /podkrepa uses it: a payment element that is ready at once, a
 * valid card and a payment that succeeds. No card data, no frame, no request to Stripe.
 */
const STRIPE = `
(() => {
  const Stripe = () => ({
    elements: () => ({
      create: () => {
        const on = {};
        return {
          on: (name, fn) => { on[name] = fn; },
          mount: (node) => { node.textContent = "e2e: card"; setTimeout(() => on.ready && on.ready(), 0); },
          unmount: () => {},
          destroy: () => {},
          update: () => {},
        };
      },
      update: () => {},
      submit: async () => ({}),
      getElement: () => null,
    }),
    confirmPayment: async () => ({ paymentIntent: { status: "succeeded" } }),
    retrievePaymentIntent: async () => ({ paymentIntent: { status: "succeeded" } }),
  });
  Stripe.version = "endive";
  window.Stripe = Stripe;
})();`;

export async function stubStripe(page: Page): Promise<void> {
  await page.route(/^https:\/\/([a-z]+\.)*(stripe\.com|stripe\.network)\//, (route) =>
    route.request().resourceType() === "script" ? route.fulfill({ contentType: "text/javascript", body: STRIPE }) : route.abort("blockedbyclient"),
  );
}
