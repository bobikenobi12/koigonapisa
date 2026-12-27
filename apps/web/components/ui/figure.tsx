// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { num } from "@/lib/ui/num";
import { cx } from "./cx";

/** Two to four numbers in a row that are the answer of the page. */
export function Figures({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("k-figs", className)}>{children}</div>;
}

/** One number and what it counts; a link to the things counted. `dead` only for problems. */
export function Figure({ value, children, href, tone, testId }: { value: number | string; children: ReactNode; href?: string; tone?: "dead"; testId?: string }) {
  const body = (
    <>
      <b>{typeof value === "number" ? num(value) : value}</b>
      <span>{children}</span>
    </>
  );
  return href ? (
    <Link href={href} className="k-fig" data-tone={tone} data-testid={testId}>{body}</Link>
  ) : (
    <div className="k-fig" data-tone={tone} data-testid={testId}>{body}</div>
  );
}

/** Counts compared by length, largest first: name, bar, number. Red bars only for problems. */
export function BarList({ items, tone = "dead" }: { items: { key: string; label: ReactNode; value: number; href?: string }[]; tone?: "dead" | "ink" }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul>
      {items.map((i) => {
        const body = (
          <>
            <span>{i.label}</span>
            <span aria-hidden="true"><i style={{ width: `${(i.value / max) * 100}%` }} /></span>
            <b>{num(i.value)}</b>
          </>
        );
        return (
          <li key={i.key} className="border-b border-rule">
            {i.href ? <Link href={i.href} className="k-bar" data-tone={tone}>{body}</Link> : <div className="k-bar" data-tone={tone}>{body}</div>}
          </li>
        );
      })}
    </ul>
  );
}

/** Name and value in two columns. */
export function Facts({ items, className }: { items: { key: string; label: ReactNode; value: ReactNode }[]; className?: string }) {
  return (
    <dl className={cx("k-facts", className)}>
      {items.map((i) => (
        <div key={i.key} className="contents">
          <dt>{i.label}</dt>
          <dd>{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
