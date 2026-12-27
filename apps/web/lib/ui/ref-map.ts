// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Tier } from "@murtvi/schema";
import { gilbert } from "./gilbert";

/**
 * The map of all references (components/ui/ref-map.tsx): every reference is one cell, the cells of an
 * act make one patch, its problems stand where they are in the text. The whole picture is drawn on
 * the server: the browser gets outlines and a few hundred squares, never a list of 60 000 references.
 *
 * What the data must give, per act, in the order the patches should follow (kind, then size):
 */
export interface MapAct {
  slug: string;
  short: string;
  title: string;
  /** How many references the act has. */
  refs: number;
  /** The problems: `at` is the place of the faulty reference among the act's references, from 0. */
  problems: { id: string; at: number; tier: Tier; /** „чл. 189з ЗДвП → чл. 82а ЗАНН“, for the link's name. */ label: string }[];
}

export interface MapPatch {
  act: MapAct;
  /** The outline as an SVG path in cells. */
  path: string;
  /** Where the name goes, in cells; left out when it does not fit. */
  name?: { x: number; y: number; size: number };
  shade: 0 | 1 | 2;
}

export interface MapLayout {
  w: number;
  h: number;
  patches: MapPatch[];
  hits: { id: string; x: number; y: number; tier: Tier; label: string }[];
}

/** The outline of the cells `own` says belong to `a`: unit edges with the act on one side, joined into loops. */
function outline(cells: Int32Array, own: Int32Array, a: number, w: number, h: number): string {
  const is = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && own[x + y * w] === a;
  const W = w + 1;
  // from corner to corner, clockwise round the inside
  const next = new Map<number, number[]>();
  const add = (x1: number, y1: number, x2: number, y2: number) => {
    const from = x1 + y1 * W;
    const list = next.get(from);
    const to = x2 + y2 * W;
    if (list) list.push(to);
    else next.set(from, [to]);
  };
  for (const c of cells) {
    const x = c % w;
    const y = (c - x) / w;
    if (!is(x, y - 1)) add(x, y, x + 1, y);
    if (!is(x + 1, y)) add(x + 1, y, x + 1, y + 1);
    if (!is(x, y + 1)) add(x + 1, y + 1, x, y + 1);
    if (!is(x - 1, y)) add(x, y + 1, x, y);
  }
  let d = "";
  for (const [start, outs] of next) {
    while (outs.length) {
      let at = start;
      let dir = "";
      let run = 0;
      d += `M${start % W} ${Math.floor(start / W)}`;
      const flush = () => {
        if (run) d += `${dir}${run}`;
        run = 0;
      };
      do {
        const to = next.get(at)!.pop()!;
        const dx = (to % W) - (at % W);
        const dy = Math.floor(to / W) - Math.floor(at / W);
        const s = dx ? "h" : "v";
        const v = dx || dy;
        if (s !== dir || Math.sign(run) !== Math.sign(v)) {
          flush();
          dir = s;
        }
        run += v;
        at = to;
      } while (at !== start && next.get(at)?.length);
      flush();
      d += "z";
    }
  }
  return d;
}

/**
 * Where the name of a patch goes: of the free boxes that hold it at a readable size, the one with the
 * fewest problems under it, then the largest. `cap` is the size past which bigger is not better.
 */
function nameBox(cells: Int32Array, own: Int32Array, a: number, w: number, letters: number, cap: number, hits: { x: number; y: number }[]): { x: number; y: number; size: number } | undefined {
  const runs = new Map<number, [number, number]>();
  for (const c of cells) {
    const x = c % w;
    if (x > 0 && own[c - 1] === a) continue;
    let e = x;
    while (e + 1 < w && own[c - x + e + 1] === a) e++;
    const y = (c - x) / w;
    const have = runs.get(y);
    if (!have || e - x > have[1] - have[0]) runs.set(y, [x, e]);
  }
  const wide = letters * 0.68;
  let best: { x: number; y: number; size: number } | undefined;
  let score = -Infinity;
  for (const y of runs.keys()) {
    let x0 = -Infinity;
    let x1 = Infinity;
    for (let n = 1; runs.has(y + n - 1) && n <= cap * 2; n++) {
      const [s, e] = runs.get(y + n - 1)!;
      x0 = Math.max(x0, s);
      x1 = Math.min(x1, e + 1);
      const size = Math.min(n * 0.8, ((x1 - x0) * 0.86) / wide, cap);
      if (size <= 0) break;
      const half = (size * wide) / 2;
      const cy = y + n / 2;
      const room = Math.max(0, (x1 - x0) / 2 - half * 1.16);
      for (const shift of [0, -0.5, 0.5, -1, 1]) {
        const cx = (x0 + x1) / 2 + shift * room;
        const under = hits.filter((h) => Math.abs(h.x - cx) < half + 2 && Math.abs(h.y - cy) < size * 0.5 + 2).length;
        const v = size / cap - under * 0.12 - Math.abs(shift) * 0.02;
        if (v > score) {
          score = v;
          best = { x: cx, y: cy, size };
        }
      }
    }
  }
  return best;
}

/** The sides, both even, that waste the fewest cells near the wanted shape. */
function sides(total: number, ratio: number): [number, number] {
  const ideal = Math.sqrt(total / ratio);
  let best: [number, number] = [2, 2 * Math.ceil(total / 4)];
  let waste = Infinity;
  for (let w = Math.max(2, 2 * Math.round(ideal * 0.45)); w <= Math.max(4, ideal * 1.1); w += 2) {
    const h = 2 * Math.ceil(total / w / 2);
    if (w * h - total < waste) {
      waste = w * h - total;
      best = [w, h];
    }
  }
  return best;
}

/** Lays the acts out in a picture `ratio` times as high as wide. */
export function layoutMap(acts: MapAct[], ratio: number): MapLayout {
  const total = acts.reduce((n, a) => n + a.refs, 0);
  const [w, h] = sides(total, ratio);
  const walk = gilbert(w, h);
  const own = new Int32Array(w * h).fill(-1);
  let i = 0;
  acts.forEach((a, n) => {
    for (let k = 0; k < a.refs; k++) own[walk[i++]!] = n;
  });
  const patches: MapPatch[] = [];
  const hits: MapLayout["hits"] = [];
  let from = 0;
  acts.forEach((act, n) => {
    if (!act.refs) return;
    const cells = walk.slice(from, from + act.refs);
    const here = act.problems.map((p) => {
      const c = cells[Math.min(Math.max(0, p.at), cells.length - 1)]!;
      return { id: p.id, x: c % w, y: Math.floor(c / w), tier: p.tier, label: p.label };
    });
    hits.push(...here);
    // a label, not a headline; too small to read is left out (the table has every act)
    const name = nameBox(cells, own, n, w, act.short.length, ratio > 1 ? w / 25 : w / 36, here);
    patches.push({ act, path: outline(cells, own, n, w, h), shade: ([1, 2, 0] as const)[n % 3]!, ...(name && name.size >= (ratio > 1 ? w / 42 : w / 100) ? { name } : {}) });
    from += act.refs;
  });
  return { w, h, patches, hits };
}
