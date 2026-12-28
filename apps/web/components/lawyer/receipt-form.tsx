// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import type { ReceiptState } from "@/app/[locale]/za-yuristi/actions";
import { callAction, waitMinutes } from "@/lib/api-client";
import { LAWYER_LIMITS } from "@/lib/lawyer";
import { AlertBox, focusOn } from "./form-parts";

/** Today's answers by email, only when asked for; the address is used for that one letter. */
export function ReceiptForm({ action }: { action: (form: FormData) => Promise<ReceiptState> }) {
  const t = useTranslations("lawyers.receipt");
  const tl = useTranslations("lawyers");
  const [state, setState] = useState<ReceiptState>({ status: "idle" });
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  if (state.status === "sent") return <p role="status" className="flex items-center gap-2"><Icon name="check" className="text-blue" /><span>{t("sent")} {tl("mailHint")}</span></p>;
  const invalid = state.status === "invalid";
  return (
    <form
      action={() => {}}
      onSubmit={async (e) => {
        e.preventDefault();
        if (sending.current) return;
        sending.current = true;
        setBusy(true);
        const form = new FormData(e.currentTarget);
        const r = await callAction(() => action(form));
        sending.current = false;
        setBusy(false);
        setState(r.ok ? r.data : { status: "failed" });
        if (r.ok && r.data.status === "invalid") focusOn(document.getElementById("receipt-email"));
      }}
      className="grid max-w-[30rem] grid-cols-1 gap-3"
      noValidate
    >
      <div>
        <label htmlFor="receipt-email" className="mb-1.5 block text-small font-semibold">{t("label")}</label>
        <div className="flex flex-wrap gap-2.5">
          <Input id="receipt-email" name="email" type="email" autoComplete="email" required maxLength={LAWYER_LIMITS.email} aria-invalid={invalid ? true : undefined} aria-describedby={invalid ? "receipt-err" : "receipt-hint"} className="min-w-0 flex-1 basis-56" />
          <Button type="submit" state={busy ? "pending" : "idle"} stateLabel={tl("submitting")}>{t("send")}</Button>
        </div>
        {invalid ? <FieldError id="receipt-err">{t("invalid")}</FieldError> : <p id="receipt-hint" className="mt-1.5 text-small text-ink-2">{t("hint")}</p>}
      </div>
      {state.status === "idle" || invalid ? null : (
        <AlertBox>{state.status === "rate-limited" ? tl("notice.rate", { minutes: waitMinutes(state.retryAfter, 60) }) : t(state.status)}</AlertBox>
      )}
    </form>
  );
}
