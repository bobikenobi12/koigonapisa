// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { randomBytes } from "node:crypto";
import { lawyerSecret, seal, unseal } from "./seal";

/**
 * The checks on /proveri are free and need no account; the same endpoints need a credential for
 * everyone else (docs/ACCESS.md). The page asks for a pass (GET /api/proveri) before its first check
 * and sends it along. It keeps other sites and applications from borrowing the free checks by accident or
 * with one line of code; a program that imitates a browser still gets one, and then the budget per
 * address (rate-limit.ts) is what holds.
 */
export const PASS_HEADER = "x-page";
const TTL = 2 * 60 * 60_000;

/** Without LAWYER_SECRET (a run with no accounts) a pass is good on the server that gave it. */
const shared = globalThis as unknown as { knPassSecret?: string };
const secret = () => lawyerSecret() ?? (shared.knPassSecret ??= randomBytes(32).toString("hex"));

/** The browser says that a page of this site asked. Safari before 16.4 does not say; there the page's address does. */
export function fromThisSite(headers: Headers): boolean {
  const site = headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  try {
    const from = new URL(headers.get("referer") ?? "").host;
    return [headers.get("x-forwarded-host"), headers.get("host")].includes(from);
  } catch {
    return false;
  }
}

export const givePass = (now = Date.now()) => seal({}, "page", secret(), TTL, now);
export const hasPass = (headers: Headers, now = Date.now()) => fromThisSite(headers) && unseal<object>(headers.get(PASS_HEADER) ?? "", "page", secret(), now) !== undefined;
