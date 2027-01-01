// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * `report` in the answers of /api/v1/check and /api/v1/check-decree: what the printed report says,
 * for an application that shows it or opens it (`url`). The shape is a promise (docs/DATA-CONTRACT.md):
 * fields are added, never renamed. Not the model of the page (report.ts), which may change.
 */

import type { DvIssue } from "@murtvi/schema";
import { createTranslator } from "next-intl";
import bg from "@/messages/bg.json";
import { SITE_URL } from "../format";
import type { CheckDataset, CheckVerdict, CheckVerdictResult } from "./check";
import { checkReading, type DecreeCheck } from "./decree";
import type { EuAnswer } from "./eu-status";
import { euDetails, euHeadline, euMeasureLine } from "./eu-words";
import { decreeReport, headline, outcomeLine, reportWords, type ReportRow, type Words } from "./report";

export interface ReportJson {
  version: 1;
  /** The report to print or to save as PDF. Citations and the day are after the #, which a browser does not send. */
  url: string;
  title: string;
  /** The day checked against, and the day of the data. */
  date: string;
  asOf: string;
  summary: string;
  provisions: {
    label: string;
    act: { slug: string; short: string; title: string };
    times: number;
    inForce: boolean;
    verdict: CheckVerdict;
    /** The verdict in words. */
    state: string;
    /** The text of that day: since when, until when, and whether a change is missing from it. */
    text?: { from: string; to?: string; missingChange?: true };
    dv?: DvIssue & { url?: string };
    url: string;
    /** In force on the day, and another text or none on the day of the data. */
    changedSince?: { date: string; verdict: CheckVerdict; dv?: DvIssue };
    problems?: { id: string; url: string }[];
  }[];
  /** Cited, and not checked: `why` in words. */
  notChecked: { label: string; times: number; why: string }[];
  /** The EU acts cited: what the snapshot of CELLAR says about each act (never its article), in words. Absent when none is cited or the server has no snapshot. */
  euActs?: {
    label: string;
    celex?: string;
    times: number;
    state: EuAnswer["state"];
    /** The answer in one line, then the days and who repealed it. */
    line: string;
    details: string[];
    /** A directive: what Bulgaria notified to the Commission, as notified. */
    measures?: string[];
    url?: string;
    /** The day of the snapshot, and the credit to show. */
    asOf: string;
    source: string;
  }[];
  /** Places that begin as a citation and could not be read. */
  unread: number;
  /** The text was longer than what is read. */
  truncated: boolean;
  disclaimer: string;
}

const t = reportWords("document", createTranslator({ locale: "bg", messages: { decree: bg.decree }, namespace: "decree" }) as unknown as Words);
const tc = createTranslator({ locale: "bg", messages: { check: bg.check }, namespace: "check" }) as unknown as Words;

const problemsOf = (r: ReportRow) => [...new Set([...(r.finding ? [r.finding.id] : []), ...r.problems.map((p) => p.id)])].map((id) => ({ id, url: `${SITE_URL}/nahodka/${id}` }));

export function reportJson(r: DecreeCheck): ReportJson {
  const rep = decreeReport(r, { lang: "bg", kind: "document" });
  const provisions: ReportJson["provisions"] = [];
  const notChecked: ReportJson["notChecked"] = [];
  for (const x of rep.rows) {
    const state = outcomeLine(x.outcome, t, tc, "bg");
    if (x.outcome.type !== "verdict" || x.status === "unchecked" || !x.act) {
      notChecked.push({ label: x.label, times: x.count, why: state });
      continue;
    }
    const later = x.later.at(-1);
    const problems = problemsOf(x);
    provisions.push({
      label: x.label,
      act: x.act,
      times: x.count,
      inForce: x.status === "ok",
      verdict: x.outcome.verdict,
      state,
      ...(x.version ? { text: { from: x.version.from, ...(x.version.to ? { to: x.version.to } : {}), ...(x.version.partial ? { missingChange: true as const } : {}) } } : {}),
      ...(x.source ? { dv: { ...x.source.dv, ...(x.source.url ? { url: x.source.url } : {}) } } : {}),
      url: x.provisionUrl!,
      ...(later ? { changedSince: { date: later.date, verdict: later.verdict, ...(later.amended ? { dv: later.amended } : {}) } } : {}),
      ...(problems.length ? { problems } : {}),
    });
  }
  const euActs = rep.eu.map(({ cited, answer: a }) => ({
    label: a.label,
    ...(a.celex ? { celex: a.celex } : {}),
    times: cited.count,
    state: a.state,
    line: euHeadline(a, tc, "bg"),
    details: euDetails(a, tc, "bg").slice(0, -1),
    ...(a.measures?.length ? { measures: a.measures.map((m) => euMeasureLine(m, tc, "bg")) } : {}),
    ...(a.href ? { url: a.href } : {}),
    asOf: a.asOf,
    source: a.source,
  }));
  return { version: 1, url: rep.reportUrl, title: t("reportTitle"), date: rep.date, asOf: rep.asOf, summary: headline(rep, t, "bg"), provisions, notChecked, ...(euActs.length ? { euActs } : {}), unread: rep.missed, truncated: rep.truncated, disclaimer: t("disclaimer") };
}

/** The report of one citation with a verdict. */
export function citationReport(ds: CheckDataset, r: CheckVerdictResult, today: string): ReportJson | undefined {
  const one = checkReading(ds, { citations: [{ start: 0, end: 0, raw: r.label, path: r.path, act: r.act.slug }], dates: [], unread: [], truncated: false }, r.date, today);
  return one.type === "decree" ? reportJson(one) : undefined;
}
