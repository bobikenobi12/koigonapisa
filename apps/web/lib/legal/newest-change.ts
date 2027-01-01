// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Since when a provision reads as it is shown, with its parts: чл. 20, ал. 4 ЗОП has its opening words from
 * 2016 and its amounts from 2024, so the whole is of 2024. A part that was struck changes it too.
 *
 * Pure. Tested in tests/newest-change.test.ts.
 */

import type { DvIssue, Unit, Version } from "@murtvi/schema";
import { wordsOf } from "../provision-text";
import { historiesOf } from "./second-unit";
import { sameText } from "./text-table";
import { struckDay, struckIssue } from "./unit-status";

interface Change {
  day: string;
  dv?: DvIssue;
}

/** What happened to the parts, each day on which the text of one begins, changes or ends. */
function partChanges(parts: readonly Unit[]): Change[] {
  const out: Change[] = [];
  const gone: string[] = [];
  for (const u of historiesOf(parts)) {
    const versions = [...u.versions].sort((a, b) => a.span.from.localeCompare(b.span.from)).filter((v) => v.status !== "pending");
    versions.forEach((v, i) => {
      const was = versions[i - 1];
      const [before, after] = [wordsOf(was), wordsOf(v)];
      if (v.status === "live") {
        if (after && !(was?.status === "live" && sameText(before, after))) out.push({ day: v.span.from, ...(v.cause.dv ? { dv: v.cause.dv } : {}) });
      } else if (was?.status !== v.status) {
        // struck before our text begins, on a day not known: it changes nothing we can date
        const day = struckDay(u, v);
        const dv = struckIssue(v);
        if (day) out.push({ day, ...(dv ? { dv } : {}) });
      }
      if (after && v.status === "live" && v.span.to && !versions[i + 1]) gone.push(v.span.to);
    });
  }
  // a part that ended with no record of its own goes with what else its day brought
  for (const day of gone) if (!out.some((c) => c.day === day)) out.push({ day });
  return out;
}

const later = (a: Change, b: Change) => a.day.localeCompare(b.day) || (a.dv?.date ?? "").localeCompare(b.dv?.date ?? "");

/** The span in which the provision and its parts read as on `day`, and the issue that made it so. `own`: the provision's version then. */
export function wholeSpan(own: Version, parts: readonly Unit[], day: string): { from: string; to?: string; dv?: DvIssue } {
  const changes = partChanges(parts);
  const mine: Change = { day: own.span.from, ...(own.cause.dv ? { dv: own.cause.dv } : {}) };
  const newest = changes.filter((c) => c.day <= day).reduce((a, b) => (later(a, b) < 0 ? b : a), mine);
  const to = [...changes.map((c) => c.day).filter((d) => d > day), ...(own.span.to ? [own.span.to] : [])].sort()[0];
  return { from: newest.day, ...(to ? { to } : {}), ...(newest.dv ? { dv: newest.dv } : {}) };
}
