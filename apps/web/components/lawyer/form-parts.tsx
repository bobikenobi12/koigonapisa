// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Checkbox, FieldError, Input, Select, type FieldIds } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/link";
import { FIELD_ORDER, LAWYER_LIMITS, ROUTES, emailNeeded, firstInvalid, type LawyerErrors } from "@/lib/lawyer";
import type { LawyerValues } from "@/lib/lawyer-draft";
import { CARD_SIGN_IN, FORGET_KEP } from "@/lib/lawyer-form-ids";
import { needsNewFile, type FormState, type Notice, type Who } from "@/lib/lawyer-form-state";
import type { LawyerForm } from "./use-lawyer-form";

const FIELD_ID: Partial<Record<keyof LawyerErrors, string>> = { verdict: "verdict-confirm", reason: "reason-reading" };
const fieldId = (k: keyof LawyerErrors) => FIELD_ID[k] ?? k;

/** Focus an element and bring it into view (no smooth scroll under reduced motion). */
export function focusOn(el: HTMLElement | null, block: ScrollLogicalPosition = "center") {
  if (!el) return;
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block, behavior: still ? "auto" : "smooth" });
  el.focus({ preventScroll: true });
}

const focusField = (k: keyof LawyerErrors | undefined) => k && focusOn(document.getElementById(fieldId(k)));

/** The text of one field's error. */
export function useFieldMessage() {
  const t = useTranslations("lawyers");
  return (k: keyof LawyerErrors, code: string | undefined): string => {
    if (!code) return "";
    if (code === "mismatch") return t("fieldErrors.nameMismatch");
    const required = ["invalid_value", "too_small", "invalid_type", "invalid_union"].includes(code);
    return required && t.has(`fieldErrors.${k}`) ? t(`fieldErrors.${k}` as "fieldErrors.verdict") : t("fieldInvalid");
  };
}

/**
 * One field: label, control, hint, and the error in place of the hint. The ids are the field's own
 * name, because the list of errors and the focus after a refusal go to them (`focusField`).
 */
export function LawyerField({ k, errors, label, hint, children }: { k: keyof LawyerErrors; errors: LawyerErrors; label: ReactNode; hint?: ReactNode; children: (ids: FieldIds) => ReactNode }) {
  const message = useFieldMessage();
  const wrong = errors[k];
  const described = wrong ? `${k}-err` : hint ? `${k}-hint` : undefined;
  return (
    <div>
      <label htmlFor={k} className="mb-1.5 block text-small font-semibold">{label}</label>
      {children({ id: k, ...(described ? { "aria-describedby": described } : {}), ...(wrong ? { "aria-invalid": true as const } : {}) })}
      {wrong ? <FieldError id={`${k}-err`}>{message(k, wrong)}</FieldError> : hint ? <p id={`${k}-hint`} className="mt-1.5 text-small text-ink-2">{hint}</p> : null}
    </div>
  );
}

/** The sentence for a notice (lib/lawyer-form-state.ts Notice). */
export function useNoticeText() {
  const t = useTranslations("lawyers");
  return (n: Notice): string => {
    if (n.key === "refused") return t(`kep.refused.${n.reason}`);
    if (n.key === "declined") return t(`notice.declined.${n.reason}`);
    if (n.key === "rate") return t("notice.rate", { minutes: n.minutes });
    if (n.key === "nameMismatch") return t("notice.nameMismatch", { kep: n.kep, typed: n.typed });
    return t(`notice.${n.key}`);
  };
}

