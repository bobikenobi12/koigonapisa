// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { lawyerSecret, seal } from "@/lib/lawyer-crypto";
import { cardFinding, submitCardKep } from "@/lib/lawyer-flow";
import type { LawyerOutcome, LawyerState } from "@/lib/lawyer-outcome";
import { gatewayOrigin } from "@/lib/kep-tls";
import { readCapped } from "@/lib/safe-fetch";

export const dynamic = "force-dynamic";

/** Two sealed tokens and nothing else. */
const MAX_BODY = 32 * 1024;
/** How long the outcome page can be reloaded. */
const RESULT_TTL = 10 * 60 * 1000;

/** The browser is showing this answer to a person: always the outcome page, never bare text. */
const to = (query: string) =>
  new Response(null, { status: 303, headers: { Location: `/za-yuristi/vhod?${query}`, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
const refuse = (e: "not-configured" | "forbidden" | "expired") => to(`e=${e}`);

/**
 * POST {s, a} from the КЕП gateway's page (lib/kep-tls.ts): the card route's step 3. Only from the
 * gateway's origin; only the two sealed tokens count (no header is read, X-Forwarded-Client-Cert
 * least of all). The browser then lands on /za-yuristi/vhod with the outcome, sealed. A request
 * refused here is not read and signs nobody in; it lands there too, with the reason.
 */
export async function POST(req: Request): Promise<Response> {
  const origin = gatewayOrigin();
  const secret = lawyerSecret();
  if (!origin || !secret) return refuse("not-configured");
  if (req.headers.get("origin") !== origin) return refuse("forbidden");
  if (!(req.headers.get("content-type") ?? "").startsWith("application/x-www-form-urlencoded")) return refuse("expired");
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY) return refuse("expired");
  const body = req.body ? await readCapped(new Response(req.body), MAX_BODY) : undefined;
  if (!body) return refuse("expired");
  const form = new FormData();
  for (const [k, v] of new URLSearchParams(Buffer.from(body).toString("utf8"))) if (k === "s" || k === "a") form.set(k, v);
  const state: LawyerState = await submitCardKep(form).catch(() => ({ status: "upstream-error" }) as const);
  const finding = cardFinding(form);
  const outcome: LawyerOutcome = { ...state, ...(finding ? { finding } : {}) };
  return to(`k=${seal(outcome, "kep-result", secret, RESULT_TTL)}`);
}
