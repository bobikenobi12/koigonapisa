// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * How new a line is among the lines beside it: 4 for the newest quarter of the days, 1 for the
 * oldest. The blame column draws it as the strength of its blue stripe; the date stands beside it.
 */
export function ageOf(day: string, days: string[]): 1 | 2 | 3 | 4 {
  const all = [...new Set(days)].sort();
  if (all.length < 2) return 1;
  const at = all.filter((d) => d <= day).length - 1;
  return (1 + Math.min(3, Math.max(0, Math.floor((at / (all.length - 1)) * 3.999)))) as 1 | 2 | 3 | 4;
}
