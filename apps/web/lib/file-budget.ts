// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { LIMITS, type Limit } from "./rate-limit";

/**
 * The budget of a prebuilt file under /api/v1, counted in proxy.ts: those answers come from the build,
 * so their handlers never run and cannot count (docs/USING.md „Limits“). Undefined for what counts
 * itself (`limited()` in the route). Any other address, also one that does not exist, has the budget
 * of the lists.
 */
const OWN = new Set(["acts", "findings", "search", "check", "check-decree", "digest"]);

/**
 * The Markdown of an act's texts (`/akt/zpp.md`, `/akt/zpp/chl-5.md`, also by the internal address
 * /md/… they are rewritten to) and every problem in one file. A problem's own Markdown stays open.
 */
export function bulkMarkdown(pathname: string): boolean {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // no file of ours has such an address
  }
  path = path.toLowerCase().replace(/\/+$/, "");
  return path === "/llms-full.txt" || /^(?:\/(?:bg|en))?\/akt\/.+\.md$/.test(path) || /^\/md\/[^/]+\/akt(\/|$)/.test(path);
}

export function fileBudget(pathname: string): Limit | undefined {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // not an encoding: it is no file of ours either
  }
  const rest = path.replace(/^\/api\/v1\/?/, "").replace(/\/+$/, "");
  if (OWN.has(rest)) return undefined;
  if (rest.startsWith("acts/")) return LIMITS.actFile;
  if (rest.startsWith("findings/")) return LIMITS.finding;
  if (rest === "graph.json") return LIMITS.graph;
  if (rest === "index.json") return LIMITS.index;
  return LIMITS.list;
}

/** Those files are for the one who asked: a shared cache that kept them would hand them out uncounted. */
export const FILE_CACHE = "private, max-age=300";
