// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { LAWYER_VERDICTS } from "@/lib/lawyer";
import type { FormState, Who } from "@/lib/lawyer-form-state";
import { MoreFields, NoteField, ReasonFields, choice } from "./answer-fields";
import { BUTTON, FieldError, FormAlert, IdentityFields, ProvenLine, SECONDARY, focusOn, hint } from "./form-parts";
import { KepStep } from "./kep-step";
import { PendingNote } from "./pending-note";
import { QuickAnswer, type QuickProps } from "./quick-answer";
import { useStanding } from "./standing";
import { useLawyerForm, type LawyerAction, type LawyerForm } from "./use-lawyer-form";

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
 * „Да, не работи / Не, работи / Не мога да преценя“. A signed-in lawyer answers with one tap (`quick`,
 * QuickAnswer). Anyone else chooses an answer first, then says who they are, and proves it with a КЕП-signed statement (step 2, KepStep)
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
  quick,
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
  /** What a signed-in lawyer's one-tap answer needs. */
  quick: QuickProps;
}) {
  const t = useTranslations("lawyers");
  const standing = useStanding();
  const form = useLawyerForm({ action, finding, who, seen: quick.seen });
  const { state } = form;
  const { phase } = state;

  if (phase.at === "filed") {
    return (
      <Result>
        <p>{t("filedPlain")} {standing(phase.standing)}</p>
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
        <PendingNote mail={phase.mail} number={phase.ref} />
      </Result>
    );
  }
  if (phase.at === "waiting") {
    return (
      <Result>
        <p>{t("kep.waiting", { ref: phase.ref })}</p>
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
  // one tap, unless this form still has something to say (signed in a moment ago, the answer not filed)
  if (who.as === "lawyer" && state.who.as === "lawyer" && !state.busy && !state.notice && !Object.keys(state.errors).length) return <QuickAnswer {...quick} />;
  return <VerdictFields key={state.version} state={state} form={form} finding={finding} card={card} account={account} />;
}

/** The whole form, for whoever is not signed in as a lawyer yet. */
export function VerdictFields({ state, form, finding, card, account }: { state: FormState; form: LawyerForm; finding: string; card: boolean; account?: string }) {
  const t = useTranslations("lawyers");
  const { values, errors, who, busy } = state;
  const disputes = values.verdict === "dispute";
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
        <legend className="sr-only">{t("answerTitle")}</legend>
        <div className="flex flex-wrap gap-2">
          {LAWYER_VERDICTS.map((v) => (
            <label key={v} className={choice}>
              <input id={`verdict-${v}`} type="radio" name="verdict" value={v} defaultChecked={values.verdict === v} required className="accent-[var(--ink)]" />
              {t(`verdict.${v}`)}
            </label>
          ))}
        </div>
        <FieldError k="verdict" errors={errors} />
      </fieldset>

      {disputes ? (
        <>
          <ReasonFields values={values} errors={errors} />
          <NoteField values={values} errors={errors} asked={values.reason === "other"} />
        </>
      ) : null}
      {values.verdict ? <MoreFields key={String(disputes)} values={values} errors={errors} note={!disputes} /> : null}

      {who.as === "lawyer" ? (
        <p className="text-[13px] text-text-secondary">
          {t("signedIn", { id: who.id })} {who.verified ? null : t("notVerified")}
        </p>
      ) : values.verdict ? (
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
      ) : null}

      {values.verdict ? (
      <div>
        {who.as === "new" && how === "kep" ? <p className="mb-3 text-[13px] text-text-secondary">{t("kepNext")}</p> : null}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <button type="submit" disabled={busy} className={BUTTON}>
            {busy ? t("submitting") : who.as !== "new" ? t("submit") : how === "card" ? t("submitCard") : t("submitKep")}
          </button>
        </div>
      </div>
      ) : null}
    </form>
  );
}
