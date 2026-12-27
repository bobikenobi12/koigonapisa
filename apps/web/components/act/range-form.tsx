// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DateInput, Field } from "@/components/ui/field";

/**
 * Two days to compare: a GET form, so the answer has an address and the form works without
 * JavaScript. With it the button waits while the answer is on its way, once per press.
 */
export function RangeForm({ action, from, to, min, max, errorFrom, errorTo }: { action: string; from?: string; to?: string; min: string; max: string; errorFrom?: string; errorTo?: string }) {
  const t = useTranslations("changes");
  const [busy, setBusy] = useState(false);
  // back from the answer: the browser may show this page as it was left
  useEffect(() => {
    const done = () => setBusy(false);
    addEventListener("pageshow", done);
    return () => removeEventListener("pageshow", done);
  }, []);
  return (
    <form method="get" action={action} onSubmit={(e) => (busy ? e.preventDefault() : setBusy(true))} className="grid grid-cols-2 items-start gap-x-3 gap-y-4 sm:flex sm:flex-wrap print:hidden [&_input]:w-full [&_input]:min-w-0">
      <Field label={t("fromLabel")} error={errorFrom}>{(f) => <DateInput {...f} name="ot" required defaultValue={from} min={min} max={max} />}</Field>
      <Field label={t("toLabel")} error={errorTo}>{(f) => <DateInput {...f} name="do" required defaultValue={to} min={min} max={max} />}</Field>
      <div className="col-span-2 self-end"><Button type="submit" variant="primary" state={busy ? "pending" : "idle"} stateLabel={t("comparing")}>{t("compare")}</Button></div>
    </form>
  );
}
