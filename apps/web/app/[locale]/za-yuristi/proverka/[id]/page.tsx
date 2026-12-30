// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LawyerDossier } from "@/components/lawyer/dossier";
import { KepForms } from "@/components/lawyer/kep-forms";
import { LawyerVerifyForm } from "@/components/lawyer/verify-form";
import { ProblemFacts } from "@/components/lawyer/problem-facts";
import { Progress } from "@/components/lawyer/quick-answer";
import { Card } from "@/components/ui/card";
import { Words } from "@/components/ui/cite";
import { Meta, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { TierMark } from "@/components/ui/marks";
import { Breadcrumb, Disclosure } from "@/components/ui/navigation";
import { NoJs, TrustBoundary } from "@/components/ui/notice";
import { labelledAutomatic, getFinding } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { adjudicating } from "@/lib/lawyer";
import { buildDossier, buildFacts } from "@/lib/lawyer-dossier";
import { lawyersNow, readLive } from "@/lib/lawyer-live";
import { answeredBy, areaOfAct, queueNow, scopeLabel, workNow } from "@/lib/lawyer-queue";
import { inScope, problemHref, scopeOf, scopeQuery, upcoming } from "@/lib/lawyer-scope";
import { hrefWith, type RawQuery } from "@/lib/list-query";
import { currentSession } from "@/lib/lawyer-session";
import { accountSession } from "@/lib/accounts";
import { gatewayOrigin, gatewaySecret } from "@/lib/kep-tls";
import { readGrant } from "@/lib/kep-grant";
import { lawyerSecret } from "@/lib/lawyer-crypto";
import type { Who } from "@/lib/lawyer-form-state";
import { trustBoundary } from "@/lib/trust";
import { citeWords } from "@/lib/ui/cite-words";
import { submitVerdict } from "../../actions";

// Per request: the form depends on the lawyer's session cookie.
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const f = getFinding(id);
  const t = await getTranslations("lawyers");
  return { title: f ? `${t("action")}: ${f.src.label} → ${f.tgt.label}` : t("title"), robots: { index: false } };
}

export default async function VerifyPage({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<RawQuery> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const f = getFinding(id);
  if (!f) notFound();
  const scope = scopeOf(await searchParams);
  const t = await getTranslations("lawyers");
  const [session, live] = await Promise.all([currentSession(), readLive()]);
  const account = session ? undefined : (await accountSession())?.a;
  // a КЕП accepted a moment ago whose sign-in did not end: only the details are asked for
  const grant = session ? undefined : await readGrant(lawyerSecret());
  const who: Who = session ? { as: "lawyer", id: session.id, verified: Boolean(lawyersNow(live)[session.id]) } : grant ? { as: "proven", name: grant.name } : { as: "new" };
  const card = Boolean(gatewayOrigin() && gatewaySecret());
  const now = queueNow(live);
  const d = now.decisionOf(f.id);
  const work = workNow(now, scope, session?.id);
  const answers = answeredBy(now, session?.id);
  const mine = answers.get(f.id);
  const next = upcoming(work.left, work.items, f.id, 12).map((x) => ({ id: x, href: problemHref(x, scope) }));
  // a dissent waiting for a third lawyer: show both sides to anyone new to the finding
  const third = adjudicating(d, session?.id);
  const others = third ? d.counted : [];
  const facts = buildFacts(f);
  const label = `${f.src.label} → ${f.tgt.label}`;
  const chosen = scopeLabel(scope, (a) => t(`areas.${a}`));
  const tk = await getTranslations("kind");
  const tb = trustBoundary(f.kind, f.tier, "bg", Boolean(f.proof));
  return (
    <Wrap className="pb-16">
      <header className="pt-6 lg:pt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
          <Breadcrumb items={[{ href: hrefWith("/za-yuristi", scopeQuery(scope), {}), label: t("back") }]} />
          {inScope(f.act, scope, areaOfAct) ? <Progress done={work.done} total={work.total} known={[...answers.keys()].slice(-100)} finding={f.id} scope={chosen} /> : null}
        </div>
        <h1 id="problem" tabIndex={-1} className="max-w-[22em] hyphens-auto break-words text-display focus:outline-none">
          {/* a sentence, not a citation: it wraps in both spellings */}
          <Words short={facts.claim} full={citeWords(facts.claim)} />
        </h1>
        <Meta className="mt-3">
          <TierMark tier={f.tier} />
          <span>{tk(f.kind)}</span>
          {labelledAutomatic().has(f.act) ? <span>{t("automatic")}</span> : null}
        </Meta>
      </header>

      <div className="mt-6 grid grid-cols-1 gap-x-9 gap-y-8 lg:grid-cols-[minmax(0,2.095fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr]">
        <div className="grid grid-cols-1 content-start gap-6">
          <ProblemFacts facts={facts} kind={f.kind} />
          {others.length ? (
            <Card>
              <section aria-labelledby="dissent">
                <h2 id="dissent" className="text-item">{t("dissentTitle")}</h2>
                <p className="mt-1 text-ink-2">{t("dissentLede")}</p>
                <ul className="mt-3 grid grid-cols-1 gap-3">
                  {others.map((v) => (
                    <li key={v.issue} className="border-t border-rule pt-3">
                      <p>
                        <strong className="font-semibold">{t(`verdict.${v.verdict}`)}</strong>
                        {v.classification ? <span>. {t(`classifications.${v.classification}` as "classifications.other")}</span> : null}
                        <span className="ml-2 text-small text-ink-3">{v.reviewer}</span>
                      </p>
                      {v.note ? <p className="mt-1 whitespace-pre-line text-ink-2">{v.note}</p> : null}
                    </li>
                  ))}
                </ul>
              </section>
            </Card>
          ) : null}
        </div>

        <aside className="grid grid-cols-1 content-start gap-6 lg:row-span-2">
          <section aria-labelledby="answer">
            <h2 id="answer" className="mb-3 text-title">{t("question")}</h2>
            <NoJs>
              {t("nojs")}
              <style>{'form:has([name="verdict"]){display:none}'}</style>
            </NoJs>
            <LawyerVerifyForm
              action={submitVerdict}
              finding={f.id}
              who={who}
              nextHref={next[0]?.href}
              card={card}
              account={account}
              quick={{
                finding: f.id,
                label,
                href: problemHref(f.id, scope),
                upcoming: next,
                endHref: hrefWith("/za-yuristi", scopeQuery(scope), { gotovo: "1" }),
                seen: others.length > 0,
                ...(mine ? { mine: { verdict: mine.verdict, ...(mine.date ? { date: formatDate(mine.date, "bg") } : {}) } } : {}),
              }}
            />
            {who.as === "lawyer" && !who.verified ? <p className="mt-3 text-small text-ink-2">{t("notVerified")}</p> : null}
            <KepForms finding={f.id} />
          </section>
          <TrustBoundary title={t("trust")}>
            <p>{tb.proves}</p>
            <p className="mt-1.5">{tb.doesNotProve}</p>
          </TrustBoundary>
        </aside>

        <div>
          <Disclosure summary={t("allTitle")}>
            <div className="grid grid-cols-1 gap-6 pt-2">
              <p><TextLink look="action" href={`/nahodka/${f.id}`}>{t("openFinding")}</TextLink></p>
              <LawyerDossier d={buildDossier(f)} />
            </div>
          </Disclosure>
        </div>
      </div>
    </Wrap>
  );
}
