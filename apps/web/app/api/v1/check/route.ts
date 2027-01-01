// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getDataset, getIndex } from "@/lib/data";
import { checkCitation, todayInSofia } from "@/lib/legal/check";
import { citationReport } from "@/lib/legal/report-json";
import { beforeHistory, checkTrustBoundary } from "@/lib/trust";
import { LIMITS, limited } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MAX_INPUT = 300;

/**
 * GET /api/v1/check?q=чл. 45, ал. 2 от ЗЗД&date=2024-01-01 — the „Проверка на препратка“ answer.
 * `date` defaults to today in Sofia. A verdict carries its tier and the trust boundary.
 */
export const GET = limited(LIMITS.check, async (req: Request) => {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, MAX_INPUT);
  const date = url.searchParams.get("date") ?? url.searchParams.get("den") ?? undefined;
  const index = getIndex();
  const ds = getDataset();
  const today = todayInSofia();
  const result = checkCitation(ds, q, date, today);
  const trustBoundary =
    result.type === "verdict"
      ? Object.fromEntries((["bg", "en"] as const).map((l) => {
          const tb = checkTrustBoundary(result, l);
          return [l, `${tb.proves} ${tb.doesNotProve}`];
        }))
      : undefined;
  // a day before our text of the act begins: in words, so that it is not read as „no such provision“
  const note = result.type === "before-seed" ? { bg: beforeHistory(result, "bg"), en: beforeHistory(result, "en") } : undefined;
  return Response.json(
    { demo: index.demo, ...(index.demo ? { notice: "DEMO DATA: every act in this dataset is fictional." } : {}), result, ...(note ? { note } : {}), ...(trustBoundary ? { trustBoundary } : {}), ...(result.type === "verdict" ? { report: citationReport(ds, result, today) } : {}) },
    { headers: { "Cache-Control": "public, max-age=60" } },
  );
});
