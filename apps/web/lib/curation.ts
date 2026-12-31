// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary } from "@murtvi/schema";
import raw from "../../../data/curation/status.json";

/**
 * „Проверена история“: the acts that pass all six items of the curation checklist (docs/SCALE.md, „What
 * „curated“ means“), from the generated `data/curation/status.json`. Never from `ActSummary.curation`: that says
 * how an act's recipe was made.
 */
const STATUS = new Map(Object.entries(raw.byAct as Record<string, { curated: boolean }>));

export const isChecked = (slug: string): boolean => STATUS.get(slug)?.curated === true;

/**
 * Whether the site's figures count an act: the ones with „проверена история“. Every count of problems,
 * references and acts beside each other is of this one set (lib/buckets.ts). An act the status file does not
 * know (the demo data) counts by its recipe.
 */
export const inHeadline = (a: Pick<ActSummary, "slug" | "curation">): boolean => (STATUS.has(a.slug) ? isChecked(a.slug) : a.curation !== "automatic");

/** Whether an act is labelled „автоматично“: built from a generated recipe, and not through the checklist since. */
export const isAutomatic = (a: Pick<ActSummary, "slug" | "curation">): boolean => a.curation === "automatic" && !isChecked(a.slug);
