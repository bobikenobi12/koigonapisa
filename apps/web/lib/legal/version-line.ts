// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { formatDate } from "../format";
import type { Lang } from "../trust";

/** A message lookup, as next-intl's `t` (kept loose so tests can pass a stub). */
export type Words = (key: string, values?: Record<string, string | number>) => string;

/** „Приложена редакция: в сила от … до …“, with the warning when we rebuilt it only in part. `t`: the `check` messages, which both checkers send. */
export function versionLine(v: { from: string; to?: string; partial?: boolean }, t: Words, lang: Lang): string {
  const span = v.to ? t("versionSpan", { from: formatDate(v.from, lang), to: formatDate(v.to, lang) }) : t("versionFrom", { from: formatDate(v.from, lang) });
  return v.partial ? `${span}. ${t("versionPartial")}` : span;
}
