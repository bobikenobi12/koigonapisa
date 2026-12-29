// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { keyToken } from "./rate-limit";

/**
 * The one place that says who may read the data in bulk (lib/file-budget.ts `bulk`): the whole files of
 * the API and the acts' Markdown. For everyone else those addresses do not exist. Today: a key given by
 * hand (lib/api-keys.ts). Whoever opens them to more people changes only this function.
 */
export async function mayReadBulk(req: Request): Promise<boolean> {
  const token = keyToken(req.headers);
  if (!token) return false;
  const { findKey } = await import("./api-keys");
  return typeof (await findKey(token)) === "object";
}
