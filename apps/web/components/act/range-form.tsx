// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";

/**
 * Two days to compare: a GET form, so the answer has an address and the form works without
 * JavaScript. With it the button waits while the answer is on its way, once per press.
 */
export function RangeForm({ action, text, from, to, min, max, errorFrom, errorTo }: { action: string; /** Only this provision (its address in the act), not the whole act. */ text?: string; from?: string; to?: string; min: string; max: string; errorFrom?: string; errorTo?: string }) {
  const t = useTranslations("changes");
  const [busy, setBusy] = useState(false);
  // back from the answer: the browser may show this page as it was left
  useEffect(() => {
    const done = () => setBusy(false);
    addEventListener("pageshow", done);
    return () => removeEventListener("pageshow", done);
  }, []);
  return (
    <div className="@container print:hidden">
      <form method="get" action={action} onSubmit={(e) => (busy ? e.preventDefault() : setBusy(true))} className="grid grid-cols-2 items-start gap-x-3 gap-y-4 sm:flex sm:flex-wrap">
        {text ? <input type="hidden" name="tekst" value={text} /> : null}
        <DateField label={t("fromLabel")} error={errorFrom} name="ot" required defaultDay={from} min={min} max={max} />
        <DateField label={t("toLabel")} error={errorTo} name="do" required defaultDay={to} min={min} max={max} />
        {/* beside the fields where there is room for the three: level with them, not with their labels */}
        <div className="col-span-2 @xl:mt-[1.75rem]"><Button type="submit" variant="primary" state={busy ? "pending" : "idle"} stateLabel={t("comparing")}>{t("compare")}</Button></div>
      </form>
    </div>
  );
}
