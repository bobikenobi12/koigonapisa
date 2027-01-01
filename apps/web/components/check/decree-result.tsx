// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { CiteText } from "@/components/ui/cite";
import { CopyButton } from "@/components/ui/copy-button";
import { Columns, Meta, Rows } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { StateMark, TierMark } from "@/components/ui/marks";
import { ChipLink, Disclosure } from "@/components/ui/navigation";
import { Notice, TrustBoundary } from "@/components/ui/notice";
import { formatDate, formatDv } from "@/lib/format";
import { stateOfVerdict } from "@/lib/legal/answer";
import { MAX_DECREE_CHARS, type DecreeCheck } from "@/lib/legal/decree";
import { compareHref, dateLine, decreeReport, headline, laterLine, outcomeLine, reportText, reportWords, versionLine, type ReportKind, type ReportRow, type Words } from "@/lib/legal/report";
import type { Lang } from "@/lib/trust";
import { checkHref } from "./check-result";
import { EuSection } from "./eu-section";
import { ProblemLine } from "./problem-line";
import { joined } from "@/lib/ui/cite-words";

/** „чл. 6, ал. 1 ЗДвП (изр. 2)“ */
export function RowName({ row: r }: { row: ReportRow }) {
  return (
    <>
      <CiteText label={r.cite} act={r.act} />
      {r.qualifiers.length && r.outcome.type === "verdict" ? ` (${r.qualifiers.join(", ")})` : null}
    </>
  );
}

export function RowState({ row: r, lang }: { row: ReportRow; lang: Lang }) {
  const t = useTranslations("decree");
  const tc = useTranslations("check");
  return <StateMark state={r.outcome.type === "verdict" ? stateOfVerdict(r.outcome.verdict) : "unknown"}>{outcomeLine(r.outcome, t, tc, lang)}</StateMark>;
}

/** Which text it was and the issue of ДВ behind it. */
export function RowSource({ row: r, lang }: { row: ReportRow; lang: Lang }) {
  const t = useTranslations("decree");
  const tc = useTranslations("check");
  if (!r.version && !r.source) return null;
  return (
    <>
      {r.version ? `${versionLine({ from: r.version.from, to: r.version.to }, tc, lang)}${r.source?.role === "version" ? ", " : ". "}` : null}
      {r.source ? (
        <>
          {r.source.role === "version" ? t(r.version ? "versionSource" : "changeSource") : t("actSource")}{" "}
          {r.source.url ? <TextLink href={r.source.url}>{formatDv(r.source.dv, lang)}</TextLink> : joined(formatDv(r.source.dv, lang))}
        </>
      ) : null}
      {r.version?.partial ? <span className="block text-amber">{tc("versionPartial")}</span> : null}
      {r.copy ? <span className="block">{tc("basis", { ...r.copy, act: r.act?.short ?? "" })}</span> : null}
    </>
  );
}

export function UnreadList({ unread, missed = unread.length, kind = "decree" }: { unread: string[]; missed?: number; kind?: ReportKind }) {
  const t = reportWords(kind, useTranslations("decree") as unknown as Words);
  if (!missed) return null;
  return (
    <div className="mt-5 text-small">
      <h3 className="font-sans text-small">{t("unread", { count: missed })}</h3>
      <p className="mt-0.5 text-ink-2">{t("unreadDetail")}</p>
      <ul className="mt-1.5 grid grid-cols-1 gap-1 text-ink-2 empty:hidden">
        {unread.map((u, i) => <li key={`${i}-${u}`} className="break-words">„{u.replace(/[\s.,…]+$/u, "")}…“</li>)}
      </ul>
    </div>
  );
}

function RowItem({ row: r, date, lang }: { row: ReportRow; date: string; lang: Lang }) {
  const t = useTranslations("decree");
  const tc = useTranslations("check");
  return (
    <li data-status={r.status}>
      <h3 className="text-item">{r.href ? <TextLink look="quiet" href={r.href}><RowName row={r} /></TextLink> : <RowName row={r} />}</h3>
      <Meta className="mt-1.5">
        <RowState row={r} lang={lang} />
        {r.finding ? <TierMark tier={r.finding.tier} /> : null}
        {r.role ? <span>{t(`role.${r.role}`)}</span> : null}
        {r.count > 1 ? <span>{t("times", { count: r.count })}</span> : null}
      </Meta>
      <p className="mt-1 text-small text-ink-2 empty:hidden"><RowSource row={r} lang={lang} /></p>
      {r.finding ? <p className="mt-1.5 text-small"><TextLink look="action" href={`/nahodka/${r.finding.id}`}>{t("openFinding")}</TextLink></p> : null}
      {r.href ? <ProblemLine problems={r.problems} href={r.href} /> : null}
      {r.candidates ? (
        <div className="mt-2.5 flex flex-wrap gap-2">{r.candidates.map((c) => <ChipLink key={c.href} href={checkHref(c.label, date)}>{c.label}</ChipLink>)}</div>
      ) : null}
      {r.later.map((x) => (
        <p key={x.when} className="mt-2 border-l-2 border-line pl-3 text-small">
          {laterLine(x, t, tc, lang)}.{" "}
          {r.act ? <TextLink look="action" href={compareHref(r, date, x.date)!}>{t("compare")}</TextLink> : null}
        </p>
      ))}
    </li>
  );
}

