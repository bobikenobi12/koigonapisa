// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Checkbox, FieldError, Radio } from "@/components/ui/field";
import { Kbd } from "@/components/ui/a11y";
import { Disclosure } from "@/components/ui/navigation";
import { Textarea } from "@/components/ui/textarea";
import { LAWYER_LIMITS, REASONS, type LawyerErrors } from "@/lib/lawyer";
import type { LawyerValues } from "@/lib/lawyer-draft";
import { LawyerField, useFieldMessage } from "./form-parts";

/** Digits are shown only where there is a keyboard: a mouse or a trackpad. */
export const KEY_HINT = "hidden sm:[@media(hover:hover)_and_(pointer:fine)]:inline-block";

/** „Къде е грешката ни?“: one reason, asked only after „Препратката работи“. `keys`: the digits that choose. */
export function ReasonFields({ values, errors, keys = false }: { values: LawyerValues; errors: LawyerErrors; keys?: boolean }) {
  const t = useTranslations("lawyers");
  const message = useFieldMessage();
  return (
    <fieldset aria-describedby={errors.reason ? "reason-err" : undefined} className="min-w-0">
      <legend className="mb-2 font-semibold">{t("reasonTitle")}</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {REASONS.map((r, i) => (
          <Radio key={r} box id={`reason-${r}`} name="reason" value={r} defaultChecked={values.reason === r} required aria-invalid={errors.reason ? true : undefined}>
            {t(`reasons.${r}`)}
            {keys ? <span className={`ml-2 ${KEY_HINT}`} aria-hidden="true"><Kbd>{i + 1}</Kbd></span> : null}
          </Radio>
        ))}
      </div>
      {errors.reason ? <FieldError id="reason-err">{message("reason", errors.reason)}</FieldError> : null}
    </fieldset>
  );
}

/** The public note. `asked`: „Друго“ needs it, so it is not optional there. */
export function NoteField({ values, errors, asked }: { values: LawyerValues; errors: LawyerErrors; asked: boolean }) {
  const t = useTranslations("lawyers");
  return (
    <LawyerField k="note" errors={errors} label={t(asked ? "noteAsked" : "note")} hint={t("noteHint")}>
      {(ids) => <Textarea {...ids} name="note" defaultValue={values.note} maxLength={LAWYER_LIMITS.note} rows={3} required={asked} />}
    </LawyerField>
  );
}

/** A conflict of interest is declared only when there is one: the answer is then kept and not counted. */
export function ConflictField({ values }: { values: LawyerValues }) {
  const t = useTranslations("lawyers");
  return <Checkbox name="conflict" defaultChecked={values.conflict === "on"} hint={t("conflictHint")}>{t("conflict")}</Checkbox>;
}

/** What most answers do without, folded; open when there is something in it. */
export function MoreFields({ values, errors, note }: { values: LawyerValues; errors: LawyerErrors; note: boolean }) {
  const t = useTranslations("lawyers");
  // as it was when drawn: emptying a field must not fold it away
  const [open] = useState(Boolean((note && values.note) || values.conflict));
  return (
    <Disclosure open={open} summary={t(note ? "more" : "moreConflict")}>
      <div className="grid grid-cols-1 gap-4">
        {note ? <NoteField values={values} errors={errors} asked={false} /> : null}
        <ConflictField values={values} />
      </div>
    </Disclosure>
  );
}
