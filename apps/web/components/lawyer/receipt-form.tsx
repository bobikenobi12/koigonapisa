// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Input } from "@alethialabs/ui/input";
import { Label } from "@alethialabs/ui/label";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type { ReceiptState } from "@/app/[locale]/za-yuristi/actions";
import { callAction, waitMinutes } from "@/lib/api-client";
import { LAWYER_LIMITS } from "@/lib/lawyer";
import { SECONDARY, hint } from "./form-parts";

/** Today's answers by email, only when asked for; the address is used for that one letter. */
export function ReceiptForm({ action }: { action: (form: FormData) => Promise<ReceiptState> }) {
  const t = useTranslations("lawyers.receipt");
  const tl = useTranslations("lawyers");
  const [state, setState] = useState<ReceiptState>({ status: "idle" });
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  if (state.status === "sent") return <p role="status">{t("sent")}</p>;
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
      }}
      className="space-y-2"
      noValidate
    >
      <Label htmlFor="receipt-email">{t("label")}</Label>
      <div className="flex flex-wrap gap-2">
        <Input id="receipt-email" name="email" type="email" autoComplete="email" required maxLength={LAWYER_LIMITS.email} aria-invalid={state.status === "invalid" ? true : undefined} aria-describedby="receipt-hint" className="max-w-xs" />
        <button type="submit" disabled={busy} className={SECONDARY}>{busy ? tl("submitting") : t("send")}</button>
      </div>
      <p id="receipt-hint" className={hint}>{t("hint")}</p>
      {state.status === "idle" ? null : (
        <p role="alert" className="text-[14px]">
          {state.status === "rate-limited" ? tl("notice.rate", { minutes: waitMinutes(state.retryAfter, 60) }) : t(state.status)}
        </p>
      )}
    </form>
  );
}
