// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { billingSince } from "@/lib/billing";
import { REPO_URL, formatDate } from "@/lib/format";
import { googleOn } from "@/lib/google-signin";
import { staticPageMeta } from "@/lib/meta";
import { signupSince } from "@/lib/signup";
import { CC0_UNTIL, termsFrom } from "@/lib/terms";

/** Drawn when asked for: whether subscriptions are taken is the server's setting, not the build's (docs/BILLING.md). */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return staticPageMeta("usloviya");
}

const NEEDS = ["needAll", "needMirror", "needSell"] as const;

/** „Условия за ползване“: what is free for everyone, profiles and access by invitation, and what needs our consent. */
export default async function Terms({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pages.terms");
  const tb = await getTranslations("billing");
  const billing = billingSince();
  const signup = signupSince();
  const to = (href: string) => function To(words: ReactNode) {
    return <TextLink href={href}>{words}</TextLink>;
  };
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("deck", { date: formatDate(termsFrom(billing, signup), "bg") })} />
      <div className="max-w-[46em]">
        <Section id="svobodno" title={t("open")} className="!mt-8">
          <Rows tight>
            <li>{t("openRead")}</li>
            <li>{t.rich("openLaw", { law: to("/akt/zapsmp/chl-4") })}</li>
            <li>{t("openCite")}</li>
          </Rows>
        </Section>
        <Section id="garantsia" title={t("warranty")}>
          <Rows tight>
            <li>{t("warrantyAdvice")}</li>
            <li>{t("warrantyAi")}</li>
            <li>{t("warrantyErrors")}</li>
          </Rows>
        </Section>
        <Section id="profil" title={t("profile")}>
          <Rows tight>
            <li>{t(!signup ? "profileKey" : googleOn() ? "profileKeyGoogle" : "profileKeyEmail")}</li>
            <li>{t("profileLawyer")}</li>
            <li>{t("profileDelete")}</li>
          </Rows>
        </Section>
        <Section id="dostap" title={t(signup ? "accessOpen" : "access")}>
          <Rows tight>
            <li>{t(signup ? "accessOpenWhat" : "accessInvite")}</li>
            <li>{t(signup ? "accessOpenKeep" : "accessKeep")}</li>
            <li>{t("accessFair")}</li>
            <li>{t(signup ? "accessOpenChange" : "accessBeta")}</li>
          </Rows>
        </Section>
        {billing ? (
          <Section id="abonament" title={tb("terms")}>
            <Rows tight>
              <li>{tb("termsRenew")}</li>
              <li>{tb("termsCancel")}</li>
              <li>{tb("termsDelete")}</li>
              <li>{tb.rich("termsLost", { mail: to("mailto:inquiry@koigonapisa.bg") })}</li>
            </Rows>
          </Section>
        ) : null}
        <Section id="danni" title={t("data")}>
          <Rows tight>
            <li>{t("dataWhat")}</li>
            <li>{t("dataOld", { date: formatDate(CC0_UNTIL, "bg") })}</li>
            <li>
              <p>{t("dataNew")}</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {NEEDS.map((k) => <li key={k}>{t(k)}</li>)}
              </ul>
            </li>
            <li>{t.rich("dataLaw", { law: to("/akt/zapsmp/chl-93v") })}</li>
          </Rows>
        </Section>
        <Section id="vaprosi" title={t("contact")}>
          <Rows tight>
            <li>{t.rich("contactCode", { repo: to(REPO_URL) })}</li>
            <li>{t.rich("contactMail", { mail: to("mailto:inquiry@koigonapisa.bg") })}</li>
            <li>{t("contactWho")}</li>
            <li>{t("contactChange")}</li>
          </Rows>
        </Section>
      </div>
    </Wrap>
  );
}
