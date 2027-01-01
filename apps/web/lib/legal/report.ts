// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The court-ready report for a decree check (#50), as plain data: one row per cited provision with
 * its verdict on the day of the violation, the ДВ issue behind it, the Lean theorem when there is
 * one, and the links a reader needs (permalink, coverage). The printed page and the copied text
 * both render this, so they cannot say different things. Words come from the caller's messages;
 * nothing here is translated.
 */

import type { DvIssue, Tier } from "@murtvi/schema";
import { formatDate, formatDv, localePath, SITE_URL } from "../format";
import type { Lang } from "../trust";
import type { CheckResult, CheckVerdict, ProvisionProblem } from "./check";
import { dayHref, isText, problemLine, problemsToTell } from "./answer";
import { MAX_DECREE_CHARS, missedIn, qualifiersOf, type CitationRole, type DecreeCheck, type DecreeLink, type EuLink, type LaterVerdict } from "./decree";
import { pathLabel } from "./path";
import { euDetails, euHeadline, euMeasureLine } from "./eu-words";
import { decreeFragment, documentFragment } from "./permalink";
import { copyWords } from "./text-basis";
import { versionLine, type Words } from "./version-line";

export { versionLine, type Words };

/** How a row reads at a glance: in force, a defect we stand behind, a defect to check, or no answer. */
export type ReportStatus = "ok" | "defect" | "signal" | "unchecked";

export type ReportOutcome =
  | { type: "verdict"; verdict: CheckVerdict }
  | { type: "uncovered" }
  | { type: "before-seed"; knownFrom: string }
  | { type: "unknown-unit" }
  | { type: "after-data"; asOf: string }
  | { type: "no-act" }
  | { type: "ambiguous" };

export interface ReportRow {
  label: string;
  /** The label without the изр./пр. */
  cite: string;
  /** The act, when it is one we have. */
  act?: { slug: string; short: string; title: string };
  /** The provision in the act's address, when there is a verdict on it. */
  slug?: string;
  role?: CitationRole;
  count: number;
  status: ReportStatus;
  outcome: ReportOutcome;
  /** изр./пр. kept in the label: only the whole provision is checked. */
  qualifiers: string[];
  version?: { from: string; to?: string; partial?: boolean };
  source?: { role: "version" | "act"; dv: DvIssue; url?: string };
  /** For `check.basis`: the words are from one consolidated copy. What is known only of the act is said once, on its first row. */
  copy?: ReturnType<typeof copyWords>;
  /** The Lean theorem that decides the verdict, only when the kernel agrees with the site. */
  theorem?: { id: string; lemma: string; lean: string };
  /** False: neither a theorem nor a certified finding backs this verdict. */
  certified: boolean;
  findingUrl?: string;
  provisionUrl?: string;
  /** The same as a path of the site, for a link on it. */
  href?: string;
  /** The published problem behind the verdict. */
  finding?: { id: string; tier: Tier };
  /** Problems inside a provision that itself is in force. */
  problems: ProvisionProblem[];
  /** A § that the act has in several parts. */
  candidates?: { label: string; href: string }[];
  later: LaterVerdict[];
}

/** A penalty decree, or any other text with citations: the same rows, other words around them. */
export type ReportKind = "decree" | "document";

/** The words that a document's report has of its own (messages `decree.document`). */
const DOCUMENT_WORDS = new Set(["reportTitle", "disclaimer", "unreadDetail", "reportLoading", "reportMissingDetail", "openCheck", "decreeNo", "decreeNoLabel"]);

/** The `decree` messages as the report of this kind says them. */
export const reportWords = (kind: ReportKind, t: Words): Words => (kind === "decree" ? t : (k, v) => t(DOCUMENT_WORDS.has(k) ? `document.${k}` : k, v));

export interface DecreeReport {
  kind: ReportKind;
  date: string;
  dateSource: DecreeCheck["dateSource"];
  decreeDate?: string;
  asOf: string;
  /** The day checked is after the data's date: later ДВ issues are not in it. */
  afterAsOf: boolean;
  lean?: string;
  counts: DecreeCheck["counts"];
  /** What the headline says; always equal to the rows. `rest`: without an answer. */
  tally: { total: number; ok: number; bad: number; rest: number };
  /** The rows a theorem or a problem above „За проверка“ stands behind. */
  proved: number;
  /** Those that were not in force first, then those without an answer. */
  rows: ReportRow[];
  unread: string[];
  /** How many places were not read; `unread` has their words only where the text was read. */
  missed: number;
  truncated: boolean;
  /** The URL fragment (without "#") that reproduces this check: citations and dates only. */
  fragment: string;
  /** The check page, re-running this check (no decree text in it). */
  permalink: string;
  /** This printable report, for the same check. */
  reportUrl: string;
  /** How many acts are checked at all. */
  covered: number;
  coverageUrl: string;
  /** The EU acts cited and what the EU snapshot says about each (docs/EU.md). Beside the rows, never counted in them. */
  eu: EuLink[];
}

