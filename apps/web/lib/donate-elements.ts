// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type {
  Appearance,
  Stripe,
  StripeElements,
  StripeElementsOptionsMode,
  StripePaymentElement,
  StripePaymentElementOptions,
} from "@stripe/stripe-js";

/**
 * The Payment Element's set-up, apart from React so it can be tested without a browser
 * (tests/donate-form.test.ts). Shared with the server: the payment method types here must be the
 * ones app/api/donate/intent puts on the PaymentIntent or Subscription (Stripe refuses a mismatch).
 */

/**
 * Card only, which still brings Apple Pay and Google Pay (both are card wallets). No Link: its
 * „save my information“ block and the Link row are clutter here (owner's decision, 26.12.2026).
 */
export const PAYMENT_METHOD_TYPES = ["card"] as const;

export function elementsOptions(origin: string, appearance: Appearance): StripeElementsOptionsMode {
  return {
    mode: "payment",
    amount: 1000,
    currency: "eur",
    locale: "bg",
    allowedPaymentMethodTypes: [...PAYMENT_METHOD_TYPES],
    appearance,
    fonts: [
      { family: "Geist", src: `url(${origin}/api/donate/font/geist-400.ttf)`, weight: "400" },
      { family: "Geist", src: `url(${origin}/api/donate/font/geist-600.ttf)`, weight: "600" },
    ],
  };
}

export const PAYMENT_ELEMENT_OPTIONS: StripePaymentElementOptions = {
  layout: { type: "tabs" },
  // The e-mail comes from our own field (it is the receipt's address too).
  fields: { billingDetails: { email: "never" } },
  wallets: { applePay: "auto", googlePay: "auto", link: "never" },
};

export interface Mounted {
  elements: StripeElements;
  element: StripePaymentElement;
  /** Unmounts and destroys the element; a later mount starts from scratch. */
  destroy(): void;
}

/**
 * Creates a fresh Elements group and Payment Element on `node`. Called once per form round: after
 * a payment, „Дарете отново“ starts a new round with a new node, so nothing of the paid round
 * (its element, its frames, its intent) is reused.
 */
export function mountPaymentElement(
  stripe: Pick<Stripe, "elements">,
  node: HTMLElement,
  origin: string,
  appearance: Appearance,
  on: { ready(): void; loaderror(): void },
): Mounted {
  const elements = stripe.elements(elementsOptions(origin, appearance));
  const element = elements.create("payment", PAYMENT_ELEMENT_OPTIONS);
  element.on("ready", () => on.ready());
  element.on("loaderror", () => on.loaderror());
  element.mount(node);
  let gone = false;
  return {
    elements,
    element,
    destroy() {
      if (gone) return;
      gone = true;
      try {
        element.unmount();
      } catch {
        // already detached
      }
      element.destroy();
    },
  };
}
