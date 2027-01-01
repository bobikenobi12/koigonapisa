// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the words of a text rest on: an issue of ДВ, a second official text that says the same, or one
 * consolidated copy alone. The export says it for each provision (`Version.basis`) of the acts that start
 * from a copy; where it does not yet, all that is known is that part of the act is from the copy, and that
 * is what is said. That nothing is said never means that a text is confirmed.
 *
 * Pure. Tested in tests/text-basis.test.ts.
 */

import type { ActSummary, SecondText, TextCopy, Unit, Version, VersionBasis } from "@murtvi/schema";
import type { ConsolidationFile } from "../coverage";
import { versionAt } from "./timeline";

/** A consolidated text an act starts from. */
export type CopySource = Pick<TextCopy, "publisher" | "url"> & Partial<Pick<TextCopy, "through">>;

/** `basis` of a check result and of MCP `get_provision`. */
export interface BasisNote {
  /** "act": known only of the act as a whole, that the words of some of its provisions are from the copy. */
  scope: "act" | "provision";
  kind: VersionBasis["kind"];
  /** Only some of the parts of the provision are from the copy. */
  part?: true;
  /** The copies (kind copy) or the second text (kind supported). */
  sources?: (CopySource | SecondText)[];
  /** ДВ issues, „N/YYYY“, oldest first. */
  dv?: string[];
}

type Origin = Pick<ConsolidationFile, "seed" | "unknownBase">;

/** The copies part of an act's words rest on; empty when none do. */
export function copiesOf(summary: Pick<ActSummary, "textBasis">, c: Origin | undefined): CopySource[] {
  const table = summary.textBasis;
  if (table?.copyOnly === 0) return [];
  if (table?.copies?.length) return table.copies;
  const from = c?.seed ?? c?.unknownBase?.words;
  const url = from?.original ?? from?.url;
  if (!from?.publisher || !url) return [];
  return [{ publisher: from.publisher, url, ...(from.through ? { through: `${from.through.number}/${from.through.year}` } : {}) }];
}

/** What the words of a provision and its parts on `day` rest on; `copies`: {@link copiesOf} its act. */
export function basisOf(summary: Pick<ActSummary, "textBasis">, units: readonly Unit[], day: string, copies: readonly CopySource[]): BasisNote | undefined {
  const said = units.map((u) => versionAt(u, day)).filter((v): v is Version => v?.status === "live" && Boolean(v.text));
  if (!said.length) return undefined;
  const known = said.flatMap((v) => (v.basis ? [v.basis] : []));
  const fromCopy = known.filter((b) => b.kind === "copy");
  if (fromCopy.length) {
    const ids = new Set(fromCopy.map((b) => b.text));
    const named = (summary.textBasis?.copies ?? []).filter((c) => ids.has(c.id));
    return { scope: "provision", kind: "copy", ...(fromCopy.length < said.length ? { part: true as const } : {}), sources: named.length ? named : [...copies] };
  }
  if (known.length < said.length) return copies.length ? { scope: "act", kind: "copy", sources: [...copies] } : undefined;
  const ids = new Set(known.flatMap((b) => (b.kind === "supported" ? [b.text] : [])));
  const sources = (summary.textBasis?.secondTexts ?? []).filter((s) => s.id && ids.has(s.id));
  return { scope: "provision", kind: ids.size ? "supported" : "dv", ...(sources.length ? { sources } : {}), ...(known.length === 1 && known[0]!.dv ? { dv: known[0]!.dv } : {}) };
}

/** The values of the message `check.basis`; undefined when there is nothing to warn of. */
export function copyWords(b: BasisNote | undefined): { what: "act" | "part" | "whole"; publisher: string } | undefined {
  if (b?.kind !== "copy") return undefined;
  const names = (b.sources ?? []).flatMap((s) => ("publisher" in s ? [s.publisher] : []));
  return { what: b.scope === "act" ? "act" : b.part ? "part" : "whole", publisher: [...new Set(names)].join("; ") || "none" };
}

/**
 * Whether every change we know of is in the current text: an act counts as partial also for a step that
 * failed on a text which a later step replaced or repealed whole.
 */
export function isWhole(s: Pick<ActSummary, "consolidation" | "coverage">): boolean {
  return s.consolidation === "complete" || (s.coverage !== undefined && s.coverage.failedSteps > 0 && s.coverage.failedSteps === s.coverage.supersededSteps);
}
