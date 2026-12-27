// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { formatDate } from "@/lib/format";
import type { DayGap } from "@/lib/legal/day-scope";
import type { Lang } from "@/lib/trust";

/**
 * Shown instead of the text and the problems on a day the data cannot speak about
 * (lib/legal/day-scope.ts): it says why, and leads to the nearest day we know. `href` is the page
 * without its day.
 */
export async function DayGapNotice({ gap, day, asOf, act, href, lang }: { gap: DayGap; day: string; asOf: string; act: string; href: string; lang: Lang }) {
  const t = await getTranslations("act");
  const at = { date: formatDate(day, lang), nearest: formatDate(gap.nearest, lang), act };
  return (
    <div className="mc-panel max-w-3xl p-5" role="note" data-testid="notice" data-day-gap={gap.kind}>
      <p className="text-[16px] font-medium tracking-tight">{t(`gap.${gap.kind}.title`, at)}</p>
      <p className="mt-2 text-[14px] text-text-secondary">{t(`gap.${gap.kind}.text`, at)}</p>
      <p className="mt-3 text-[14px]">
        <Link href={gap.nearest === asOf ? href : `${href}?den=${gap.nearest}`} className="mc-link">{t("gapLink", at)}</Link>
      </p>
    </div>
  );
}
