// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { formatDate } from "@/lib/format";
import { staticPageMeta } from "@/lib/meta";
import { TERMS_FROM } from "@/lib/terms";

export function generateMetadata(): Metadata {
  return staticPageMeta("poveritelnost");
}

/** The sections and their lines, in order: ids for links, keys of `pages.privacy`. */
const SECTIONS = [
  ["chetene", "read", ["readNone", "readAddress", "readSearch", "readBrowser"]],
  ["proverki", "check", ["checkPage", "checkApps", "checkApi", "checkNone"]],
  ["profil", "profile", ["profileWhat", "profileAccess", "profileApps", "profileKey", "profileFollow", "profileCount"]],
  ["yuristi", "lawyers", ["lawyersKep", "lawyersTeam", "lawyersPublic", "lawyersMore"]],
  ["kade", "where", ["whereSite", "whereStore", "whereMail"]],
  ["dokoga", "until", ["untilCookie", "untilProfile", "untilLeft"]],
  ["prava", "rights", ["rightsBasis", "rightsAsk", "rightsComplain"]],
] as const;

/** „Поверителност“: what the code keeps about a person, where and for how long (docs/ACCOUNTS.md, docs/ACCESS.md). */
export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pages.privacy");
  const to = (href: string) => function To(words: ReactNode) {
    return <TextLink href={href}>{words}</TextLink>;
  };
  const links = { mail: to("mailto:privacy@koigonapisa.bg"), more: to("/za-yuristi#danni"), kzld: to("https://cpdp.bg") };
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("deck", { date: formatDate(TERMS_FROM, "bg") })} />
      <div className="max-w-[46em]">
        <p className="mt-6">{t.rich("who", links)}</p>
        {SECTIONS.map(([id, title, lines]) => (
          <Section key={id} id={id} title={t(title)}>
            <Rows tight>
              {lines.map((k) => <li key={k}>{t.rich(k, links)}</li>)}
            </Rows>
          </Section>
        ))}
      </div>
    </Wrap>
  );
}
