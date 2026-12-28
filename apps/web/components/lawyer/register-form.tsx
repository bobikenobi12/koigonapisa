// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { Button, ButtonLink } from "@/components/ui/button";
import { PageHead } from "@/components/ui/layout";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import type { DeclineReason } from "@/lib/lawyer";
import type { Who } from "@/lib/lawyer-form-state";
import { registerView } from "@/lib/lawyer-outcome-view";
import { FormAlert, IdentityFields, ProvenLine } from "./form-parts";
import { PendingNote } from "./pending-note";
import { useLawyerForm, type LawyerAction, type LawyerForm } from "./use-lawyer-form";
import { Result } from "./verify-form";
import { Whole } from "@/components/ui/whole";

/**
 * The register and the number of a lawyer whose КЕП was accepted but not known yet, on the page the
 * card route lands on, or whose last request a maintainer could not confirm (`declined`): the same КЕП is enough, nothing is signed again (lib/kep-grant.ts).
 */
export function RegisterForm({ action, who, ...rest }: { action: LawyerAction; who: Who } & Omit<Parameters<typeof RegisterView>[0], "form">) {
  return <RegisterView form={useLawyerForm({ action, who })} {...rest} />;
}

/** The page's heading is here too: only the form knows what became of it (lib/lawyer-outcome-view.ts). */
export function RegisterView({ form, card, account, declined, asked }: { form: LawyerForm; card: boolean; account?: string; declined?: DeclineReason; /** The request this browser sent, still waiting. */ asked?: string }) {
  const t = useTranslations("lawyers");
  const { heading, text, values } = registerView(form.state, { declined, asked });
  return (
    <>
      <PageHead title={t(`kep.outcome.${heading}`)} />
      <div className="mt-6 max-w-[36rem]">
        <Registration form={form} card={card} account={account} waits={heading === "pending"} text={t(text, values)} />
      </div>
    </>
  );
}

function Registration({ form, card, account, waits, text }: { form: LawyerForm; card: boolean; account?: string; waits: boolean; text: string }) {
  const t = useTranslations("lawyers");
  const { state } = form;
  const { phase, busy, values, errors } = state;
  if (phase.at === "filed" || phase.at === "pending" || phase.at === "waiting") {
    return (
      <Result icon={phase.at === "filed" ? "check" : "clock"}>
        <p><Whole>{text}</Whole></p>
        {phase.at === "pending" ? <PendingNote mail={phase.mail} number={phase.ref} /> : null}
        <div className="mt-4">
          <ButtonLink variant="primary" size="lg" href="/za-yuristi#queue">{t("kep.toQueue")}</ButtonLink>
        </div>
      </Result>
    );
  }
  // the page loaded again: signed in already, the request sent, or the КЕП not remembered any more
  if (state.who.as !== "proven") {
    const again = state.who.as === "new" && !waits && card;
    return (
      <div role="status">
        <p><Whole>{text}</Whole></p>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {again ? <Button type="submit" form={CARD_SIGN_IN} variant="primary" size="lg">{t("signIn")}</Button> : null}
          <ButtonLink href="/za-yuristi#queue" size="lg" variant={again ? "secondary" : "primary"}>{t("kep.toQueue")}</ButtonLink>
        </div>
      </div>
    );
  }
  return (
    <form
      key={state.version}
      action={() => {}}
      onSubmit={(e) => {
        e.preventDefault();
        form.submit(e.currentTarget);
      }}
      onChange={(e) => form.edit(e.currentTarget, (e.target as unknown as HTMLInputElement).name)}
      className="grid grid-cols-1 gap-4"
      noValidate
    >
      <p><Whole>{text}</Whole></p>
      <FormAlert state={state} form={form} card={card} />
      <ProvenLine who={state.who} />
      {account ? <p className="text-small"><Whole>{t("joinAccount", { id: account })}</Whole></p> : null}
      <IdentityFields values={values} errors={errors} />
      <div>
        <Button type="submit" variant="primary" size="lg" state={busy ? "pending" : "idle"} stateLabel={t("submitting")}>{t("register")}</Button>
      </div>
    </form>
  );
}
