// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { KepForms } from "@/components/lawyer/kep-forms";
import { LawyerQueueList } from "@/components/lawyer/queue";
import { QueueHead, WhileLeft } from "@/components/lawyer/queue-head";
import { ReceiptForm } from "@/components/lawyer/receipt-form";
import { OpenOnHash } from "@/components/open-on-hash";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { FilterBar } from "@/components/ui/filter-bar";
import { Icon } from "@/components/ui/icon";
import { Columns, PageHead, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Disclosure } from "@/components/ui/navigation";
import { GlossaryTerm } from "@/components/ui/term";
import { Whole } from "@/components/ui/whole";
import { actShort, labelledAutomatic, getAllFindings } from "@/lib/data";
import { mailConfigured } from "@/lib/lawyer-config";
import { acknowledged } from "@/lib/lawyer-data";
import { CARD_SIGN_IN } from "@/lib/lawyer-form-ids";
import { lawyersNow, readLive } from "@/lib/lawyer-live";
import { answeredBy, optionsNow, queueNow, scopeLabel, workNow } from "@/lib/lawyer-queue";
import { problemHref, scopeOf, scopeQuery } from "@/lib/lawyer-scope";
import { currentSession } from "@/lib/lawyer-session";
import { todayInSofia } from "@/lib/legal/check";
import { hrefWith, one, pageParam, paginate, type RawQuery } from "@/lib/list-query";
import { staticPageMeta } from "@/lib/meta";
import { num } from "@/lib/ui/num";
import { gatewayOrigin, gatewaySecret } from "@/lib/kep-tls";
import { sendReceipt } from "./actions";

export function generateMetadata(): Metadata {
  return staticPageMeta("zaYuristi");
}

/**
 * Where a lawyer starts: what is asked of them, one button, then the problems that wait, by act or
 * area (a GET form, so a choice can be shared). A КЕП on a card signs in here; one in the cloud signs
 * a file with the first answer. `?gotovo=1` is where the last problem of a choice leads; opened by
 * anyone else, or while something is left, it says nothing.
 */
