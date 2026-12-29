// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { call, type CallOptions } from "./api-client";
import type { WatchOp } from "./watch-ops";

/** The follow buttons' logic, without their looks (components/watch/follow-button.tsx). */
export type FollowProblem = { reason: "limit" | "signed-out" | "offline" | "rate" | "failed"; /** Too many requests: the seconds to wait. */ retryAfter?: number };

/** The server's own window (app/api/sledeni/route.ts), when a 429 does not say how long. */
const RATE_WINDOW = 10 * 60;

/** Whether the account follows this place; undefined when that could not be asked. */
export async function follows(act: string, slug: string, opts?: CallOptions): Promise<boolean | undefined> {
  const r = await call<{ ok: boolean; items?: { act: string; slug: string }[] }>("/api/sledeni", { cache: "no-store" }, opts);
  return r.ok && r.data.ok && r.data.items ? r.data.items.some((i) => i.act === act && i.slug === slug) : undefined;
}

/** Follows or stops following; undefined when it is done. */
export async function sendFollow(op: WatchOp, opts?: CallOptions): Promise<FollowProblem | undefined> {
  const r = await call<{ ok: boolean; reason?: string }>("/api/sledeni", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(op) }, opts);
  if (r.ok && r.data.ok) return undefined;
  const reason = r.ok ? r.data.reason : r.reason;
  if (reason === "limit" || reason === "offline") return { reason };
  if (reason === "signed-out" || reason === "no-access") return { reason: "signed-out" };
  if (reason === "rate-limited") return { reason: "rate", retryAfter: r.retryAfter ?? RATE_WINDOW };
  return { reason: "failed" };
}
