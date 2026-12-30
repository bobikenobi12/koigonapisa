// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary } from "@murtvi/schema";
import raw from "../../../data/curation/status.json";

/**
 * „Проверена история“: the acts that pass all six items of the curation checklist (docs/SCALE.md, „What
 * „curated“ means“), from the generated `data/curation/status.json`. Never from `ActSummary.curation`: that says
 * how an act's recipe was made, and decides which acts the headline totals count (lib/buckets.ts).
 */
const CHECKED: ReadonlySet<string> = new Set(
  Object.entries(raw.byAct as Record<string, { curated: boolean }>).filter(([, a]) => a.curated).map(([slug]) => slug),
);

export const isChecked = (slug: string): boolean => CHECKED.has(slug);

/** How many of these acts pass the checklist. */
export const checkedCount = (acts: readonly Pick<ActSummary, "slug">[]): number => acts.filter((a) => isChecked(a.slug)).length;

/** Whether an act is labelled „автоматично“: built from a generated recipe, and not through the checklist since. */
export const isAutomatic = (a: Pick<ActSummary, "slug" | "curation">): boolean => a.curation === "automatic" && !isChecked(a.slug);