/** How many notified measures of a directive a report lists before „и още N“. */
export const EU_MEASURES_SHOWN = 8;

/** The lines about the EU acts a document cites: a title, one line an act, then the day of the data and whose it is. `tc`: the `check` messages. */
export function euLines(eu: EuLink[], tc: Words, lang: Lang): string[] {
  if (!eu.length) return [];
  const lines = [tc("euTitle")];
  for (const { answer: a } of eu) {
    const details = euDetails(a, tc, lang).slice(0, -1);
    lines.push(`• ${euHeadline(a, tc, lang)}${details.length ? `. ${details.join(" ")}` : ""}${a.href ? ` ${a.href}` : ""}`);
    if (a.measures?.length) {
      lines.push(`  ${tc("euMeasures")}:`);
      for (const m of a.measures.slice(0, EU_MEASURES_SHOWN)) lines.push(`  – ${euMeasureLine(m, tc, lang)}`);
      if (a.measures.length > EU_MEASURES_SHOWN) lines.push(`  ${tc("euMore", { count: a.measures.length - EU_MEASURES_SHOWN })}`);
      lines.push(`  ${tc("euMeasuresNote")}`);
    }
  }
  const first = eu[0]!.answer;
  lines.push(`${tc("euArticle")} ${tc("euAsOf", { date: formatDate(first.asOf, lang), source: first.source })}`);
  return lines;
}

/** „чл. 6, ал. 1 от ЗДвП“, or the citation as read when it reached no act. */
function citeOf(l: DecreeLink): string {
  if (l.result.type === "verdict") return l.result.label;
  return `${pathLabel(l.citation.path)}${l.citation.actText ? ` от ${l.citation.actText}` : ""}`;
}

const actOf = (r: CheckResult) => ("act" in r ? { slug: r.act.slug, short: r.act.short, title: r.act.title } : undefined);

function row(l: DecreeLink, lang: Lang): ReportRow {
  const r = l.result;
  const cite = citeOf(l);
  const qualifiers = qualifiersOf(l.citation.raw);
  const act = actOf(r);
  const base = {
    label: qualifiers.length && r.type === "verdict" ? `${cite} (${qualifiers.join(", ")})` : cite,
    cite,
    ...(act ? { act } : {}),
    ...(l.citation.role ? { role: l.citation.role } : {}),
    count: l.count,
    qualifiers,
    problems: r.type === "verdict" ? problemsToTell(r.problems) : [],
    later: l.later,
  };
  if (r.type !== "verdict") {
    const outcome: ReportOutcome =
      r.type === "before-seed"
        ? r.reason === "unknown-unit"
          ? { type: "unknown-unit" }
          : { type: "before-seed", knownFrom: r.knownFrom }
        : r.type === "after-data"
          ? { type: "after-data", asOf: r.asOf }
          : r.type === "uncovered" || r.type === "ambiguous"
            ? { type: r.type }
            : { type: "no-act" };
    return { ...base, status: "unchecked", outcome, certified: false, later: [], ...(r.type === "ambiguous" ? { candidates: r.candidates } : {}) };
  }
  const copy = copyWords(r.basis);
  const theorem = r.kernel?.agrees ? { id: r.kernel.theorem, lemma: r.kernel.lemma, lean: r.kernel.lean } : undefined;
  return {
    ...base,
    slug: r.slug,
    // two texts under one number: we cannot say which one the decree means
    status: r.verdict === "ok" ? "ok" : r.verdict === "ambiguous" ? "unchecked" : r.finding && r.tier !== "signal" ? "defect" : "signal",
    outcome: { type: "verdict", verdict: r.verdict },
    ...(r.version && isText(r.verdict) ? { version: r.version } : {}),
    ...(copy ? { copy } : {}),
    ...(r.source ? { source: { role: r.source.role, dv: r.source.dv, ...(r.source.url ? { url: r.source.url } : {}) } } : {}),
    ...(theorem ? { theorem } : {}),
    certified: Boolean(theorem || r.finding),
    ...(r.finding ? { findingUrl: `${SITE_URL}${localePath(lang, `/nahodka/${r.finding.id}`)}` } : {}),
    ...(r.finding ? { finding: { id: r.finding.id, tier: r.finding.tier } } : {}),
    provisionUrl: `${SITE_URL}${localePath(lang, dayHref(r))}`,
    href: dayHref(r),
  };
}

