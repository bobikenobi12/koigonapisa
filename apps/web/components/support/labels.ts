// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The words of the donation pages for their client parts, as they are in messages `pages.support` (with {amount} and the like). */
export const DONATE_KEYS = [
  "plan", "once", "monthly", "monthlyHint", "amount", "other", "email", "card", "cardNote", "loadingCard", "give", "giveMonthly", "busy", "bank",
  "errorAmount", "errorEmail", "notCharged", "unpaid", "errorLoad", "errorLoadText", "nojsGithub", "doneTitle", "doneOnce", "doneMonthly", "doneText",
  "processingTitle", "processing", "again", "unknownTitle", "unknownText", "check", "checking", "stillUnknown", "github",
  "failedTitle", "failedText", "failedRetry", "doneActs", "doneJoin",
] as const;
export type DonateLabels = Record<(typeof DONATE_KEYS)[number] | "stopLink", string>;

export const STOP_KEYS = [
  "lede", "email", "send", "sending", "sentTitle", "sent", "sentHelp", "other", "write", "confirmTitle", "confirmLede", "donation", "from", "until", "what",
  "confirm", "confirming", "keep", "doneTitle", "done", "doneUntil", "thanks", "nothingTitle", "expiredTitle", "expired", "again", "errorEmail", "error", "errorSend",
] as const;
export type StopLabels = Record<(typeof STOP_KEYS)[number], string>;

/** `fill("Дарете {amount}", { amount: "10 €" })` */
export const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);

/** Picks a set of raw messages: `pick(DONATE_KEYS, (k) => t.raw(k))`. */
export const pick = <K extends string>(keys: readonly K[], raw: (k: K) => unknown) => Object.fromEntries(keys.map((k) => [k, String(raw(k))])) as Record<K, string>;
