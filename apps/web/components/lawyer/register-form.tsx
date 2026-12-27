// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import type { DeclineReason } from "@/lib/lawyer";
import type { Who } from "@/lib/lawyer-form-state";
import { BUTTON, FormAlert, IdentityFields, ProvenLine } from "./form-parts";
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
      <Result>
        <p>{phase.at === "filed" ? t("kep.done", { id: phase.id ?? "" }) : t("registerPending")}</p>
        {phase.at === "pending" ? <PendingNote mail={phase.mail} number={phase.ref} /> : null}
        <div className="mt-4">
          <Link href="/za-yuristi#queue" className={BUTTON}>{t("kep.toQueue")}</Link>
        </div>
      </Result>
    );
  }
  // signed in already (the page reloaded after it), or the КЕП is not remembered any more
  if (state.who.as !== "proven") {
    const lawyer = state.who.as === "lawyer" ? state.who.id : undefined;
    return (
      <div role="status" className="mc-panel p-6">
        <p>{lawyer ? t("kep.signedIn", { id: lawyer }) : t("notice.provenExpired")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-4">
          {!lawyer && card ? <button type="submit" form={CARD_SIGN_IN} className={BUTTON}>{t("signIn")}</button> : null}
          <Link href="/za-yuristi#queue" className={lawyer || !card ? BUTTON : "mc-link"}>{t("kep.toQueue")}</Link>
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
      className="space-y-5"
      noValidate
    >
      <p>{declined ? t(`notice.declined.${declined}`) : t("notice.unknown")}</p>
      <FormAlert state={state} form={form} card={card} />
      <ProvenLine who={state.who} />
      {account ? <p className="text-[13px]">{t("joinAccount", { id: account })}</p> : null}
      <IdentityFields values={values} errors={errors} />
      <button type="submit" disabled={busy} className={BUTTON}>
        {busy ? t("submitting") : t("register")}
      </button>
    </form>
  );
}
