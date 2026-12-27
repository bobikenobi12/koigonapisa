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

/** `#1b4cae` at 45% as rgba(): Stripe's frame takes no color-mix(). */
export function alpha(hex: string, a: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  return m ? `rgba(${m.slice(1).map((x) => parseInt(x, 16)).join(", ")}, ${a})` : hex;
}

/**
 * The site's field (components/ui/ui.css .k-input, .k-label, .k-err) in Stripe's terms: its frame
 * does not see our CSS. `v` reads a colour token. stripe-live-sandbox.spec.ts compares the two.
 */
export function cardAppearance(v: (token: string) => string): Appearance {
  const focus = v("--focus") || v("--blue");
  const ring = `0 0 0 3px ${alpha(focus, 0.45)}`;
  const focused = { border: `1px solid ${focus}`, boxShadow: ring };
  const wrong = { color: v("--ink"), border: `1px solid ${v("--red")}`, boxShadow: `inset 0 0 0 1px ${v("--red")}` };
  const wrongFocused = { ...wrong, boxShadow: `${wrong.boxShadow}, ${ring}` };
  return {
    theme: "flat",
    disableAnimations: true,
    variables: {
      fontFamily: '"Sofia Sans", system-ui, sans-serif',
      fontSizeBase: "17px",
      fontSizeSm: "15px",
      colorPrimary: v("--ink"),
      colorBackground: v("--sheet"),
      colorText: v("--ink"),
      colorTextSecondary: v("--ink-2"),
      colorTextPlaceholder: v("--ink-3"),
      colorDanger: v("--red"),
      borderRadius: "3px",
      spacingUnit: "4px",
      gridRowSpacing: "16px",
      gridColumnSpacing: "16px",
    },
    rules: {
      ".Input": { border: `1px solid ${v("--line")}`, boxShadow: "none", padding: "11px 12px" },
      ".Input:hover": { border: `1px solid ${v("--ink")}` },
      ".Input:focus": focused,
      // Stripe puts :hover after :focus: without these the pointer over a field takes its focus away
      ".Input:hover:focus": focused,
      ".Input--invalid": wrong,
      // a tap leaves the pointer over the field: red stays red
      ".Input--invalid:hover": wrong,
      ".Input--invalid:focus": wrongFocused,
      ".Input--invalid:hover:focus": wrongFocused,
      ".Tab": { border: `1px solid ${v("--line")}`, boxShadow: "none" },
      ".Tab:hover": { border: `1px solid ${v("--ink")}`, color: v("--ink") },
      ".TabIcon--selected": { fill: v("--ink") },
      ".TabLabel--selected": { color: v("--ink") },
      ".Tab--selected": { backgroundColor: v("--sheet"), color: v("--ink"), border: `1px solid ${v("--ink")}`, boxShadow: `inset 0 0 0 1px ${v("--ink")}` },
      ".Label": { fontSize: "15px", lineHeight: "1.42", marginBottom: "6px", fontWeight: "600", color: v("--ink") },
      ".Error": { fontSize: "15px", lineHeight: "1.35", marginTop: "6px", fontWeight: "550", color: v("--red") },
    },
  };
}

export function elementsOptions(origin: string, appearance: Appearance): StripeElementsOptionsMode {
  return {
    mode: "payment",
    amount: 1000,
    currency: "eur",
    locale: "bg",
    allowedPaymentMethodTypes: [...PAYMENT_METHOD_TYPES],
    appearance,
    // one variable file, named once for each weight the frame uses
    fonts: ["400", "550", "600"].map((weight) => ({ family: "Sofia Sans", src: `url(${origin}/api/donate/font/sofia-sans.woff2)`, weight })),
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
