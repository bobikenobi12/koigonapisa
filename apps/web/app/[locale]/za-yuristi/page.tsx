// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { KepForms } from "@/components/lawyer/kep-forms";
import { LawyerQueueList } from "@/components/lawyer/queue";
import { ReceiptForm } from "@/components/lawyer/receipt-form";
import { Container } from "@/components/marks";
import { OpenOnHash } from "@/components/open-on-hash";
import { Link } from "@/i18n/navigation";
import { actShort, automaticActs, getAllFindings } from "@/lib/data";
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
import { gatewayOrigin, gatewaySecret } from "@/lib/kep-tls";
import { sendReceipt } from "./actions";

export function generateMetadata(): Metadata {
  return staticPageMeta("zaYuristi");
}

const BUTTON = "ui-btn ui-btn--primary ui-btn--lg";
const SECONDARY = "ui-btn ui-btn--secondary ui-btn--lg";

/**
 * Where a lawyer starts: choose an act or an area (plain links and a GET form, so a choice can be
 * shared), then answer. `?gotovo=1` is where the last problem of a choice leads.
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
  const done = one(raw.gotovo) === "1";
  const today = [...mine.values()].filter((v) => v.date === todayInSofia()).length;
  const thanks = acknowledged(lawyersNow(live));
  const confirmed = getAllFindings().filter((f) => f.tier === "proven").length;
  const figures = ([["lawyers", thanks.count], ["confirmed", confirmed], ["waiting", now.queue.length]] as const).filter(([, n]) => n > 0);
  const list = (key: "privacy" | "sign") => (t.raw(key) as string[]).map((s, i) => <li key={i}>{s}</li>);
  const link = (change: Record<string, string[] | undefined>) => hrefWith("/za-yuristi", {}, change);
  const what = scopeLabel(scope, (a) => t(`areas.${a}`));
  const first = work.left[0];
  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <h1 className="t-title tracking-tight">{done ? t("doneTitle") : t("title")}</h1>
      <p className="mt-1 max-w-3xl t-label text-text-secondary">
        {done ? (what ? t("doneIn", { scope: what }) : t("doneLede")) : t("lede")}
      </p>

      <form action="/za-yuristi" className="mt-8 flex max-w-3xl flex-wrap items-end gap-3">
        <div>
          <label htmlFor="akt" className="text-[14px] font-medium">{t("chooseAct")}</label>
          <select id="akt" name="akt" defaultValue={scope.akt[0] ?? ""} className="ui-input mt-1.5 block h-9 max-w-[18rem]">
            <option value="">{t("allActs")}</option>
            {options.acts.map((a) => (
              <option key={a.slug} value={a.slug}>{actShort(a.slug)} ({a.left})</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="oblast" className="text-[14px] font-medium">{t("chooseArea")}</label>
          <select id="oblast" name="oblast" defaultValue={scope.oblast[0] ?? ""} className="ui-input mt-1.5 block h-9 max-w-[18rem]">
            <option value="">{t("allAreas")}</option>
            {options.areas.map((a) => (
              <option key={a.id} value={a.id}>{t(`areas.${a.id}`)} ({a.left})</option>
            ))}
          </select>
        </div>
        <button type="submit" className="ui-btn ui-btn--secondary">{t("choose")}</button>
        {chosen ? <Link href={link({})} className="mc-link text-[14px]">{t("clear")}</Link> : null}
      </form>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        {first ? (
          <Link href={problemHref(first.finding.id, scope)} className={BUTTON}>
            {t(work.done ? "continue" : "start", { count: work.left.length })}
          </Link>
        ) : (
          <p>{t(!work.items.length ? "queueEmpty" : chosen ? "nothingLeft" : "allAnswered")}</p>
        )}
        {!session && gatewayOrigin() && gatewaySecret() ? (
          <button type="submit" form={CARD_SIGN_IN} className={SECONDARY}>{t("signIn")}</button>
        ) : null}
        {session ? <span className="text-[14px] text-text-secondary">{t("signedIn", { id: session.id })}</span> : null}
      </div>
      <KepForms />

      {session && today > 0 && mailConfigured() ? (
        <details className="mt-6 max-w-3xl" open={done}>
          <summary className="flex min-h-11 w-fit cursor-pointer items-center text-[14px]">{t("receipt.title", { count: today })}</summary>
          <div className="mt-2">
            <ReceiptForm action={sendReceipt} />
          </div>
        </details>
      ) : null}

      <section aria-labelledby="queue-h" id="queue" className="mt-12 scroll-mt-20">
        <h2 id="queue-h" className="t-heading">
          {t("queueTitle")} <span className="ml-2 font-mono text-[14px] tabular text-text-tertiary">{work.items.length}</span>
        </h2>
        <LawyerQueueList paged={paginate(work.items, page)} href={(p) => `${hrefWith("/za-yuristi", scopeQuery(scope), { str: p })}#queue`} scope={scope} mine={mine} automatic={automaticActs()} />
      </section>

      {/* The detail a lawyer needs only once: how it counts, how to sign, and what we keep. Links to #podpis and #danni open them. */}
      <OpenOnHash />
      <div className="mt-12 max-w-3xl border-t border-border">
        <details id="podpis" className="scroll-mt-20 border-b border-border">
          <summary className="flex min-h-11 cursor-pointer items-center t-body font-medium">{t("signTitle")}</summary>
          <ul className="list-disc space-y-2 pb-4 pl-5 text-[14px] text-text-secondary">{list("sign")}</ul>
        </details>
        <details id="danni" className="scroll-mt-20 border-b border-border">
          <summary className="flex min-h-11 cursor-pointer items-center t-body font-medium">{t("privacyTitle")}</summary>
          <ul className="list-disc space-y-2 pb-4 pl-5 text-[14px] text-text-secondary">{list("privacy")}</ul>
        </details>
      </div>

      {figures.length ? (
        <dl className="mt-8 flex flex-wrap gap-x-12 gap-y-4">
          {figures.map(([k, n]) => (
            <div key={k}>
              <dd className="font-mono text-[22px] tabular leading-none">{n.toLocaleString("bg-BG")}</dd>
              <dt className="mt-1 text-[13px] text-text-secondary">{t(`figures.${k}`, { count: n })}</dt>
            </div>
          ))}
        </dl>
      ) : null}
      {thanks.names.length ? (
        <p className="mt-4 max-w-3xl text-[14px] text-text-secondary">
          {t("thanksTitle")}: {thanks.names.join(", ")}
          {thanks.count > thanks.names.length ? ` ${t("thanksAnonymous", { count: thanks.count - thanks.names.length })}` : ""}
        </p>
      ) : null}
    </Container>
  );
}