const ORDER: Record<ReportStatus, number> = { defect: 0, signal: 0, unchecked: 1, ok: 2 };

/** The report for a finished check. `covered`: how many acts we check. */
export function decreeReport(r: DecreeCheck, { lang, covered = 0, kind = "decree" }: { lang: Lang; covered?: number; kind?: ReportKind }): DecreeReport {
  const frag = kind === "decree" ? decreeFragment(r) : documentFragment(r);
  const reportUrl = `${SITE_URL}${localePath(lang, kind === "decree" ? "/proveri/np/doklad" : "/proveri/doklad")}#${frag}`;
  const lean = r.links.map((l) => (l.result.type === "verdict" && l.result.kernel?.agrees ? l.result.kernel.lean : undefined)).find(Boolean);
  const rows = r.links.map((l) => row(l, lang)).sort((a, b) => ORDER[a.status] - ORDER[b.status]);
  const told = new Set<string>();
  for (const x of rows) {
    if (x.copy?.what !== "act" || !x.act) continue;
    if (told.has(x.act.slug)) delete x.copy;
    told.add(x.act.slug);
  }
  const count = (...of: ReportStatus[]) => rows.filter((x) => of.includes(x.status)).length;
  return {
    kind,
    date: r.date,
    dateSource: r.dateSource,
    ...(r.decreeDate ? { decreeDate: r.decreeDate } : {}),
    asOf: r.asOf,
    afterAsOf: r.date > r.asOf,
    ...(lean ? { lean } : {}),
    counts: r.counts,
    tally: { total: rows.length, ok: count("ok"), bad: count("defect", "signal"), rest: count("unchecked") },
    proved: rows.filter((x) => x.theorem || (x.finding && x.finding.tier !== "signal")).length,
    rows,
    unread: r.unread.map((u) => `${u.raw}…`),
    missed: missedIn(r),
    truncated: r.truncated,
    fragment: frag,
    permalink: kind === "decree" ? `${SITE_URL}${localePath(lang, "/proveri/np")}#${frag}` : reportUrl,
    reportUrl,
    covered,
    coverageUrl: `${SITE_URL}${localePath(lang, "/pokritie")}`,
    eu: r.eu ?? [],
  };
}

/** Where the texts of the row's provision on the two days stand side by side: that provision, not the whole act. */
export const compareHref = (r: Pick<ReportRow, "act" | "slug">, from: string, to: string): string | undefined =>
  r.act ? `/akt/${r.act.slug}/izmenenia/mezhdu?ot=${from}&do=${to}${r.slug ? `&tekst=${r.slug}` : ""}` : undefined;

/** The address of a problem's page. */
export const problemUrl = (id: string, lang: Lang): string => `${SITE_URL}${localePath(lang, `/nahodka/${id}`)}`;

export type ReportSource = { url: string } & ({ kind: "dv"; dv: DvIssue } | { kind: "problem"; id: string; tgt: string } | { kind: "proof"; theorem: string; lean: string; label: string });

/** What the printed table points to with small numbers: each source once, in the order of the rows. */
export function reportSources(rep: Pick<DecreeReport, "rows">, lang: Lang): { list: ReportSource[]; numbers: number[][] } {
  const list: ReportSource[] = [];
  const at = new Map<string, number>();
  const number = (key: string, make: () => ReportSource) => {
    if (!at.has(key)) at.set(key, list.push(make()));
    return at.get(key)!;
  };
  const numbers = rep.rows.map((r) => {
    const out: number[] = [];
    const { source, theorem, finding } = r;
    if (source?.url) out.push(number(source.url, () => ({ kind: "dv", dv: source.dv, url: source.url! })));
    if (finding) out.push(number(finding.id, () => ({ kind: "problem", id: finding.id, tgt: r.label, url: problemUrl(finding.id, lang) })));
    for (const p of r.problems) out.push(number(p.id, () => ({ kind: "problem", id: p.id, tgt: p.tgt, url: problemUrl(p.id, lang) })));
    if (theorem) out.push(number(theorem.id, () => ({ kind: "proof", theorem: theorem.id, lean: theorem.lean, label: r.cite, url: "" })));
    return out;
  });
  return { list, numbers };
}

