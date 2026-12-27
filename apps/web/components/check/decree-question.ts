// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { strippedReading, type DecreeReading } from "@/lib/legal/decree";
import type { Question } from "./use-ask";

/** The one place where a decree check is put into a request: citations and dates, in the body, never the text and never an address. */
export function decreeQuestion(reading: DecreeReading, date: string | undefined): Question {
  return {
    url: "/api/v1/check-decree",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reading: strippedReading(reading), ...(date ? { date } : {}) }),
    },
  };
}
