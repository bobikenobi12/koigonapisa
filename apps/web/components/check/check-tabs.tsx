// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { TabLinks } from "@/components/ui/navigation";

/** „Проверка“ is two tools and where else they work, each with its address. They stay apart: a citation is sent to the server, a decree is not. */
export async function CheckTabs({ current }: { current: "/proveri" | "/proveri/np" | "/dobavki" }) {
  const t = await getTranslations("check");
  return (
    <TabLinks
      label={t("tools")}
      current={current}
      items={[
        { key: "/proveri", href: "/proveri", label: t("tabCitation") },
        { key: "/proveri/np", href: "/proveri/np", label: t("tabDecree") },
        { key: "/dobavki", href: "/dobavki", label: t("tabAddins") },
      ]}
    />
  );
}
