// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A provision's own state on a day, apart from the references in it: a repealed or voided text is
 * not law any more, whatever its references lead to, so no page may call it free of problems.
 *
 * Pure. Tested in tests/unit-status.test.ts.
 */

import type { Unit, Version } from "@murtvi/schema";
import { versionAt } from "./timeline";

export type VersionWords = "inForce" | "repealed" | "voided" | "pending";

/** Which words name a version (`reader.version.*`, `finding.citeOn.*`): only a live one is „в сила“. */
export function versionWords(v: Pick<Version, "status">): VersionWords {
  return v.status === "live" ? "inForce" : v.status;
}

export type StruckStatus = "repealed" | "voided";
export interface Struck {
  unit: Unit;
  version: Version & { status: StruckStatus };
}

const isStruck = (v: Version | undefined): v is Struck["version"] => v?.status === "repealed" || v?.status === "voided";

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
