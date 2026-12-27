// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import type { Finding, Unit } from "@murtvi/schema";
import { actShort, automaticActs, getAct, getAllFindings, getFinding, getGraph, getIndex } from "./data";
import { citedByAct, countable, decide, lawyerQueue, type Decision, type LawyerQueueItem, type StoredVerdict } from "./lawyer";
import { findingFingerprint } from "./lawyer-crypto";
import { answersNow, lawyersNow } from "./lawyer-live";
import type { LiveFile } from "./lawyer-overlay";
import { scopeOptions, workOf, type Scope, type ScopeOptions, type Work } from "./lawyer-scope";
import { areaOf, type Area } from "./practice-areas";

/** The lawyers' queue as it is now: the collected answers and the ones since (lawyer-live.ts). */

export function unitsOf(act: string): Map<string, Unit> | undefined {
  const a = getAct(act);
  return a ? new Map(a.units.map((u) => [u.slug, u])) : undefined;
}

/** An answer counts for the reading it was given on (murtvi.lawyers, docs/REVIEW-LAWYERS.md §2). */
function onThisReading(f: Finding): (v: StoredVerdict) => boolean {
  let now: string | undefined;
  return (v) => !v.fingerprint || v.fingerprint === (now ??= findingFingerprint(f, unitsOf));
}

/** One problem's status, for filing an answer: without working the whole queue out. */
export const decisionNow = (live: LiveFile, f: Finding): Decision =>
  decide(countable(answersNow(live).filter((v) => v.finding === f.id).filter(onThisReading(f)), lawyersNow(live)));

interface Now {
  decisionOf: (finding: string) => Decision;
  queue: LawyerQueueItem[];
  /** Each answered problem's answers on its present reading, oldest first. */
  answers: Map<string, StoredVerdict[]>;
}

let cited: Map<string, number> | undefined;
/** By the file they are worked out from: lawyer-live.ts gives the same one until something changes. */
const known = new WeakMap<LiveFile, Now>();

export function queueNow(live: LiveFile): Now {
  const hit = known.get(live);
  if (hit) return hit;
  const registry = lawyersNow(live);
  const answers = new Map<string, StoredVerdict[]>();
  for (const [id, lines] of Map.groupBy(answersNow(live), (v) => v.finding)) {
    const f = getFinding(id);
    if (f) answers.set(id, lines.filter(onThisReading(f)));
  }
  const decisionOf = (id: string) => decide(countable(answers.get(id) ?? [], registry));
  cited ??= citedByAct(getGraph().nodes);
  const now: Now = { decisionOf, answers, queue: lawyerQueue(getAllFindings(), decisionOf, { automatic: automaticActs(), citedBy: cited }) };
  known.set(live, now);
  return now;
}

let areas: Map<string, Area> | undefined;
export function areaOfAct(slug: string): Area {
  areas ??= new Map(getIndex().acts.map((a) => [a.slug, areaOf(a)]));
  return areas.get(slug) ?? "administrativno";
}

/** The choice in a word or two, for „3 от 12 в ЗДвП“; nothing when it is wide. */
export function scopeLabel(s: Scope, areaName: (a: Area) => string): string | undefined {
  if (s.akt.length + s.oblast.length !== 1) return undefined;
  return s.akt[0] ? actShort(s.akt[0]) : `„${areaName(s.oblast[0]!)}“`;
}

/** A lawyer's own answers on present readings: their latest on each problem. */
export function answeredBy(now: Now, reviewer: string | undefined): Map<string, StoredVerdict> {
  const out = new Map<string, StoredVerdict>();
  if (reviewer) for (const [id, lines] of now.answers) for (const v of lines) if (v.reviewer === reviewer) out.set(id, v);
  return out;
}

/** What is there for this lawyer in what they chose. */
export const workNow = (now: Now, scope: Scope, reviewer: string | undefined): Work => workOf(now.queue, answeredBy(now, reviewer), scope, areaOfAct);

export const optionsNow = (now: Now, reviewer: string | undefined): ScopeOptions => scopeOptions(now.queue, answeredBy(now, reviewer), areaOfAct);
