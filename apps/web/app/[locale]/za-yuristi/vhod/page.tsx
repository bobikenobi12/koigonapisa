// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { KepForms } from "@/components/lawyer/kep-forms";
import { PendingNote } from "@/components/lawyer/pending-note";
import { RegisterForm } from "@/components/lawyer/register-form";
import { SettleDraft } from "@/components/lawyer/settle-draft";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Icon } from "@/components/ui/icon";
import { PageHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { SubmitButton } from "@/components/ui/submit-button";
import { Whole } from "@/components/ui/whole";
import { accountSession } from "@/lib/accounts";
import { getFinding } from "@/lib/data";
import { readGrant } from "@/lib/kep-grant";
import { gatewayOrigin, gatewaySecret } from "@/lib/kep-tls";
import { lawyerSecret, unseal } from "@/lib/lawyer-crypto";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import type { Who } from "@/lib/lawyer-form-state";
import type { LawyerOutcome, LawyerState } from "@/lib/lawyer-outcome";
import { outcomeView } from "@/lib/lawyer-outcome-view";
import { askedHere } from "@/lib/lawyer-flow";
import { currentSession } from "@/lib/lawyer-session";
import { registerLawyer, resumeSignIn } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("lawyers.kep");
  return { title: t("cardTitle"), robots: { index: false } };
}

/** A start or a return that failed before there was an outcome to seal: only these, never free text. */
function plainState(e: unknown, after: unknown): LawyerState | undefined {
  switch (e) {
    case "expired":
    case "forbidden":
    case "not-configured":
    case "upstream-error":
      return { status: e };
    case "rate-limited":
      return { status: e, retryAfter: Math.min(Math.max(Number(after) || 3600, 1), 3600) };
  }
}

/**
 * Where a card sign-in lands (app/api/lawyer/kep-tls/route.ts): the outcome, sealed in `k` so the
 * page shows only what the server decided, with the next step for it. `e` is a start that failed
 * before the gateway, `ot` the problem it started from. An answer not yet filed is still in the
 * browser (lib/lawyer-draft.ts), so every failure leads back to it.
 */
export default async function CardOutcomePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("lawyers");
  const sp = await searchParams;
  const secret = lawyerSecret();
  const k = typeof sp.k === "string" ? sp.k.slice(0, 8000) : "";
  const outcome = k && secret ? unseal<LawyerOutcome>(k, "kep-result", secret) : undefined;
  const session = await currentSession();
  // no outcome, or one too old to show: a signed-in lawyer is told so, not that the time ran out
  const signedIn: LawyerState | undefined = session && { status: "filed", id: session.id };
  // an outcome too old to read is one we do not know
  const told: LawyerState = outcome ?? plainState(sp.e, sp.after) ?? { status: "unknown" };
  const isUnknown = told.status === "unknown";
  // unknown then, registered since (the page loaded again, or Back to it): signed in, or the request waits
  const asked = isUnknown && !session ? await askedHere() : undefined;
  const state: LawyerState = isUnknown ? (signedIn ?? (asked ? { status: "waiting", ref: asked } : told)) : told;
  if (!k && !sp.e) redirect("/za-yuristi");

  const from = outcome?.finding ?? (typeof sp.ot === "string" ? sp.ot.slice(0, 200) : undefined);
  const finding = from ? getFinding(from)?.id : undefined;
  const problem = finding ? `/za-yuristi/proverka/${finding}` : undefined;
  const grant = session || asked ? undefined : await readGrant(secret);
  const card = Boolean(gatewayOrigin() && gatewaySecret());

  const answered = state.status === "filed" && Boolean(state.url);
  // the newcomer's register and number, here, when they did not come from an answer
  const register = !problem && isUnknown;
  const resume = !problem && state.status === "upstream-error" && grant;
  const kepAgain = !problem && !session && !resume && card && ["expired", "refused", "rate-limited", "upstream-error", "forbidden"].includes(state.status);

  const { heading, text, values } = outcomeView(state, { problem: Boolean(problem), grant: Boolean(grant) });
  let sub: string | undefined;
  if (answered && state.status === "filed") sub = [t("kep.doneVerified"), state.standing && state.standing !== "none" ? t(`standing.${state.standing}`) : ""].join(" ").trim();
  else if (state.status === "filed" && problem && told.status === "filed") sub = t("answerWaits");
  const settledHere = finding && (answered || state.status === "pending");
  const back = state.status === "refused" && state.reason === "name-mismatch" ? t("fixName") : t("backToAnswer");

  // stays in place while the КЕП is used up and the session opens: the form shows its own outcome, heading included
  if (register) {
    const who: Who = session ? { as: "lawyer", id: session.id, verified: true } : grant ? { as: "proven", name: grant.name } : { as: "new" };
    return (
      <Wrap className="pb-16">
        <RegisterForm action={registerLawyer} who={who} card={card} account={session ? undefined : (await accountSession())?.a} declined={isUnknown ? told.declined : undefined} asked={asked} />
        <KepForms />
      </Wrap>
    );
  }

  const good = state.status === "filed";
  const wait = heading === "pending";
  const other = (problem && !settledHere) || resume || kepAgain;
  return (
    <Wrap className="pb-16">
      <PageHead title={t(`kep.outcome.${heading}`)} />
      {settledHere ? <SettleDraft finding={finding} /> : null}
      <div className="mt-6 max-w-[42rem]">
        <Card>
          <div role="status" className="flex items-start gap-3">
            <Icon name={good ? "check" : wait ? "clock" : "warn"} className={`mt-0.5 !size-6 ${good || wait ? "text-blue" : "text-red"}`} />
            <div className="min-w-0 flex-1">
              <p><Whole>{t(text, values)}</Whole></p>
              {state.status === "pending" ? <PendingNote mail={state.mail} number={state.ref} /> : null}
              {sub ? <p className="mt-1.5 text-ink-2">{sub}</p> : null}
            </div>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
            {problem && !settledHere ? <ButtonLink variant="primary" size="lg" href={problem}>{back}</ButtonLink> : null}
            {resume ? (
              <form action={resumeSignIn}>
                <SubmitButton size="lg" pendingLabel={t("submitting")}>{t("tryAgain")}</SubmitButton>
              </form>
            ) : null}
            {kepAgain ? <Button type="submit" form={CARD_SIGN_IN} variant="primary" size="lg" icon="seal">{t("signIn")}</Button> : null}
            <ButtonLink size="lg" variant={other ? "secondary" : "primary"} href="/za-yuristi#queue">{t("kep.toQueue")}</ButtonLink>
            {answered && state.status === "filed" ? <TextLink href={state.url!}>{t("filedLink")}</TextLink> : null}
          </div>
        </Card>
      </div>
      <KepForms finding={finding} />
    </Wrap>
  );
}
