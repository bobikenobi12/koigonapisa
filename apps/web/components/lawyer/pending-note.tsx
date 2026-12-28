// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { Mailed } from "@/lib/lawyer-mailer";

/** The request's number, and only as much about a letter as is true. */
export function PendingNote({ mail, number }: { mail: Mailed; number: string }) {
  const t = useTranslations("lawyers");
  return (
    <div className="mt-2 grid gap-1 text-ink-2">
      <p>
        {t("kep.ref")} <strong className="font-semibold whitespace-nowrap text-ink">{number}</strong>
      </p>
      <p>{t(`kep.pendingMail.${mail}`)}{mail === "sent" ? ` ${t("mailHint")}` : null}</p>
    </div>
  );
}
