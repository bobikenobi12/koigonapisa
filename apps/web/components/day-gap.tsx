// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Button, ButtonLink } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Notice } from "@/components/ui/notice";
import { formatDate } from "@/lib/format";
import type { DayGap } from "@/lib/legal/day-scope";
import type { Lang } from "@/lib/trust";

/**
 * Shown instead of the text and the problems on a day the data cannot speak about
 * (lib/legal/day-scope.ts): it says why, leads to the nearest day we know and offers another one.
 * `href` is the page without its day.
 */
export async function DayGapNotice({ gap, day, asOf, act, href, lang }: { gap: DayGap; day: string; asOf: string; act: string; href: string; lang: Lang }) {
  const t = await getTranslations("act");
  const at = { date: formatDate(day, lang), nearest: formatDate(gap.nearest, lang), act };
  return (
    <div data-day-gap={gap.kind} className="max-w-[46rem]">
      <Notice testId="notice" title={t(`gap.${gap.kind}.title`, at)}>
        <p>{t(`gap.${gap.kind}.text`, at)}</p>
        <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-3">
          <ButtonLink href={gap.nearest === asOf ? href : `${href}?den=${gap.nearest}`} variant="primary">{t("gapLink", at)}</ButtonLink>
          <form action={href} method="get" className="flex flex-wrap items-end gap-2">
            <DateField inline label={t("gapDay")} name="den" required defaultDay={day} min={gap.kind === "after-data" ? undefined : gap.nearest} max={asOf} className="text-small text-ink-2" />
            <Button type="submit">{t("gapShow")}</Button>
          </form>
        </div>
      </Notice>
    </div>
  );
}
