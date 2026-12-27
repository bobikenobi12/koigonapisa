// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { LOGO } from "@/lib/logo";

/**
 * The mark (docs/DESIGN.md „The logo“): text colour and `--red`. Decoration: the name stands beside it,
 * or the link says it. `icon` is the cut of the tab's icon, for showing that icon.
 */
export function SiteMark({ className = "k-mark", mono = false, icon = false }: { className?: string; mono?: boolean; icon?: boolean }) {
  const cut = icon ? LOGO.icon : LOGO;
  return (
    <svg className={className} viewBox={icon ? "7 0 18 32" : LOGO.viewBox} width={icon ? 18 : 16} height="32" fill="none" strokeWidth={cut.width} aria-hidden="true" focusable="false">
      <path stroke="currentColor" d={cut.body} />
      <path stroke={mono ? "currentColor" : "var(--red)"} d={cut.loop} />
    </svg>
  );
}
