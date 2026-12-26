// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DonateForm, type DonateLabels } from "@/components/donate-form";
import { PAYMENT_ELEMENT_OPTIONS, elementsOptions, mountPaymentElement } from "@/lib/donate-elements";
import bg from "@/messages/bg.json";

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
  const labels: DonateLabels = { ...(s as unknown as DonateLabels), errorAmount: "x" };
  const html = renderToStaticMarkup(createElement(DonateForm, { publishableKey: "pk_test_placeholder", labels }));

  it("lays the plan toggle out in two equal halves that never wrap or clip", () => {
    const toggle = /<div class="([^"]*grid-cols-2[^"]*)">/.exec(html);
    expect(toggle?.[1]).toContain("w-full");
    const plans = [...html.matchAll(/<label class="([^"]*)"><input type="radio"[^>]*>([^<]*)<\/label>/g)];
    expect(plans.map((m) => m[2])).toEqual([s.once, s.monthly]);
    for (const m of plans) {
      expect(m[1]).toContain("whitespace-nowrap");
      expect(m[1]).not.toMatch(/truncate|overflow-hidden|text-ellipsis/);
    }
  });
});
