// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Anchor, Cause, Finding, Reference, Unit } from "@murtvi/schema";
import { childUnits, findReference, getAct } from "./data";
import { causeLabel, formatDate, formatDv } from "./format";
import { struckDay } from "./legal/unit-status";
import { nearestUnit, versionAt } from "./lawyer";
import { dvIssueUrl } from "./legal/check";
import { citingUnit } from "./legal/second-unit";
import { joinTexts, versionText } from "./legal/text-table";
import { plainFinding } from "./plain";
import { excerptAround, problemView, type ProblemView } from "./problem";

/** The ДВ archive, for an issue whose page id we don't hold. */
export const DV_HOME = "https://dv.parliament.bg/DVWeb/broeveList.faces";

export interface HistoryRow {
  /** Absent when it was struck before our text begins. */
  from?: string;
  to?: string;
  status: Unit["versions"][number]["status"];
  cause: string;
  dv?: { label: string; url: string };
  by?: string;
}

/** Everything a lawyer needs to judge a finding, on one page (docs/REVIEW-LAWYERS.md §1). */
export interface Dossier {
  finding: Finding;
  date: string;
  citing: { label: string; quote?: string; text?: string };
  target: { label: string; exact: boolean; rows: HistoryRow[] };
  kernel?: { theorem: string; statement: string };
  anchors: Anchor[];
}

function row(unit: Unit, v: Unit["versions"][number]): HistoryRow {
  const c: Cause = v.cause;
  const from = v.status === "live" || v.status === "pending" ? v.span.from : struckDay(unit, v);
  const url = c.dv ? (dvIssueUrl(c.dv) ?? DV_HOME) : undefined;
  return {
    ...(from ? { from: formatDate(from, "bg") } : {}),
    ...(v.span.to ? { to: formatDate(v.span.to, "bg") } : {}),
    status: v.status,
    cause: causeLabel(c.type, "bg") + (c.ruling ? ` (${c.ruling})` : ""),
    ...(c.dv && url ? { dv: { label: formatDv(c.dv, "bg"), url } } : {}),
    ...(c.by ? { by: c.by.label } : {}),
  };
}

/** The citing provision's text on the day: its own, or its parts' when it has none of its own. */
function citingText(f: Finding, ref: Reference | undefined): string | undefined {
  const day = f.asOf;
  const a = getAct(f.src.act);
  const unit = a && citingUnit(a.units, { ...ref, src: f.src }, day);
  if (!a || !unit) return undefined;
  const own = versionText(versionAt(unit.versions, day));
  if (own) return own;
  const parts = childUnits(a, unit.slug)
    .map((c) => {
      const t = versionText(versionAt(c.versions, day));
      return t ? { lead: `${c.label}.`, text: t } : undefined;
    })
    .filter((p) => p !== undefined);
  return parts.length ? joinTexts(parts) : undefined;
}

/** The claim and what it rests on, short enough to judge without scrolling. */
export interface Facts {
  /** The site's claim, one sentence: the page's question is whether it holds. */
  claim: string;
  date: string;
  view: ProblemView;
  /** What the cited provision says (or said last), cut to a few lines. */
  targetText?: string;
  intendedText?: string;
  /** When and through what it stopped being in force. */
  since?: { date?: string; cause: string; dv?: { label: string; url: string } };
}

const SHORT = 170;
const cut = (s: string | undefined) => (s ? excerptAround(s, undefined, SHORT).before : undefined);

/** What a provision that is not in force said while it was: „(Отм. – ДВ, бр. …)“ is not its text. */
function lastWords(f: Finding): string | undefined {
  const unit = getAct(f.tgt.act)?.units.find((u) => u.slug === f.tgt.slug);
  return versionText(unit?.versions.findLast((v) => v.status === "live" && v.text && v.span.from <= f.asOf));
}

export function buildFacts(f: Finding): Facts {
  const view = problemView(f, findReference(f.reference), getAct(f.src.act), getAct(f.tgt.act));
  const { since, cause, text } = view.target;
  const claim = plainFinding(f, "bg").what;
  return {
    claim: claim.charAt(0).toLocaleUpperCase("bg") + claim.slice(1),
    date: formatDate(f.asOf, "bg"),
    view,
    targetText: cut(view.target.state === "live" ? text : lastWords(f)),
    intendedText: cut(view.intended?.text),
    ...(cause
      ? {
          since: {
            ...(since ? { date: formatDate(since, "bg") } : {}),
            cause: causeLabel(cause.type, "bg"),
            ...(cause.dv ? { dv: { label: formatDv(cause.dv, "bg"), url: dvIssueUrl(cause.dv) ?? DV_HOME } } : {}),
          },
        }
      : {}),
  };
}

export function buildDossier(f: Finding): Dossier {
  const ref = findReference(f.reference);
  const tgtAct = getAct(f.tgt.act);
  const units = new Map((tgtAct?.units ?? []).map((u) => [u.slug, u]));
  const unit = nearestUnit(units, f.tgt.slug);
  const kernel = f.proof
    ? { theorem: f.proof.theorem, statement: f.proof.statement }
    : ref?.kernel?.theorem
      ? { theorem: `${ref.kernel.theorem} [${ref.kernel.index ?? 0}]`, statement: ref.kernel.verdict ?? "" }
      : undefined;
  return {
    finding: f,
    date: formatDate(f.asOf, "bg"),
    citing: { label: f.src.label, ...(ref?.quote ? { quote: ref.quote } : {}), text: citingText(f, ref) },
    target: {
      label: unit?.label ?? f.tgt.label,
      exact: unit?.slug === f.tgt.slug,
      rows: unit ? unit.versions.map((v) => row(unit, v)) : [],
    },
    ...(kernel ? { kernel } : {}),
    anchors: f.anchors,
  };
}
