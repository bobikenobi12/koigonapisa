// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);

/** Where a day stands between two days, 0 to 100. */
export function place(day: string, from: string, to: string): number {
  const a = ms(from);
  const b = ms(to);
  return b <= a ? 0 : Math.min(100, Math.max(0, ((ms(day) - a) / (b - a)) * 100));
}

/** Round years for the axis, at most `max` of them, never at the very end where the last day stands. */
export function axisYears(from: string, to: string, max = 6): { year: number; at: number }[] {
  const a = Number(from.slice(0, 4));
  const b = Number(to.slice(0, 4));
  const step = [1, 2, 5, 10, 20, 25, 50].find((s) => (b - a) / s <= max) ?? 100;
  const out: { year: number; at: number }[] = [];
  for (let y = Math.ceil((a + 0.01) / step) * step; y <= b; y += step) {
    const at = place(`${y}-01-01`, from, to);
    if (at >= 2 && at <= 88) out.push({ year: y, at });
  }
  return out;
}
