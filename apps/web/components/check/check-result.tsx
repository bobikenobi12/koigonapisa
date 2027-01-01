// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Columns, Meta } from "@/components/ui/layout";
import { LawQuote } from "@/components/ui/law";
import { TextLink } from "@/components/ui/link";
import { StateMark, TierMark } from "@/components/ui/marks";
import { ChipLink } from "@/components/ui/navigation";
import { Notice, TrustBoundary } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/states";
import { ActName, CiteText } from "@/components/ui/cite";
import { formatDate, formatDv } from "@/lib/format";
import { copyWords } from "@/lib/legal/text-basis";
import { answerOf, dayHref, isText, problemsToTell, provisionText, stateOfVerdict } from "@/lib/legal/answer";
import type { CheckResult, CheckVerdictResult } from "@/lib/legal/check";
import { euDetails, euHeadline, euMeasureLine } from "@/lib/legal/eu-words";
import { latinLookalikes } from "@/lib/legal/homoglyph";
import { documentFragment } from "@/lib/legal/permalink";
import { ZONE_LABEL } from "@/lib/legal/path";
import { cutText, hasTable } from "@/lib/legal/text-table";
import { versionLine } from "@/lib/legal/version-line";
import { checkTrustBoundary, type Lang } from "@/lib/trust";
import { ProblemLine } from "./problem-line";
import { joined } from "@/lib/ui/cite-words";

/** The address of a check: a link, a chip and the no-JavaScript form all make the same one. */
export const checkHref = (q: string, day?: string) => `/proveri?${new URLSearchParams({ q, ...(day ? { den: day } : {}) })}`;

/** Longer texts are cut here and end in a link to all of it: the answer stays on the first screen. */
const TEXT_MAX = 900;

function cut(text: string): { text: string; whole: boolean } {
  if (text.length <= TEXT_MAX) return { text, whole: true };
  if (hasTable(text)) return { text: cutText(text, 0, TEXT_MAX).text, whole: false };
  return { text: `${text.slice(0, TEXT_MAX).replace(/\s+\S*$/u, "")}…`, whole: false };
}

/** The answer in one sentence, for a screen reader and for the headline's own words. */
export function useAnswerText(lang: Lang) {
  const t = useTranslations("check");
  return (r: CheckResult | undefined): string => {
    if (!r) return "";
    switch (r.type) {
      case "empty":
        return "";
      case "verdict": {
        const a = answerOf(r, lang);
        return t.markup(`answer.${a.key}`, { ...a.values, cite: (c) => c, law: (c) => c });
      }
      case "unparsed":
        return t("unparsed");
      case "bad-date":
        return t("badDate");
      case "no-act":
        return t("noAct", { label: r.label });
      case "uncovered":
        return r.eu ? euHeadline(r.eu, t, lang) : t("uncovered");
      case "ambiguous":
        return t("ambiguous");
      case "before-seed":
        return r.reason === "unknown-unit" ? t("unknownUnit") : t("beforeSeed", { date: formatDate(r.date, lang) });
      case "after-data":
        return t("afterData", { date: formatDate(r.date, lang) });
    }
  };
}

/** The answer to a citation, or what is missing to give one, always with a next step. */
export function CheckResultView({ result: r, lang, demo, acts, examples, day }: { result: CheckResult; lang: Lang; demo?: boolean; /** Short names to offer when the act is missing. */ acts: string[]; examples: ReactNode; /** The day asked for, "" when none. */ day: string }) {
  const t = useTranslations("check");
  const title = useAnswerText(lang)(r);
  switch (r.type) {
    // a wrong day is said at its field
    case "empty":
    case "bad-date":
      return null;
    case "verdict":
      return <Verdict r={r} lang={lang} demo={demo} />;
    case "unparsed":
      return (
        <EmptyState title={title} actions={<>{examples}{r.input.length <= 60 ? <TextLink look="action" href={`/tarsene?${new URLSearchParams({ q: r.input })}`}>{t("searchFor", { q: r.input })}</TextLink> : null}</>}>
          {t("unparsedDetail")}
        </EmptyState>
      );
    case "no-act":
      return (
        <EmptyState icon="doc" title={title} actions={acts.map((a) => <ChipLink key={a} href={checkHref(`${r.label} от ${a}`, day)}>{a}</ChipLink>)}>
          {t("noActDetail", { example: `${r.label} от ${acts[0] ?? r.covered[0]?.short ?? "ЗЗД"}` })}
        </EmptyState>
      );
    case "uncovered":
      if (r.eu) {
        const eu = r.eu;
        return (
          <EmptyState icon="doc" title={title} actions={eu.href ? <ButtonLink href={eu.href}>{t("euOpen")}</ButtonLink> : null}>
            {eu.title ? <p>{eu.title}</p> : null}
            <p>{[...(r.label ? [t("euArticle")] : []), ...euDetails(eu, t, lang)].join(" ")}</p>
            {eu.measures?.length ? (
              <div className="mt-3">
                <p className="font-medium text-ink">{t("euMeasures")}</p>
                <ul className="mt-1 list-disc pl-5">
                  {eu.measures.map((m) => (
                    <li key={m.id}>{euMeasureLine(m, t, lang)}</li>
                  ))}
                </ul>
                <p className="mt-1">{t("euMeasuresNote")}</p>
              </div>
            ) : null}
          </EmptyState>
        );
      }
      return (
        <EmptyState icon="doc" title={title} actions={<><ButtonLink href="/pokritie">{t("coverageLink")}</ButtonLink><TextLink look="action" href={`/tarsene?${new URLSearchParams({ q: r.actText })}`}>{t("searchFor", { q: r.actText })}</TextLink></>}>
          {t("uncoveredDetail", { label: r.label, act: r.actText })}
        </EmptyState>
      );
    case "ambiguous":
      return (
        <EmptyState icon="s-ambiguous" title={title} actions={r.candidates.map((c) => <ChipLink key={c.href} href={checkHref(c.label, day)}>{c.label}</ChipLink>)}>
          {t("ambiguousDetail", { act: r.act.short })}
        </EmptyState>
      );
    case "before-seed": {
      const unknown = r.reason === "unknown-unit";
      const values = { act: r.act.short, label: r.label, from: formatDate(r.knownFrom, lang) };
      return (
        <EmptyState icon="calendar" title={title} actions={<>{unknown ? null : <ButtonLink href={checkHref(r.label, r.knownFrom)}>{t("checkOn", { date: values.from })}</ButtonLink>}<TextLink look="action" href={r.href}>{t(unknown ? "openAct" : "openProvisionPlain")}</TextLink></>}>
          {t(unknown ? "unknownUnitDetail" : "beforeSeedDetail", values)}
        </EmptyState>
      );
    }
    case "after-data":
      return (
        <EmptyState icon="calendar" title={title} actions={<ButtonLink href={checkHref(r.label, r.asOf)}>{t("checkOn", { date: formatDate(r.asOf, lang) })}</ButtonLink>}>
          {t("afterDataDetail", { asOf: formatDate(r.asOf, lang) })}
        </EmptyState>
      );
  }
}

