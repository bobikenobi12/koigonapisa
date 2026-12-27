// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import bg from "@/messages/bg.json";

const h = vi.hoisted(() => ({ status: "succeeded", fail: 0, asked: [] as string[] }));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("next-intl/server", () => ({
  setRequestLocale: () => {},
  getTranslations: async () => {
    const t = (key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], bg.pages.support) as string;
    return Object.assign(t, { raw: t });
  },
}));
vi.mock("@/i18n/navigation", () => ({ Link: (p: { href: string; children: ReactNode }) => createElement("a", { href: p.href }, p.children) }));
vi.mock("stripe", () => {
  class StripeError extends Error {
    type = "StripeError";
    constructor(public statusCode: number) {
      super("stripe error");
    }
  }
  class Stripe {
    static errors = { StripeError };
    paymentIntents = {
      retrieve: async (id: string) => {
        h.asked.push(id);
        if (h.fail) throw new StripeError(h.fail);
        return { id, status: h.status, client_secret: `${id}_secret_a` };
      },
    };
  }
  return { default: Stripe };
});

type Query = Record<string, string | string[] | undefined>;
const back: Query = { payment_intent: "pi_1", payment_intent_client_secret: "pi_1_secret_a", redirect_status: "succeeded" };

async function open(query: Query): Promise<string> {
  const { default: Thanks } = await import("@/app/[locale]/podkrepa/blagodarim/page");
  const page = (await Thanks({ params: Promise.resolve({ locale: "bg" }), searchParams: Promise.resolve(query) })) as ReactElement;
  return renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "bg", messages: { ui: bg.ui } } as unknown as Parameters<typeof NextIntlClientProvider>[0], page));
}

const s = bg.pages.support;

beforeEach(() => {
  h.status = "succeeded";
  h.fail = 0;
  h.asked.length = 0;
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder");
  vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_test_placeholder");
  vi.stubEnv("SUPPORT_STRIPE_FROM", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("/podkrepa/blagodarim", () => {
  it("thanks nobody without a payment, and does not ask Stripe about a malformed address", async () => {
    for (const q of [{}, { redirect_status: "succeeded" }, { ...back, payment_intent: "../x" }, { ...back, payment_intent: ["pi_1", "pi_2"] }, { ...back, payment_intent_client_secret: undefined }, { ...back, payment_intent_client_secret: "pi_2_secret_a" }]) {
      await expect(open(q)).rejects.toThrow("redirect /podkrepa");
    }
    expect(h.asked).toEqual([]);
  });

  it("goes back to /podkrepa when the secret is wrong or there is no such payment", async () => {
    await expect(open({ ...back, payment_intent_client_secret: "pi_1_secret_b" })).rejects.toThrow("redirect /podkrepa");
    h.fail = 404;
    await expect(open(back)).rejects.toThrow("redirect /podkrepa");
  });

  it("thanks for a payment Stripe says succeeded, also after the card form is taken down", async () => {
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "");
    const html = await open(back);
    expect(html).toContain(s.doneTitle);
    expect(html).toContain(s.doneText);
  });

  it("says a payment is being processed", async () => {
    h.status = "processing";
    expect(await open(back)).toContain(s.processing);
  });

  it("believes Stripe, not redirect_status", async () => {
    for (const status of ["requires_payment_method", "canceled"]) {
      h.status = status;
      const html = await open(back);
      expect(html).toContain(s.failedTitle);
      expect(html).not.toContain(s.doneTitle);
    }
  });

  it("neither thanks nor invites another payment when the outcome is unknown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.status = "requires_action";
    const pages = [await open(back)];
    h.fail = 500;
    pages.push(await open(back));
    for (const html of pages) {
      expect(html).toContain(s.unknownTitle);
      expect(html).toContain(s.unknownText);
      expect(html).toContain(s.check);
      expect(html).not.toContain(s.doneTitle);
      expect(html).not.toContain(s.failedRetry);
    }
    // the card form is off: the check asks the server about the same payment
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "");
    expect(await open(back)).toContain("payment_intent=pi_1");
  });
});
