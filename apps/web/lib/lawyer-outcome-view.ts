// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { DeclineReason } from "./lawyer";
import type { FormState } from "./lawyer-form-state";
import type { LawyerState } from "./lawyer-outcome";
import { waitMinutes } from "./api-client";

/**
 * What the page a card sign-in lands on says (za-yuristi/vhod): the heading and the sentence under
 * it, always decided together and from the same state, so that one can't contradict the other.
 * Pure; the texts are in messages/bg.json.
 */

/** `lawyers.kep.outcome.<key>`. */
export type OutcomeHeading = "in" | "pending" | "register" | "over" | "refused" | "expired" | "limited" | "later" | "failed" | "name";

export interface OutcomeView {
  heading: OutcomeHeading;
  /** Under `lawyers`. */
  text: string;
  values?: Record<string, string | number>;
}

const view = (heading: OutcomeHeading, text: string, values?: OutcomeView["values"]): OutcomeView => ({ heading, text, ...(values ? { values } : {}) });

/** The outcome the server sealed. `problem`: it leads back to one; `grant`: the КЕП is still remembered (kep-grant.ts). */
export function outcomeView(s: LawyerState, { problem, grant }: { problem: boolean; grant: boolean }): OutcomeView {
  switch (s.status) {
    case "filed":
      return view("in", "kep.signedIn", { id: s.id ?? "" });
    case "pending":
      return view("pending", "kep.pending");
    case "waiting":
      return view("pending", "kep.waiting", { ref: s.ref });
    case "refused":
      if (s.reason !== "name-mismatch") return view("refused", `kep.refused.${s.reason}`);
      return s.kepName ? view("name", "notice.nameMismatch", { kep: s.kepName, typed: s.typedName ?? "" }) : view("name", "kep.refused.name-mismatch");
    case "unknown":
      // the КЕП is not remembered any more: used up, or its time passed; we can't tell which
      if (!grant) return view("over", "kep.over");
      return view("register", s.declined ? `notice.declined.${s.declined}` : "notice.unknown");
    case "no-team":
      return view("later", s.kepName ? "notice.noTeamProven" : "notice.noTeam");
    case "not-configured":
      return view("later", "notice.notConfigured");
    case "rate-limited":
      return view("limited", "notice.rate", { minutes: waitMinutes(s.retryAfter, 60) });
    case "forbidden":
      return view("failed", "notice.forbidden");
    case "upstream-error":
      if (s.signedIn) return view("in", "notice.signedInNotFiled");
      return view("failed", problem && s.kepName ? "notice.provenNotFiled" : "kep.resumeText");
    case "expired":
      return view("expired", "notice.kepExpired");
    default:
      // a step of the form, never an outcome of a card sign-in
      return view("failed", "kep.resumeText");
  }
}

/**
 * The registration on the same page, from the form's own state. The page is drawn again when the
 * request is sent and the КЕП is used up: what the server knows then is not what became of the form.
 * `asked`: the request this browser sent earlier, for a page loaded again.
 */
export function registerView({ phase, who, notice }: Pick<FormState, "phase" | "who" | "notice">, { declined, asked }: { declined?: DeclineReason; asked?: string } = {}): OutcomeView {
  if (phase.at === "filed") return view("in", "kep.done", { id: phase.id ?? "" });
  if (phase.at === "pending") return view("pending", "registerPending");
  if (phase.at === "waiting") return view("pending", "kep.waiting", { ref: phase.ref });
  if (who.as === "lawyer") return view("in", "kep.signedIn", { id: who.id });
  if (who.as === "new") {
    if (asked) return view("pending", "kep.waiting", { ref: asked });
    // filled in for longer than the КЕП is remembered: the server just said so
    return notice?.key === "provenExpired" ? view("expired", "notice.provenExpired") : view("over", "kep.over");
  }
  return view("register", declined ? `notice.declined.${declined}` : "notice.unknown");
}
