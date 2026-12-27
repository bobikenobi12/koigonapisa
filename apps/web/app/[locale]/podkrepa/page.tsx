// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { DonateForm } from "@/components/support/donate-form";
import { DONATE_KEYS, pick } from "@/components/support/labels";
import { ButtonLink } from "@/components/ui/button";
import { PageHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { NoJs } from "@/components/ui/notice";
import { cancelEnabled } from "@/lib/donate-cancel";
import { MAX_EUR, MIN_EUR } from "@/lib/donation";
import { staticPageMeta } from "@/lib/meta";
import { GITHUB_SPONSORS_URL, githubSponsors, publishableKey, supportEnabled } from "@/lib/support";
import { num } from "@/lib/ui/num";

/** Rendered per request so the page follows the env switches (and the Stripe keys, read at runtime). */
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  if (!supportEnabled()) return {};
  return staticPageMeta("podkrepa");
}

/** „Подкрепете проекта“: the card form and GitHub Sponsors, whichever is on, and the way to stop. */
export default async function Support({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!supportEnabled()) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("pages.support");
  const key = publishableKey();
  const github = githubSponsors();
  // also with the card form taken down: whoever gives every month still needs the way out
  const stop = cancelEnabled() ? "/podkrepa/sprete" : undefined;
  const labels = { ...pick(DONATE_KEYS, (k) => t.raw(k)), errorAmount: t("errorAmount", { min: MIN_EUR, max: num(MAX_EUR) }), stopLink: t("stop.link") };

  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("lede")} />
      <div className="mt-7 grid grid-cols-1 gap-x-9 gap-y-9 lg:grid-cols-[minmax(0,40rem)_minmax(0,1fr)]">
        {key ? (
          <section aria-label={t("form")}>
            <NoJs>
              {t("nojs")} {github ? t("nojsGithub") : null}
              {/* a card form that cannot send should not ask for a card */}
              <style>{'[data-testid="donate-form"]{display:none}'}</style>
            </NoJs>
            <DonateForm publishableKey={key} labels={labels} github={github ? GITHUB_SPONSORS_URL : undefined} stop={stop} />
          </section>
        ) : null}
        <div className="grid content-start gap-8">
          {github ? (
            <section aria-labelledby="github-h">
              <h2 id="github-h" className="text-item">{t("githubTitle")}</h2>
              <p className="mt-1.5 max-w-[34em] text-ink-2">{t("githubNote")}</p>
              <div className="mt-3"><ButtonLink href={GITHUB_SPONSORS_URL} icon="heart" variant={key ? "secondary" : "primary"} rel="noopener">{t("github")}</ButtonLink></div>
            </section>
          ) : null}
          {stop ? (
            <section aria-labelledby="stop-h">
              <h2 id="stop-h" className="text-item">{t("stop.question")}</h2>
              <p className="mt-1.5"><TextLink look="action" href={stop}>{t("stop.link")}</TextLink></p>
            </section>
          ) : null}
        </div>
      </div>
    </Wrap>
  );
}
