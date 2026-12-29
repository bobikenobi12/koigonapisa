// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The site under test, without a trailing slash. */
export const BASE_URL = (process.env.E2E_BASE_URL || "http://localhost:3020").replace(/\/+$/, "");

/** The site the runner built and started itself: every feature is on and writing is allowed. */
export const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(BASE_URL);

/**
 * The data in bulk (lib/bulk-access.ts) is read with one: made by scripts/serve.sh on the runner, or
 * E2E_API_KEY for a deployed site.
 */
const made = path.join(path.dirname(fileURLToPath(import.meta.url)), ".out/api-key");
export const withKey = (): Record<string, string> => ({ "X-Api-Key": process.env.E2E_API_KEY || (existsSync(made) ? readFileSync(made, "utf8").trim() : "") });

export const CI = Boolean(process.env.CI);

/** `run` runs only the known gaps (e2e/gaps.ts), to see which already pass. */
export const RUN_GAPS = process.env.E2E_GAPS === "run";