/** A later day: the verdict changed, or the provision stayed in force with its text amended. */
export function laterLine(x: LaterVerdict, t: Words, tc: Words, lang: Lang): string {
  const at = { date: formatDate(x.date, lang), when: t(`when.${x.when}`) };
  if (x.amended) return t("laterAmended", { ...at, dv: formatDv(x.amended, lang) });
  return t("later", { ...at, verdict: tc(`verdict.${x.verdict}`) });
}

/** What a row says on the day: the verdict, or why it was not checked. */
export function outcomeLine(o: ReportOutcome, t: Words, tc: Words, lang: Lang): string {
  switch (o.type) {
    case "verdict":
      return tc(`verdict.${o.verdict}`);
    case "uncovered":
      return t("uncovered");
    case "before-seed":
      return t("beforeSeed", { from: formatDate(o.knownFrom, lang) });
    case "unknown-unit":
      return t("unknownUnit");
    case "after-data":
      return t("afterData", { asOf: formatDate(o.asOf, lang) });
    case "no-act":
      return t("noAct");
    case "ambiguous":
      return t("ambiguous");
  }
}

/** „3 от 4 разпоредби са били в сила на 12.05.2024. 1 не е.“ Only about the texts: never whether a fine stands. */
export function headline(rep: Pick<DecreeReport, "tally" | "date">, t: Words, lang: Lang): string {
  const { total, ok, bad, rest } = rep.tally;
  const date = formatDate(rep.date, lang);
  if (!ok && !bad) return t("headNone", { total, date });
  const out: string[] = [];
  if (ok === total) out.push(t("headAll", { total, date }));
  else if (bad === total) out.push(t("headBad", { total, date }));
  else if (ok) {
    out.push(t("headSome", { ok, total, date }));
    if (bad) out.push(t("headSomeBad", { count: bad }));
  } else out.push(t("headBadSome", { bad, total, date }));
  if (rest) out.push(t("headRest", { count: rest }));
  return out.join(" ");
}

/** Where the day came from. */
export const dateLine = (rep: Pick<DecreeReport, "dateSource">, t: Words): string => t({ given: "dateGiven", found: "dateFound", guessed: "dateGuessed", today: "dateToday" }[rep.dateSource]);

/** The plain-text report, for pasting into an objection or a letter to a lawyer, or saving as a file. */
export function reportText(rep: DecreeReport, words: Words, tc: Words, lang: Lang, decreeNo = ""): string {
  const t = reportWords(rep.kind, words);
  const lines = [t("reportTitle"), ...(decreeNo ? [t("decreeNo", { no: decreeNo })] : []), headline(rep, t, lang), ...(rep.kind === "decree" ? [dateLine(rep, t)] : []), ""];
  for (const r of rep.rows) {
    let line = `• ${r.label}: ${outcomeLine(r.outcome, t, tc, lang)}`;
    if (r.outcome.type === "verdict") {
      if (r.version) line += `. ${versionLine(r.version, tc, lang)}`;
      if (r.source) line += ` (${r.source.role === "version" ? t(r.version ? "versionSource" : "changeSource") : t("actSource")} ${formatDv(r.source.dv, lang)}${r.source.url ? `, ${r.source.url}` : ""})`;
      if (r.copy) line += `. ${tc("basis", { ...r.copy, act: r.act?.short ?? "" }).replace(/\.$/u, "")}`;
      if (r.theorem) line += ` [Lean: ${r.theorem.id}]`;
      if (r.findingUrl) line += ` ${r.findingUrl}`;
      if (r.problems.length) line += `; ${problemLine(r.problems, tc)} ${r.problems.map((p) => problemUrl(p.id, lang)).join(" ")}`;
      for (const x of r.later) line += `; ${laterLine(x, t, tc, lang)}`;
    }
    lines.push(line);
  }
  if (rep.eu.length) lines.push("", ...euLines(rep.eu, tc, lang));
  if (rep.missed) lines.push("", `${t("unread", { count: rep.missed })}${rep.unread.length ? `: ${rep.unread.join("; ")}` : ""}`);
  if (rep.truncated) lines.push("", t("truncated", { max: MAX_DECREE_CHARS }));
  if (rep.kind === "decree" && rep.rows.some((r) => r.later.length)) lines.push("", t("laterNote"));
  lines.push("", `${t("proves", { proved: rep.proved, total: rep.tally.total })} ${t("provesNot")}`);
  if (rep.covered) lines.push(t("coverage", { count: rep.covered }));
  lines.push(t("dataAsOf", { date: formatDate(rep.asOf, lang) }));
  lines.push("", `${t("permalink")}: ${rep.permalink}`);
  lines.push("", t("disclaimer"), t("reportFooter"));
  return lines.join("\n");
}
