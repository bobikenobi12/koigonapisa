// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { cx } from "./cx";

/** Read by screen readers, not seen. */
export function VisuallyHidden({ children, as: As = "span" }: { children: ReactNode; as?: "span" | "h1" | "h2" | "p" | "div" }) {
  return <As className="sr-only">{children}</As>;
}

/** The first thing Tab reaches: jumps over the bar to #main. */
export function SkipLink({ children }: { children: ReactNode }) {
  return (
    <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[var(--z-skip)] focus:bg-ink focus:px-4 focus:py-2.5 focus:text-on-ink">
      {children}
    </a>
  );
}

/** A key of the keyboard. For the eye only: the shortcut is on the control as aria-keyshortcuts. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd aria-hidden="true" className={cx("k-kbd", className)}>{children}</kbd>;
}
