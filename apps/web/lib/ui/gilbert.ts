// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The generalised Hilbert curve over a w × h rectangle (after Jakub Červený's „gilbert“): a walk over
 * every cell in which neighbours in the walk are neighbours in the picture, so that the references
 * of one act make one patch and the order inside it is the order of the text. Returns the cell
 * index (x + y·w) of each step.
 */
export function gilbert(w: number, h: number): Int32Array {
  const out = new Int32Array(w * h);
  let k = 0;
  const half = (n: number) => Math.trunc(n / 2);
  const walk = (x: number, y: number, ax: number, ay: number, bx: number, by: number): void => {
    const W = Math.abs(ax + ay);
    const H = Math.abs(bx + by);
    const dax = Math.sign(ax);
    const day = Math.sign(ay);
    const dbx = Math.sign(bx);
    const dby = Math.sign(by);
    if (H === 1) {
      for (let i = 0; i < W; i++, x += dax, y += day) out[k++] = x + y * w;
      return;
    }
    if (W === 1) {
      for (let i = 0; i < H; i++, x += dbx, y += dby) out[k++] = x + y * w;
      return;
    }
    let ax2 = half(ax);
    let ay2 = half(ay);
    let bx2 = half(bx);
    let by2 = half(by);
    if (2 * W > 3 * H) {
      if (Math.abs(ax2 + ay2) % 2 && W > 2) {
        ax2 += dax;
        ay2 += day;
      }
      walk(x, y, ax2, ay2, bx, by);
      walk(x + ax2, y + ay2, ax - ax2, ay - ay2, bx, by);
    } else {
      if (Math.abs(bx2 + by2) % 2 && H > 2) {
        bx2 += dbx;
        by2 += dby;
      }
      walk(x, y, bx2, by2, ax2, ay2);
      walk(x + bx2, y + by2, ax, ay, bx - bx2, by - by2);
      walk(x + (ax - dax) + (bx2 - dbx), y + (ay - day) + (by2 - dby), -bx2, -by2, -(ax - ax2), -(ay - ay2));
    }
  };
  if (w >= h) walk(0, 0, w, 0, 0, h);
  else walk(0, 0, 0, h, w, 0);
  return out;
}
