// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { findDevice, INTERVAL, revokeDevice, takeToken, type Taken } from "@/lib/devices";
import { deny, keyToken, LIMITS, limited } from "@/lib/rate-limit";
import { readCapped } from "@/lib/safe-fetch";
import { lawyerSecret } from "@/lib/seal";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** POST /api/v1/device/token: was the code confirmed? 428 not yet, 410 too late, 403 no access, 200 the token (docs/ACCESS.md). */
export const POST = limited(LIMITS.deviceToken, async (req: Request) => {
  const secret = lawyerSecret();
  if (!secret || !store()) return deny("unavailable");
  let code: unknown;
  try {
    const raw = req.body ? await readCapped(new Response(req.body), 4096) : undefined;
    code = (JSON.parse(Buffer.from(raw ?? []).toString("utf8")) as { device_code?: unknown } | null)?.device_code;
  } catch {
    // said below
  }
  if (typeof code !== "string") return Response.json({ error: "invalid_request", message: 'Send {"device_code": "…"}.' }, { status: 400, headers: NO_STORE });
  let got: Taken;
  try {
    got = await takeToken(code, secret);
  } catch {
    return deny("unavailable");
  }
  if (got.status === "pending") return Response.json({ status: "pending" }, { status: 428, headers: { ...NO_STORE, "Retry-After": String(INTERVAL) } });
  if (got.status === "expired") return Response.json({ status: "expired", error: "expired" }, { status: 410, headers: NO_STORE });
  if (got.status === "no_access") return deny("no_access");
  return Response.json({ access_token: got.token, token_type: "Bearer", expires_in: got.expiresIn, plan: got.plan }, { headers: NO_STORE });
});

/** DELETE with the token as Bearer: the application signs itself out. Without access too: a link may always be ended. */
export const DELETE = limited(LIMITS.deviceEnd, async (req: Request) => {
  try {
    const found = await findDevice(keyToken(req.headers) ?? "");
    if (!found) return deny("invalid_token");
    await revokeDevice(found.account.id, found.device.id);
    return new Response(null, { status: 204, headers: NO_STORE });
  } catch {
    return deny("unavailable");
  }
});
