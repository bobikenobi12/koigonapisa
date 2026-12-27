// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { ErrorState } from "@/components/ui/error-state";
import { Field, Input } from "@/components/ui/field";
import { TextLink } from "@/components/ui/link";
import { TierMark } from "@/components/ui/marks";
import { Notice, TrustBoundary } from "@/components/ui/notice";
import { EmptyState, SkeletonBlock } from "@/components/ui/states";
import { Table } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { MAX_DECREE_CHARS, type DecreeCheck, type DecreeReading, type DecreeResult } from "@/lib/legal/decree";
import { readDecreeFragment } from "@/lib/legal/permalink";
import { dateLine, decreeReport, headline, laterLine, reportText, type DecreeReport, type ReportRow } from "@/lib/legal/report";
import type { Lang } from "@/lib/trust";
import { decreeQuestion } from "./decree-question";
import { RowName, RowSource, RowState, UnreadList } from "./decree-result";
import { useAsk } from "./use-ask";

/** A URL without its scheme, for paper: the reader types it, the PDF keeps the link. */
const bare = (url: string) => url.replace(/^https?:\/\//, "");

/**
 * The check behind a `#np=…` link as a sheet of A4, to print or to save as PDF from the browser's own
 * window. Nothing is drawn on the server; the decree's number is typed here and stays here. The h1
 * is the page's.
 */
export function DecreeReportView({ lang, covered }: { lang: Lang; covered: number }) {
  const t = useTranslations("decree");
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
      <EmptyState icon="doc" title={t(state === "missing" ? "reportMissing" : "reportBroken")} actions={<ButtonLink href="/proveri/np" variant="primary">{t("openCheck")}</ButtonLink>}>
        {t("reportMissingDetail")}
      </EmptyState>
    );
  }
  if (failure) return <ErrorState reason={failure.reason} retryAfter={failure.retryAfter} onRetry={retry} busy={pending} />;

  const ready = state !== "start";
  const rep = ready ? decreeReport(state, { lang, covered }) : undefined;
  const no = decreeNo.trim();

  function download() {
    if (!rep) return;
    const blob = new Blob([`\ufeff${reportText(rep, t, tc, lang, no)}\n`], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `spravka-np-${rep.date}.txt`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  return (
    <div>
      <div className="mb-8 grid max-w-[48rem] grid-cols-1 gap-5 print:hidden">
        <Field label={t("decreeNoLabel")} optional={t("decreeNoOptional")} hint={t("decreeNoHint")} className="max-w-[24rem]">
          {(ids) => <Input {...ids} type="text" value={decreeNo} maxLength={80} onChange={(e) => setDecreeNo(e.target.value)} autoComplete="off" spellCheck={false} />}
        </Field>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
          <Button variant="primary" icon="print" disabled={!ready} onClick={() => window.print()}>{t("printNow")}</Button>
          <Button icon="download" disabled={!ready} onClick={download}>{t("downloadText")}</Button>
          {rep ? <TextLink look="action" href={`/proveri/np#${rep.fragment}`}>{t("backToCheck")}</TextLink> : null}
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
  const t = useTranslations("decree");
  const tc = useTranslations("check");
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
      <p className="mt-2 text-ink-2">
        {dateLine(rep, t)}
        {rep.decreeDate ? ` ${t("decreeDate", { date: formatDate(rep.decreeDate, lang) })}` : ""}
      </p>
      <div className="mt-5">
        <Table
          caption={t("reportTitle")}
          columns={[
            { key: "unit", label: t("colProvision"), className: "md:w-[30%]" },
            { key: "result", label: t("colResult"), className: "md:w-[26%]" },
            { key: "text", label: t("colText") },
          ]}
          rows={rep.rows.map((r, i) => ({ key: `${i}-${r.label}`, cells: [<Unit key="u" row={r} />, <Result key="r" row={r} lang={lang} />, <Text key="t" row={r} lang={lang} />] }))}
        />
      </div>
      {rep.rows.some((r) => r.later.length) ? <p className="mt-4 text-small text-ink-2">{t("laterNote")}</p> : null}
      {rep.rows.some((r) => r.qualifiers.length) ? <p className="mt-2 text-small text-ink-2">{t("qualifierNote")}</p> : null}
      <UnreadList unread={rep.unread} />
      {rep.truncated ? <p className="mt-3 text-small">{t("truncated", { max: MAX_DECREE_CHARS })}</p> : null}

      <div className="np-keep mt-7 grid grid-cols-1 gap-4">
        <Notice>{t("disclaimer")}</Notice>
        <TrustBoundary title={tc("trust")}>
          <p>{t("proves", { proved: rep.proved, total: rep.tally.total })}</p>
          <p className="mt-1.5">{t("provesNot")}</p>
        </TrustBoundary>
      </div>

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
      {r.later.map((x) => <span key={x.when} className="text-small">{laterLine(x, t, tc, lang)}</span>)}
    </div>
  );
}

function Text({ row: r, lang }: { row: ReportRow; lang: Lang }) {
  const t = useTranslations("decree");
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1 text-small">
      <span className="empty:hidden"><RowSource row={r} lang={lang} /></span>
      {r.source?.url ? <span className="hidden font-mono text-code break-all text-ink-2 print:block">{bare(r.source.url)}</span> : null}
      {r.theorem ? (
        <span className="text-ink-2">
          {t("proof")}: <code className="font-mono text-code break-all">{r.theorem.id}</code> (Lean {r.theorem.lean})
        </span>
      ) : null}
      {r.finding && r.findingUrl ? <span className="break-all"><TextLink href={`/nahodka/${r.finding.id}`}>{bare(r.findingUrl)}</TextLink></span> : null}
    </div>
  );
}
