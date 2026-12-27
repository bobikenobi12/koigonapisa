// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Behaviour the redesign must bring and the site does not have yet. The test exists and is marked
 * `fixme`; it is the page lane's to-do. To claim one: build it, delete its line, push. The suite then
 * holds the page to it. `pnpm --filter web e2e:gaps` rewrites GAPS.md from this list.
 */
export interface Gap {
  /** Whose work it is: the page or the shared part, as GAPS.md groups them. */
  page: string;
  /** What is missing today, in one line. */
  reason: string;
  /** Only in these Playwright projects; everywhere when left out. */
  projects?: string[];
}

export const GAPS: Record<string, Gap> = {
  "states/navigation.slow": { page: "Every page", reason: "a link to a slow page shows nothing until it is there" },
  "data/problem-probable-trust": { page: "Problem", reason: "what Lean proved and what it did not is folded away" },
  "data/problem-signal-trust": { page: "Problem", reason: "what Lean proved and what it did not is folded away" },
  "data/problem-proven-trust": { page: "Problem", reason: "what Lean proved and what it did not is folded away" },
  "states/day-malformed.act": { page: "Act", reason: "a day that is not a date silently shows another day (`notice`)" },
  "states/day-impossible.act": { page: "Act", reason: "31 February silently shows another day (`notice`)" },
  "nojs/act-day": { page: "Act", reason: "the day control needs JavaScript: no form with `den`" },
};
