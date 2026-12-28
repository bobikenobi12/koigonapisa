#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0

/**
 * What the search log says (docs/SEARCH.md, „The log“): the lines apps/web/lib/search-log.ts printed in the
 * last N days, read from the Log Analytics workspace of the Container Apps environment and added up.
 *
 *     node scripts/search-log-report.mjs [--days 30] [--top 50] [--app koigonapisa]
 *
 * Needs `az`, signed in, with its extension log-analytics; it only reads. It prints people's words: never
 * run it in a workflow, for the logs of a public repository are public.
 */

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const EVENT = "search-log";

/** @param {string[]} lines @param {number} [top] @returns {string} */
export function report(lines, top = 50) {
  const total = { found: 0, partial: 0, nothing: 0, unkept: 0 };
  /** @type {Record<"nothing" | "partial" | "all" | "answers" | "kinds" | "results" | "ms", Map<string, number>>} */
  const by = { nothing: new Map(), partial: new Map(), all: new Map(), answers: new Map(), kinds: new Map(), results: new Map(), ms: new Map() };
  /** @type {Map<string, { found: number, partial: number, nothing: number }>} */
  const days = new Map();
  const add = (/** @type {Map<string, number>} */ m, /** @type {string} */ k, n = 0) => void (n && m.set(k, (m.get(k) ?? 0) + n));
  for (const line of lines) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      continue;
    }
    if (e?.event !== EVENT) continue;
    if (typeof e.q === "string") {
      add(by.nothing, e.q, e.nothing);
      add(by.partial, e.q, e.partial);
      add(by.all, e.q, (e.nothing ?? 0) + (e.partial ?? 0));
    } else if (typeof e.answer === "string") add(by.answers, e.answer, e.times);
    else {
      const day = days.get(e.day) ?? { found: 0, partial: 0, nothing: 0 };
      for (const k of /** @type {const} */ (["found", "partial", "nothing"])) day[k] += e[k] ?? 0;
      days.set(e.day, day);
      for (const k of /** @type {const} */ (["found", "partial", "nothing", "unkept"])) total[k] += e[k] ?? 0;
      for (const k of /** @type {const} */ (["kinds", "results", "ms"])) for (const [name, n] of Object.entries(e[k] ?? {})) add(by[k], name, Number(n));
    }
  }
  const searches = total.found + total.partial + total.nothing;
  if (!searches) return "No searches in these days.\n";
  const share = (/** @type {number} */ n) => `${n} (${((100 * n) / searches).toFixed(1)}%)`;
  const rows = (/** @type {Map<string, number>} */ m, limit = top) =>
    [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, limit).map(([k, n]) => `${String(n).padStart(6)}  ${k}`);
  const steps = (/** @type {Map<string, number>} */ m) => [...m].sort((a, b) => parseInt(a[0].replace("<", "")) - parseInt(b[0].replace("<", "")) || (a[0] < b[0] ? -1 : 1)).map(([k, n]) => `${k}: ${n}`).join(", ");
  const said = (/** @type {number} */ n, /** @type {string} */ what) => share(n).replace(" (", ` ${what} (`);
  return [
    `${searches} searches on ${days.size} days: ${said(total.found, "found")}, ${said(total.partial, "found only some of the words")}, ${said(total.nothing, "found nothing")}.`,
    `The words are kept only of the last two; ${total.unkept} of those were counted without them.`,
    `Came first: ${[...by.kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(", ") || "–"}`,
    `Results: ${steps(by.results)}`,
    `Milliseconds: ${steps(by.ms)}`,
    "", "Found nothing", ...rows(by.nothing),
    "", "Found only some of the words", ...rows(by.partial),
    "", "All kept queries", ...rows(by.all),
    "", "What came first when something was found", ...rows(by.answers),
    "", "By day (found, partly, nothing)", ...[...days].sort().map(([d, n]) => `  ${d}  ${n.found}, ${n.partial}, ${n.nothing}`),
    "",
  ].join("\n");
}

/** The workspace an environment sends its lines to, if any. @param {{ destination?: string | null, logAnalyticsConfiguration?: { customerId?: string } | null } | null} logs */
export const workspaceOf = (logs) => (logs?.destination === "log-analytics" ? logs.logAnalyticsConfiguration?.customerId : undefined);

const az = (/** @type {string[]} */ ...args) => JSON.parse(execFileSync("az", [...args, "-o", "json"], { encoding: "utf8", maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "inherit"] }));

function main() {
  const { values: v } = parseArgs({ options: { days: { type: "string", default: "30" }, top: { type: "string", default: "50" }, app: { type: "string", default: "koigonapisa" }, env: { type: "string", default: "koigonapisa-env" }, group: { type: "string", default: "koigonapisa" } } });
  const [days, top] = [Number(v.days), Number(v.top)];
  if (!Number.isInteger(days) || days < 1 || days > 90 || !Number.isInteger(top) || top < 1 || !/^[a-z0-9-]+$/.test(v.app)) throw new Error("--days 1–90, --top from 1, --app a container app");
  const workspace = workspaceOf(az("containerapp", "env", "show", "-g", v.group, "-n", v.env, "--query", "properties.appLogsConfiguration"));
  if (!workspace) {
    console.error(`${v.env} sends its log to no workspace, so nothing is kept. docs/SEARCH.md, „Switching it on“.`);
    process.exit(1);
  }
  const query = `ContainerAppConsoleLogs_CL | where TimeGenerated > ago(${days}d) and ContainerAppName_s == "${v.app}" and Log_s has "${EVENT}" | project Log_s`;
  const rows = az("monitor", "log-analytics", "query", "--workspace", workspace, "--analytics-query", query);
  console.log(report(rows.map((/** @type {{ Log_s: string }} */ r) => r.Log_s), top));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
