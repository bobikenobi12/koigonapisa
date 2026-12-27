// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./icon";

/** One grey line in place of a text on its way. Give it the width the text will have. */
export function Skeleton({ width = "100%", height, className }: { width?: string; height?: string; className?: string }) {
  return <span className={cx("k-skel", className)} style={{ width, height }} />;
}

const WIDTHS = ["96%", "88%", "93%", "61%", "90%", "84%", "72%"];

/**
 * What stands where the answer will be, in the answer's own shape, so nothing jumps: `text` a
 * provision, `rows` a list, `table` a table, `figures` a row of numbers. Read aloud once.
 */
export function SkeletonBlock({ shape = "text", count = 4, label }: { shape?: "text" | "rows" | "table" | "figures"; count?: number; label?: string }) {
  const t = useTranslations("ui.states");
  const list = Array.from({ length: count }, (_, i) => i);
  return (
    <div data-testid="pending" role="status" className="w-full">
      <span className="sr-only">{label ?? t("loading")}</span>
      <div aria-hidden="true">
        {shape === "text" ? <div className="grid max-w-[42em] gap-3 py-2">{list.map((i) => <Skeleton key={i} width={WIDTHS[i % WIDTHS.length]} height="1.05rem" />)}</div> : null}
        {shape === "rows" ? (
          <div className="k-rows">
            {list.map((i) => (
              <div key={i} className="grid gap-2.5">
                <Skeleton width={["62%", "48%", "71%", "55%"][i % 4]} height="1.3rem" />
                <Skeleton width={["34%", "41%", "29%"][i % 3]} />
              </div>
            ))}
          </div>
        ) : null}
        {shape === "table" ? (
          <div>
            {list.map((i) => (
              <div key={i} className="grid grid-cols-[2fr_1fr_1fr] gap-6 border-b border-rule py-4 sm:grid-cols-[3fr_1fr_1fr_1fr]">
                <Skeleton width={WIDTHS[i % WIDTHS.length]} />
                <Skeleton width="60%" />
                <Skeleton width="45%" />
                <Skeleton width="50%" className="hidden sm:block" />
              </div>
            ))}
          </div>
        ) : null}
        {shape === "figures" ? <div className="k-figs">{list.map((i) => <Skeleton key={i} width="8rem" height="2rem" />)}</div> : null}
      </div>
    </div>
  );
}

/** Nothing here: said in a sentence, with a way on. `good` when nothing is the good news („Няма открити проблеми“). */
export function EmptyState({ title, icon, good, children, actions }: { title: ReactNode; icon?: IconName; good?: boolean; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div data-testid="empty-state" className="k-blank">
      <Icon name={icon ?? (good ? "s-live" : "search")} className={good ? "!text-blue" : undefined} />
      <p className="font-serif text-item">{title}</p>
      {children ? <div className="mt-1 max-w-[42em] text-ink-2">{children}</div> : null}
      {actions ? <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5">{actions}</div> : null}
    </div>
  );
}

/** What is being replaced stays, dimmed, under a moving line: a list while its new filter loads. */
export function Busy({ on, children, className }: { on: boolean; children: ReactNode; className?: string }) {
  return <div className={cx("k-busy", className)} aria-busy={on || undefined}>{children}</div>;
}
