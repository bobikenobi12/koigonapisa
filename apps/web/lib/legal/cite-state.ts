// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * How a citation in a text is drawn (CiteLink, CiteChip) from what is known about it on the day
 * (`refMarkAt`). The act's text and the provision's page both ask here, so that the same words never
 * look different. No state: nothing is claimed, the line under the words is thin and grey.
 *
 * Pure. Tested in tests/cite-state.test.ts.
 */

import type { Finding } from "@murtvi/schema";
import { stateOfKind, type UiState } from "../ui/state";
import type { RefMark } from "./ref-mark";

export function citeState(mark: RefMark, finding?: Pick<Finding, "kind">): UiState | undefined {
  if (mark === "ok") return "live";
  // „За проверка“: we do not say that it does not work, whatever kind of problem it may be
  if (mark === "signal") return "unknown";
  return mark === "defect" && finding ? stateOfKind(finding.kind) : undefined;
}
