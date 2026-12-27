// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

export interface CompareSide {
  /** The citation: a CiteText or a link. */
  title: ReactNode;
  /** Above it, small: „В сила“, „Към 12 май 2014 г.“. */
  label?: ReactNode;
  /** A LawQuote with RedRing or Strike. */
  children: ReactNode;
  /** At the foot: StateMark, Stamp, the link to the full text. */
  foot?: ReactNode;
}

function Side({ side }: { side: CompareSide }) {
  return (
    <section className="k-cmp__side">
      <h2>
        {side.label ? <small>{side.label}</small> : null}
        {side.title}
      </h2>
      {side.children}
      {side.foot ? <div className="k-cmp__end">{side.foot}</div> : null}
    </section>
  );
}

/**
 * The picture of a problem: what the law says, what it points to, and the link between them,
 * broken (red, crossed out by hand) or whole (blue). On a phone one under the other, the link
 * pointing down. `then` below: where the text went, or what was probably meant.
 */
export function Compare({ from, to, broken = true, then }: { from: CompareSide; to: CompareSide; broken?: boolean; then?: ReactNode }) {
  const t = useTranslations("ui.compare");
  return (
    <div>
      <div className="k-cmp">
        <Side side={from} />
        <div className="k-cmp__link" data-tone={broken ? "dead" : "live"}>
          <span className="sr-only">{broken ? t("broken") : t("whole")}</span>
          <svg viewBox="0 0 44 30" aria-hidden="true">
            {broken ? (
              <>
                <path d="M1 15.500C5 14.300 9 14.600 13.500 15M30.500 15c4-.300 7.500-.200 12 .200" />
                <path d="m37 9.500 6 5.700-6.300 5.300" />
                <path d="M15.500 7.500c4 4.300 8.500 9.500 13 15M28.800 7c-4.300 5-8.800 10-13.600 15.500" />
              </>
            ) : (
              <>
                <path d="M1 15.500c13-1.200 28-1 41-.300" />
                <path d="m37 9.500 6 5.700-6.300 5.300" />
              </>
            )}
          </svg>
        </div>
        <Side side={to} />
      </div>
      {then ? <div className="k-cmp__then">{then}</div> : null}
    </div>
  );
}
