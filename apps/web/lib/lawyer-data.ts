// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import registryRaw from "../../../data/reviews/lawyers.json";
import verdictsRaw from "../../../data/reviews/lawyer-verdicts.json";
import type { StoredLawyer, StoredVerdict } from "./lawyer";

/**
 * The lawyers' verdicts and the checked lawyers, as scripts/collect-reviews.py last wrote them
 * (data/reviews, public, pseudonymous), read at build time. What happened since is in the private
 * store and laid over these at run time (lawyer-live.ts). The export applies the same rule to
 * the tiers (docs/REVIEW-LAWYERS.md).
 */
export const REGISTRY = (registryRaw as { lawyers: Record<string, StoredLawyer> }).lawyers;
export const VERDICTS = (verdictsRaw as { verdicts: StoredVerdict[] }).verdicts;

/** How many lawyers are checked, and how many of them agreed to be named, with the names. */
export function acknowledged(registry: Record<string, StoredLawyer> = REGISTRY): { count: number; names: string[] } {
  const live = Object.values(registry).filter((r) => !r.revoked);
  return { count: live.length, names: live.flatMap((r) => (r.name ? [r.name] : [])).sort((a, b) => a.localeCompare(b, "bg")) };
}
