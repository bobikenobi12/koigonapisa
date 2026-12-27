// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Input } from "@alethialabs/ui/input";
import { Label } from "@alethialabs/ui/label";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Link } from "@/i18n/navigation";
import { FIELD_ORDER, LAWYER_LIMITS, ROUTES, emailNeeded, firstInvalid, type LawyerErrors } from "@/lib/lawyer";
import type { LawyerValues } from "@/lib/lawyer-draft";
import { CARD_SIGN_IN, FORGET_KEP } from "@/lib/lawyer-form-ids";
import { needsNewFile, type FormState, type Notice, type Who } from "@/lib/lawyer-form-state";
import type { LawyerForm } from "./use-lawyer-form";

export const BUTTON = "ui-btn ui-btn--primary ui-btn--lg disabled:opacity-50";
export const SECONDARY = "ui-btn ui-btn--secondary disabled:opacity-50";
export const hint = "mt-1 text-[12.5px] text-text-tertiary";
const BOX = "rounded-[var(--radius-md)] border border-border-strong bg-surface-sunken p-4 text-[14px]";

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

export function FieldError({ k, errors }: { k: keyof LawyerErrors; errors: LawyerErrors }) {
  const message = useFieldMessage();
  if (!errors[k]) return null;
  return (
    <p id={`${k}-err`} className="ui-field-error">
      <AlertCircle className="size-3.5 flex-none" aria-hidden="true" />
      {message(k, errors[k])}
    </p>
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
      <div role="alert" className={BOX}>
        <p>{text(notice)}</p>
        {notice.key === "sessionExpired" || needsNewFile(notice) ? (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {notice.key === "sessionExpired" ? <a href="#profil" className={SECONDARY}>{t("loginPasskey")}</a> : null}
            {notice.key === "sessionExpired" && card ? (
              <button type="submit" form={CARD_SIGN_IN} className={SECONDARY}>{t("signIn")}</button>
            ) : null}
            {needsNewFile(notice) ? (
              <button type="button" disabled={state.busy} onClick={form.newFile} className={SECONDARY}>{t("kep.newFile")}</button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  if (!wrong.length) return null;
  return (
    <div role="alert" className="rounded-[var(--radius-md)] border-2 border-text-primary bg-surface p-4 text-[14px]">
      <p className="flex items-center gap-2 font-medium">
        <AlertCircle className="size-4 flex-none" aria-hidden="true" />
        {t("errorInvalid")}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-6">
        {wrong.map((k) => (
          <li key={k}>
            {k === "finding" ? (
              t("notice.gone")
            ) : (
              <a
                href={`#${fieldId(k)}`}
                className="mc-link"
                onClick={(e) => {
                  e.preventDefault();
                  focusField(k);
                }}
              >
                {message(k, errors[k])}
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** „КЕП на … е приет“, with a way out when it is someone else's (a shared computer). */
export function ProvenLine({ who }: { who: Extract<Who, { as: "proven" }> }) {
  const t = useTranslations("lawyers");
  return (
    <p className="text-[14px]">
      {t("provenAs", { name: who.name })}{" "}
      <button type="submit" form={FORGET_KEP} className="mc-link">{t("provenOther")}</button>
    </p>
  );
}

/** Name, register, number, email (needed only where no register can be asked), consent. `values` seeds the fields. */
export function IdentityFields({ values, errors }: { values: LawyerValues; errors: LawyerErrors }) {
  const t = useTranslations("lawyers");
  const needed = emailNeeded(values.route);
  const err = (k: keyof LawyerErrors) => <FieldError k={k} errors={errors} />;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="name">{t("name")}</Label>
          <Input id="name" name="name" defaultValue={values.name} maxLength={LAWYER_LIMITS.name} autoComplete="name" required aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? "name-err" : undefined} className="mt-1.5" />
          {err("name")}
        </div>
        <div>
          <Label htmlFor="route">{t("route")}</Label>
          <select
            id="route"
            name="route"
                defaultValue={values.route ?? ""}
                required
            aria-invalid={errors.route ? true : undefined}
            aria-describedby={errors.route ? "route-err" : undefined}
            className="mt-1.5 h-9 w-full rounded-md border border-input bg-transparent px-3 text-[14px]"
          >
            <option value="" disabled>{t("routeChoose")}</option>
            {ROUTES.map((r) => (
              <option key={r} value={r}>{t(`routes.${r}`)}</option>
            ))}
          </select>
          {err("route")}
        </div>
        <div>
          <Label htmlFor="number">{t("number")}</Label>
          <Input id="number" name="number" defaultValue={values.number} maxLength={LAWYER_LIMITS.number} required aria-invalid={errors.number ? true : undefined} aria-describedby={`number-hint${errors.number ? " number-err" : ""}`} className="mt-1.5 font-mono" />
          <p id="number-hint" className={hint}>{t("numberHint")}</p>
          {err("number")}
        </div>
        {values.route ? (
          <div>
            <Label htmlFor="email">{t(needed ? "email" : "emailOptional")}</Label>
            <Input id="email" name="email" type="email" defaultValue={values.email} maxLength={LAWYER_LIMITS.email} autoComplete="email" required={needed} aria-invalid={errors.email ? true : undefined} aria-describedby={`email-hint${errors.email ? " email-err" : ""}`} className="mt-1.5" />
            <p id="email-hint" className={hint}>{t(needed ? "emailHint" : "emailOptionalHint")}</p>
            {err("email")}
          </div>
        ) : null}
      </div>
      <label className="flex cursor-pointer items-start gap-2 text-[14px]">
        <input type="checkbox" name="publicName" defaultChecked={values.publicName === "on"} className="mt-1 accent-[var(--ink)]" />
        <span>
          {t("publicName")}
          <span className="block text-[12.5px] text-text-tertiary">{t("publicNameHint")}</span>
        </span>
      </label>
      <div className="ui-field-group" data-invalid={Boolean(errors.consent)}>
        <label className="flex cursor-pointer items-start gap-2 text-[14px]">
          <input id="consent" type="checkbox" name="consent" defaultChecked={values.consent === "on"} required aria-invalid={errors.consent ? true : undefined} aria-describedby={errors.consent ? "consent-err" : undefined} className="mt-1 accent-[var(--ink)]" />
          <span>
            {t("consent")}{" "}
            <Link href="/za-yuristi#danni" className="mc-link">{t("privacyLink")}</Link>
          </span>
        </label>
        {err("consent")}
      </div>
    </>
  );
}
