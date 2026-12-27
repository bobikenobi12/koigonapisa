// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { answerSignedIn } from "@/lib/lawyer-flow";
import type { LawyerState } from "@/lib/lawyer-outcome";
import { readCapped } from "@/lib/safe-fetch";
import { sameOrigin } from "@/lib/same-origin";

export const dynamic = "force-dynamic";

/** An answer and its note (LAWYER_LIMITS.note, two bytes a letter), with room for the field names. */
const MAX_BODY = 32 * 1024;
const FIELDS = ["finding", "verdict", "reason", "note", "conflict", "seen", "attempt", "by"] as const;

const answer = (state: LawyerState, status = 200) =>
  Response.json(state, {
    status,
    headers: { "Cache-Control": "no-store", ...(state.status === "rate-limited" && state.retryAfter ? { "Retry-After": String(state.retryAfter) } : {}) },
  });

/**
 * POST JSON: one answer of a signed-in lawyer, sent by the outbox while they are already on the next
 * problem (components/lawyer/outbox.tsx). A route and not a server action, because it must outlive
 * the page (`keepalive`) and must not draw the page again. Same origin only; it proves nobody: a
 * session made by a КЕП is needed. The body is always a LawyerState, whatever the status code.
 */
export async function POST(req: Request): Promise<Response> {
  if (!sameOrigin(req)) return answer({ status: "forbidden" }, 403);
  const invalid = (code: number) => answer({ status: "invalid", errors: { finding: "finding" } }, code);
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) return invalid(400);
  const raw = req.body ? await readCapped(new Response(req.body), MAX_BODY) : undefined;
  if (!raw) return invalid(413);
  const form = new FormData();
  try {
    const body = JSON.parse(Buffer.from(raw).toString("utf8")) as Record<string, unknown> | null;
    for (const k of FIELDS) if (typeof body?.[k] === "string") form.set(k, body[k]);
  } catch {
    return invalid(400);
  }
  try {
    const state = await answerSignedIn(form);
    return answer(state, state.status === "rate-limited" ? 429 : 200);
  } catch {
    // the store or GitHub did not answer: the outbox keeps the answer and tries again
    return answer({ status: "upstream-error" }, 502);
  }
}
