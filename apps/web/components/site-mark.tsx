// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { LOGO } from "@/lib/logo";

/** The mark (docs/DESIGN.md „The logo“): text colour and `--red`. Decoration: the name stands beside it, or the link says it. */
export function SiteMark({ className = "k-mark", mono = false }: { className?: string; mono?: boolean }) {
  return (
    <svg className={className} viewBox={LOGO.viewBox} width="16" height="32" fill="none" strokeWidth={LOGO.width} aria-hidden="true" focusable="false">
      <path stroke="currentColor" d={LOGO.body} />
      <path stroke={mono ? "currentColor" : "var(--red)"} d={LOGO.loop} />
    </svg>
  );
}
