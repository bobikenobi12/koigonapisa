// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useId, type ReactNode } from "react";
import { cx } from "./cx";

/**
 * A small card opened by a button, in the browser's own popover: closes on Esc and on a click
 * outside, works without our JavaScript. The parts are <span>s, so it may stand inside a sentence.
 */
export function Popover({ trigger, triggerClass, label, title, children }: { trigger: ReactNode; triggerClass?: string; /** The name of an icon-only trigger. */ label?: string; title?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <button type="button" popoverTarget={id} aria-label={label} className={cx(triggerClass ?? "k-term")}>
        {trigger}
      </button>
      <span id={id} popover="auto" className="k-pop">
        {title ? <span className="k-pop__title">{title}</span> : null}
        {children}
      </span>
    </>
  );
}
