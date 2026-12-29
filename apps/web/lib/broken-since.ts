// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";

type Dated = Pick<Finding, "brokenSince" | "timing">;

/**
 * The reference already did not work on the first day of the text we hold: `brokenSince.date` is
 * that day, not the day it stopped working. No page may name it as such.
 */
export const beforeHistory = (f: Dated): boolean =>
  f.brokenSince !== undefined && (f.brokenSince.beforeHistory === true || f.timing?.case === "before-coverage");

/** The day the reference stopped working, when it is known. */
export const brokenOn = (f: Dated): string | undefined => (beforeHistory(f) ? undefined : f.brokenSince?.date);
