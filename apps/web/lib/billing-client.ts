// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { call } from "./api-client";

/** What GET /api/billing answers: one button, in the server's words, and the last day when the subscription was stopped. */
export interface BillingWords {
  op: "subscribe" | "manage";
  label: string;
  ends?: string;
}

/** Undefined: it could not be read. */
export async function billingWords(): Promise<BillingWords | undefined> {
  const r = await call<BillingWords>("/api/billing", { cache: "no-store" });
  return r.ok && r.status === 200 ? r.data : undefined;
}

/** `url`: where Stripe's page is. Long: the server asks Stripe several things. */
export async function billingOp(op: BillingWords["op"] | "check"): Promise<{ ok: boolean; url?: string }> {
  const r = await call<{ ok: boolean; url?: string }>("/api/billing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ op }) }, { timeoutMs: 45_000 });
  return r.ok && r.data.ok ? r.data : { ok: false };
}
