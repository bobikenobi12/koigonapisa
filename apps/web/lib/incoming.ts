// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Who cites a provision. An act's file holds only the references written in it, so „Кой препраща
 * към този текст“ would mean reading every act for one page. The pass that builds the site's cache
 * (lib/data.ts) writes each reference once more under the act it leads to, one short line each; a
 * page reads the lines of one act.
 *
 * Pure. Tested in tests/incoming.test.ts.
 */

import type { Act, Reference } from "@murtvi/schema";

/** One line: cited slug, citing act, citing slug, citing label, reference id, first day, last day, what the kernel said. */
export type IncomingLine = [tgt: string, act: string, slug: string, label: string, id: string, from: string, to: string | 0, kernel: string];

/** The kernel's word on one reference in a few letters; {@link incomingRef} reads it back. */
function packKernel(k: Reference["kernel"]): string {
  if (!k) return "";
  if (k.scope) return `s:${k.scope}`;
  if (k.theorem && k.verdict && k.index !== undefined) return `v:${k.verdict}`;
  return "u";
}

/** The references of `act` as lines, by the act they lead to. */
export function incomingLines(act: Pick<Act, "references">): Map<string, IncomingLine[]> {
  const out = new Map<string, IncomingLine[]>();
  for (const r of act.references) {
    const line: IncomingLine = [r.tgt.slug, r.src.act, r.src.slug, r.src.label, r.id, r.live.from, r.live.to ?? 0, packKernel(r.kernel)];
    const list = out.get(r.tgt.act);
    if (list) list.push(line);
    else out.set(r.tgt.act, [line]);
  }
  return out;
}

/** What a page needs of a citing reference: enough for `refMarkAt` (lib/legal/ref-mark.ts). */
export type IncomingRef = Pick<Reference, "id" | "src" | "tgt" | "live" | "kernel">;

export function incomingRef(tgtAct: string, [tgt, act, slug, label, id, from, to, k]: IncomingLine): IncomingRef {
  const kernel: Reference["kernel"] | undefined = !k
    ? undefined
    : k.startsWith("s:")
      ? { scope: k.slice(2) as "outside" | "act" | "spent" }
      : k.startsWith("v:")
        ? { theorem: "-", index: 0, verdict: k.slice(2) }
        : { unchecked: "-" };
  return {
    id,
    src: { act, slug, label, path: [] },
    // the path is only asked whether the act as a whole is cited
    tgt: { act: tgtAct, slug: tgt, label: "", path: tgt ? [{ t: "art", n: 0 }] : [] },
    live: { from, ...(to ? { to } : {}) },
    ...(kernel ? { kernel } : {}),
  };
}

/** The lines that lead to a provision or to a part of it. */
export function incomingTo(lines: IncomingLine[], slug: string): IncomingLine[] {
  return lines.filter(([t]) => t === slug || t.startsWith(`${slug}/`));
}
