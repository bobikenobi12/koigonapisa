// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceGroup, Radio } from "@/components/ui/field";
import { TextLink } from "@/components/ui/link";
import { Disclosure } from "@/components/ui/navigation";
import { Textarea } from "@/components/ui/textarea";
import type { ApproveState } from "@/app/[locale]/za-yuristi/actions";
import { callAction } from "@/lib/api-client";
import { DECLINE_REASONS, LAWYER_LIMITS } from "@/lib/lawyer";
import { AlertBox } from "./form-parts";
import { Result } from "./verify-form";
import { Whole } from "@/components/ui/whole";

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
  const [busy, setBusy] = useState<"yes" | "no">();
  const [reason, setReason] = useState<string>();
  const sending = useRef(false);

  if (state.status === "approved" || state.status === "declined") {
    return (
      <Result icon={state.status === "approved" ? "check" : "close"}>
        <p><Whole>{state.status === "declined" ? t("declined", { id: state.id }) : t(state.now ? "doneNow" : "doneLater", { id: state.id })}</Whole></p>
        <p className="mt-1.5 text-ink-2">{t(`mail.${state.mail}`)}</p>
        {state.status === "approved" ? <p className="mt-3"><TextLink href={state.url}>{tl("filedLink")}</TextLink></p> : null}
      </Result>
    );
  }

  const send = async (which: "yes" | "no", action: Action, extra?: HTMLFormElement) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(which);
    const form = extra ? new FormData(extra) : new FormData();
    form.set("t", token);
    const r = await callAction(() => action(form));
    sending.current = false;
    setBusy(undefined);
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
    <div className="grid grid-cols-1 gap-5">
      {problem ? <AlertBox>{problem}</AlertBox> : null}
      <div>
        <Button variant="primary" size="lg" icon="check" disabled={busy === "no"} state={busy === "yes" ? "pending" : "idle"} stateLabel={tl("submitting")} onClick={() => void send("yes", approve)}>{t("yes")}</Button>
      </div>
      <Disclosure summary={t("no")} open={state.status === "no-reason" || undefined}>
        <form
          action={() => {}}
          onSubmit={(e) => {
            e.preventDefault();
            void send("no", decline, e.currentTarget);
          }}
          className="grid grid-cols-1 gap-4"
        >
          <ChoiceGroup legend={t("why")}>
            {DECLINE_REASONS.map((r) => (
              <Radio key={r} name="reason" value={r} required onChange={() => setReason(r)}>{t(`reasons.${r}`)}</Radio>
            ))}
          </ChoiceGroup>
          <div>
            <label htmlFor="decline-note" className="mb-1.5 block text-small font-semibold">{t(reason === "other" ? "noteAsked" : "note")}</label>
            <Textarea id="decline-note" name="note" rows={3} maxLength={LAWYER_LIMITS.note} required={reason === "other"} />
          </div>
          <p className="text-small text-ink-2">{t(hasEmail ? "willMail" : "noMail")}</p>
          <div>
            <Button type="submit" variant="danger" size="lg" disabled={busy === "yes"} state={busy === "no" ? "pending" : "idle"} stateLabel={tl("submitting")}>{t("decline")}</Button>
          </div>
        </form>
      </Disclosure>
    </div>
  );
}
