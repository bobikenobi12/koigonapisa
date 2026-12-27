// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The mark: a § whose lower loop has come off (docs/DESIGN.md „The logo“). Strokes on a 32 grid,
 * the same as in assets/logo/src/gen.py (tests/logo.test.ts compares them); change them there first.
 */
export const LOGO = {
  body: "M21.59 6.37C20.8 3.92 18.84 2.65 16 2.65C12.57 2.65 10.12 4.31 10.12 7.06C10.12 11.76 21.88 10.19 21.88 14.8C21.88 17.64 19.43 18.82 16.49 17.74C12.77 16.37 10.12 14.5 10.12 11.66C10.12 10.49 10.81 9.31 11.88 8.62",
  loop: "M19.99 22.18C20.96 22.74 21.57 23.54 21.7 24.51C22.09 27.23 19.77 29.04 16.47 29.5C13.56 29.91 11.44 28.92 10.33 26.7",
  width: 3.5,
  /** The icon's cut: two open hooks of one §, the lower one dropped. For tabs and home screens. */
  icon: {
    body: "M20.4 6.6C19.6 3.6 17.6 2.2 14.6 2.2C11 2.2 9 3.8 9 6.4C9 10.6 19.8 10.2 19.8 14.6C19.8 15.8 19.4 16.6 18.8 17.4",
    loop: "M10.8 13.7C10.2 14.4 10 15.2 10 16C10 20.8 22.4 20.8 22.4 25.6C22.4 28.4 20.4 30 17 30C13.8 30 11.8 28.6 11 25.8",
    width: 3.8,
  },
  /** Only what is drawn: 8 units of the grid are empty on each side. */
  viewBox: "8 0 16 32",
} as const;

/** The mark as a file of its own, 32 × 32, for a picture that cannot take the component. */
export function logoSvg(ink: string, red: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke-width="${LOGO.width}"><path stroke="${ink}" d="${LOGO.body}"/><path stroke="${red}" d="${LOGO.loop}"/></svg>`;
}
