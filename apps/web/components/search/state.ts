// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { UI_STATES, type UiState } from "@/lib/ui/state";

/** The state of a provision that is not in force today; a word nobody knows is not shown. */
export const hitState = (status?: string): UiState | undefined => UI_STATES.find((s) => s === status && s !== "live");
