// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { billingSince } from "@/lib/billing";
import { mailLogin } from "@/lib/email-login";
import { formatDate } from "@/lib/format";
import { googleOn } from "@/lib/google-signin";
import { staticPageMeta } from "@/lib/meta";
import { signupSince } from "@/lib/signup";
import { PRIVACY_FROM, termsFrom } from "@/lib/terms";

/** Drawn when asked for: whether subscriptions are taken is the server's setting, not the build's (docs/BILLING.md). */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return staticPageMeta("poveritelnost");
}

/** The sections and their lines, in order: ids for links, keys of `pages.privacy`. */
const SECTIONS = [
  ["chetene", "read", ["readNone", "readAddress", "readSearch", "readBrowser"]],
  ["proverki", "check", ["checkPage", "checkApps", "checkNames", "checkDocs", "checkLimited", "checkApi", "checkNone"]],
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
  const tb = await getTranslations("billing");
  const billing = billingSince();
  const signup = signupSince();
  /** These say more where anybody may have a profile with an e-mail: also the addresses let in one by one, and the stores' reviewers. */
  const mail = mailLogin();
  const line = (k: (typeof SECTIONS)[number][2][number]) => (mail && (k === "profileWhat" || k === "profileAccess" || k === "whereMail" || k === "untilLeft") ? (`${k}Email` as const) : k);
  const to = (href: string) => function To(words: ReactNode) {
    return <TextLink href={href}>{words}</TextLink>;
  };
  const links = { mail: to("mailto:inquiry@koigonapisa.bg"), more: to("/za-yuristi#danni"), kzld: to("https://cpdp.bg") };
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("deck", { date: formatDate(termsFrom(PRIVACY_FROM, billing, signup), "bg") })} />
      <div className="max-w-[46em]">
        <p className="mt-6">{t.rich("who", links)}</p>
        {SECTIONS.map(([id, title, lines]) => (
          <Section key={id} id={id} title={t(title)}>
            <Rows tight>
              {lines.map((k) => <li key={k}>{t.rich(line(k), links)}</li>)}
              {id === "profil" && googleOn() ? <li>{t("profileGoogle")}</li> : null}
              {id === "profil" && billing ? <li>{tb("privacyCard")}</li> : null}
              {id === "dokoga" && billing ? <li>{tb("privacyLeft")}</li> : null}
            </Rows>
          </Section>
        ))}
      </div>
    </Wrap>
  );
}
