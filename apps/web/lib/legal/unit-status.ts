// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A provision's own state on a day, apart from the references in it: a repealed or voided text is
 * not law any more, whatever its references lead to, so no page may call it free of problems.
 *
 * Pure. Tested in tests/unit-status.test.ts.
 */

import type { DvIssue, Unit, Version } from "@murtvi/schema";
import { formatDate } from "../format";
import { versionAt } from "./timeline";

export type StruckStatus = "repealed" | "voided";
export interface Struck {
  unit: Unit;
  version: Version & { status: StruckStatus };
}

const isStruck = (v: Version | undefined): v is Struck["version"] => v?.status === "repealed" || v?.status === "voided";

/** A text stops applying within days of the issue that struck it (Конституция, чл. 5, ал. 5 and чл. 151, ал. 2: three days after it). */
const DAYS = 7;

/**
 * The day a struck text stopped applying, when the data holds it: its own `struckFrom`, else what the
 * versions tell. A provision that is struck from its
 * very first version was struck before our text of the act begins, and that version's day is only
 * where our text begins („отменен от 03.11.2026“ of a repeal from 1992), unless the issue that struck
 * it is from those same days.
 */
export function struckDay(unit: Pick<Unit, "versions">, v: Version): string | undefined {
  if (v.struckFrom) return v.struckFrom;
  if (unit.versions.some((x) => x.span.from < v.span.from)) return v.span.from;
  const { type, dv } = v.cause;
  if (type === "seed" || !dv) return undefined;
  return Date.parse(v.span.from) - Date.parse(dv.date) <= DAYS * 86_400_000 ? v.span.from : undefined;
}

/** The issue that struck it. Of a text from our first copy `cause.dv` is the issue of the copy, not of the ruling. */
export const struckIssue = (v: Version): DvIssue | undefined => (v.cause.type === "seed" ? undefined : v.cause.dv);

/** What struck it, where no day can be told: the ruling with its issue of ДВ, else the issue. */
export function struckBy(v: Version): string | undefined {
  const dv = struckIssue(v);
  const issue = dv && `ДВ, бр. ${dv.number}/${dv.year}`;
  const ruling = v.cause.ruling?.replace(/\.$/, "");
  return ruling ? `${ruling}${issue && !ruling.includes("ДВ") ? ` (${issue})` : ""}` : issue;
}

/** `date` and `by` of the messages that say since when; „none“ for what is not known. */
export function struckWords(unit: Pick<Unit, "versions">, v: Version): { date: string; by: string } {
  const day = struckDay(unit, v);
  return { date: day ? formatDate(day, "bg") : "none", by: struckBy(v) ?? "none" };
}

/**
 * What no longer applies on `day` among a provision (the first unit) and its parts: the provision
 * itself (`own`), else its struck parts, each once (a voided paragraph stands for its points).
 */
export function struckOn(units: Unit[], day: string): { own?: Struck; parts: Struck[] } {
  const [self, ...rest] = units;
  const mine = self && versionAt(self, day);
  if (self && isStruck(mine)) return { own: { unit: self, version: mine }, parts: [] };
  const parts: Struck[] = [];
  for (const unit of rest) {
    const version = versionAt(unit, day);
    if (isStruck(version) && !parts.some((p) => unit.slug.startsWith(`${p.unit.slug}/`))) parts.push({ unit, version });
  }
  return { parts };
}
