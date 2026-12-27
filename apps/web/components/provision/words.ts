// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Cause, DvIssue, Unit } from "@murtvi/schema";
import { bareLabel, citeWords, definiteTitle } from "@/lib/ui/cite-words";

type T = (key: string, values?: Record<string, string | number>) => string;
type ActNames = { short: string; title: string };

/** „ДВ, бр. 38/2025“: the short form, for columns and lists. */
export const shortIssue = (dv: Pick<DvIssue, "year" | "number">): string => `ДВ, бр. ${dv.number}/${dv.year}`;

/** Who made the change: „§ 47 от ЗИД на ЗАНН“ without the issue that already stands beside it. */
export function byOf(cause: Cause, t: T): string {
  if (cause.type === "ks-voided") return t("cause.ks-voided");
  if (cause.by) return cause.by.label.replace(/\s*\(ДВ[^)]*\)$/, "");
  return t(`cause.${cause.type}`);
}

/** A part's label under the one that holds it: „чл. 5, ал. 2“ in чл. 5 is „ал. 2“. */
export const under = (label: string, holder: string): string => (holder && label.startsWith(`${holder}, `) ? label.slice(holder.length + 2) : label);

const up = (s: string) => s.charAt(0).toLocaleUpperCase("bg") + s.slice(1);

/** „чл. 189з от ЗДвП“ and the same in words; a § says its part of the act: „§ 1 от ДР на ЗПП“. */
export function provisionName(unit: Pick<Unit, "label" | "path">, act: ActNames): { short: string; full: string; /** For a citation: the parts short, the act with its title. */ long: string } {
  const label = bareLabel(unit.label, act.short);
  const first = unit.path[0];
  const link = first?.t === "annex" ? "към" : first?.t === "sec" && first.zone ? "на" : "от";
  return {
    short: `${label} ${link} ${act.short}`,
    full: `${citeWords(label)} ${link} ${definiteTitle(act.title)}`,
    long: `${label} ${link} ${definiteTitle(act.title)} (${act.short})`,
  };
}

/** The same as a heading. */
export function provisionTitle(unit: Pick<Unit, "label" | "path">, act: ActNames): { short: string; full: string } {
  const n = provisionName(unit, act);
  return { short: up(n.short), full: up(n.full) };
}
