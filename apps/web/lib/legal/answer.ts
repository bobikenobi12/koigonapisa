// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Lang } from "../trust";
import { formatDate } from "../format";
import type { CheckVerdict, CheckVerdictResult } from "./check";
import { pathLabel } from "./path";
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
  const from = r.version ? formatDate(r.version.from, lang) : "";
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
export function provisionText(r: Pick<CheckVerdictResult, "text" | "parts">): string {
  return [r.text, ...(r.parts ?? []).map((p) => `${p.marker} ${p.text}`)].filter(Boolean).join("\n");
}

/** Whether the version the check found is a text in force. After a repeal it is only the day of the repeal, and no text. */
export const isText = (v: CheckVerdict): boolean => v === "ok" || v === "ambiguous";
