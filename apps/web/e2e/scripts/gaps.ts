// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { GAPS } from "../gaps.ts";

/**
 * GAPS.md from gaps.ts. `--check` fails when the file is out of date (.github/workflows/e2e.yml);
 * `--ids <file>` also fails when a gap names no test (`playwright test --list` output).
 */
const FILE = path.join(import.meta.dirname, "../GAPS.md");

const pages = new Map<string, [string, (typeof GAPS)[string]][]>();
for (const [id, g] of Object.entries(GAPS)) pages.set(g.page, [...(pages.get(g.page) ?? []), [id, g]]);
const sorted = [...pages].sort(([a], [b]) => a.localeCompare(b));
const total = Object.keys(GAPS).length;

let md = `<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Gaps: what the redesign still has to bring

Generated from [\`gaps.ts\`](gaps.ts) by \`pnpm --filter web e2e:gaps\`; do not edit by hand.

Each line is a test that exists and is switched off (\`test.fixme\`) because the site does not do it yet.
Build it, delete its entry in \`gaps.ts\`, run the command above and push. The freeze needs this list empty
(docs/TESTING.md).

**${total} open.**

| Page or part | Open |
| --- | --- |
${sorted.map(([p, l]) => `| ${p} | ${l.length} |`).join("\n")}
`;
for (const [p, list] of sorted) {
  md += `\n## ${p}\n\n${list.map(([id, g]) => `- [ ] \`${id}\`${g.projects ? ` (${g.projects.join(", ")})` : ""}: ${g.reason}`).join("\n")}\n`;
}

const args = process.argv.slice(2);
let bad = false;
if (args.includes("--check")) {
  let now = "";
  try {
    now = readFileSync(FILE, "utf8");
  } catch {
    // missing: out of date
  }
  if (now !== md) {
    console.error("e2e/GAPS.md is out of date: run `pnpm --filter web e2e:gaps`");
    bad = true;
  }
} else {
  writeFileSync(FILE, md);
  console.log(`e2e/GAPS.md: ${total} open`);
}
const ids = args.indexOf("--ids");
if (ids >= 0) {
  const listed = readFileSync(args[ids + 1]!, "utf8");
  for (const id of Object.keys(GAPS)) {
    if (listed.includes(`${id}: `)) continue;
    console.error(`gaps.ts: no test is called ${id}`);
    bad = true;
  }
}
process.exit(bad ? 1 : 0);