/** What the check of a decree found: the answer in a sentence, then a row for each provision, the ones that were not in force first. */
export function DecreeResultView({ result: r, lang, demo, covered, notes, linked, stale, onChangeDate, onDate }: { result: DecreeCheck; lang: Lang; demo?: boolean; covered: number; notes: { later: ReactNode; coverage: ReactNode }; /** Opened from a link: there are no words around the dates to show. */ linked: boolean; /** The text or the day has changed since: nothing to take away from here. */ stale: boolean; onChangeDate: (used: string) => void; onDate: (d: string) => void }) {
  const t = useTranslations("decree");
  const tc = useTranslations("check");
  const rep = decreeReport(r, { lang, covered });
  const unsure = r.dateSource === "guessed" || r.dateSource === "today";
  const others = r.dates.filter((d, i) => d.iso !== r.date && r.dates.findIndex((x) => x.iso === d.iso) === i);
  const change = <Button size="sm" icon="calendar" onClick={() => onChangeDate(r.date)}>{t("changeDate")}</Button>;
  return (
    <article>
      <h2 tabIndex={-1} className="max-w-[30em] scroll-mt-24 text-title outline-none">{headline(rep, t, lang)}</h2>
      {unsure ? (
        <Notice tone="warning" className="mt-4 max-w-[48rem]">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5"><span>{dateLine(rep, t)}</span>{change}</div>
        </Notice>
      ) : (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-ink-2"><span>{dateLine(rep, t)}</span>{change}</div>
      )}
      <Meta className="mt-2.5">
        {r.decreeDate ? <span>{t("decreeDate", { date: formatDate(r.decreeDate, lang) })}</span> : null}
        <span>{t("dataAsOf", { date: formatDate(r.asOf, lang) })}</span>
      </Meta>
      {others.length && !linked ? (
        <div className="mt-2">
          <Disclosure summary={t("datesFound", { count: others.length + 1 })}>
            <Rows tight className="max-w-[48rem]">
              {others.map((d) => (
                <li key={d.iso} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                  <span className="min-w-0 flex-1 basis-[16rem] text-small">
                    <b>{formatDate(d.iso, lang)}</b> – {t(`dateKind.${d.kind}`)}
                    <span className="block break-words text-ink-2">„…{d.context}…“</span>
                  </span>
                  <Button size="sm" onClick={() => onDate(d.iso)}>{t("useDate", { date: formatDate(d.iso, lang) })}</Button>
                </li>
              ))}
            </Rows>
          </Disclosure>
        </div>
      ) : null}

      <Columns className="mt-7">
        <div className="min-w-0">
          <Rows className="border-t-2 border-ink">
            {rep.rows.map((x, i) => <RowItem key={`${i}-${x.label}`} row={x} date={r.date} lang={lang} />)}
          </Rows>
          {rep.rows.some((x) => x.later.length) ? <p className="mt-4 text-small text-ink-2">{notes.later}</p> : null}
          {rep.rows.some((x) => x.qualifiers.length) ? <p className="mt-3 text-small text-ink-2">{t("qualifierNote")}</p> : null}
          <EuSection eu={rep.eu} lang={lang} />
          <UnreadList unread={rep.unread} missed={rep.missed} />
          {rep.truncated ? <Notice tone="warning" className="mt-5">{t("truncated", { max: MAX_DECREE_CHARS })}</Notice> : null}
          {demo ? <p className="mt-3 text-small text-ink-2">{tc("demo")}</p> : null}
        </div>
        <div className="grid grid-cols-1 content-start gap-5">
          {stale ? null : (
            <div className="flex flex-wrap gap-2.5 lg:flex-col lg:items-start">
              <ButtonLink href={`/proveri/np/doklad#${rep.fragment}`} icon="print">{t("print")}</ButtonLink>
              <CopyButton text={reportText(rep, t, tc, lang)}>{t("copy")}</CopyButton>
              <CopyButton text={rep.permalink}>{t("copyLink")}</CopyButton>
            </div>
          )}
          <Notice>{t("disclaimer")}</Notice>
          <TrustBoundary title={tc("trust")}>
            <p>{t("proves", { proved: rep.proved, total: rep.tally.total })}</p>
            <p className="mt-1.5">{t("provesNot")}</p>
          </TrustBoundary>
          <p className="text-small text-ink-2">{notes.coverage}</p>
        </div>
      </Columns>
    </article>
  );
}
