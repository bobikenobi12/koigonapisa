// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { KepFailure } from "./kep-cert";
import type { DeclineReason, LawyerErrors, Standing } from "./lawyer";
import type { Mailed } from "./lawyer-mailer";

/**
 * Every outcome the lawyer's form, the КЕП upload and the card's return can have: one type, so one
 * reducer (lawyer-form-state.ts) handles them all. Types only: safe in the browser.
 *
 * `kepName` is set when the КЕП has been accepted and is remembered (kep-grant.ts): whatever is
 * wrong, the lawyer puts it right and sends again without signing again.
 */
export type RefusedReason = KepFailure | "replay" | "name-mismatch" | "no-file" | "no-certificate";

export type LawyerState =
  | { status: "idle" }
  /** Done. `id` after a КЕП; `url` and `number` when an answer was filed too, `standing` what the problem still needs. */
  | { status: "filed"; url?: string; number?: number; id?: string; verified?: boolean; standing?: Standing }
  /** The card route: the browser goes to the КЕП gateway (lib/kep-tls.ts). */
  | { status: "card"; url: string }
  /** The file route: sign this statement and upload it. */
  | { status: "kep"; token: string; statement: string; pdf: string; code: string; expires: number }
  | { status: "invalid"; errors: LawyerErrors }
  /** The form was filled in as a signed-in lawyer, or with an accepted КЕП, and that has ended. */
  | { status: "session-expired"; was: "lawyer" | "proven" }
  /** Another lawyer is signed in now than the one who gave the answer. */
  | { status: "other-lawyer" }
  /** Signed, but not yet allowed to act under the number: a maintainer checks first. `mail`: what became of our letter. */
  | { status: "pending"; mail: Mailed; ref: string }
  /** The same КЕП again, before a maintainer has checked its request. */
  | { status: "waiting"; ref: string }
  | { status: "refused"; reason: RefusedReason; kepName?: string; typedName?: string }
  /** The card route without a register number: no verified lawyer holds this КЕП yet. `declined`: a maintainer could not confirm the last request. */
  | { status: "unknown"; kepName?: string; declined?: DeclineReason }
  /** The register did not confirm the number and the team cannot be reached: nothing was sent. */
  | { status: "no-team"; kepName?: string }
  | { status: "expired" }
  /** The request did not come from the site's own page. */
  | { status: "forbidden" }
  | { status: "rate-limited"; retryAfter?: number }
  | { status: "not-configured" }
  /** GitHub or the store did not answer. `signedIn`: the КЕП already opened the session. */
  | { status: "upstream-error"; kepName?: string; signedIn?: string };

/** What the card route's outcome page gets: the outcome, and the problem the lawyer came from. */
export type LawyerOutcome = LawyerState & { finding?: string };
