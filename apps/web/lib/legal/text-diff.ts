// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Two wordings of a provision that may hold tables (./text-table.ts): the words around them word by
 * word, a table cell by cell. Rows are matched by their first cell and columns by their names, so a
 * new row or a dropped column is marked as one, and a changed value inside its own cell.
 *
 * Pure. Tested in tests/text-table.test.ts.
 */

import { wordDiff, type DiffOp, type DiffRun } from "./diff";
import { textBlocks, type LawTable, type TextBlock } from "./text-table";

export type DiffBlock = { runs: DiffRun[] } | { rows: DiffRun[][][]; /** The first row names the columns. */ head: boolean };

const run = (op: DiffOp, text: string): DiffRun[] => (text ? [{ op, text }] : []);

/** Pairs of places in two lists: equal ones by the longest common order, what is left between them one to one. */
function align(a: readonly string[], b: readonly string[]): [number | undefined, number | undefined][] {
  const w = b.length + 1;
  const L = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1]! + 1 : Math.max(L[(i + 1) * w + j]!, L[i * w + j + 1]!);
  const out: [number | undefined, number | undefined][] = [];
  let left: number[] = [];
  let right: number[] = [];
  const close = () => {
    for (let k = 0; k < Math.max(left.length, right.length); k++) out.push([left[k], right[k]]);
    left = [];
    right = [];
  };
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      close();
      out.push([i++, j++]);
    } else if (i < a.length && (j === b.length || L[(i + 1) * w + j]! >= L[i * w + j + 1]!)) left.push(i++);
    else right.push(j++);
  }
  close();
  return out;
}

function tableDiff(before: string, a: LawTable, after: string, b: LawTable): DiffBlock {
  const was = a.rows.map((r) => r.map((c) => before.slice(c.start, c.end)));
  const is = b.rows.map((r) => r.map((c) => after.slice(c.start, c.end)));
  // columns go by their names, and in a table without names by their place
  const head = a.head && b.head;
  const one = ([i, j]: [number | undefined, number | undefined]): [number | undefined, number | undefined] => [i === undefined ? i : i + 1, j === undefined ? j : j + 1];
  const names = (r: string[]) => (head ? r.slice(1) : r.slice(1).map((_, i) => String(i)));
  // the first column holds the rows' names, whatever it is called
  const cols: [number | undefined, number | undefined][] = [[0, 0], ...align(names(was[0]!), names(is[0]!)).map(one)];
  const first = (t: string[][]) => t.map((r) => r[0]!);
  const rows: [number | undefined, number | undefined][] = head ? [[0, 0], ...align(first(was.slice(1)), first(is.slice(1))).map(one)] : align(first(was), first(is));
  return {
    head,
    rows: rows.map(([i, j]) =>
      cols.map(([c, d]) => {
        const old = i !== undefined && c !== undefined ? was[i]![c]! : "";
        const now = j !== undefined && d !== undefined ? is[j]![d]! : "";
        return old === now ? run("same", now) : !old ? run("ins", now) : !now ? run("del", old) : wordDiff(old, now);
      }),
    ),
  };
}

export function textDiff(before: string, after: string): DiffBlock[] {
  const a = textBlocks(before);
  const b = textBlocks(after);
  if (![...a, ...b].some((x) => x.kind === "table")) return [{ runs: wordDiff(before, after) }];
  const alone = (text: string, x: TextBlock, op: DiffOp): DiffBlock =>
    x.kind === "prose" ? { runs: run(op, text.slice(x.start, x.end)) } : { head: x.head, rows: x.rows.map((r) => r.map((c) => run(op, text.slice(c.start, c.end)))) };
  const out: DiffBlock[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const x = a[i];
    const y = b[j];
    if (x && y && x.kind === y.kind) {
      out.push(x.kind === "prose" ? { runs: wordDiff(before.slice(x.start, x.end), after.slice(y.start, y.end)) } : tableDiff(before, x, after, y as LawTable));
      i++;
      j++;
    } else if (y && (!x || b.slice(j).some((z) => z.kind === x.kind))) {
      out.push(alone(after, y, "ins"));
      j++;
    } else {
      out.push(alone(before, x!, "del"));
      i++;
    }
  }
  return out;
}
