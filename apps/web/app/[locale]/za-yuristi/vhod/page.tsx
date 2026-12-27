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
import { accountSession } from "@/lib/accounts";
import { waitMinutes } from "@/lib/api-client";
import { getFinding } from "@/lib/data";
import { readGrant } from "@/lib/kep-grant";
import { gatewayOrigin, gatewaySecret } from "@/lib/kep-tls";
import { lawyerSecret, unseal } from "@/lib/lawyer-crypto";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import type { Who } from "@/lib/lawyer-form-state";
import type { LawyerOutcome, LawyerState } from "@/lib/lawyer-outcome";
import { currentSession } from "@/lib/lawyer-session";
import { registerLawyer, resumeSignIn } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("lawyers.kep");
  return { title: t("cardTitle"), robots: { index: false } };
}

/** The heading for each outcome (`lawyers.kep.outcome.<key>`): what happened, before the sentence that says what to do. */
const HEADING = {
  filed: "in",
  pending: "pending",
  waiting: "pending",
  unknown: "register",
  refused: "refused",
  expired: "expired",
  "rate-limited": "limited",
  "no-team": "later",
  "not-configured": "later",
  "upstream-error": "failed",
  forbidden: "failed",
} as const;
const headingOf = (s: LawyerState) => (s.status === "refused" && s.reason === "name-mismatch" ? "name" : s.status in HEADING ? HEADING[s.status as keyof typeof HEADING] : "failed");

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
  const told = outcome ?? plainState(sp.e, sp.after);
  // unknown then, registered since (Back to this page): the same
  const state: LawyerState = (told?.status === "unknown" ? signedIn : undefined) ?? told ?? signedIn ?? { status: "expired" };
  if (!k && !sp.e) redirect("/za-yuristi");

  const from = outcome?.finding ?? (typeof sp.ot === "string" ? sp.ot.slice(0, 200) : undefined);
  const finding = from ? getFinding(from)?.id : undefined;
  const problem = finding ? `/za-yuristi/proverka/${finding}` : undefined;
  const grant = session ? undefined : await readGrant(secret);
  const card = Boolean(gatewayOrigin() && gatewaySecret());

  const answered = state.status === "filed" && Boolean(state.url);
  // the newcomer's register and number, here, when they did not come from an answer
  const register = !problem && told?.status === "unknown";
  const resume = !problem && state.status === "upstream-error" && grant;
  const kepAgain = !problem && !session && !resume && card && ["expired", "refused", "rate-limited", "upstream-error", "forbidden"].includes(state.status);

  let text: string;
  let sub: string | undefined;
  switch (state.status) {
    case "filed":
      text = t("kep.signedIn", { id: state.id ?? "" });
      sub = answered ? [t("kep.doneVerified"), state.standing && state.standing !== "none" ? t(`standing.${state.standing}`) : ""].join(" ").trim() : problem && told?.status === "filed" ? t("answerWaits") : undefined;
      break;
    case "pending":
      text = t("kep.pending");
      break;
    case "waiting":
      text = t("kep.waiting", { ref: state.ref });
      break;
    case "refused":
      text = state.reason === "name-mismatch" && state.kepName ? t("notice.nameMismatch", { kep: state.kepName, typed: state.typedName ?? "" }) : t(`kep.refused.${state.reason}`);
      break;
    case "unknown":
      text = grant && state.declined ? t(`notice.declined.${state.declined}`) : t(grant ? "notice.unknown" : "notice.provenExpired");
      break;
    case "no-team":
      text = t(state.kepName ? "notice.noTeamProven" : "notice.noTeam");
      break;
    case "rate-limited":
      text = t("notice.rate", { minutes: waitMinutes(state.retryAfter, 60) });
      break;
    case "not-configured":
      text = t("notice.notConfigured");
      break;
    case "forbidden":
      text = t("notice.forbidden");
      break;
    case "upstream-error":
      text = t(state.signedIn ? "notice.signedInNotFiled" : problem && state.kepName ? "notice.provenNotFiled" : "kep.resumeText");
      break;
    default:
      text = t("notice.kepExpired");
  }
  const settledHere = finding && (answered || state.status === "pending");
  const back = state.status === "refused" && state.reason === "name-mismatch" ? t("fixName") : t("backToAnswer");

  // stays in place while the КЕП is used up and the session opens: the form shows its own outcome
  if (register) {
    const who: Who = session ? { as: "lawyer", id: session.id, verified: true } : grant ? { as: "proven", name: grant.name } : { as: "new" };
    return (
      <Wrap className="pb-16">
        <PageHead title={t(session ? "kep.outcome.in" : grant ? "kep.outcome.register" : "kep.outcome.expired")} />
        <div className="mt-6 max-w-[36rem]">
          <RegisterForm action={registerLawyer} who={who} card={card} account={session ? undefined : (await accountSession())?.a} declined={told?.status === "unknown" ? told.declined : undefined} />
        </div>
        <KepForms />
      </Wrap>
    );
  }

  const heading = headingOf(state);
  const good = heading === "in";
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
              <p>{text}</p>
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
