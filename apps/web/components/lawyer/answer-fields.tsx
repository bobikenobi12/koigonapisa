// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Label } from "@alethialabs/ui/label";
import { Textarea } from "@alethialabs/ui/textarea";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { LAWYER_LIMITS, REASONS, type LawyerErrors } from "@/lib/lawyer";
import type { LawyerValues } from "@/lib/lawyer-draft";
import { FieldError, hint } from "./form-parts";

export const choice =
  "flex cursor-pointer items-center gap-2 rounded-sm border border-input px-4 py-2.5 text-[15px] has-[:checked]:border-text-primary has-[:checked]:bg-surface-muted";

/** „Какво сме сбъркали?“: one reason, asked only after „Не, работи“. `keys`: the digits that choose. */
export function ReasonFields({ values, errors, keys = false }: { values: LawyerValues; errors: LawyerErrors; keys?: boolean }) {
  const t = useTranslations("lawyers");
  return (
    <fieldset aria-describedby={errors.reason ? "reason-err" : undefined} className="ui-field-group" data-invalid={Boolean(errors.reason)}>
      <legend className="text-[15px] font-medium">{t("reasonTitle")}</legend>
      <div className="mt-3 flex flex-wrap gap-2">
        {REASONS.map((r, i) => (
          <label key={r} className={choice}>
            <input id={`reason-${r}`} type="radio" name="reason" value={r} defaultChecked={values.reason === r} required className="accent-[var(--ink)]" />
            {t(`reasons.${r}`)}
            {keys ? <kbd aria-hidden="true" className="font-mono text-[12px] text-text-tertiary">{i + 1}</kbd> : null}
          </label>
        ))}
      </div>
      <FieldError k="reason" errors={errors} />
    </fieldset>
  );
}

/** The public note. `asked`: „Друго“ needs it, so it is not optional there. */
export function NoteField({ values, errors, asked }: { values: LawyerValues; errors: LawyerErrors; asked: boolean }) {
  const t = useTranslations("lawyers");
  return (
    <div>
      <Label htmlFor="note">{t(asked ? "noteAsked" : "note")}</Label>
      <Textarea id="note" name="note" defaultValue={values.note} maxLength={LAWYER_LIMITS.note} rows={3} required={asked} aria-invalid={errors.note ? true : undefined} aria-describedby={`note-hint${errors.note ? " note-err" : ""}`} className="mt-1.5" />
      <p id="note-hint" className={hint}>{t("noteHint")}</p>
      <FieldError k="note" errors={errors} />
    </div>
  );
}

/** A conflict of interest is declared only when there is one: the answer is then kept and not counted. */
export function ConflictField({ values }: { values: LawyerValues }) {
  const t = useTranslations("lawyers");
  return (
    <label className="flex cursor-pointer items-start gap-2 text-[14px]">
      <input type="checkbox" name="conflict" defaultChecked={values.conflict === "on"} aria-describedby="conflict-hint" className="mt-1 accent-[var(--ink)]" />
      <span>
        {t("conflict")}
        <span id="conflict-hint" className="block text-[12.5px] text-text-tertiary">{t("conflictHint")}</span>
      </span>
    </label>
  );
}

/** What most answers do without, folded; open when there is something in it. */
export function MoreFields({ values, errors, note }: { values: LawyerValues; errors: LawyerErrors; note: boolean }) {
  const t = useTranslations("lawyers");
  // as it was when drawn: emptying a field must not fold it away
  const [open] = useState(Boolean((note && values.note) || values.conflict));
  return (
    <details open={open}>
      <summary className="flex min-h-11 w-fit cursor-pointer items-center text-[14px]">{t(note ? "more" : "moreConflict")}</summary>
      <div className="mt-3 space-y-5">
        {note ? <NoteField values={values} errors={errors} asked={false} /> : null}
        <ConflictField values={values} />
      </div>
    </details>
  );
}
