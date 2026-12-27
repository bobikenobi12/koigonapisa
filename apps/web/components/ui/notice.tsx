// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";

/**
 * One or two sentences the reader must not miss. `plain`: the page shows something other than the
 * address asked for (give `testId="notice"`). `info`: good to know. `warning`: may cost them
 * something. A failure is ErrorState, not a Notice.
 */
export function Notice({ tone = "plain", title, testId, className, children }: { tone?: "plain" | "info" | "warning"; title?: ReactNode; testId?: string; className?: string; children: ReactNode }) {
  return (
    <div role="note" data-tone={tone} data-testid={testId} className={cx("k-note", className)}>
      <Icon name={tone === "warning" ? "warn" : "info"} />
      <div className="min-w-0">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

/** What was proved and what was not: framed in ink, always in full, beside every problem and every check. */
export function TrustBoundary({ title, children, className }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section data-testid="trust-boundary" className={cx("k-trust", className)}>
      <h2 className="mb-1.5 text-item">{title}</h2>
      {children}
    </section>
  );
}

/** Shown only without JavaScript, where a part cannot work without it. */
export function NoJs({ children }: { children: ReactNode }) {
  return (
    <noscript>
      <div className="k-note" data-testid="nojs-note" role="note">
        <div>{children}</div>
      </div>
    </noscript>
  );
}
