// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import { GAPS } from "../gaps.ts";

/**
 * Playwright's JSON report as Markdown for the run's summary: tests by layer, then what failed.
 * `--gaps`: the report of a run with E2E_GAPS=run; says which gaps already pass, so their line in
 * gaps.ts can go.
 */
interface Spec {
  title: string;
  tests: { projectName: string; status: "expected" | "unexpected" | "flaky" | "skipped"; annotations: { type: string; description?: string }[]; results: { error?: { message?: string } }[] }[];
}
interface Suite {
  specs?: Spec[];
  suites?: Suite[];
}

const report = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { suites: Suite[] };
const specs: Spec[] = [];
const walk = (s: Suite) => {
  specs.push(...(s.specs ?? []));
  s.suites?.forEach(walk);
};
report.suites.forEach(walk);
const rows = specs.flatMap((s) => s.tests.map((t) => ({ ...t, title: s.title, id: s.title.split(":")[0]!, layer: s.title.split("/")[0]! })));
// colour codes of the terminal
const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");

if (process.argv.includes("--gaps")) {
  const ran = rows.filter((r) => r.status !== "skipped");
  const closed = Object.keys(GAPS).filter((id) => {
    const mine = ran.filter((r) => r.id === id);
    return mine.length > 0 && mine.every((r) => r.status === "expected");
  });
  console.log(`### Gaps: ${Object.keys(GAPS).length} open, ${closed.length} of them already pass\n`);
  for (const id of closed) console.log(`- \`${id}\`: passes now, delete its line in e2e/gaps.ts`);
} else {
  const count = (list: typeof rows) => {
    const n = (f: (r: (typeof rows)[number]) => boolean) => list.filter(f).length;
    const gap = (r: (typeof rows)[number]) => r.annotations.some((a) => a.type === "fixme");
    return `${n((r) => r.status === "expected")} | ${n((r) => r.status === "unexpected")} | ${n((r) => r.status === "flaky")} | ${n(gap)} | ${n((r) => r.status === "skipped" && !gap(r))}`;
  };
  console.log("### Browser tests\n\n| Layer | Passed | Failed | Flaky | Gap (fixme) | Skipped |\n| --- | --- | --- | --- | --- | --- |");
  for (const layer of [...new Set(rows.map((r) => r.layer))].sort()) console.log(`| ${layer} | ${count(rows.filter((r) => r.layer === layer))} |`);
  console.log(`| **all** | ${count(rows)} |`);
  for (const [status, name] of [["unexpected", "Failed"], ["flaky", "Flaky"]] as const) {
    const list = rows.filter((r) => r.status === status);
    if (!list.length) continue;
    console.log(`\n#### ${name}\n`);
    for (const r of list) {
      const why = plain(r.results.find((x) => x.error)?.error?.message ?? "").replace(/\s+/g, " ").slice(0, 600);
      console.log(`- \`${r.id}\` (${r.projectName}): ${why}`);
    }
  }
}
