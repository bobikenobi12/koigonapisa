// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { LawyerDossier } from "@/components/lawyer/dossier";
import { KepForms } from "@/components/lawyer/kep-forms";
import { PendingButton } from "@/components/lawyer/once-form";
import { LawyerVerifyForm } from "@/components/lawyer/verify-form";
import { ProblemFacts } from "@/components/lawyer/problem-facts";
import { Progress } from "@/components/lawyer/quick-answer";
import { Container } from "@/components/marks";
import { Link } from "@/i18n/navigation";
import { automaticActs, getFinding } from "@/lib/data";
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
import { signOut, submitVerdict } from "../../actions";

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
  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-text-secondary">
        <Link href={hrefWith("/za-yuristi", scopeQuery(scope), {})} className="mc-link">{t("back")}</Link>
        {inScope(f.act, scope, areaOfAct) ? <Progress done={work.done} total={work.total} known={[...answers.keys()].slice(-100)} finding={f.id} scope={chosen} /> : null}
        <span>{t(automaticActs().has(f.act) ? "automatic" : "curated")}</span>
      </p>

      <h1 id="problem" tabIndex={-1} className="mt-4 max-w-3xl scroll-mt-20 t-title tracking-tight focus:outline-none">{facts.claim}</h1>

      <div className="mt-6 max-w-5xl">
        <ProblemFacts facts={facts} />
      </div>

      {others.length ? (
        <section aria-labelledby="dissent" className="mt-8 max-w-3xl border-l-2 border-text-primary pl-5">
          <h2 id="dissent" className="text-[17px] font-medium">{t("dissentTitle")}</h2>
          <p className="mt-1 text-[14px] text-text-secondary">{t("dissentLede")}</p>
          <ul className="mt-4 space-y-4 text-[14px]">
            {others.map((v) => (
              <li key={v.issue}>
                <p>
                  <strong className="font-medium">{t(`verdict.${v.verdict}`)}</strong>
                  <span className="ml-2 font-mono text-[12px] text-text-tertiary">{v.reviewer}</span>
                  {v.classification ? <span className="ml-2 text-text-secondary">· {t(`classifications.${v.classification}` as "classifications.other")}</span> : null}
                </p>
                {v.note ? <p className="mt-1 whitespace-pre-line text-text-secondary">{v.note}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="answer" className="mt-8 max-w-3xl border-t border-border pt-6">
        <h2 id="answer" className="mb-4 text-[20px] font-medium tracking-tight">{t("question")}</h2>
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
        <KepForms finding={f.id} />
      </section>

      <details className="mt-10 max-w-3xl border-y border-border">
        <summary className="flex min-h-11 cursor-pointer items-center t-body font-medium">{t("allTitle")}</summary>
        <div className="py-4">
          <p className="mb-6 text-[14px]">
            <Link href={`/nahodka/${f.id}`} className="mc-link">{t("openFinding")}</Link>
            <span className="ml-3 font-mono text-[11.5px] text-text-tertiary">{f.id}</span>
          </p>
          <LawyerDossier d={buildDossier(f)} />
        </div>
      </details>

      {session ? (
        <form action={signOut} className="mt-6 flex flex-wrap items-center gap-3 text-[13px] text-text-secondary">
          <span>{t("signedIn", { id: session.id })}{who.as === "lawyer" && !who.verified ? ` ${t("notVerified")}` : ""}</span>
          <PendingButton pending={t("signingOut")} className="mc-link">{t("signOut")}</PendingButton>
        </form>
      ) : null}
    </Container>
  );
}
