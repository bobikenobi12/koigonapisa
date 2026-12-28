// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The clock of the pictures (tests/visual.spec.ts): every process and every page of a run starts at the
 * same moment and goes on from there, so that „днес“, a date in a report and „преди 1 ден“ are the same in
 * every run. The site's build and server and Playwright itself get it with NODE_OPTIONS="--import <this
 * file>" (.github/workflows/e2e.yml), a page with `addInitScript(shiftClock, PICTURES_AT)`.
 */
export const PICTURES_AT = Date.parse("2026-12-28T10:00:00+02:00");

/** Self-contained: it is also sent to the browser as text. */
export function shiftClock(at: number): void {
  const Real = Date;
  const now = Real.now.bind(Real);
  const by = at - now();
  Real.now = () => now() + by;
  globalThis.Date = new Proxy(Real, {
    construct: (target, args, as) => Reflect.construct(target, args.length ? args : [target.now()], as) as object,
    apply: (target) => new target(target.now()).toString(),
  });
}

if (typeof process !== "undefined" && process.env.E2E_CLOCK === "on") shiftClock(PICTURES_AT);
