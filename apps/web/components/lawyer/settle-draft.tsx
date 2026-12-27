// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect } from "react";
import { browserStores, clearDraft } from "@/lib/lawyer-draft";

/** The card route ended on another page than the form: the answer arrived, so its draft goes. */
export function SettleDraft({ finding }: { finding: string }) {
  useEffect(() => clearDraft(finding, browserStores()), [finding]);
  return null;
}
