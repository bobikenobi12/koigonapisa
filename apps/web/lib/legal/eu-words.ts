// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The answer about an EU act in words: one line, then what stands behind it. The same words on
 * the page, in a report and in copied text. `t`: the `check` messages.
 */

import { formatDate } from "../format";
import type { Lang } from "../trust";
import { findEuCitations } from "./eu-cite";
import type { EuAnswer } from "./eu-status";
import type { Words } from "./version-line";

const OPEN_END = "9999-12-31";

/** „Директива 95/46/ЕО: не действа от 25.05.2018“. */
export function euHeadline(a: EuAnswer, t: Words, lang: Lang): string {
  const act = a.label;
  switch (a.state) {
    case "in-force":
      return a.until ? t("euInForceUntil", { act, until: formatDate(a.until, lang) }) : t("euInForce", { act });
    case "not-in-force":
      return t("euNotInForce", { act, since: formatDate(a.since!, lang) });
    case "not-yet":
      return t("euNotYet", { act });
    case "no-data":
      // both days as CELLAR states them: a reader settles it in a minute, we do not
      if (a.reason === "two-ends" && a.ends?.length) return t("euTwoEnds", { act, ends: a.ends.map((d) => (d === OPEN_END ? t("euNoEnd") : formatDate(d, lang))).join(" и ") });
      return t("euNoData", { act });
    case "unknown":
      return t("euUnknown", { act });
  }
}

/** A repealing act by its own name when its title starts with it, else by its CELEX number. */
export function euActName(x: { celex: string; title?: string }): string {
  const named = x.title ? findEuCitations(x.title)[0] : undefined;
  return named && named.start < 60 && (named.celex === x.celex || named.alt === x.celex) ? named.label : `CELEX ${x.celex}`;
}

/** „Закон за …, ДВ, бр. 17 от 26.02.2019“: a notified measure as notified. */
export function euMeasureLine(m: NonNullable<EuAnswer["measures"]>[number], t: Words, lang: Lang): string {
  const name = m.title ?? m.type ?? m.id;
  return m.number && m.date ? t("euMeasure", { name, number: m.number, date: formatDate(m.date, lang) }) : name;
}

/** The sentences under the line: the days, who repealed it, the day of the data and whose it is. */
export function euDetails(a: EuAnswer, t: Words, lang: Lang): string[] {
  const out: string[] = [];
  const days = (a.starts ?? []).map((d) => formatDate(d, lang));
  if (days.length === 1) out.push(t("euStart", { date: days[0]! }));
  else if (days.length > 1) out.push(t("euStarts", { dates: days.join(", ") }));
  if (a.by?.length) out.push(t("euBy", { acts: a.by.map(euActName).join(", ") }));
  out.push(t("euAsOf", { date: formatDate(a.asOf, lang), source: a.source }));
  return out;
}
