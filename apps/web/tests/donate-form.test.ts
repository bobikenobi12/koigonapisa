// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { DonateForm } from "@/components/support/donate-form";
import { DONATE_KEYS, STOP_KEYS, pick } from "@/components/support/labels";
import { parseDraft } from "@/lib/donate-draft";
import { PAYMENT_ELEMENT_OPTIONS, cardAppearance, elementsOptions, mountPaymentElement } from "@/lib/donate-elements";
import bg from "@/messages/bg.json";

// next-intl's links need Next's router
vi.mock("@/i18n/navigation", () => ({ Link: "a" }));

/** A stand-in for Stripe.js: each elements() call is a new group, each element records its life. */
function fakeStripe() {
  const groups: { options: unknown; elements: { type: string; options: unknown; mountedOn: unknown[]; destroyed: number; unmounted: number; handlers: Record<string, () => void> }[] }[] = [];
  const stripe = {
    elements(options: unknown) {
      const group = { options, elements: [] as (typeof groups)[number]["elements"] };
      groups.push(group);
      return {
        create(type: string, opts: unknown) {
          const rec = { type, options: opts, mountedOn: [] as unknown[], destroyed: 0, unmounted: 0, handlers: {} as Record<string, () => void> };
          group.elements.push(rec);
          return {
            on: (ev: string, fn: () => void) => void (rec.handlers[ev] = fn),
            mount: (node: unknown) => void rec.mountedOn.push(node),
            unmount: () => void rec.unmounted++,
            destroy: () => void rec.destroyed++,
          };
        },
      };
    },
  };
  return { stripe: stripe as never, groups };
}

const noop = { ready() {}, loaderror() {} };

describe("the Payment Element's set-up", () => {
  it("offers card (with Apple Pay and Google Pay) and never Link", () => {
    const o = elementsOptions("https://koigonapisa.bg", {});
    expect(o.allowedPaymentMethodTypes).toEqual(["card"]);
    expect(o).toMatchObject({ mode: "payment", currency: "eur", locale: "bg" });
    expect(PAYMENT_ELEMENT_OPTIONS.wallets).toEqual({ applePay: "auto", googlePay: "auto", link: "never" });
    expect(PAYMENT_ELEMENT_OPTIONS.fields).toEqual({ billingDetails: { email: "never" } });
  });

  it("draws the fields as the site does, in colours Stripe's frame can read", () => {
    const a = cardAppearance((t) => (t === "--focus" ? "#1b4cae" : t === "--red" ? "#c0141b" : "#14171c"));
    expect(a.rules![".Input:focus"]).toEqual({ border: "1px solid #1b4cae", boxShadow: "0 0 0 3px rgba(27, 76, 174, 0.45)" });
    expect(a.rules![".Input:hover:focus"]).toEqual(a.rules![".Input:focus"]);
    expect(a.rules![".Input--invalid:hover"]).toEqual(a.rules![".Input--invalid"]);
    expect(JSON.stringify(a)).not.toMatch(/var\(|color-mix/);
  });

  it("mounts a fresh element on every round, so „Дарете отново“ gets a working card field", () => {
    const { stripe, groups } = fakeStripe();
    const first = { id: "node-1" } as unknown as HTMLElement;
    const second = { id: "node-2" } as unknown as HTMLElement;
    let ready = 0;
    const a = mountPaymentElement(stripe, first, "https://koigonapisa.bg", {}, { ...noop, ready: () => ready++ });
    groups[0]!.elements[0]!.handlers.ready!();
    expect(ready).toBe(1);
    // the paid round ends: its element goes, once
    a.destroy();
    a.destroy();
    expect(groups[0]!.elements[0]).toMatchObject({ destroyed: 1, unmounted: 1, mountedOn: [first] });
    // the next round: a new Elements group and a new element, mounted on the new node
    const b = mountPaymentElement(stripe, second, "https://koigonapisa.bg", {}, noop);
    expect(groups).toHaveLength(2);
    expect(groups[1]!.elements[0]).toMatchObject({ type: "payment", destroyed: 0, mountedOn: [second] });
    expect(b.elements).not.toBe(a.elements);
  });
});

describe("the card form's markup", () => {
  const s = bg.pages.support;
  const labels = { ...pick(DONATE_KEYS, (k) => s[k]), stopLink: s.stop.link };
  const form = createElement(DonateForm, { publishableKey: "pk_test_placeholder", labels, stop: "/podkrepa/sprete" });
  const html = renderToStaticMarkup(createElement(NextIntlClientProvider, { locale: "bg", messages: { ui: bg.ui } } as unknown as Parameters<typeof NextIntlClientProvider>[0], form));

  it("has every word: no label is missing", () => {
    for (const k of DONATE_KEYS) expect(typeof s[k], k).toBe("string");
    for (const k of STOP_KEYS) expect(typeof s.stop[k], k).toBe("string");
    expect(html).not.toContain("undefined");
  });

  it("asks two questions with radios and names every field", () => {
    expect([...html.matchAll(/<legend[^>]*>([^<]*)<\/legend>/g)].map((m) => m[1])).toEqual([s.plan, s.amount]);
    expect(html.match(/name="plan"/g)).toHaveLength(2);
    expect(html.match(/name="picked"/g)).toHaveLength(4);
    for (const id of [...html.matchAll(/<input(?=[^>]*name="(?:amount|email)")[^>]*id="([^"]+)"/g)].map((m) => m[1])) expect(html).toContain(`for="${id}"`);
  });

  it("cannot be sent before the card fields are there, and says who gets the money", () => {
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
    expect(html).toContain("Дарете 10 €");
    expect(html).toContain(s.cardNote);
  });
});

describe("what the tab remembers", () => {
  const draft = { plan: "monthly", picked: 25, other: "", email: "ivan@example.bg", attempt: "a".repeat(20), secret: "pi_1_secret_2" };

  it("comes back as it was", () => {
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
  });

  it("is refused when it is not ours", () => {
    for (const raw of [null, "", "{", "[]", "null", JSON.stringify({ ...draft, attempt: "x" }), JSON.stringify({ ...draft, attempt: 5 })]) expect(parseDraft(raw)).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, secret: "https://evil.example" }))).not.toHaveProperty("secret");
  });
});
