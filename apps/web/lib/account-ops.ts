// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";

/** What the profile dialog may ask the server to do (POST /api/account). Kept out of lib/account-view.ts so zod stays off every page. */
export const AccountOp = z.discriminatedUnion("op", [
  z.object({ op: z.literal("sign-out") }),
  z.object({ op: z.literal("delete"), confirm: z.literal(true) }),
  z.object({ op: z.literal("name"), name: z.string().max(200) }),
  z.object({
    op: z.literal("drop-passkey"),
    id: z.string().max(1400),
    /** The lawyer was told that only the КЕП is left. */
    confirm: z.literal(true).optional(),
  }),
  /** An invite code (lib/invites.ts), the code an application shows (lib/devices.ts), and the end of its link. */
  z.object({ op: z.literal("redeem"), code: z.string().max(60) }),
  z.object({ op: z.literal("connect"), code: z.string().max(60) }),
  z.object({ op: z.literal("drop-device"), id: z.string().regex(/^[0-9a-f]{8}$/) }),
]);
export type AccountOp = z.infer<typeof AccountOp>;
