// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { cookies } from "next/headers";

/** The cookie that asks for a failure. */
export const FAULT_COOKIE = "e2e-fault";

/**
 * Lets a browser test see a page's error.tsx: throws when the request has the cookie, and only where the
 * server was started with E2E_FAULTS=on. That is e2e/scripts/serve.sh; no real site sets it, and
 * without it the cookie is not even read.
 */
export async function failOnRequest(): Promise<void> {
  if (process.env.E2E_FAULTS !== "on") return;
  if ((await cookies()).has(FAULT_COOKIE)) throw new Error("e2e: asked to fail");
}
