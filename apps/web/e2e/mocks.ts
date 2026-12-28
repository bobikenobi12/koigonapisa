// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createCipheriv, createHash, randomBytes } from "node:crypto";
import type { Page, Request, Route } from "@playwright/test";

/** How the network misbehaves. */
export type Mode = "500" | "429" | "offline" | "slow";

/** The `Retry-After` of a mocked 429, in seconds. The message must say it. */
export const RETRY_AFTER = 30;
/** How long a slow answer takes. The pictures ask for longer: a page that waits must still wait when it is drawn. */
export const SLOW_MS = Number(process.env.E2E_SLOW_MS) || 3000;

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

/** What the stand-in for Stripe answers. A status is a PaymentIntent's; "lost" is no answer at all. */
export interface StripeAnswers {
  /** To confirming the payment. */
  confirm?: string;
  /** To asking how that payment stands. */
  retrieve?: string;
  /** The card fields: there at once, or never. */
  fields?: "ready" | "never";
}

/** The bank's words for a declined card, as Stripe gives them in Bulgarian. */
export const DECLINED = "Картата ви беше отхвърлена.";

/**
 * Stripe.js, as far as the form on /podkrepa uses it: a payment element that is ready at once, a
 * valid card and a payment that succeeds, unless told otherwise. No card data, no frame, no request
 * to Stripe. `window.e2eConfirmed` counts the payments sent.
 */
const stripeJs = (a: StripeAnswers) => `
(() => {
  const A = ${JSON.stringify({ confirm: "succeeded", retrieve: "succeeded", fields: "ready", ...a })};
  const answer = (status) => status === "lost" ? { error: { type: "api_connection_error" } }
    : status === "declined" ? { error: { type: "card_error", message: ${JSON.stringify(DECLINED)}, payment_intent: { status: "requires_payment_method" } } }
    : { paymentIntent: { status } };
  window.e2eConfirmed = 0;
  const Stripe = () => ({
    elements: () => ({
      create: () => {
        const on = {};
        return {
          on: (name, fn) => { on[name] = fn; },
          mount: (node) => { if (A.fields === "never") return; node.textContent = "e2e: card"; setTimeout(() => on.ready && on.ready(), 0); },
          unmount: () => {},
          destroy: () => {},
          update: () => {},
        };
      },
      update: () => {},
      submit: async () => ({}),
      getElement: () => null,
    }),
    confirmPayment: async () => { window.e2eConfirmed++; return answer(A.confirm); },
    retrievePaymentIntent: async () => answer(A.retrieve),
  });
  Stripe.version = "endive";
  window.Stripe = Stripe;
})();`;

export async function stubStripe(page: Page, answers: StripeAnswers = {}): Promise<void> {
  await page.route(/^https:\/\/([a-z]+\.)*(stripe\.com|stripe\.network)\//, (route) =>
    route.request().resourceType() === "script" ? route.fulfill({ contentType: "text/javascript", body: stripeJs(answers) }) : route.abort("blockedbyclient"),
  );
}

/** The token of a link that stops a monthly donation, sealed as lib/seal.ts does it with the runner's own secret (e2e/scripts/serve.sh). */
export function stopToken(): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", createHash("sha256").update("seal\u0000e2e-only-not-a-secret-0000000000000000").digest(), iv);
  c.setAAD(Buffer.from("donate-cancel"));
  const ct = Buffer.concat([c.update(JSON.stringify({ p: { s: ["sub_e2e"] }, x: Date.now() + 600_000 }), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
}
