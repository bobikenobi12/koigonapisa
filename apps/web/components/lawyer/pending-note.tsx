// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { Mailed } from "@/lib/lawyer-mailer";

/** The request's number, and only as much about a letter as is true. */
export function PendingNote({ mail, number }: { mail: Mailed; number: string }) {
  const t = useTranslations("lawyers.kep");
  return (
    <div className="mt-2 space-y-1 text-[14px] text-text-secondary">
      <p>
        {t("ref")} <strong className="font-mono font-medium text-text-primary">{number}</strong>
      </p>
      <p>{t(`pendingMail.${mail}`)}</p>
    </div>
  );
}
