// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Copyable } from "@/components/reading/api-example";
import { FileLink } from "@/components/reading/file-link";
import { ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Facts } from "@/components/ui/figure";
import { Columns, PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { indexHeadline } from "@/lib/buckets";
import { getIndex } from "@/lib/data";
import { REPO_URL, SITE_URL, formatDate } from "@/lib/format";
import { staticPageMeta } from "@/lib/meta";
import { supportEnabled } from "@/lib/support";
import { num } from "@/lib/ui/num";

/** Donations are switched at run time (lib/support.ts): the page is drawn again within the hour. */
export const revalidate = 3600;

/** Public addresses; Cloudflare Email Routing forwards them to the maintainer (docs/ACCOUNTS.md „Mail“). */
const CONTACTS = [
  ["contactGeneral", "inquiry@koigonapisa.bg"],
  ["contactPrivacy", "privacy@koigonapisa.bg"],
  ["contactSecurity", "security@koigonapisa.bg"],
] as const;
/** Screenshots of the live site, taken by .github/workflows/screenshots.yml (#72). */
const SHOTS = ["home", "act", "ranking", "reader", "decree-check"] as const;
const LOGOS = ["lockup-dark", "lockup-light", "mark-dark", "mark-light"] as const;

export function generateMetadata(): Metadata {
  return staticPageMeta("zaProekta");
}

/** „За проекта“: what it is and who makes it, how to reach them, how to help (#zadachi), press. */
export default async function About({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("pages.about");
  const index = getIndex();
  const help: [string, "helpLawyer" | "helpCode" | "helpMoney"][] = [
    ["/za-yuristi", "helpLawyer"],
    [`${REPO_URL}/issues`, "helpCode"],
    ...(supportEnabled() ? ([["/podkrepa", "helpMoney"]] as [string, "helpMoney"][]) : []),
  ];
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} />
      <Columns className="mt-5">
        <div className="max-w-[42em] space-y-4 text-deck">
          <p>{t("p1")}</p>
          <p>{t("p2")}</p>
          <p className="pt-1 text-ui"><ButtonLink href="/metodologia">{t("how")}</ButtonLink></p>
        </div>
        <div>
          <h2 className="text-item">{t("who")}</h2>
          <p className="mt-1.5">{t("whoText")}</p>
          <p className="mt-1.5"><TextLink href="https://alethialabs.io">Alethia Labs</TextLink></p>
        </div>
      </Columns>

      <Section id="kontakt" title={t("contactTitle")}>
        <Facts
          className="max-sm:!grid-cols-1 max-sm:[&_dd]:mb-2"
          items={CONTACTS.map(([k, address]) => ({ key: k, label: t(k), value: <TextLink href={`mailto:${address}`}>{address}</TextLink> }))}
        />
      </Section>

      <Section id="zadachi" title={t("helpTitle")}>
        <Rows tight>
          {help.map(([href, k]) => (
            <li key={k} className="grid grid-cols-1 gap-x-8 gap-y-1 sm:grid-cols-[14rem_minmax(0,1fr)]">
              <span className="text-ink-2">{t(k)}</span>
              <TextLink look="action" href={href}>{t(`${k}Text`)}</TextLink>
            </li>
          ))}
          <li className="grid grid-cols-1 gap-x-8 gap-y-2 sm:grid-cols-[14rem_minmax(0,1fr)]">
            <span className="text-ink-2">{t("agent")}</span>
            <Copyable label={t("agent")} copy={t("copyLine")} note={<TextLink href={`${REPO_URL}/blob/main/CONTRIBUTING.md`}>{t("rules")}</TextLink>}>{t("agentLine", { url: `${SITE_URL}/join.txt` })}</Copyable>
          </li>
        </Rows>
      </Section>

      <Section id="press" title={t("press")}>
        <p className="max-w-[46em]">{t("oneLinerBg")}</p>
        <p className="mt-1.5 max-w-[46em] text-ink-2" lang="en">{t("oneLinerEn")}</p>
        <div className="mt-3 flex flex-wrap gap-3">
          <CopyButton size="sm" text={t("oneLinerBg")}>{t("copyBg")}</CopyButton>
          <CopyButton size="sm" text={t("oneLinerEn")}>{t("copyEn")}</CopyButton>
        </div>
        <p className="mt-5 max-w-[46em]">
          {t("pressNumbers", {
            acts: num(index.totals.acts),
            references: num(index.totals.checked ?? index.totals.references),
            problems: num(indexHeadline(index).defects),
            confirmed: index.totals.proven,
            date: formatDate(index.asOf, "bg"),
          })}
        </p>
        <div className="mt-6 grid grid-cols-1 gap-x-9 gap-y-6 md:grid-cols-3">
          <div>
            <h3 className="text-item">{t("pressLogos")}</h3>
            <ul className="mt-1.5 grid gap-1.5">
              {LOGOS.map((l) => <li key={l}><FileLink download href={`/press/koigonapisa-${l}.svg`}>{t(`logo.${l}`)}</FileLink></li>)}
            </ul>
          </div>
          <div>
            <h3 className="text-item">{t("pressShots")}</h3>
            <ul className="mt-1.5 grid gap-1.5">
              {SHOTS.map((name) => (
                <li key={name}>
                  {t(`shot.${name}`)}:{" "}
                  {(["desktop", "phone"] as const).map((size, i) => (
                    <span key={size}>{i ? ", " : ""}<FileLink download href={`/press/koigonapisa-${name}-${size}.png`}>{t(`shotSize.${size}`)}</FileLink></span>
                  ))}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-item">{t("pressImages")}</h3>
            <ul className="mt-1.5 grid gap-1.5">
              <li><FileLink href={`/${locale}/opengraph-image`}>{t("pressCardHome")}</FileLink></li>
              <li><FileLink href={`/${locale}/akt/gpk/opengraph-image`}>{t("pressCardAct")}</FileLink></li>
            </ul>
          </div>
        </div>
        <p className="mt-6 text-small text-ink-2">{t("pressText")}</p>
      </Section>

      <p className="mt-10 flex flex-wrap items-baseline gap-x-5 gap-y-1.5 border-t border-rule pt-5">
        <span className="text-ink-2">{t("license")}</span>
        <TextLink href={REPO_URL}>{t("source")}</TextLink>
      </p>
    </Wrap>
  );
}
