// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { z } from "zod";

/** What „Следете“ and „Спрете“ ask of POST /api/sledeni. `slug: ""` is the whole act. */
export const WatchOp = z.object({
  op: z.enum(["follow", "unfollow"]),
  act: z.string().regex(/^[a-z0-9-]{1,80}$/),
  slug: z.string().regex(/^[a-z0-9_/-]{0,160}$/),
});
export type WatchOp = z.infer<typeof WatchOp>;
