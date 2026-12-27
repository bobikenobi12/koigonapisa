// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The values of a form as the site writes a query: empties left out, several values of one name joined with commas. */
export function formQuery(form: HTMLFormElement): string {
  const values = new Map<string, string[]>();
  for (const [k, v] of new FormData(form)) {
    if (typeof v !== "string" || !v.trim()) continue;
    values.set(k, [...(values.get(k) ?? []), v.trim()]);
  }
  const q = new URLSearchParams();
  for (const [k, vs] of values) q.set(k, [...new Set(vs)].join(","));
  return q.toString().replace(/%2C/g, ",");
}
