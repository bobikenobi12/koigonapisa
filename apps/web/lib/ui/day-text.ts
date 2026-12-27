// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { isIsoDate } from "@/lib/legal/timeline";

/**
 * A day as a Bulgarian writes it, read back as „ГГГГ-ММ-ДД“. The date field (components/ui/date-field.tsx)
 * and the server (proxy.ts, for a form sent without JavaScript) read with the same function.
 */
const MONTHS = ["ян", "фев", "мар", "апр", "май", "юни", "юли", "авг", "сеп", "окт", "ное", "дек"];

const iso = (y: string, m: number, d: string) => {
  const s = `${y}-${String(m).padStart(2, "0")}-${d.padStart(2, "0")}`;
  return isIsoDate(s) ? s : undefined;
};

/** The parts of a written day before anybody asks whether the calendar has it. */
function parts(text: string): [y: string, m: number, d: string] | undefined {
  const s = text.trim().toLocaleLowerCase("bg").replace(/\s*г(?:\.|одина)?$/u, "").replace(/\s+/gu, " ");
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return [m[1]!, Number(m[2]), m[3]!];
  m = /^(\d{1,2}) ?[./-] ?(\d{1,2}) ?[./-] ?(\d{4})$/.exec(s) ?? /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (m) return [m[3]!, Number(m[2]), m[1]!];
  m = /^(\d{1,2})\.? ?([а-я]{3,})\.? (\d{4})$/u.exec(s);
  const month = m ? MONTHS.findIndex((x) => m![2]!.startsWith(x)) : -1;
  return m && month >= 0 ? [m[3]!, month + 1, m[1]!] : undefined;
}

/** „12.05.2020“, „12.5.2020 г.“, „12052020“, „12 май 2020“, „2020-05-12“ → „2020-05-12“; undefined for anything else and for a day no calendar has. */
export function readDay(text: string | null | undefined): string | undefined {
  const p = text ? parts(text) : undefined;
  return p ? iso(...p) : undefined;
}

/** „2020-05-12“ → „12.05.2020“; what is not a day stays as it was written. */
export const writeDay = (day: string): string => (isIsoDate(day) ? day.split("-").reverse().join(".") : day);

export type DayProblem = "format" | "impossible" | "min" | "max";

/** What a field holds: nothing, a day, or what is wrong with it. */
export function checkDay(text: string, min?: string, max?: string): { day?: string; problem?: DayProblem } {
  if (!text.trim()) return { day: "" };
  const day = readDay(text);
  if (!day) return { problem: parts(text) ? "impossible" : "format" };
  if (min && day < min) return { problem: "min" };
  if (max && day > max) return { problem: "max" };
  return { day };
}

/** The query parameters that hold a day (docs/DESIGN.md „Filters and query parameters“). */
const DAYS = ["den", "day", "ot", "do"];

/**
 * The query with its days as „ГГГГ-ММ-ДД“, or null when they already are (or are not days: `ot` and `do`
 * are years in a list). A form sent without JavaScript writes „12.05.2020“; one day keeps one address.
 */
export function isoDays(params: URLSearchParams): URLSearchParams | null {
  const next = new URLSearchParams(params);
  let changed = false;
  for (const k of DAYS) {
    const v = params.get(k);
    const day = readDay(v);
    if (!day || day === v) continue;
    next.set(k, day);
    changed = true;
  }
  return changed ? next : null;
}
