// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { REPO_URL, formatDate } from "@/lib/format";
import { staticPageMeta } from "@/lib/meta";
import { CC0_UNTIL, TERMS_FROM } from "@/lib/terms";

export function generateMetadata(): Metadata {
  return staticPageMeta("usloviya");
}

/** „Условия за ползване“: what is free for everyone, what needs our consent, and the limits for programs. */
export default async function Terms({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pages.terms");
  const to = (href: string) => function To(words: ReactNode) {
    return <TextLink href={href}>{words}</TextLink>;
  };
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("deck")} />
      <div className="max-w-[46em]">
        <Section id="svobodno" title={t("open")} className="!mt-8">
          <Rows tight>
            <li>{t("openRead")}</li>
            <li>{t.rich("openLaw", { law: to("/akt/zapsmp/chl-4") })}</li>
            <li>{t("openCite")}</li>
          </Rows>
        </Section>
        <Section id="danni" title={t("data")}>
          <Rows tight>
            <li>{t("dataWhat")}</li>
            <li>{t("dataOld", { date: formatDate(CC0_UNTIL, "bg") })}</li>
            <li>
              <p>{t("dataNew")}</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-5">
                {(["needAll", "needMirror", "needSell"] as const).map((k) => <li key={k}>{t(k)}</li>)}
              </ul>
            </li>
            <li>{t.rich("dataLaw", { law: to("/akt/zapsmp/chl-93v") })}</li>
          </Rows>
        </Section>
        <Section id="programi" title={t("programs")}>
          <Rows tight>
            <li>{t.rich("programsLimits", { limits: to("/danni#limiti") })}</li>
            <li>{t("programsKey")}</li>
          </Rows>
        </Section>
        <Section id="garantsia" title={t("warranty")}>
          <Rows tight>
            <li>{t("warrantyAdvice")}</li>
            <li>{t("warrantyErrors")}</li>
            <li>{t("warrantyChange")}</li>
          </Rows>
        </Section>
        <Section id="vaprosi" title={t("contact")}>
          <Rows tight>
            <li>{t.rich("contactCode", { repo: to(REPO_URL) })}</li>
            <li>{t.rich("contactMail", { mail: to("mailto:inquiry@koigonapisa.bg") })}</li>
            <li>{t("contactWho", { date: formatDate(TERMS_FROM, "bg") })}</li>
          </Rows>
        </Section>
      </div>
    </Wrap>
  );
}
