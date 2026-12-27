// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { JsonLd } from "@/components/marks";
import { GlossaryList, groupAnchor } from "@/components/reading/glossary-list";
import { GlossarySearch } from "@/components/reading/glossary-search";
import { ScopedMessages } from "@/components/scoped-messages";
import { PageHead, Wrap } from "@/components/ui/layout";
import { ChipLink } from "@/components/ui/navigation";
import { NoJs } from "@/components/ui/notice";
import { glossary } from "@/lib/glossary";
import { glossaryLd } from "@/lib/jsonld";
import { staticPageMeta } from "@/lib/meta";

/** Written again once an hour: the footer names /podkrepa only where the running server has it switched on, which the build does not know. */
export const revalidate = 3600;

export function generateMetadata(): Metadata {
  return staticPageMeta("rechnik");
}

/** „Речник“: every legal and project word the site explains, each at its own address (/rechnik#redaktsia). */
export default async function GlossaryPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("glossary");
  return (
    <Wrap className="pb-16">
      <JsonLd data={glossaryLd()} />
      <PageHead title={t("title")} deck={t("deck")} />
      <div className="mt-6">
        <NoJs>{t("nojs")}</NoJs>
        <ScopedMessages namespaces={["glossary"]}>
          <GlossarySearch
            chips={
              <nav aria-label={t("groups")} className="flex flex-wrap gap-2">
                {glossary.groups.map((g) => (
                  <ChipLink key={g.id} href={`#${groupAnchor(g.id)}`} count={glossary.terms.filter((x) => x.group === g.id).length}>{g.title}</ChipLink>
                ))}
              </nav>
            }
          >
            <GlossaryList />
          </GlossarySearch>
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
