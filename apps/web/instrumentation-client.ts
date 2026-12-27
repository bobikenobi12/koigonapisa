// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { GOING } from "./lib/ui/going";

/** Next calls this when the reader goes to another page by a link, a filter or Back; components/ui/going.tsx shows it. */
export function onRouterTransitionStart(url: string): void {
  window.dispatchEvent(new CustomEvent(GOING, { detail: url }));
}
