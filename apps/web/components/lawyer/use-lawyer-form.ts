// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { call, callAction } from "@/lib/api-client";
import { KEP_MAX_BYTES, parseIdentityForm, parseLawyerForm, type Proof } from "@/lib/lawyer";
import { browserStores, clearDraft, loadDraft, newAttempt, editedValues, saveDraft, toForm, withDefaultProof, type KepFile, type LawyerValues } from "@/lib/lawyer-draft";
import { initialForm, reduceForm, settled, type FormState, type Who } from "@/lib/lawyer-form-state";
import type { LawyerState } from "@/lib/lawyer-outcome";

export type LawyerAction = (form: FormData) => Promise<LawyerState>;

export interface LawyerForm {
  state: FormState;
  /** For the form's onSubmit: checks the fields, then sends them. */
  submit: (form: HTMLFormElement) => void;
  /** For the form's onChange: keeps the draft and unmarks the field. */
  edit: (form: HTMLFormElement, field?: string) => void;
  /** The signed file. */
  upload: (file: File | undefined) => void;
  /** Another statement to sign, from the same answer. */
  newFile: () => void;
  /** Back to the form, with the other way to sign if given. */
  back: (how?: Proof) => void;
}

/**
 * The lawyer's form in the browser: lib/lawyer-form-state.ts says what each reply means,
 * lib/lawyer-draft.ts keeps what was typed until the server confirms it. `finding` is the problem
 * answered; without it the form only registers the lawyer. `seen`: both sides of a dispute are on the page. `who` is what the server drew the page for.
 */
export function useLawyerForm({ action, finding, who, seen = false }: { action: LawyerAction; finding?: string; who: Who; seen?: boolean }): LawyerForm {
  const router = useRouter();
  // the id is made when something is first sent or typed, so the server's HTML and ours agree
  const [state, dispatch] = useReducer(reduceForm, who, (w) => initialForm(w, ""));
  const sending = useRef(false);
  const attempt = useRef("");
  const attemptId = useCallback(() => (attempt.current ||= newAttempt()), []);

  // the page was drawn again for someone else: signed in through the profile, or signed out
  const whoKey = JSON.stringify(who);
  const [drawnFor, setDrawnFor] = useState(whoKey);
  if (whoKey !== drawnFor) {
    setDrawnFor(whoKey);
    dispatch({ type: "who", who });
  }

  useEffect(() => {
    let live = true;
    // off the effect's own turn: the first paint is the server's
    queueMicrotask(() => {
      if (!live) return;
      // a phone has no card reader: the file first, unless the lawyer chose otherwise
      const phone = window.matchMedia("(pointer: coarse) and (hover: none)").matches;
      const draft = withDefaultProof(loadDraft(finding, browserStores()), phone);
      if (!draft) return;
      if (draft.attempt) attempt.current = draft.attempt;
      dispatch({ type: "restored", draft });
    });
    // Back from the gateway to a page the browser kept as it was: the form again, not „продължаваме“
    const shown = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      sending.current = false;
      dispatch({ type: "returned" });
    };
    window.addEventListener("pageshow", shown);
    return () => {
      live = false;
      window.removeEventListener("pageshow", shown);
    };
  }, [finding]);

  const take = useCallback(
    (reply: LawyerState, values: LawyerValues) => {
      if (settled(reply)) {
        clearDraft(finding, browserStores());
        attempt.current = "";
      } else {
        const kep: KepFile | undefined =
          reply.status === "kep" ? { token: reply.token, statement: reply.statement, pdf: reply.pdf, code: reply.code, expires: reply.expires } : undefined;
        saveDraft(finding, { values, attempt: attemptId(), kep }, browserStores());
      }
      dispatch({ type: "answered", state: reply });
      if (reply.status === "card") window.location.assign(reply.url);
      if (reply.status === "session-expired") router.refresh();
    },
    [attemptId, finding, router],
  );

  const send = useCallback(
    async (values: LawyerValues, as: Who["as"]) => {
      if (sending.current) return;
      sending.current = true;
      saveDraft(finding, { values, attempt: attemptId() }, browserStores());
      dispatch({ type: "sent", values });
      const r = await callAction(() => action(toForm(values, as !== "lawyer", { finding, as, attempt: attemptId(), seen: seen ? "on" : undefined })));
      sending.current = false;
      if (r.ok) take(r.data, values);
      else dispatch({ type: "failed", reason: r.reason, retryAfter: r.retryAfter });
    },
    [action, attemptId, finding, seen, take],
  );

  return {
    state,
    submit: (el) => {
      const values = editedValues(state.values, new FormData(el), state.who.as !== "lawyer");
      const form = toForm(values, true, { finding });
      const checked = finding ? parseLawyerForm(form, state.who.as !== "lawyer") : parseIdentityForm(form);
      if (!checked.ok) {
        dispatch({ type: "edited", values });
        dispatch({ type: "invalid", errors: checked.errors });
        return;
      }
      void send(values, state.who.as);
    },
    edit: (el, field) => {
      const values = editedValues(state.values, new FormData(el), state.who.as !== "lawyer");
      dispatch({ type: "edited", values, field });
      saveDraft(finding, { values, attempt: attemptId() }, browserStores());
    },
    upload: async (file) => {
      if (state.phase.at !== "sign" || sending.current) return;
      if (!file || file.size === 0) return dispatch({ type: "answered", state: { status: "refused", reason: "no-file" } });
      if (file.size > KEP_MAX_BYTES) return dispatch({ type: "answered", state: { status: "refused", reason: "too-large" } });
      sending.current = true;
      dispatch({ type: "sent" });
      const body = new FormData();
      body.set("t", state.phase.kep.token);
      body.set("file", file);
      const kep = state.phase.kep;
      // the certificate's issuer and the register are asked too: up to a minute
      const r = await call<LawyerState>("/api/lawyer/kep", { method: "POST", body }, { timeoutMs: 60_000 });
      sending.current = false;
      if (!r.ok) return dispatch({ type: "failed", reason: r.reason, retryAfter: r.retryAfter });
      const moved = settled(r.data) || ("kepName" in r.data && r.data.kepName) || ("signedIn" in r.data && r.data.signedIn);
      if (moved) take(r.data, state.values);
      // still at the same file: it stays in the draft
      else {
        saveDraft(finding, { values: state.values, attempt: attemptId(), kep }, browserStores());
        dispatch({ type: "answered", state: r.data });
      }
    },
    newFile: () => void send({ ...state.values, how: "kep" }, state.who.as),
    back: (how) => {
      const values = how ? { ...state.values, how } : state.values;
      saveDraft(finding, { values, attempt: attemptId() }, browserStores());
      dispatch({ type: "back", how });
    },
  };
}
