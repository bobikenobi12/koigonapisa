// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { ErrorState } from "@/components/ui/error-state";
import { waitMinutes } from "@/lib/api-client";

/** Up to this many seconds are counted down; a longer wait is said in minutes. */
const COUNTED = 120;

/** Asked too often: when to try again. */
export function WaitError({ seconds, onRetry, busy }: { seconds: number; onRetry?: () => void; busy?: boolean }) {
  const t = useTranslations("account");
  return <ErrorState inline reason="limited" retryAfter={seconds} busy={busy} onRetry={onRetry} title={seconds > COUNTED ? t("note.rate", { minutes: waitMinutes(seconds, 10) }) : undefined} />;
}
