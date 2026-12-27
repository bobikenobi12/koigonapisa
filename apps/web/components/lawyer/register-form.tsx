// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { Button, ButtonLink } from "@/components/ui/button";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import type { DeclineReason } from "@/lib/lawyer";
import type { Who } from "@/lib/lawyer-form-state";
import { FormAlert, IdentityFields, ProvenLine } from "./form-parts";
import { PendingNote } from "./pending-note";
import { useLawyerForm, type LawyerAction } from "./use-lawyer-form";
import { Result } from "./verify-form";

/**
 * The register and the number of a lawyer whose КЕП was accepted but not known yet, on the page the
 * card route lands on, or whose last request a maintainer could not confirm (`declined`): the same КЕП is enough, nothing is signed again (lib/kep-grant.ts).
 */
export function RegisterForm({ action, who, card, account, declined }: { action: LawyerAction; who: Who; card: boolean; account?: string; declined?: DeclineReason }) {
  const t = useTranslations("lawyers");
  const form = useLawyerForm({ action, who });
  const { state } = form;
  const { phase, busy, values, errors } = state;
  if (phase.at === "filed" || phase.at === "pending") {
    return (
      <Result icon={phase.at === "filed" ? "check" : "clock"}>
        <p>{phase.at === "filed" ? t("kep.done", { id: phase.id ?? "" }) : t("registerPending")}</p>
        {phase.at === "pending" ? <PendingNote mail={phase.mail} number={phase.ref} /> : null}
        <div className="mt-4">
          <ButtonLink variant="primary" size="lg" href="/za-yuristi#queue">{t("kep.toQueue")}</ButtonLink>
        </div>
      </Result>
    );
  }
  // signed in already (the page reloaded after it), or the КЕП is not remembered any more
  if (state.who.as !== "proven") {
    const lawyer = state.who.as === "lawyer" ? state.who.id : undefined;
    return (
      <div role="status">
        <p>{lawyer ? t("kep.signedIn", { id: lawyer }) : t("notice.provenExpired")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          {!lawyer && card ? <Button type="submit" form={CARD_SIGN_IN} variant="primary" size="lg">{t("signIn")}</Button> : null}
          <ButtonLink href="/za-yuristi#queue" size="lg" variant={lawyer || !card ? "primary" : "secondary"}>{t("kep.toQueue")}</ButtonLink>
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
      <p>{declined ? t(`notice.declined.${declined}`) : t("notice.unknown")}</p>
      <FormAlert state={state} form={form} card={card} />
      <ProvenLine who={state.who} />
      {account ? <p className="text-small">{t("joinAccount", { id: account })}</p> : null}
      <IdentityFields values={values} errors={errors} />
      <div>
        <Button type="submit" variant="primary" size="lg" state={busy ? "pending" : "idle"} stateLabel={t("submitting")}>{t("register")}</Button>
      </div>
    </form>
  );
}
