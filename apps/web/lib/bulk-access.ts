// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Refused } from "./credential";
import { keyToken } from "./rate-limit";

/**
 * The one place that says who may read the data in bulk (lib/file-budget.ts `bulk`): the whole files of
 * the API and the acts' Markdown. For everyone else those addresses do not exist. Today: a key given by
 * hand (lib/api-keys.ts) reads all of it; an application linked to an account with access reads only the
 * index of the acts. Whoever opens them to more people changes only this function.
 * A credential that is not good is said to be so, as everywhere (docs/ACCESS.md „Answers“).
 */
export async function readsBulk(req: Request): Promise<boolean | Refused> {
  const token = keyToken(req.headers);
  if (!token) return false;
  const { checkCredential } = await import("./credential");
  const caller = await checkCredential(token);
  if ("error" in caller) return caller;
  return Boolean(caller.key) || new URL(req.url).pathname === "/api/v1/index.json";
}
export const mayReadBulk = async (req: Request): Promise<boolean> => (await readsBulk(req)) === true;
