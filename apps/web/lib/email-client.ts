// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { RATE_WINDOW } from "./account-client";
import { call, type CallOptions } from "./api-client";

/** The steps of /vlizane (app/api/account/email), and what the page says when one did not work: `signin.errors.<key>`. */
export type EmailStep =
  | { step: "sign-in" | "sign-up"; email: string; password: string }
  | { step: "confirm"; code: string }
  | { step: "reset"; email: string }
  | { step: "new-password"; code: string; password: string };

const KNOWN = ["email", "short", "long", "simple", "bad-login", "bad-code", "expired", "closed", "not-configured", "offline"] as const;
export type EmailError = (typeof KNOWN)[number] | "failed";
export type EmailResult = { ok: true } | { ok: false; error: EmailError } | { ok: false; error: "rate"; retryAfter: number };

export async function emailStep(body: EmailStep, opts?: CallOptions): Promise<EmailResult> {
  const r = await call<{ ok: boolean; reason?: string }>("/api/account/email", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, opts);
  if (r.ok && r.data.ok) return { ok: true };
  const reason = r.ok ? r.data.reason : r.reason;
  if (reason === "rate-limited") return { ok: false, error: "rate", retryAfter: r.retryAfter ?? RATE_WINDOW };
  return { ok: false, error: KNOWN.find((k) => k === reason) ?? "failed" };
}

/** Under which field an error stands; the others stand over the button. */
export const fieldOf = (e: EmailError): "email" | "password" | "code" | undefined => (e === "email" ? "email" : e === "short" || e === "long" || e === "simple" ? "password" : e === "bad-code" ? "code" : undefined);
