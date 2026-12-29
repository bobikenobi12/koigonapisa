// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useLayoutEffect } from "react";
import { restorePrefs } from "@/lib/ui/prefs";

/**
 * The reader's choices on a page that broke or is missing: React may draw the whole document anew
 * there, <html> loses what PREFS_SCRIPT put on it and the script does not run again.
 */
export function KeepPrefs() {
  useLayoutEffect(restorePrefs, []);
  return null;
}
