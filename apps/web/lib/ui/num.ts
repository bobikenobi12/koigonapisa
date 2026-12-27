// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

const nf = new Intl.NumberFormat("bg-BG", { useGrouping: "always" } as Intl.NumberFormatOptions);

/** A count as the site writes it: „62 545“, the space unbreakable. */
export const num = (n: number): string => nf.format(n);

/** A share: „14 %“, under one percent with a decimal: „0,6 %“. */
export function percent(part: number, whole: number): string {
  if (!whole) return "0 %";
  const p = (part / whole) * 100;
  return `${(p > 0 && p < 1 ? Math.max(p, 0.1).toFixed(1) : String(Math.round(p))).replace(".", ",")} %`;
}
