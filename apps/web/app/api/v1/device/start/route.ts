// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";
import { CLIENTS, startDevice } from "@/lib/devices";
import { deny, LIMITS, limited } from "@/lib/rate-limit";
import { readCapped } from "@/lib/safe-fetch";
import { lawyerSecret } from "@/lib/seal";
import { store } from "@/lib/store";

export const dynamic = "force-dynamic";

const Body = z.object({ client: z.enum(CLIENTS), label: z.string().max(200).optional() });
const NO_STORE = { "Cache-Control": "no-store" };

/** POST /api/v1/device/start: an application asks for a code to show (lib/devices.ts). Nothing is stored. */
export const POST = limited(LIMITS.deviceStart, async (req: Request) => {
  const secret = lawyerSecret();
  if (!secret || !store()) return deny("unavailable");
  try {
    const raw = req.body ? await readCapped(new Response(req.body), 4096) : undefined;
    const { client, label } = Body.parse(JSON.parse(Buffer.from(raw ?? []).toString("utf8")));
    return Response.json(startDevice(client, label, secret), { headers: NO_STORE });
  } catch {
    return Response.json({ error: "invalid_request", message: `Send {"client": "${CLIENTS.join('" | "')}", "label"?: "…"}.` }, { status: 400, headers: NO_STORE });
  }
});
