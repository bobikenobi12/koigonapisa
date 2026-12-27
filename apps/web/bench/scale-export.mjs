// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * A larger export for bench/memory.ts: `k` copies of every act of an export, the copies under
 * new slugs (`<slug>-x<n>`), one act in memory at a time. Synthetic: for measuring, never served.
 *   node bench/scale-export.mjs <export dir> <out dir> <k>
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [src, out, times] = process.argv.slice(2);
const k = Number(times);
if (!src || !out || !(k >= 1)) {
  console.error("usage: scale-export.mjs <export dir> <out dir> <k>");
  process.exit(2);
}
mkdirSync(path.join(out, "acts"), { recursive: true });
const index = JSON.parse(readFileSync(path.join(src, "index.json"), "utf8"));
const summaries = [];
for (let n = 0; n < k; n++)
  for (const s of index.acts) {
    const file = path.join(src, "acts", `${s.slug}.json`);
    if (!existsSync(file)) continue;
    const slug = n ? `${s.slug}-x${n}` : s.slug;
    const act = JSON.parse(readFileSync(file, "utf8"));
    act.summary.slug = slug;
    if (n) {
      // a copy is an act of its own: its references and problems have their own names, and those
      // inside the act lead inside the copy; the others still lead to the acts they name
      const own = (r) => { if (r.act === s.slug) r.act = slug; };
      const id = (x) => `${x}-x${n}`;
      for (const r of act.references) { r.id = id(r.id); own(r.src); own(r.tgt); }
      for (const f of [...act.findings, ...(act.rejected ?? [])]) { f.id = id(f.id); f.reference = id(f.reference); f.act = slug; own(f.src); own(f.tgt); }
      for (const d of act.deliberate ?? []) { d.reference = id(d.reference); own(d.src); own(d.tgt); }
    }
    writeFileSync(path.join(out, "acts", `${slug}.json`), JSON.stringify(act));
    summaries.push({ ...s, slug });
  }
writeFileSync(path.join(out, "index.json"), JSON.stringify({ ...index, acts: summaries }));
if (existsSync(path.join(src, "graph.json"))) copyFileSync(path.join(src, "graph.json"), path.join(out, "graph.json"));
console.log(`${summaries.length} acts → ${out}`);
