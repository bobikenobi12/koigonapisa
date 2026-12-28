// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Radio, FieldError } from "@/components/ui/field";
import { Icon, type IconName } from "@/components/ui/icon";
import { TextLink } from "@/components/ui/link";
import { LAWYER_VERDICTS } from "@/lib/lawyer";
import type { FormState, Who } from "@/lib/lawyer-form-state";
import { MoreFields, NoteField, ReasonFields } from "./answer-fields";
import { FormAlert, IdentityFields, ProvenLine, WordButton, focusOn, useFieldMessage } from "./form-parts";
import { KepStep } from "./kep-step";
import { PendingNote } from "./pending-note";
import { QuickAnswer, type QuickProps } from "./quick-answer";
import { useStanding } from "./standing";
import { useLawyerForm, type LawyerAction, type LawyerForm } from "./use-lawyer-form";
import { Whole } from "@/components/ui/whole";

/** A finished step takes the form's place: it takes the focus too, or a screen reader is left nowhere. */
export function Result({ icon = "check", children }: { icon?: IconName; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => focusOn(box.current), []);
  return (
    <div ref={box} role="status" tabIndex={-1} className="flex items-start gap-3 border-t-2 border-ink pt-4 focus:outline-none">
      <Icon name={icon} className="mt-0.5 !size-6 text-blue" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * „Препратката не работи / Препратката работи / Не мога да преценя“. A signed-in lawyer answers with one tap (`quick`,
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
        {phase.id ? <p className="mt-1.5 text-ink-2"><Whole>{t("kep.done", { id: phase.id })}</Whole></p> : null}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2.5">
          {nextHref ? <ButtonLink variant="primary" size="lg" href={nextHref}>{t("next")}</ButtonLink> : null}
          {phase.url ? <TextLink href={phase.url}>{t("filedLink")}</TextLink> : null}
        </div>
      </Result>
    );
  }
  if (phase.at === "pending") {
    return (
      <Result icon="clock">
        <p>{t("kep.pending")}</p>
        <PendingNote mail={phase.mail} number={phase.ref} />
      </Result>
    );
  }
  if (phase.at === "waiting") {
    return (
      <Result icon="clock">
        <p><Whole>{t("kep.waiting", { ref: phase.ref })}</Whole></p>
      </Result>
    );
  }
  if (phase.at === "sign") return <KepStep kep={phase.kep} form={form} />;
  if (phase.at === "card") {
    return (
      <Result icon="seal">
        <p>{t("cardGoing")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <ButtonLink variant="primary" size="lg" href={phase.url}>{t("cardOpen")}</ButtonLink>
          <Button size="lg" onClick={() => form.back("kep")}>{t("cardToFile")}</Button>
        </div>
        <p className="mt-3"><WordButton onClick={() => form.back()}>{t("backToAnswer")}</WordButton></p>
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
  const message = useFieldMessage();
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
      className="grid grid-cols-1 gap-5"
      noValidate
    >
      <FormAlert state={state} form={form} card={card} />
      <input type="hidden" name="finding" value={finding} />

      <fieldset aria-describedby={errors.verdict ? "verdict-err" : undefined} className="min-w-0">
        <legend className="sr-only">{t("question")}</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-1">
          {LAWYER_VERDICTS.map((v) => (
            <Radio key={v} box id={`verdict-${v}`} name="verdict" value={v} defaultChecked={values.verdict === v} required aria-invalid={errors.verdict ? true : undefined}>
              {t(`verdict.${v}`)}
            </Radio>
          ))}
        </div>
        {errors.verdict ? <FieldError id="verdict-err">{message("verdict", errors.verdict)}</FieldError> : null}
      </fieldset>

      {disputes ? (
        <>
          <ReasonFields values={values} errors={errors} />
          <NoteField values={values} errors={errors} asked={values.reason === "other"} />
        </>
      ) : null}
      {values.verdict ? <MoreFields key={String(disputes)} values={values} errors={errors} note={!disputes} /> : null}

      {who.as === "lawyer" ? (
        <p className="text-small text-ink-2">
          <Whole>{t("signedIn", { id: who.id })}</Whole> {who.verified ? null : t("notVerified")}
        </p>
      ) : values.verdict ? (
        <fieldset className="grid min-w-0 grid-cols-1 gap-4 border-t border-rule pt-5">
          <legend className="sr-only">{t("identityTitle")}</legend>
          <div>
            <h3 className="text-item">{t("identityTitle")}</h3>
            <p className="text-small text-ink-2">{t("identityLede")}</p>
            {account ? <p className="mt-1.5 text-small"><Whole>{t("joinAccount", { id: account })}</Whole></p> : null}
          </div>
          {who.as === "proven" ? <ProvenLine who={who} /> : null}
          {who.as === "new" ? <input type="hidden" name="how" value={how} /> : null}
          {who.as === "new" && card ? (
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-small font-semibold">{t("proofTitle")}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
                {(["card", "kep"] as const).map((p) => (
                  <Radio key={p} box name="proof" value={p} defaultChecked={how === p} hint={t(`proofHints.${p}`)}>{t(`proofs.${p}`)}</Radio>
                ))}
              </div>
            </fieldset>
          ) : null}
          <IdentityFields values={values} errors={errors} />
        </fieldset>
      ) : null}

      {values.verdict ? (
        <div>
          <Button type="submit" variant="primary" size="lg" state={busy ? "pending" : "idle"} stateLabel={t("submitting")}>
            {who.as !== "new" ? t("submit") : how === "card" ? t("submitCard") : t("submitKep")}
          </Button>
          {who.as === "new" ? <p className="mt-2 text-small text-ink-2">{t(how === "kep" ? "kepNext" : "cardNext")}</p> : null}
        </div>
      ) : null}
    </form>
  );
}
