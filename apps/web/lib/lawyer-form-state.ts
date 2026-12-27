// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { waitMinutes, type CallFailure } from "./api-client";
import type { DeclineReason, LawyerErrors, Proof, Standing } from "./lawyer";
import type { KepFile, LawyerDraft, LawyerValues } from "./lawyer-draft";
import type { Mailed } from "./lawyer-mailer";
import type { LawyerState } from "./lawyer-outcome";

/**
 * The lawyer's form as a state machine: where the lawyer is (`phase`), who the server takes them for
 * (`who`), what they typed, and what to tell them. Pure: the page draws it, use-lawyer-form.ts
 * talks to the server and the browser. No event ever empties `values`; only a new form does.
 */

export type Phase =
  /** Filling in the form. */
  | { at: "answer" }
  /** Signing a downloaded file and uploading it. */
  | { at: "sign"; kep: KepFile }
  /** On the way to the card gateway, or just back from it with the Back button. */
  | { at: "card"; url: string }
  | { at: "filed"; id?: string; url?: string; number?: number; standing?: Standing }
  | { at: "pending"; mail: Mailed; ref: string }
  /** This КЕП has already asked, and nobody has checked it yet. */
  | { at: "waiting"; ref: string };

/** `new`: asked for a register and a КЕП. `proven`: КЕП accepted, only the details. `lawyer`: signed in. */
export type Who = { as: "new" } | { as: "proven"; name: string } | { as: "lawyer"; id: string; verified: boolean };

/** What to say above the form; the text is `lawyers.notice.<key>`, or `lawyers.kep.refused.<reason>`. */
export type Notice =
  | { key: "offline" | "unsure" | "notConfigured" | "upstream" | "sessionExpired" | "provenExpired" | "provenNotFiled" | "signedInNotFiled" | "noTeam" | "noTeamProven" | "forbidden" | "kepExpired" | "unknown" | "otherLawyer" }
  | { key: "rate"; minutes: number }
  | { key: "nameMismatch"; kep: string; typed: string }
  | { key: "declined"; reason: DeclineReason }
  | { key: "refused"; reason: Extract<LawyerState, { status: "refused" }>["reason"] };

export interface FormState {
  phase: Phase;
  who: Who;
  values: LawyerValues;
  attempt: string;
  errors: LawyerErrors;
  notice?: Notice;
  busy: boolean;
  /** Changes when the fields must be drawn anew from `values` (a draft was brought back). */
  version: number;
  /** Changes when the focus must go to the first wrong field. */
  refusals: number;
}

export type FormEvent =
  | { type: "restored"; draft: LawyerDraft }
  | { type: "edited"; values: LawyerValues; field?: string }
  | { type: "invalid"; errors: LawyerErrors }
  | { type: "sent"; values?: LawyerValues }
  | { type: "answered"; state: LawyerState }
  | { type: "failed"; reason: CallFailure; retryAfter?: number }
  /** The page was drawn again for another session (signed in through the profile, signed out). */
  | { type: "who"; who: Who }
  /** The browser showed the page again as it was left (Back from the gateway). */
  | { type: "returned" }
  /** Back to the form from the card or the file, with the other way to sign if asked. */
  | { type: "back"; how?: Proof };

export const initialForm = (who: Who, attempt: string): FormState => ({ phase: { at: "answer" }, who, values: {}, attempt, errors: {}, busy: false, version: 0, refusals: 0 });

/** The server has the answer (or the team has it): the draft may go. */
export const settled = (s: LawyerState): boolean => s.status === "filed" || s.status === "pending";

/** A statement that can't be signed any more: offer a new one in place. */
export const needsNewFile = (n: Notice | undefined): boolean => n?.key === "kepExpired" || (n?.key === "refused" && ["time", "replay"].includes(n.reason));

const proven = (name: string): Who => ({ as: "proven", name });