function Verdict({ r, lang, demo }: { r: CheckVerdictResult; lang: Lang; demo?: boolean }) {
  const t = useTranslations("check");
  const a = answerOf(r, lang);
  const missing = a.key === "dangling" || a.key === "absent";
  const tb = checkTrustBoundary(r, lang);
  const place = dayHref(r);
  const placeWord = place.split("?")[0]!.split("/").length > 3 ? t("openProvision") : t("openAct");
  const version = isText(r.verdict) ? r.version : undefined;
  const copy = copyWords(r.basis);
  const full = provisionText(r);
  const text = full ? cut(latinLookalikes(full)) : undefined;
  const detail = r.verdict === "dangling" || r.verdict === "absent" || r.verdict === "ambiguous" ? t(`detail.${r.verdict}`, { date: a.values.date }) : null;
  return (
    <article data-verdict={r.verdict}>
      <h2 tabIndex={-1} className="max-w-[30em] scroll-mt-24 text-title outline-none">
        {t.rich(`answer.${a.key}`, {
          ...a.values,
          cite: () => <CiteText label={a.values.label} act={missing ? undefined : r.act} />,
          law: () => <ActName act={r.act} definite={missing} />,
        })}
      </h2>
      {detail ? <p className="mt-2 text-ink-2">{detail}</p> : null}
      <Meta className="mt-3">
        <StateMark state={stateOfVerdict(r.verdict)}>{t(`verdict.${r.verdict}`)}</StateMark>
        {r.finding ? <TierMark tier={r.finding.tier} /> : null}
        <span>{t("dataAsOf", { date: formatDate(r.asOf, lang) })}</span>
      </Meta>
      <ProblemLine problems={problemsToTell(r.problems)} href={place} />
      <Columns className="mt-6">
        <div className="min-w-0">
          {text ? (
            <Card>
              <h3 className="mb-2 font-sans text-small text-ink-2">{t("textOn", { date: a.values.date })}</h3>
              <LawQuote small label={a.values.label}>{text.text}</LawQuote>
              {text.whole ? null : <p className="mt-3"><TextLink look="action" href={place}>{t("whole")}</TextLink></p>}
            </Card>
          ) : null}
          <p className={text ? "mt-3 text-small text-ink-2" : "text-small text-ink-2"}>
            {version ? `${versionLine({ from: version.from, to: version.to }, t, lang)}${r.source?.role === "version" ? ", " : ". "}` : null}
            {r.source ? (
              <>
                {r.source.role === "version" ? t(version ? "sourceVersion" : "sourceChange") : t("sourceAct")}{" "}
                {r.source.url ? <TextLink href={r.source.url}>{formatDv(r.source.dv, lang)}</TextLink> : joined(formatDv(r.source.dv, lang))}
              </>
            ) : null}
          </p>
          {r.zoneAssumed ? <p className="mt-2 text-small text-ink-2">{t("zoneAssumed", { zone: ZONE_LABEL[r.zoneAssumed] })}</p> : null}
          {version?.partial ? <Notice tone="warning" className="mt-4">{t("versionPartial")}</Notice> : null}
          {r.euro ? <p className="mt-2 text-small text-ink-2">{t.rich("euro", { law: r.euro.label, a: (c) => <TextLink href={r.euro!.href}>{c}</TextLink> })}</p> : null}
          {copy ? <p className="mt-2 text-small text-ink-2">{t("basis", { ...copy, act: r.act.short })}</p> : null}
          <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
            {r.finding ? <ButtonLink href={r.href} icon="arrow">{t("openFinding")}</ButtonLink> : null}
            {r.finding ? <TextLink look="action" href={place}>{placeWord}</TextLink> : <ButtonLink href={place} icon="book">{placeWord}</ButtonLink>}
            <TextLink look="action" href={`/proveri/doklad#${documentFragment({ date: r.date, unread: [], truncated: false, links: [{ citation: { start: 0, end: 0, raw: "", path: r.path, act: r.act.slug }, count: 1 }] })}`}>{t("report")}</TextLink>
          </div>
        </div>
        <div className="grid grid-cols-1 content-start gap-4">
          <TrustBoundary title={t("trust")}>
            <p className="break-words">{tb.proves}</p>
            <p className="mt-1.5">{tb.doesNotProve}</p>
          </TrustBoundary>
          {demo ? <p className="text-small text-ink-2">{t("demo")}</p> : null}
        </div>
      </Columns>
    </article>
  );
}
