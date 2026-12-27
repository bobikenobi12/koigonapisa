// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import type { Standing } from "@/lib/lawyer";

/** What the problem still needs after an answer; nothing to say while it needs both confirmations. */
export function useStanding() {
  const t = useTranslations("lawyers");
  return (s: Standing | undefined): string => (s && s !== "none" ? t(`standing.${s}`) : "");
}
