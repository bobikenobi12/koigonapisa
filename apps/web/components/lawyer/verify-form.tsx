// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { Label } from "@alethialabs/ui/label";
import { Textarea } from "@alethialabs/ui/textarea";
import { useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { CLASSIFICATIONS, LAWYER_LIMITS, LAWYER_VERDICTS } from "@/lib/lawyer";
import type { FormState, Who } from "@/lib/lawyer-form-state";
import { BUTTON, FieldError, FormAlert, IdentityFields, ProvenLine, SECONDARY, focusOn, hint } from "./form-parts";
import { KepStep } from "./kep-step";
import { useLawyerForm, type LawyerAction, type LawyerForm } from "./use-lawyer-form";

const choice =
  "flex cursor-pointer items-center gap-2 rounded-sm border border-input px-4 py-2.5 text-[15px] has-[:checked]:border-text-primary has-[:checked]:bg-surface-muted";

/** A finished step takes the form's place: it takes the focus too, or a screen reader is left nowhere. */
export function Result({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => focusOn(box.current), []);
  return (
    <div ref={box} role="status" tabIndex={-1} className="mc-panel scroll-mt-20 p-6 focus:outline-none">
      {children}
    </div>
  );
}

/**
 * „Вярно / Невярно / Не мога да преценя“ with an optional note and legal reading. A lawyer who is
 * not signed in also says who they are, and proves it with a КЕП-signed statement (step 2, KepStep)
 * or with a card through the КЕП gateway; a КЕП accepted a moment ago (`who.as: proven`) is not
 * asked for again. The form checks itself before sending (the same parser as the server). What each
 * reply means is in lib/lawyer-form-state.ts; what was typed stays in the browser until the server
 * confirms it (use-lawyer-form.ts).
 */
export function LawyerVerifyForm({
  action,
  finding,
  who,
  nextHref,
  card = false,
  account,
}: {
  action: LawyerAction;
  finding: string;
  /** Who the server drew the page for. */
  who: Who;
  nextHref?: string;
  /** Whether the card route (the КЕП gateway, lib/kep-tls.ts) is configured. */
  card?: boolean;
  /** The signed-in reader's account, which the КЕП will join. */
  account?: string;
}) {
  const t = useTranslations("lawyers");
  const form = useLawyerForm({ action, finding, who });
  const { state } = form;
  const { phase } = state;

  if (phase.at === "filed") {
    return (
      <Result>
        <p>{phase.number ? t("filed", { number: phase.number }) : t("filedPlain")}</p>
        {phase.id ? <p className="mt-2 text-[14px] text-text-secondary">{t("kep.done", { id: phase.id })}</p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-4">
          {nextHref ? <Link href={nextHref} className={BUTTON}>{t("next")}</Link> : null}
          {phase.url ? <a href={phase.url} className="mc-link">{t("filedLink")}</a> : null}
        </div>
      </Result>
    );
  }
  if (phase.at === "pending") {
    return (
      <Result>
        <p>{t("kep.pending")}</p>
        <p className="mt-2 text-[14px] text-text-secondary">{phase.email ? t("kep.pendingEmail") : t("kep.pendingNoEmail")}</p>
      </Result>
    );
  }
  if (phase.at === "sign") return <KepStep kep={phase.kep} form={form} />;
  if (phase.at === "card") {
    return (
      <Result>
        <p>{t("cardGoing")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <a href={phase.url} className={BUTTON}>{t("cardOpen")}</a>
          <button type="button" onClick={() => form.back("kep")} className={SECONDARY}>{t("cardToFile")}</button>
          <button type="button" onClick={() => form.back()} className="mc-link text-[14px]">{t("backToAnswer")}</button>
        </div>
      </Result>
    );
  }
  return <VerdictFields key={state.version} state={state} form={form} finding={finding} card={card} account={account} />;
}

function VerdictFields({ state, form, finding, card, account }: { state: FormState; form: LawyerForm; finding: string; card: boolean; account?: string }) {
  const t = useTranslations("lawyers");
  const { values, errors, who, busy } = state;
  const how = values.how === "kep" || !card ? "kep" : "card";
  return (
    <form
      // a function, so that a submit before the page is ready waits for it instead of putting the text in the address
      action={() => {}}
      onSubmit={(e) => {
        e.preventDefault();
        form.submit(e.currentTarget);
      }}
      onChange={(e) => form.edit(e.currentTarget, (e.target as unknown as HTMLInputElement).name)}
      className="space-y-7"
      noValidate
    >
      <FormAlert state={state} form={form} card={card} />
      <input type="hidden" name="finding" value={finding} />

      <fieldset aria-describedby={errors.verdict ? "verdict-err" : undefined} className="ui-field-group" data-invalid={Boolean(errors.verdict)}>
        <legend className="text-[15px] font-medium">{t("answerTitle")}</legend>
        <div className="mt-3 flex flex-wrap gap-2">
          {LAWYER_VERDICTS.map((v) => (
            <label key={v} className={choice}>
              <input id={`verdict-${v}`} type="radio" name="verdict" value={v} defaultChecked={values.verdict === v} required className="accent-[var(--ink)]" />
              {t(`verdict.${v}`)}
            </label>
          ))}
        </div>
        <FieldError k="verdict" errors={errors} />
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div>
          <Label htmlFor="classification">{t("classification")}</Label>
          <select
            id="classification"
            name="classification"
            defaultValue={values.classification ?? ""}
            className="mt-1.5 h-9 w-full rounded-md border border-input bg-transparent px-3 text-[14px]"
          >
            <option value="">{t("classificationNone")}</option>
            {CLASSIFICATIONS.map((c) => (
              <option key={c} value={c}>{t(`classifications.${c}`)}</option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="note">{t("note")}</Label>
          <Textarea id="note" name="note" defaultValue={values.note} maxLength={LAWYER_LIMITS.note} rows={3} aria-describedby="note-hint" className="mt-1.5" />
          <p id="note-hint" className={hint}>{t("noteHint")}</p>
        </div>
      </div>

      <label className="flex cursor-pointer items-start gap-2 text-[14px]">
        <input type="checkbox" name="conflict" defaultChecked={values.conflict === "on"} aria-describedby="conflict-hint" className="mt-1 accent-[var(--ink)]" />
        <span>
          {t("conflict")}
          <span id="conflict-hint" className="block text-[12.5px] text-text-tertiary">{t("conflictHint")}</span>
        </span>
      </label>

      {who.as === "lawyer" ? (
        <p className="text-[13px] text-text-secondary">
          {t("signedIn", { id: who.id })} {who.verified ? null : t("notVerified")}
        </p>
      ) : (
        <fieldset className="space-y-4 border-t border-border pt-6">
          <legend className="sr-only">{t("identityTitle")}</legend>
          <div>
            <p className="text-[15px] font-medium">{t("identityTitle")}</p>
            <p className={hint}>{t("identityLede")}</p>
            {account ? <p className="mt-1 text-[13px]">{t("joinAccount", { id: account })}</p> : null}
          </div>
          {who.as === "proven" ? <ProvenLine who={who} /> : null}
          {who.as === "new" ? <input type="hidden" name="how" value={how} /> : null}
          {who.as === "new" && card ? (
            <fieldset>
              <legend className="text-[14px] font-medium">{t("proofTitle")}</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {(["card", "kep"] as const).map((p) => (
                  <label key={p} className={`${choice} items-start`}>
                    <input type="radio" name="proof" value={p} defaultChecked={how === p} className="mt-1 accent-[var(--ink)]" />
                    <span>
                      {t(`proofs.${p}`)}
                      <span className="block text-[12.5px] text-text-tertiary">{t(`proofHints.${p}`)}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <IdentityFields values={values} errors={errors} />
        </fieldset>
      )}

      <div>
        {who.as === "new" && how === "kep" ? <p className="mb-3 text-[13px] text-text-secondary">{t("kepNext")}</p> : null}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button type="submit" disabled={busy} className={BUTTON}>
            {busy ? t("submitting") : who.as !== "new" ? t("submit") : how === "card" ? t("submitCard") : t("submitKep")}
          </button>
        </div>
      </div>
    </form>
  );
}
