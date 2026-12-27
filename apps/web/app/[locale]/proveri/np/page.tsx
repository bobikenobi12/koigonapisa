// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckTabs } from "@/components/check/check-tabs";
import { DecreeBox } from "@/components/check/decree-box";
import { ScopedMessages } from "@/components/scoped-messages";
import { PageHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { NoJs } from "@/components/ui/notice";
import { Explained } from "@/components/ui/term";
import { getActsLight, getIndex } from "@/lib/data";
import { actNames } from "@/lib/legal/check";
import { staticPageMeta } from "@/lib/meta";
import type { Lang } from "@/lib/trust";

type Params = Promise<{ locale: string }>;

export function generateMetadata(): Metadata {
  return staticPageMeta("proveriNp");
}

/** A whole penalty decree, read in the browser. The page is the same for everyone: nothing of a check is in it. */
export default async function DecreePage({ params }: { params: Params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("decree");
  const acts = actNames({ index: getIndex(), acts: getActsLight() });
  // each term is explained once on the page
  const seen = new Set<string>();
  const deck = <Explained text={t("lede")} seen={seen} />;
  const later = <Explained text={t("laterNote")} seen={seen} />;
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={deck}>
        <CheckTabs current="/proveri/np" />
      </PageHead>
      <div className="mt-7">
        <NoJs>
          <p>{t("noJs")}</p>
          <p className="mt-1.5"><TextLink look="action" href="/proveri">{t("noJsLink")}</TextLink></p>
          {/* a field that cannot be checked should not invite a decree */}
          <style>{"#np-form{display:none}"}</style>
        </NoJs>
        <ScopedMessages namespaces={["check", "decree"]}>
          <DecreeBox
            lang={locale as Lang}
            demo={getIndex().demo}
            acts={acts}
            covered={acts.length}
            notes={{ later, coverage: <>{t("coverage", { count: acts.length })} <TextLink href="/pokritie">{t("coverageLink")}</TextLink></> }}
          />
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