function answered(s: FormState, a: LawyerState): FormState {
  const base: FormState = { ...s, busy: false, notice: undefined, errors: {} };
  const form: FormState = { ...base, phase: { at: "answer" } };
  switch (a.status) {
    case "idle":
      return base;
    case "filed":
      return { ...base, phase: { at: "filed", id: a.id, url: a.url || undefined, number: a.number || undefined, ...(a.standing ? { standing: a.standing } : {}) } };
    case "pending":
      return { ...base, phase: { at: "pending", mail: a.mail, ref: a.ref } };
    case "waiting":
      return { ...base, phase: { at: "waiting", ref: a.ref } };
    case "card":
      return { ...base, phase: { at: "card", url: a.url } };
    case "kep": {
      const { status: _s, ...kep } = a;
      void _s;
      return { ...base, phase: { at: "sign", kep } };
    }
    case "invalid":
      return { ...form, errors: a.errors, refusals: s.refusals + 1 };
    case "session-expired":
      return { ...form, who: { as: "new" }, notice: { key: a.was === "lawyer" ? "sessionExpired" : "provenExpired" } };
    case "other-lawyer":
      return { ...form, notice: { key: "otherLawyer" } };
    case "refused":
      // the КЕП is accepted, only the name typed is not its name: correct it in the form
      if (a.reason === "name-mismatch" && a.kepName)
        return { ...form, who: proven(a.kepName), errors: { name: "mismatch" }, refusals: s.refusals + 1, notice: { key: "nameMismatch", kep: a.kepName, typed: a.typedName ?? "" } };
      return { ...base, notice: { key: "refused", reason: a.reason } };
    case "unknown": {
      const notice: Notice = a.declined ? { key: "declined", reason: a.declined } : { key: "unknown" };
      return a.kepName ? { ...form, who: proven(a.kepName), notice } : { ...form, notice };
    }
    case "no-team":
      return a.kepName ? { ...form, who: proven(a.kepName), notice: { key: "noTeamProven" } } : { ...form, notice: { key: "noTeam" } };
    case "upstream-error":
      if (a.signedIn) return { ...form, who: { as: "lawyer", id: a.signedIn, verified: true }, notice: { key: "signedInNotFiled" } };
      if (a.kepName) return { ...form, who: proven(a.kepName), notice: { key: "provenNotFiled" } };
      return { ...base, notice: { key: "upstream" } };
    case "expired":
      return { ...base, notice: { key: "kepExpired" } };
    case "forbidden":
      return { ...base, notice: { key: "forbidden" } };
    case "rate-limited":
      return { ...base, notice: { key: "rate", minutes: waitMinutes(a.retryAfter, 60) } };
    case "not-configured":
      return { ...base, notice: { key: "notConfigured" } };
    default:
      // JSON that is not an outcome of ours (a proxy's error): we do not know what became of it
      return { ...base, notice: { key: "unsure" } };
  }
}

export function reduceForm(s: FormState, e: FormEvent): FormState {
  switch (e.type) {
    case "restored": {
      const { values, attempt, kep } = e.draft;
      return {
        ...s,
        values,
        attempt: attempt ?? s.attempt,
        version: s.version + 1,
        // already signed in or proven meanwhile: the file is not needed any more
        phase: kep && s.who.as === "new" ? { at: "sign", kep } : s.phase,
      };
    }
    case "edited": {
      const errors = { ...s.errors };
      if (e.field) delete errors[e.field as keyof LawyerErrors];
      return { ...s, values: e.values, errors };
    }
    case "invalid":
      return { ...s, errors: e.errors, notice: undefined, refusals: s.refusals + 1 };
    case "sent":
      return { ...s, busy: true, notice: undefined, errors: {}, ...(e.values ? { values: e.values } : {}) };
    case "answered":
      return answered(s, e.state);
    case "failed":
      return {
        ...s,
        busy: false,
        notice: e.reason === "offline" ? { key: "offline" } : e.reason === "rate-limited" ? { key: "rate", minutes: waitMinutes(e.retryAfter, 60) } : { key: "unsure" },
      };
    case "who": {
      const solved = e.who.as !== "new" && (s.notice?.key === "sessionExpired" || s.notice?.key === "provenExpired");
      const done = s.phase.at === "filed" || s.phase.at === "pending" || s.phase.at === "waiting";
      return { ...s, who: e.who, notice: solved ? undefined : s.notice, phase: !done && e.who.as !== "new" ? { at: "answer" } : s.phase };
    }
    case "returned":
      // only a page left half-way: a finished one stays finished
      return s.busy || s.phase.at === "card" ? reduceForm(s, { type: "back" }) : s;
    case "back":
      return { ...s, busy: false, notice: undefined, phase: { at: "answer" }, values: e.how ? { ...s.values, how: e.how } : s.values, version: s.version + 1 };
  }
}
