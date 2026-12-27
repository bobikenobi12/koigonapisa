// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import type { ApproveState } from "@/app/[locale]/za-yuristi/actions";
import { callAction } from "@/lib/api-client";

/**
 * The maintainer's approval: one button that sends the emailed token back. A POST, so link
 * scanners in mail clients that open every link change nothing. Pressing again after a failure is
 * safe: the server files only what is missing (actions.ts approveLawyer).
 */
export function TokenButton({ action, token, label }: { action: (form: FormData) => Promise<ApproveState>; token: string; label: string }) {
  const t = useTranslations("lawyers");
  const [state, setState] = useState<ApproveState | { status: "unsure" }>({ status: "idle" });
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  if (state.status === "approved") {
    return (
      <div role="status" className="mc-panel p-6">
        <p>{t("approveDone", { id: state.id })}</p>
        <a className="mc-link mt-2 inline-block" href={state.url}>{t("filedLink")}</a>
      </div>
    );
  }
  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    const form = new FormData();
    form.set("t", token);
    const r = await callAction(() => action(form));
    sending.current = false;
    setBusy(false);
    setState(r.ok ? r.data : { status: "unsure" });
  };
  return (
    <div className="space-y-4">
      {state.status === "expired" ? <p role="alert">{t("approveExpired")}</p> : null}
      {state.status === "upstream-error" || state.status === "unsure" ? <p role="alert">{t("approveFailed")}</p> : null}
      <button type="button" disabled={busy} onClick={() => void send()} className="ui-btn ui-btn--primary ui-btn--lg disabled:opacity-50">
        {busy ? t("submitting") : label}
      </button>
    </div>
  );
}
