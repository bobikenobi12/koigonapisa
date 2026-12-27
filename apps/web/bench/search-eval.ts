// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The search evaluation set against a running site, at most one request a second, answers cached:
 *   node bench/search-eval.ts https://koigonapisa.bg <cache dir> [group=article]
 * Prints the pass rates as Markdown and every failure (tests/search-eval.ts judges).
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { judge, score, table, type EvalAnswer, type EvalCase, type EvalRow } from "../tests/search-eval.ts";

const [site = "http://localhost:3000", cache = "/tmp/search-eval", extra = ""] = process.argv.slice(2);
const { cases } = JSON.parse(readFileSync(path.join(import.meta.dirname, "../tests/fixtures/search-eval.json"), "utf8")) as { cases: EvalCase[] };
mkdirSync(cache, { recursive: true });
const rows: (EvalRow & { server?: number; status: number })[] = [];
for (const c of cases) {
  const params = new URLSearchParams({ q: c.q, limit: "20", ...(c.mode ? { mode: c.mode } : {}), ...Object.fromEntries(new URLSearchParams(extra)) });
  const file = path.join(cache, `e-${createHash("sha1").update(params.toString()).digest("hex").slice(0, 20)}.json`);
  if (!existsSync(file)) {
    const t0 = performance.now();
    const res = await fetch(`${site}/api/v1/search?${params}`, { headers: { "User-Agent": "koigonapisa-search-eval" } }).catch((e: unknown) => e as Error);
    const ms = performance.now() - t0;
    if (res instanceof Error) writeFileSync(file, JSON.stringify({ status: 0, ms, body: { error: res.message } }));
    else {
      const text = await res.text();
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        body = { error: text.slice(0, 200) };
      }
      if (res.status !== 200) body = { error: `HTTP ${res.status}` };
      writeFileSync(file, JSON.stringify({ status: res.status, ms, server: Number(/dur=([\d.]+)/.exec(res.headers.get("server-timing") ?? "")?.[1]), body }));
    }
    await new Promise((r) => setTimeout(r, Math.max(50, 1050 - ms)));
  }
  const a = JSON.parse(readFileSync(file, "utf8")) as { status: number; ms: number; server?: number; body: EvalAnswer };
  rows.push({ c, r: a.body, fail: judge(c, a.body), ms: a.ms, server: a.server, status: a.status });
}
const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * p)]?.toFixed(1);
const srv = rows.map((x) => x.server).filter((x): x is number => !!x);
console.log(table(score(rows)));
console.log(`\nserver time p50 ${q(srv, 0.5)} ms, p95 ${q(srv, 0.95)} ms, max ${q(srv, 0.999)} ms (${srv.length}); round trip p50 ${q(rows.map((x) => x.ms), 0.5)} ms, p95 ${q(rows.map((x) => x.ms), 0.95)} ms\n`);
for (const x of rows) if (x.fail && !x.c.split) console.log(`- ${x.c.cat} „${x.c.q.slice(0, 60)}“: ${x.fail}`);
