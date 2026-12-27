// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Label } from "@alethialabs/ui/label";
import { Textarea } from "@alethialabs/ui/textarea";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type { ApproveState } from "@/app/[locale]/za-yuristi/actions";
import { callAction } from "@/lib/api-client";
import { DECLINE_REASONS, LAWYER_LIMITS } from "@/lib/lawyer";
import { choice } from "./answer-fields";
import { BUTTON, SECONDARY } from "./form-parts";

type Action = (form: FormData) => Promise<ApproveState>;

/**
 * The maintainer's decision on a lawyer who waits: the emailed token goes back with „approve“ or
 * with a reason. A POST, so link scanners in mail clients that open every link change nothing.
 * Pressing again after a failure is safe: only what is missing is done (actions.ts).
 */
export function DecideForm({ approve, decline, token, hasEmail }: { approve: Action; decline: Action; token: string; hasEmail: boolean }) {
  const t = useTranslations("lawyers.approve");
  const tl = useTranslations("lawyers");
  const [state, setState] = useState<ApproveState | { status: "unsure" }>({ status: "idle" });
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState<string>();
  const sending = useRef(false);

  if (state.status === "approved" || state.status === "declined") {
    return (
      <div role="status" className="mc-panel space-y-2 p-6">
        <p>{state.status === "declined" ? t("declined", { id: state.id }) : t(state.now ? "doneNow" : "doneLater", { id: state.id })}</p>
        <p className="text-[14px] text-text-secondary">{t(`mail.${state.mail}`)}</p>
        {state.status === "approved" ? <a className="mc-link inline-block" href={state.url}>{tl("filedLink")}</a> : null}
      </div>
    );
  }

  const send = async (action: Action, extra?: HTMLFormElement) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    const form = extra ? new FormData(extra) : new FormData();
    form.set("t", token);
    const r = await callAction(() => action(form));
    sending.current = false;
    setBusy(false);
    setState(r.ok ? r.data : { status: "unsure" });
  };
  const problem =
    state.status === "expired" ? t("expired")
    : state.status === "revoked" ? t("revoked")
    : state.status === "already-approved" ? t("already")
    : state.status === "no-reason" ? t("noReason")
    : state.status === "idle" ? undefined
    : t("failed");

  return (
    <div className="space-y-6">
      {problem ? <p role="alert">{problem}</p> : null}
      <button type="button" disabled={busy} onClick={() => void send(approve)} className={BUTTON}>
        {busy ? tl("submitting") : t("yes")}
      </button>
      <details>
        <summary className="flex min-h-11 w-fit cursor-pointer items-center">{t("no")}</summary>
        <form
          action={() => {}}
          onSubmit={(e) => {
            e.preventDefault();
            void send(decline, e.currentTarget);
          }}
          className="mt-3 space-y-4"
        >
          <fieldset>
            <legend className="text-[15px] font-medium">{t("why")}</legend>
            <div className="mt-3 flex flex-wrap gap-2">
              {DECLINE_REASONS.map((r) => (
                <label key={r} className={choice}>
                  <input type="radio" name="reason" value={r} required onChange={() => setReason(r)} className="accent-[var(--ink)]" />
                  {t(`reasons.${r}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <Label htmlFor="decline-note">{t(reason === "other" ? "noteAsked" : "note")}</Label>
            <Textarea id="decline-note" name="note" rows={3} maxLength={LAWYER_LIMITS.note} required={reason === "other"} className="mt-1.5" />
          </div>
          <p className="text-[13px] text-text-secondary">{t(hasEmail ? "willMail" : "noMail")}</p>
          <button type="submit" disabled={busy} className={SECONDARY}>{busy ? tl("submitting") : t("decline")}</button>
        </form>
      </details>
    </div>
  );
}
