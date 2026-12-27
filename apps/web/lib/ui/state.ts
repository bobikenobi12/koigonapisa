// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { DefectKind, VersionStatus } from "@murtvi/schema";
import type { z } from "zod";

/**
 * What a provision or a reference is on the chosen day, as the reader sees it: one shape and one
 * word each (components/ui/state-mark.tsx). The pages turn the data's statuses into these here,
 * so that „отменена“ never gets two pictures.
 */
export const UI_STATES = ["live", "repealed", "absent", "never", "voided", "moved", "ambiguous", "pending", "unknown"] as const;
export type UiState = (typeof UI_STATES)[number];

/** The colour a state is drawn in. Red only for „не работи“. */
export type Tone = "live" | "dead" | "soon" | "check";

const TONE: Record<UiState, Tone> = {
  live: "live",
  repealed: "dead",
  absent: "dead",
  never: "dead",
  voided: "dead",
  moved: "dead",
  ambiguous: "dead",
  pending: "soon",
  unknown: "check",
};
export const toneOf = (s: UiState): Tone => TONE[s];

/** The state of the text a problem's reference points to. The words for the kind itself are in messages `kind`. */
const BY_KIND: Record<z.infer<typeof DefectKind>, UiState> = {
  dangling: "never",
  absent: "absent",
  repealed: "repealed",
  "act-repealed": "repealed",
  pending: "pending",
  "ks-voided": "voided",
  "ks-partial": "voided",
  misdirected: "moved",
  ambiguous: "ambiguous",
  "orphan-delegation": "absent",
  "expired-deadline": "pending",
  cycle: "ambiguous",
};
export const stateOfKind = (kind: z.infer<typeof DefectKind>): UiState => BY_KIND[kind];

/** The state of a version of a provision; no version on that day is „absent“. */
export const stateOfVersion = (status: z.infer<typeof VersionStatus> | undefined): UiState => status ?? "absent";
