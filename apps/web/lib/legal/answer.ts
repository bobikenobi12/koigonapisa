// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Lang } from "../trust";
import { formatDate } from "../format";
import type { CheckVerdict, CheckVerdictResult, ProvisionProblem } from "./check";
import type { Words } from "./version-line";
import { pathLabel } from "./path";
import { joinTexts, versionText } from "./text-table";
import { stateOfKind, type UiState } from "../ui/state";

/** A verdict as a sentence of the `check.answer` messages. Tested in tests/answer.test.ts. */
export interface Answer {
  key: "ok" | "repealed" | "voided" | "pending" | "pendingOpen" | "dangling" | "absent" | "ambiguous" | "actRepealed";
  /** `label` is what stands in <cite>, `act` in <law>. */
  values: { label: string; act: string; date: string; from: string; to: string };
}

/**
 * „Да, чл. 45 ЗЗД е в сила към 27.12.2026.“ It never says that a provision has not existed at all:
 * for an act that we have only from some day on, that is not known.
 */
export function answerOf(r: Pick<CheckVerdictResult, "verdict" | "label" | "path" | "act" | "date" | "version">, lang: Lang): Answer {
  const from = r.version && !r.version.startUnknown ? formatDate(r.version.struckFrom ?? r.version.from, lang) : "none";
  const to = r.version?.to ? formatDate(r.version.to, lang) : "";
  const missing = r.verdict === "dangling" || r.verdict === "absent";
  const key = {
    ok: "ok",
    repealed: "repealed",
    "ks-voided": "voided",
    pending: to ? "pending" : "pendingOpen",
    dangling: "dangling",
    absent: "absent",
    ambiguous: "ambiguous",
    "act-repealed": "actRepealed",
  }[r.verdict] as Answer["key"];
  // „в ЗДвП няма чл. 999“: the act is already named
  return { key, values: { label: missing ? pathLabel(r.path) : r.label, act: r.act.short, date: formatDate(r.date, lang), from, to } };
}

/** The provision on the day checked, or its act when there is no such provision. `href` of a check leads to the problem instead, when there is one. */
export function dayHref(r: Pick<CheckVerdictResult, "verdict" | "finding" | "href" | "act" | "slug" | "date" | "asOf">): string {
  if (!r.finding) return r.href;
  const unit = r.verdict === "dangling" || r.verdict === "act-repealed" ? "" : `/${r.slug}`;
  return `/akt/${r.act.slug}${unit}${r.date === r.asOf ? "" : `?den=${r.date}`}`;
}

export const stateOfVerdict = (v: CheckVerdict): UiState => (v === "ok" ? "live" : stateOfKind(v));

/** The provision's text as the law sets it out: its own words, then each part on its own line. */
export function provisionText(r: Pick<CheckVerdictResult, "text" | "tables" | "parts">): string {
  return joinTexts([...(r.text ? [{ text: versionText(r)! }] : []), ...(r.parts ?? []).map((p) => ({ lead: p.marker, text: versionText(p)! }))]);
}

/** Whether the version the check found is a text in force. After a repeal it is only the day of the repeal, and no text. */
export const isText = (v: CheckVerdict): boolean => v === "ok" || v === "ambiguous";

/** The problems to tell of: those in the checked text or, when it has none, those elsewhere in its article. */
export function problemsToTell(all: ProvisionProblem[] | undefined): ProvisionProblem[] {
  const own = (all ?? []).filter((p) => p.own);
  return own.length ? own : (all ?? []);
}

const NOT_A_REFERENCE = new Set<string>(["orphan-delegation", "expired-deadline", "cycle"]);

/** „В този текст има препратка, която не работи.“ What only waits for a check is said to wait for it. */
export function problemLine(told: ProvisionProblem[], tc: Words): string {
  const what = told.some((p) => NOT_A_REFERENCE.has(p.kind)) ? "other" : told.every((p) => p.tier === "signal") ? "signal" : told.some((p) => p.tier === "signal") ? "other" : "broken";
  const where = told[0]!.own ? "text" : /^§/u.test(told[0]!.src) ? "section" : "article";
  return tc(`problem.${what}`, { where: tc(`problemIn.${where}`), count: told.length });
}
