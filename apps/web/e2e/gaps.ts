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
  "states/search-home.500": { page: "Home", reason: "a failed search looks like no results: no message" },
  "states/search-home.offline": { page: "Home", reason: "a failed search looks like no results: no message" },
  "states/search-home.429": { page: "Home", reason: "does not say when to search again (Retry-After)" },
  "states/search-home.slow": { page: "Home", reason: "nothing visible while the answer is on its way" },
  "states/search-dialog.500": { page: "Search dialog", reason: "a failed search looks like no results: no message" },
  "states/search-dialog.offline": { page: "Search dialog", reason: "a failed search looks like no results: no message" },
  "states/search-dialog.429": { page: "Search dialog", reason: "does not say when to search again (Retry-After)" },
  "states/search-dialog.slow": { page: "Search dialog", reason: "nothing visible while the answer is on its way" },
  "states/search-submit.double": { page: "Home", reason: "the search button opens the results twice on a double click" },
  "a11y/search-dialog": { page: "Search dialog", reason: "the „Esc“ and shortcut keys are labelled with other words than they show" },
  "states/beyond-last.search": { page: "Search results", reason: "a page past the last is an empty page without a word" },
  "states/check.429": { page: "Citation check", reason: "says it is too many, not when to try again (Retry-After)" },
  "states/check.slow": { page: "Citation check", reason: "aria-busy is on an empty box: nothing visible while waiting, the button stays active" },
  "states/check.double": { page: "Citation check", reason: "the button asks again although the same check is under way" },
  "smoke/check-answer": { page: "Citation check", reason: "BUG on the live site: check-result.tsx reads the `decree` messages, /proveri provides only `check` (MISSING_MESSAGE in the console)" },
  "states/decree.429": { page: "Decree check", reason: "says it is too many, not when to try again (Retry-After)" },
  "nojs/decree-note": { page: "Decree check", reason: "does not say that it needs JavaScript (`nojs-note`)" },
  "states/decree-report.500": { page: "Decree report", reason: "the failure is a quiet role=status line, not an error" },
  "states/decree-report.offline": { page: "Decree report", reason: "the failure is a quiet role=status line, not an error" },
  "states/decree-report.429": { page: "Decree report", reason: "does not say when to try again (Retry-After)" },
  "states/decree-report.slow": { page: "Decree report", reason: "„зарежда се“ is plain text: no busy region or skeleton" },
  "smoke/decree-report": { page: "Decree report", reason: "without a check in the address the page has no h1" },
  "states/account.500": { page: "Profile dialog", reason: "a failed request looks like „not signed in“" },
  "states/account.429": { page: "Profile dialog", reason: "a failed request looks like „not signed in“" },
  "states/account.offline": { page: "Profile dialog", reason: "a failed request looks like „not signed in“" },
  "states/account.slow": { page: "Profile dialog", reason: "nothing visible while finding out who is signed in" },
  "states/account-sign-in.429": { page: "Profile dialog", reason: "does not say when to try again (Retry-After)" },
  "states/account-sign-out.429": { page: "Profile dialog", reason: "does not say when to try again (Retry-After)" },
  "states/account-sign-out.500": { page: "Profile dialog", reason: "a failed sign-out is a quiet role=status line, not an error" },
  "states/account-sign-out.offline": { page: "Profile dialog", reason: "a failed sign-out is a quiet role=status line, not an error" },
  "nojs/account-note": { page: "Profile dialog", reason: "the avatar does nothing without JavaScript and does not say so (`nojs-note`)" },
  "states/donate.429": { page: "Support", reason: "does not say when to try again (Retry-After)" },
  "states/donate-stop.429": { page: "Support", reason: "does not say when to try again (Retry-After)" },
  "seo/sitemap.support": { page: "Support", reason: "indexable, but not in the sitemap" },
  "states/lawyer.500": { page: "Lawyer: check a problem", reason: "a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)" },
  "states/lawyer.offline": { page: "Lawyer: check a problem", reason: "a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)" },
  "states/lawyer.recover": { page: "Lawyer: check a problem", reason: "a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)" },
  "smoke/lawyers-verify": { page: "Lawyer: check a problem", reason: "the page has no h1" },
  "a11y/lawyers-verify": { page: "Lawyer: check a problem", reason: "a preformatted text (<pre>) scrolls sideways but cannot be reached with the keyboard", projects: ["mobile"] },
  "states/review.500": { page: "Review queue", reason: "a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)" },
  "states/review.offline": { page: "Review queue", reason: "a failed server action ends on Next's bare error page and the answers are lost (no error.tsx, no catch)" },
  "a11y/review-one": { page: "Review queue", reason: "dt/dd two divs deep in a dl; aria-controls names an element that is not there" },
  "accounts/reply.shown": { page: "Forum", reason: "the new answer is missing for a while after posting: the server action and the page keep separate caches (lib/forum-store.ts)" },
  "accounts/thread.double": { page: "Forum", reason: "no pending state: a double click posts twice" },
  "accounts/reply.double": { page: "Forum", reason: "no pending state: a double click posts twice" },
  "states/navigation.slow": { page: "Every page", reason: "a link to a slow page shows nothing until it is there" },
  "a11y/acts": { page: "Lists: filters", reason: "the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name", projects: ["desktop"] },
  "a11y/acts-page-2": { page: "Lists: filters", reason: "the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name", projects: ["desktop"] },
  "a11y/acts-sorted": { page: "Lists: filters", reason: "the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name", projects: ["desktop"] },
  "a11y/acts-empty": { page: "Lists: filters", reason: "the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name", projects: ["desktop"] },
  "a11y/committees": { page: "Lists: filters", reason: "the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name", projects: ["desktop"] },
  "a11y/coverage": { page: "Lists: filters", reason: "the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name", projects: ["desktop"] },
  "a11y/coverage-figures": { page: "Lists: filters", reason: "the phone's „Филтри“ checkbox stays in the page on a desktop, focusable and without a name", projects: ["desktop"] },
  "a11y/acts-filtered": { page: "Lists: filters", reason: "as above, and a chosen filter's name („Вид: курирани“) differs from its text", projects: ["desktop"] },
  "a11y/committees-filtered": { page: "Lists: filters", reason: "as above, and a chosen filter's name („Вид: курирани“) differs from its text", projects: ["desktop"] },
  "a11y/data": { page: "Data", reason: "the MCP example scrolls sideways but cannot be reached with the keyboard", projects: ["mobile"] },
  "a11y/about": { page: "About", reason: "the partner's mark: contrast 4.23, and a link name that differs from its text" },
  "data/problem-probable-trust": { page: "Problem", reason: "what Lean proved and what it did not is folded away" },
  "data/problem-signal-trust": { page: "Problem", reason: "what Lean proved and what it did not is folded away" },
  "data/problem-proven-trust": { page: "Problem", reason: "what Lean proved and what it did not is folded away" },
  "states/day-malformed.act": { page: "Act", reason: "a day that is not a date silently shows another day (`notice`)" },
  "states/day-malformed.provision": { page: "Provision", reason: "a day that is not a date silently shows another day (`notice`)" },
  "states/day-impossible.act": { page: "Act", reason: "31 February silently shows another day (`notice`)" },
  "states/day-impossible.provision": { page: "Provision", reason: "31 February silently shows another day (`notice`)" },
  "states/day-before.act": { page: "Act", reason: "a day before the first version silently shows another day (`notice`)" },
  "states/day-before.provision": { page: "Provision", reason: "a day before the first version silently shows another day (`notice`)" },
  "states/day-future.act": { page: "Act", reason: "a day in the future silently shows another day (`notice`)" },
  "states/day-future.provision": { page: "Provision", reason: "a day in the future silently shows another day (`notice`)" },
  "nojs/act-day": { page: "Act", reason: "the day control needs JavaScript: no form with `den`" },
};
