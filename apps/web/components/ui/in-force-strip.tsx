// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { CSSProperties, ReactNode } from "react";
import { formatDate } from "@/lib/format";
import { axisYears, place } from "@/lib/ui/strip";
import { useTranslations } from "next-intl";

/** `live` in force; `cites` in force and holding the reference in question; `other` another wording; `dead` repealed or voided; `soon` not yet. */
export type SpanState = "live" | "cites" | "other" | "dead" | "soon";

export interface StripRow {
  key: string;
  label: ReactNode;
  small?: ReactNode;
  spans: { from: string; to?: string; state: SpanState }[];
}

/**
 * When each text was in force, on one line of time: the citing text above, the cited one below, and
 * the day they stopped agreeing. Read aloud as sentences.
 */
export function InForceStrip({ rows, from, to, mark }: { rows: StripRow[]; from: string; to: string; mark?: { day: string; label: string } }) {
  const t = useTranslations("ui.strip");
  const at = mark ? place(mark.day, from, to) : 0;
  const years = axisYears(from, to);
  return (
    <div className="k-strip">
      {rows.map((r) => (
        <div key={r.key} className="k-strip__row">
          <div>
            <b>{r.label}</b>
            {r.small ? <small>{r.small}</small> : null}
          </div>
          <div>
            <div className="k-strip__track" aria-hidden="true">
              {r.spans.map((s) => {
                const a = place(s.from, from, to);
                const b = s.to ? place(s.to, from, to) : 100;
                return <i key={s.from} data-state={s.state} style={{ left: `${a}%`, width: `${Math.max(0, b - a)}%` }} title={t(`${s.state}Until`, { from: formatDate(s.from, "bg"), to: s.to ? formatDate(s.to, "bg") : t("today") })} />;
              })}
              {mark ? <em style={{ left: `${at}%` }} /> : null}
            </div>
            <ul className="sr-only">
              {r.spans.map((s) => <li key={s.from}>{t(`${s.state}Until`, { from: formatDate(s.from, "bg"), to: s.to ? formatDate(s.to, "bg") : t("today") })}</li>)}
            </ul>
          </div>
        </div>
      ))}
      <div className="k-strip__axis">
        {years.map((y) => <span key={y.year} style={{ left: `${y.at}%` }} aria-hidden="true">{y.year}</span>)}
        {mark ? <div className="k-strip__day" style={{ "--at": `${at}%` } as CSSProperties}><i /><b>{mark.label}</b></div> : null}
      </div>
    </div>
  );
}
