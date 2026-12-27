// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Icon } from "@/components/ui/icon";

/** Over the bar of every page while Index.demo is true, errors and missing pages included. It cannot be closed: the acts are made up. */
export function DemoBanner() {
  const t = useTranslations("demo");
  return (
    <div role="note" className="border-b border-amber bg-amber-soft" data-demo-banner>
      <div className="wrap flex items-start gap-2.5 py-2 text-small">
        <Icon name="warn" className="mt-0.5 shrink-0 text-amber" />
        <p><strong className="font-semibold">{t("banner")}.</strong> {t("detail")}</p>
      </div>
    </div>
  );
}