export default async function ForLawyersPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<RawQuery> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const raw = await searchParams;
  const page = pageParam(raw);
  const t = await getTranslations("lawyers");
  const [session, live] = await Promise.all([currentSession(), readLive()]);
  const now = queueNow(live);
  const scope = scopeOf(raw);
  const chosen = scope.akt.length + scope.oblast.length > 0;
  const work = workNow(now, scope, session?.id);
  const options = optionsNow(now, session?.id);
  const mine = answeredBy(now, session?.id);
  const asked = Boolean(session) && one(raw.gotovo) === "1";
  const today = [...mine.values()].filter((v) => v.date === todayInSofia()).length;
  const thanks = acknowledged(lawyersNow(live));
  const confirmed = getAllFindings().filter((f) => f.tier === "proven").length;
  const card = Boolean(gatewayOrigin() && gatewaySecret());
  const verified = session ? Boolean(lawyersNow(live)[session.id]) : false;
  const list = (key: "privacy" | "sign") => (t.raw(key) as string[]).map((s, i) => <li key={i}>{s}</li>);
  const what = scopeLabel(scope, (a) => t(`areas.${a}`));
  const first = work.left[0];
  const start = first ? problemHref(first.finding.id, scope) : undefined;
  const left = work.left.map((i) => i.finding.id);
  const nothing = t(!work.items.length ? "queueEmpty" : chosen ? "nothingLeft" : "allAnswered");
  return (
    <Wrap className="pb-16">
      {asked ? (
        <QueueHead key={`${scope.akt.join()}|${scope.oblast.join()}`} left={left} done={{ title: t("doneTitle"), deck: what ? t("doneIn", { scope: what }) : t("doneLede") }} open={{ title: t("title"), deck: t("lede") }} />
      ) : (
        <PageHead title={t("title")} deck={t("lede")} />
      )}

      <Columns className="mt-7">
        <Card>
          {session ? (
            <div className="grid grid-cols-1 gap-4">
              <p className="flex items-start gap-2.5">
                <Icon name="seal" className="mt-0.5 !size-5 text-blue" />
                <span>
                  <Whole>{t("signedIn", { id: session.id })}</Whole> {mine.size ? t("answeredCount", { count: mine.size }) : null}
                  {verified ? null : <span className="mt-1 block text-small text-ink-2">{t("notVerified")}</span>}
                </span>
              </p>
              {start ? (
                <WhileLeft key={`${scope.akt.join()}|${scope.oblast.join()}`} left={left} done={asked ? null : <p>{t(chosen ? "nothingLeft" : "allAnswered")}</p>}>
                  <div><ButtonLink variant="primary" size="lg" href={start}>{t(work.done ? "continue" : "start", { count: work.left.length })}</ButtonLink></div>
                </WhileLeft>
              ) : asked ? null : (
                <p>{nothing}</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {card ? (
                <>
                  <div>
                    <Button type="submit" form={CARD_SIGN_IN} variant="primary" size="lg" icon="seal">{t("signIn")}</Button>
                    <p className="mt-2 text-small text-ink-2">{t("cardHint")}</p>
                  </div>
                  {start ? <p>{t.rich("cloudHint", { link: (c) => <TextLink href={start}>{c}</TextLink> })}</p> : null}
                </>
              ) : start ? (
                <div>
                  <ButtonLink variant="primary" size="lg" href={start}>{t("startFirst")}</ButtonLink>
                  <p className="mt-2 text-small text-ink-2">{t("fileHint")}</p>
                </div>
              ) : (
                <p>{nothing}</p>
              )}
              <p className="border-t border-rule pt-3 text-small text-ink-2">
                {t.rich("returning", { link: (c) => <TextLink href="#profil">{c}</TextLink> })}
              </p>
            </div>
          )}
        </Card>
        <div>
          <h2 className="text-item">{t("howTitle")}</h2>
          <ol className="mt-2 grid list-decimal grid-cols-1 gap-1.5 pl-5">
            <li>{t("how.read")}</li>
            <li>{t("how.answer")}</li>
            <li>{t.rich("how.counts", { term: (c) => <GlossaryTerm id="potvardeno">{c}</GlossaryTerm> })}</li>
          </ol>
        </div>
      </Columns>
      <KepForms />

      {session && today > 0 && mailConfigured() ? (
        <div className="mt-6">
          <Disclosure summary={t("receipt.title", { count: today })} open={asked}>
            <ReceiptForm action={sendReceipt} />
          </Disclosure>
        </div>
      ) : null}

      <Section id="queue" title={t("queueTitle", { count: work.items.length })}>
        {chosen ? null : <p className="mb-4 text-small text-ink-2">{t("queueNote")} <TextLink href="/danni#broene">{t("queueNoteLink")}</TextLink></p>}
        <div className="mb-3">
          <FilterBar action="/za-yuristi" label={t("choose")} count={Number(chosen)}>
            <Select key={`a-${scope.akt[0] ?? ""}`} name="akt" aria-label={t("chooseAct")} defaultValue={scope.akt[0] ?? ""} className="sm:!w-auto">
              <option value="">{t("allActs")}</option>
              {options.acts.map((a) => (
                <option key={a.slug} value={a.slug}>{actShort(a.slug)} ({num(a.left)})</option>
              ))}
            </Select>
            <Select key={`o-${scope.oblast[0] ?? ""}`} name="oblast" aria-label={t("chooseArea")} defaultValue={scope.oblast[0] ?? ""} className="sm:!w-auto">
              <option value="">{t("allAreas")}</option>
              {options.areas.map((a) => (
                <option key={a.id} value={a.id}>{t(`areas.${a.id}`)} ({num(a.left)})</option>
              ))}
            </Select>
            {chosen ? <TextLink look="action" href="/za-yuristi#queue" className="inline-flex min-h-11 items-center">{t("clear")}</TextLink> : null}
          </FilterBar>
        </div>
        <LawyerQueueList paged={paginate(work.items, page)} href={(p) => `${hrefWith("/za-yuristi", scopeQuery(scope), { str: p })}#queue`} scope={scope} mine={mine} automatic={labelledAutomatic()} />
      </Section>

      {/* The detail a lawyer needs only once: how to sign, and what we keep. Links to #podpis and #danni open them. */}
      <OpenOnHash />
      <div className="mt-10 max-w-[46rem] border-t border-rule">
        <Disclosure row id="podpis" summary={t("signTitle")}><ul className="grid list-disc grid-cols-1 gap-2 pl-5">{list("sign")}</ul></Disclosure>
        <Disclosure row id="danni" summary={t("privacyTitle")}><ul className="grid list-disc grid-cols-1 gap-2 pl-5">{list("privacy")}</ul></Disclosure>
      </div>

      {thanks.count > 0 || confirmed > 0 ? (
        <p className="mt-6 max-w-[46rem] text-ink-2">
          {[thanks.count > 0 ? t("figures.lawyers", { count: thanks.count }) : "", confirmed > 0 ? t("figures.confirmed", { count: confirmed }) : ""].filter(Boolean).join(", ")}.
          {thanks.names.length ? ` ${t("thanksTitle")}: ${thanks.names.join(", ")}${thanks.count > thanks.names.length ? ` ${t("thanksAnonymous", { count: thanks.count - thanks.names.length })}` : ""}.` : ""}
        </p>
      ) : null}
    </Wrap>
  );
}
