// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import type { Finding, Reference, Unit } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { useDay } from "@/components/day";
import { Notice } from "@/components/ui/notice";
import { formatDate } from "@/lib/format";
import { dayGap } from "@/lib/legal/day-scope";
import { findingActiveAt } from "@/lib/legal/timeline";

/** Whether the problem was there on the day of the address (`?den=`). The page itself speaks of the data's day. */
export function ProblemDay({ finding, reference, target, knownFrom }: { finding: Pick<Finding, "kind" | "brokenSince">; reference?: Pick<Reference, "live">; target?: Pick<Unit, "versions">; /** The first day the citing act is known, when it is built from a seed. */ knownFrom?: string }) {
  const { day, asOf } = useDay();
  const t = useTranslations("finding");
  if (!day || day === asOf) return null;
  const date = formatDate(day, "bg");
  const say = dayGap(day, { asOf, knownFrom }) ? "unknownOnDay" : findingActiveAt(finding, reference, target, day) ? "activeOnDay" : "inactiveOnDay";
  return <Notice testId="notice" className="mt-5">{t(say, { date })}</Notice>;
}
