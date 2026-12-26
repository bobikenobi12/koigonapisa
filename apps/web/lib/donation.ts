// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The card donation's input, shared by the form (components/donate-form.tsx) and the server
 * (app/api/donate/intent): the server re-checks everything the form already checked.
 */

export const MIN_EUR = 1;
export const MAX_EUR = 5000;
export const SUGGESTED_EUR = [5, 10, 25, 50] as const;

export type Plan = "once" | "monthly";

/** Euro cents from what the payer typed or picked ("25", "12,50", 7.5), or null when out of range. */
export function parseCents(input: unknown): number | null {
  let s: string;
  if (typeof input === "number") s = String(input);
  else if (typeof input === "string") s = input.trim().replace(/\s/g, "").replace(",", ".");
  else return null;
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return cents >= MIN_EUR * 100 && cents <= MAX_EUR * 100 ? cents : null;
}

/** "25 €", "12,50 €": the amount as the button and the receipt line show it. */
export function formatEur(cents: number): string {
  const whole = Math.floor(cents / 100);
  const rest = cents % 100;
  return `${whole}${rest ? `,${String(rest).padStart(2, "0")}` : ""} €`;
}

/** An address Stripe will take for the receipt; deliberately loose, Stripe has the last word. */
export function validEmail(input: unknown): input is string {
  return typeof input === "string" && input.length <= 254 && /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[^\s@<>()",;]{2,}$/.test(input);
}

export type DonationInput = { plan: Plan; cents: number; email: string; attempt: string | null };
export type DonationError = "body" | "plan" | "amount" | "email";

/** POST /api/donate/intent's body: {plan, amount (euro), email, attempt?}. */
export function parseDonation(body: unknown): { ok: true; value: DonationInput } | { ok: false; error: DonationError } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "body" };
  const b = body as Record<string, unknown>;
  if (b.plan !== "once" && b.plan !== "monthly") return { ok: false, error: "plan" };
  const cents = parseCents(b.amount);
  if (cents === null) return { ok: false, error: "amount" };
  const email = typeof b.email === "string" ? b.email.trim() : "";
  if (!validEmail(email)) return { ok: false, error: "email" };
  // A random id per try from the form, so a double click or a retry gets the same intent back.
  const attempt = typeof b.attempt === "string" && /^[A-Za-z0-9-]{8,64}$/.test(b.attempt) ? b.attempt : null;
  return { ok: true, value: { plan: b.plan, cents, email, attempt } };
}
