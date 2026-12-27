// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { validEmail, type Plan } from "./donation";

/**
 * What the donor typed, kept in this tab (sessionStorage) so that it is still there after the bank's
 * page or a reload: never the card, which only Stripe sees. `attempt` comes back too: the server
 * then gives the same payment again instead of a second one (lib/stripe-donate.ts `idem`). `secret`
 * is set while nobody knows whether that payment went through.
 */
export interface Draft {
  plan: Plan;
  /** Euro, as picked (5) or typed ("12,50"). */
  picked: number | null;
  other: string;
  email: string;
  attempt: string;
  secret?: string;
}

const KEY = "koigonapisa-donation";

export function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Partial<Draft> | null;
    if (!d || typeof d !== "object" || typeof d.attempt !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(d.attempt)) return null;
    const email = typeof d.email === "string" ? d.email : "";
    return {
      plan: d.plan === "monthly" ? "monthly" : "once",
      picked: typeof d.picked === "number" ? d.picked : null,
      other: typeof d.other === "string" ? d.other.slice(0, 8) : "",
      email: validEmail(email) ? email : "",
      attempt: d.attempt,
      ...(typeof d.secret === "string" && /^pi_\w+_secret_\w+$/.test(d.secret) ? { secret: d.secret } : {}),
    };
  } catch {
    return null;
  }
}

export function readDraft(): Draft | null {
  try {
    return parseDraft(window.sessionStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function saveDraft(d: Draft | null): void {
  try {
    if (d) window.sessionStorage.setItem(KEY, JSON.stringify(d));
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // no storage (private mode, blocked): the form works, only a reload forgets it
  }
}

export const newAttempt = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
