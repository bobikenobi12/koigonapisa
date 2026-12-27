// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * How a reference in a text is marked on a day. One rule for the reader, the provision page and
 * whatever draws references next: a reference is marked as working only when something says so.
 * One that was never judged (the cited act is outside the corpus, no theorem was checked, or its
 * target was not in force on a past day) is not in order, only unknown.
 *
 * Pure. Tested in tests/ref-mark.test.ts.
 */

import type { Finding, Reference, Unit } from "@murtvi/schema";
import { refKernel } from "./ref-kernel";
import { referenceStateAt, versionAt } from "./timeline";

export type RefMark =
  /** Leads to a provision in force. */
  | "ok"
  | "defect"
  | "signal"
  /** Out of scope: cites an act outside the corpus, or an act as a whole. */
  | "scope"
  /** In scope, but nothing was established for it on this day. */
  | "unchecked"
  /** Judged defective, but written so on purpose (`Act.deliberate`): not a problem, not in order. */
  | "deliberate";

/** `target`: the cited unit's versions, when it is in the corpus. */
export function refMarkAt(ref: Reference, findings: Finding[], target: Pick<Unit, "versions"> | undefined, day: string, asOf: string): { mark: RefMark; finding?: Finding } {
  const st = referenceStateAt(ref, findings, target, day);
  if (st.finding) return { mark: st.state, finding: st.finding };
  const k = refKernel(ref, asOf);
  if (k.kind === "out-of-scope") return { mark: "scope" };
  // Judged on the data's day only; an export without a certificate has no `kernel` at all.
  if (day === asOf && ref.kernel) {
    if (k.kind === "unchecked") return { mark: "unchecked" };
    if (k.verdict.startsWith("defect:")) return { mark: "deliberate" };
    return { mark: k.verdict === "ok" ? "ok" : "unchecked" };
  }
  return { mark: day <= asOf && target && versionAt(target, day)?.status === "live" ? "ok" : "unchecked" };
}

/** The mark's CSS class: what is not judged, or not a problem, shares the thin grey line. */
export const refMarkClass = (m: RefMark): string => `mc-ref mc-ref--${m === "unchecked" || m === "deliberate" ? "scope" : m}`;

/** The key of the mark's words in `status.*`. */
export const refMarkWord = (m: RefMark) => (m === "scope" ? "outOfScope" : m);