/** A message above the form: `error` when something has to be put right. */
export function AlertBox({ tone = "error", icon = "warn", role = "alert", children }: { tone?: "error" | "plain"; icon?: "warn" | "info"; role?: "alert" | "status"; children: ReactNode }) {
  return (
    <div role={role} className={`flex items-start gap-2.5 rounded-md border px-3.5 py-3 ${tone === "error" ? "border-red bg-red-soft" : "border-line bg-sheet"}`}>
      <Icon name={icon} className={`mt-0.5 !size-5 ${tone === "error" ? "text-red" : ""}`} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** What went wrong and the next step, one box: a notice, or the list of fields to put right. */
export function FormAlert({ state, form, card }: { state: FormState; form: LawyerForm; card: boolean }) {
  const t = useTranslations("lawyers");
  const text = useNoticeText();
  const message = useFieldMessage();
  const { notice, errors, refusals } = state;
  const first = firstInvalid(errors);
  // the first wrong field takes the focus each time a form is refused, here or by the server
  useEffect(() => {
    if (refusals) focusField(first);
    // only when refused, not as the reader corrects the fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refusals]);
  const wrong = FIELD_ORDER.filter((k) => errors[k]);
  if (notice)
    return (
      <AlertBox>
        <p>{text(notice)}</p>
        {notice.key === "sessionExpired" || needsNewFile(notice) ? (
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            {notice.key === "sessionExpired" ? <ButtonLink href="#profil">{t("loginPasskey")}</ButtonLink> : null}
            {notice.key === "sessionExpired" && card ? <Button type="submit" form={CARD_SIGN_IN}>{t("signIn")}</Button> : null}
            {needsNewFile(notice) ? <Button icon="refresh" disabled={state.busy} onClick={form.newFile}>{t("kep.newFile")}</Button> : null}
          </div>
        ) : null}
      </AlertBox>
    );
  if (!wrong.length) return null;
  return (
    <AlertBox>
      <p className="font-semibold">{t("errorInvalid")}</p>
      <ul className="mt-1.5 list-disc pl-5 [&_a]:inline-block [&_a]:py-1">
        {wrong.map((k) => (
          <li key={k}>
            {k === "finding" ? (
              t("notice.gone")
            ) : (
              <TextLink
                href={`#${fieldId(k)}`}
                onClick={(e) => {
                  e.preventDefault();
                  focusField(k);
                }}
              >
                {message(k, errors[k])}
              </TextLink>
            )}
          </li>
        ))}
      </ul>
    </AlertBox>
  );
}

/** A button that reads as a link inside a sentence. */
export function WordButton({ children, ...rest }: { children: ReactNode; type?: "button" | "submit"; form?: string; disabled?: boolean; onClick?: () => void }) {
  return (
    <button type="button" className="cursor-pointer text-left underline decoration-line max-sm:min-h-11 underline-offset-[0.18em] hover:text-blue disabled:cursor-default disabled:text-ink-3" {...rest}>
      {children}
    </button>
  );
}

/** „КЕП на … е приет“, with a way out when it is someone else's (a shared computer). */
export function ProvenLine({ who }: { who: Extract<Who, { as: "proven" }> }) {
  const t = useTranslations("lawyers");
  return (
    <p>
      {t("provenAs", { name: who.name })} <WordButton type="submit" form={FORGET_KEP}>{t("provenOther")}</WordButton>
    </p>
  );
}

/** Name, register, number, email (needed only where no register can be asked), consent. `values` seeds the fields. */
export function IdentityFields({ values, errors }: { values: LawyerValues; errors: LawyerErrors }) {
  const t = useTranslations("lawyers");
  const message = useFieldMessage();
  const needed = emailNeeded(values.route);
  return (
    <div className="grid grid-cols-1 gap-4">
      <LawyerField k="name" errors={errors} label={t("name")}>
        {(ids) => <Input {...ids} name="name" defaultValue={values.name} maxLength={LAWYER_LIMITS.name} autoComplete="name" required />}
      </LawyerField>
      <LawyerField k="route" errors={errors} label={t("route")}>
        {(ids) => (
          <Select {...ids} name="route" defaultValue={values.route ?? ""} required>
            <option value="" disabled>{t("routeChoose")}</option>
            {ROUTES.map((r) => (
              <option key={r} value={r}>{t(`routes.${r}`)}</option>
            ))}
          </Select>
        )}
      </LawyerField>
      <LawyerField k="number" errors={errors} label={t("number")} hint={t("numberHint")}>
        {(ids) => <Input {...ids} name="number" defaultValue={values.number} maxLength={LAWYER_LIMITS.number} autoComplete="off" required />}
      </LawyerField>
      {values.route ? (
        <LawyerField k="email" errors={errors} label={t(needed ? "email" : "emailOptional")} hint={t(needed ? "emailHint" : "emailOptionalHint")}>
          {(ids) => <Input {...ids} name="email" type="email" defaultValue={values.email} maxLength={LAWYER_LIMITS.email} autoComplete="email" required={needed} />}
        </LawyerField>
      ) : null}
      <div>
        <Checkbox name="publicName" defaultChecked={values.publicName === "on"} hint={t("publicNameHint")}>{t("publicName")}</Checkbox>
        <Checkbox id="consent" name="consent" defaultChecked={values.consent === "on"} required aria-invalid={errors.consent ? true : undefined} aria-describedby={errors.consent ? "consent-err" : undefined}>
          {t.rich("consent", { link: (c) => <TextLink href="/za-yuristi#danni" target="_blank">{c}</TextLink> })}
        </Checkbox>
        {errors.consent ? <FieldError id="consent-err">{message("consent", errors.consent)}</FieldError> : null}
      </div>
    </div>
  );
}
