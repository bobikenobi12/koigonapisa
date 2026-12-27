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
  /** `x`, `y`: the cell's corner; the square is drawn round the cell's middle. */
  hits: { id: string; act: string; x: number; y: number; tier: Tier; label: string }[];
  /** The side of a problem's square, in cells. */
  side: number;
}

/** Whether a square of this side round the cell (x, y) touches the letters of a name. */
export function onName(name: { x: number; y: number; size: number; letters: number }, x: number, y: number, side: number): boolean {
  return Math.abs(x + 0.5 - name.x) < (name.letters * LETTER * name.size) / 2 + side * 0.6 && Math.abs(y + 0.5 - name.y) < name.size * 0.42 + side * 0.6;
}

/** The width of a bold capital, in sizes of the type. */
const LETTER = 0.68;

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
  const wide = letters * LETTER;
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

/**
 * Lays the acts out in a picture `ratio` times as high as wide. A problem stands in the cell of its
 * reference; one that would cover a name goes along the act's own cells to the nearest one that is clear, so
 * the order in the text stays. A name with no room, or whose act has no clear cell, is left out.
 */
export function layoutMap(acts: MapAct[], ratio: number): MapLayout {
  const total = acts.reduce((n, a) => n + a.refs, 0);
  const [w, h] = sides(total, ratio);
  const walk = gilbert(w, h);
  const own = new Int32Array(w * h).fill(-1);
  let i = 0;
  acts.forEach((a, n) => {
    for (let k = 0; k < a.refs; k++) own[walk[i++]!] = n;
  });
  // wide enough to be seen and pressed
  const side = ((ratio > 1 ? 15 : 8) * w) / 1000;
  const parts: { act: MapAct; cells: Int32Array; path: string; shade: MapPatch["shade"]; name?: { x: number; y: number; size: number; letters: number } }[] = [];
  let from = 0;
  acts.forEach((act, n) => {
    if (!act.refs) return;
    const cells = walk.slice(from, from + act.refs);
    from += act.refs;
    const here = act.problems.map((p) => {
      const c = cells[at(p.at, cells)]!;
      return { x: c % w, y: Math.floor(c / w) };
    });
    // a label, not a headline; too small to read is left out (the table has every act)
    const name = nameBox(cells, own, n, w, act.short.length, ratio > 1 ? w / 25 : w / 36, here);
    parts.push({ act, cells, path: outline(cells, own, n, w, h), shade: ([1, 2, 0] as const)[n % 3]!, ...(name && name.size >= (ratio > 1 ? w / 34 : w / 85) ? { name: { ...name, letters: act.short.length } } : {}) });
  });

  // the whole square inside the picture
  const inside = (v: number, end: number) => Math.min(Math.max(v, side / 2 - 0.5), end - side / 2 - 0.5);
  const spot = (c: number) => ({ x: inside(c % w, w), y: inside(Math.floor(c / w), h) });
  const clear = (c: number) => {
    const { x, y } = spot(c);
    return !parts.some((p) => p.name && onName(p.name, x, y, side));
  };
  // an act all under its name keeps the squares and loses the name
  for (const p of parts) if (p.name && p.act.problems.length && !p.cells.some(clear)) delete p.name;

  const hits: MapLayout["hits"] = parts.flatMap(({ act, cells }) =>
    act.problems.map((p) => {
      const k = at(p.at, cells);
      let to = k;
      for (let d = 0; d < cells.length; d++) {
        const next = [k + d, k - d].find((i) => i >= 0 && i < cells.length && clear(cells[i]!));
        if (next !== undefined) {
          to = next;
          break;
        }
      }
      return { id: p.id, act: act.slug, ...spot(cells[to]!), tier: p.tier, label: p.label };
    }),
  );
  const patches = parts.map(({ act, path, shade, name }): MapPatch => ({ act, path, shade, ...(name ? { name: { x: name.x, y: name.y, size: name.size } } : {}) }));
  return { w, h, patches, hits, side };
}

/** The index of a problem's cell: never past the act's last one. */
const at = (n: number, cells: Int32Array) => Math.min(Math.max(0, n), cells.length - 1);
