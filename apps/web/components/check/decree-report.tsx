// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { CopyButton, PrintButton } from "@/components/ui/copy-button";
import { ErrorState } from "@/components/ui/error-state";
import { Field, Input } from "@/components/ui/field";
import { TextLink } from "@/components/ui/link";
import { TierMark } from "@/components/ui/marks";
import { Notice, TrustBoundary } from "@/components/ui/notice";
import { EmptyState, SkeletonBlock } from "@/components/ui/states";
import { Table } from "@/components/ui/table";
import { formatDate, formatDv } from "@/lib/format";
import { problemLine } from "@/lib/legal/answer";
import { MAX_DECREE_CHARS, type DecreeCheck, type DecreeReading, type DecreeResult } from "@/lib/legal/decree";
import { readDecreeFragment } from "@/lib/legal/permalink";
import { dateLine, decreeReport, headline, laterLine, reportSources, reportText, reportWords, versionLine, type DecreeReport, type ReportKind, type ReportRow, type ReportSource, type Words } from "@/lib/legal/report";
import type { Lang } from "@/lib/trust";
import { decreeQuestion } from "./decree-question";
import { RowName, RowState, UnreadList } from "./decree-result";
import { EuSection } from "./eu-section";
import { useAsk } from "./use-ask";

/** A URL without its scheme, for paper: the reader types it, the PDF keeps the link. */
const bare = (url: string) => url.replace(/^https?:\/\//, "");

/** The report's own on paper; the sheet, its colours and its tables are the design system's (docs/DESIGN.md „Print“). */
const PRINT_CSS = `
@media print {
  .np-report { padding-right: 1px; }
  .np-report footer .font-mono { font-size: 8.5px; }
  .np-report tbody :is(td, th):nth-child(-n + 2) { width: 25%; }
  .np-keep { break-inside: avoid; }
}
`;

/**
 * The check behind a `#np=…` link as a sheet of A4, to print or to save as PDF from the browser's own
 * window. Nothing is drawn on the server; the decree's number is typed here and stays here. The h1
 * is the page's.
 */
export function DecreeReportView({ lang, covered, kind = "decree" }: { lang: Lang; covered: number; kind?: ReportKind }) {
  const t = reportWords(kind, useTranslations("decree") as unknown as Words);
  const tc = useTranslations("check");
  const [state, setState] = useState<"start" | "missing" | "broken" | DecreeCheck>("start");
  const [decreeNo, setDecreeNo] = useState("");
  const reading = useRef<DecreeReading | null>(null);
  const { slow, pending, failure, ask, retry } = useAsk<{ result: DecreeResult }>(({ result: r }) => setState(r.type === "decree" ? { ...r, dates: reading.current!.dates } : "broken"));

  useEffect(() => {
    const read = () => {
      const { hash } = window.location;
      const link = readDecreeFragment(hash);
      if (!link) {
        setState(hash.length > 1 ? "broken" : "missing");
        return;
      }
      reading.current = link.reading;
      setState("start");
      ask(decreeQuestion(link.reading, link.date));
    };
    const id = window.setTimeout(read);
    window.addEventListener("hashchange", read);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("hashchange", read);
    };
  }, [ask]);

  if (state === "missing" || state === "broken") {
    return (
      <EmptyState icon="doc" title={t(state === "missing" ? "reportMissing" : "reportBroken")} actions={<ButtonLink href={kind === "decree" ? "/proveri/np" : "/proveri"} variant="primary">{t("openCheck")}</ButtonLink>}>
        {t("reportMissingDetail")}
      </EmptyState>
    );
  }
  if (failure) return <ErrorState reason={failure.reason} retryAfter={failure.retryAfter} onRetry={retry} busy={pending} />;

  const ready = state !== "start";
  const rep = ready ? decreeReport(state, { lang, covered, kind }) : undefined;
  const no = decreeNo.trim();

  function download() {
    if (!rep) return;
    const blob = new Blob([`\ufeff${reportText(rep, t, tc, lang, no)}\n`], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${kind === "decree" ? "spravka-np" : "doklad"}-${rep.date}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div>
      <style>{PRINT_CSS}</style>
      <div className="mb-8 grid max-w-[48rem] grid-cols-1 gap-5 print:hidden">
        <Field label={t("decreeNoLabel")} optional={t("decreeNoOptional")} hint={t("decreeNoHint")} className="max-w-[24rem]">
          {(ids) => <Input {...ids} type="text" value={decreeNo} maxLength={80} onChange={(e) => setDecreeNo(e.target.value)} autoComplete="off" spellCheck={false} />}
        </Field>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <PrintButton variant="primary" disabled={!ready}>{t("printNow")}</PrintButton>
          <Button icon="download" disabled={!ready} onClick={download}>{t("downloadText")}</Button>
          {rep && kind === "decree" ? <TextLink look="action" href={`/proveri/np#${rep.fragment}`}>{t("backToCheck")}</TextLink> : null}
          <span className="basis-full text-small text-ink-2">{t("printHint")}</span>
        </div>
      </div>
      {rep ? (
        <ReportSheet rep={rep} lang={lang} decreeNo={no} />
      ) : (
        <div>
          <SkeletonBlock shape="table" count={4} label={t("reportLoading")} />
          {slow ? (
            <p role="status" className="mt-4 flex flex-wrap items-center gap-4">
              {t("slow")} <Button size="sm" icon="refresh" onClick={retry}>{t("recheck")}</Button>
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function ReportSheet({ rep, lang, decreeNo }: { rep: DecreeReport; lang: Lang; decreeNo: string }) {
  const t = reportWords(rep.kind, useTranslations("decree") as unknown as Words);
  const decree = rep.kind === "decree";
  const tc = useTranslations("check");
  const sources = reportSources(rep, lang);
  const today = new Date();
  const printed = formatDate(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`, lang);
  return (
    <article className="np-report">
      <header>
        {decreeNo ? <p className="font-semibold break-words">{t("decreeNo", { no: decreeNo })}</p> : null}
        <p className="text-small text-ink-2">
          {t("printedFrom", { date: printed })}. {t("dataAsOf", { date: formatDate(rep.asOf, lang) })}.
        </p>
      </header>
      <h2 className="mt-5 max-w-[30em] text-title">{headline(rep, t, lang)}</h2>
      {decree ? (
        <p className="mt-2 text-ink-2">
          {dateLine(rep, t)}
          {rep.decreeDate ? ` ${t("decreeDate", { date: formatDate(rep.decreeDate, lang) })}` : ""}
        </p>
      ) : null}
      <div className="mt-5">
        <Table
          caption={t("reportTitle")}
          columns={[
            { key: "unit", label: t("colProvision"), className: "md:w-[30%]" },
            { key: "result", label: t("colResult"), className: "md:w-[26%]" },
            { key: "text", label: t("colText") },
          ]}
          rows={rep.rows.map((r, i) => ({ key: `${i}-${r.label}`, cells: [<Unit key="u" row={r} />, <Result key="r" row={r} lang={lang} />, <Text key="t" row={r} numbers={sources.numbers[i]!} lang={lang} />] }))}
        />
      </div>
      {decree && rep.rows.some((r) => r.later.length) ? <p className="mt-4 text-small text-ink-2">{t("laterNote")}</p> : null}
      {rep.rows.some((r) => r.qualifiers.length) ? <p className="mt-2 text-small text-ink-2">{t("qualifierNote")}</p> : null}
      <EuSection eu={rep.eu} lang={lang} />
      <UnreadList unread={rep.unread} missed={rep.missed} kind={rep.kind} />
      {rep.truncated ? <p className="mt-3 text-small">{t("truncated", { max: MAX_DECREE_CHARS })}</p> : null}

      <div className="np-keep mt-7 grid grid-cols-1 gap-4">
        <Notice>{t("disclaimer")}</Notice>
        <TrustBoundary title={tc("trust")}>
          <p>{t("proves", { proved: rep.proved, total: rep.tally.total })}</p>
          <p className="mt-1.5">{t("provesNot")}</p>
        </TrustBoundary>
      </div>

      <Sources list={sources.list} lang={lang} />

      <footer className="mt-5 grid grid-cols-1 gap-1.5 text-small text-ink-2">
        <p>
          {t("coverage", { count: rep.covered })} <TextLink href={rep.coverageUrl.replace(/^https?:\/\/[^/]+/, "")}>{bare(rep.coverageUrl)}</TextLink>
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
          <CopyButton text={rep.permalink}>{t("copyLink")}</CopyButton>
          <span>{t("linkHolds")}</span>
        </div>
        {/* on paper the link has to be readable; on a screen it is twenty lines of noise */}
        <p className="np-keep hidden font-mono text-code break-all print:block">{bare(rep.permalink)}</p>
      </footer>
    </article>
  );
}

function Unit({ row: r }: { row: ReportRow }) {
  const t = useTranslations("decree");
  return (
    <>
      {r.href ? <TextLink look="quiet" href={r.href}><RowName row={r} /></TextLink> : <RowName row={r} />}
      {r.role ? <span className="block text-small font-normal text-ink-2">{t(`role.${r.role}`)}</span> : null}
      {r.count > 1 ? <span className="block text-small font-normal text-ink-2">{t("times", { count: r.count })}</span> : null}
    </>
  );
}

function Result({ row: r, lang }: { row: ReportRow; lang: Lang }) {
  const t = useTranslations("decree");
  const tc = useTranslations("check");
  return (
    <div className="grid grid-cols-1 gap-1" data-status={r.status}>
      <RowState row={r} lang={lang} />
      {r.finding ? <TierMark tier={r.finding.tier} /> : null}
      {r.problems.length ? (
        <span data-testid="provision-problems" className="grid grid-cols-1 gap-1 text-small">
          {problemLine(r.problems, tc)}
          <TierMark tier={r.problems[0]!.tier} />
        </span>
      ) : null}
      {r.later.map((x) => <span key={x.when} className="text-small">{laterLine(x, t, tc, lang)}</span>)}
    </div>
  );
}

/** Which text it was, in words. Its address, the proof and the problem's page are in the list at the end, under these numbers. */
function Text({ row: r, numbers, lang }: { row: ReportRow; numbers: number[]; lang: Lang }) {
  const t = useTranslations("decree");
  const tc = useTranslations("check");
  if (!r.version && !r.source) return null;
  return (
    <span className="text-small">
      {r.version ? `${versionLine({ from: r.version.from, to: r.version.to }, tc, lang)}${r.source?.role === "version" ? ", " : ". "}` : null}
      {r.source ? `${r.source.role === "version" ? t(r.version ? "versionSource" : "changeSource") : t("actSource")} ${formatDv(r.source.dv, lang).replace(/ (?=г\.)/u, "\u00a0")}` : null}
      {/* not links: the address after # is the check itself */}
      <span className="whitespace-nowrap">
        {numbers.map((n, i) => (
          <sup key={n} className="text-tiny">
            {i ? ", " : null}
            <span className="sr-only">{t("sourceNo", { n })}</span>
            <span aria-hidden="true">{n}</span>
          </sup>
        ))}
      </span>
      {r.version?.partial ? <span className="mt-1 block text-amber">{tc("versionPartial")}</span> : null}
      {r.copy ? <span className="mt-1 block">{tc("basis", { ...r.copy, act: r.act?.short ?? "" })}</span> : null}
    </span>
  );
}

function Sources({ list, lang }: { list: ReportSource[]; lang: Lang }) {
  const t = useTranslations("decree");
  if (!list.length) return null;
  return (
    <section className="mt-7">
      <h3 className="text-item">{t("sources")}</h3>
      <ol data-testid="report-sources" className="mt-2 grid list-decimal grid-cols-1 gap-1 pl-7 text-small text-ink-2">
        {list.map((s) => (
          <li key={s.kind === "proof" ? s.theorem : s.url} className="np-keep pl-1 break-words">
            {s.kind === "proof" ? (
              <>{t("proof")}, {s.label}: <span className="font-mono text-code">{s.theorem}</span> (Lean {s.lean})</>
            ) : (
              <>
                <TextLink href={s.kind === "dv" ? s.url : `/nahodka/${s.id}`}>{s.kind === "dv" ? formatDv(s.dv, lang) : t("sourceProblem", { tgt: s.tgt })}</TextLink>
                <span className="hidden print:inline">, {bare(s.url)}</span>
              </>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
