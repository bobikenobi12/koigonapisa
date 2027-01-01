// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { SignIn } from "@/components/account/sign-in";
import { ScopedMessages } from "@/components/scoped-messages";
import { PageHead, Wrap } from "@/components/ui/layout";
import { NoJs } from "@/components/ui/notice";
import { backTo, type SignInView } from "@/lib/back-to";
import { loginOffer } from "@/lib/email-login";

type Search = Promise<{ vid?: string | string[]; kam?: string | string[]; google?: string | string[] }>;
const GOOGLE = ["cancelled", "closed", "password", "failed"] as const;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const viewOf = (vid: string | undefined): SignInView => (vid === "nov" ? "new" : vid === "parola" ? "reset" : "in");

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const t = await getTranslations("signin");
  return { title: t(`title.${viewOf(one((await searchParams).vid))}`), robots: { index: false }, referrer: "same-origin" };
}

/** Sign-in, a new profile (`?vid=nov`) and a new password (`?vid=parola`); `?kam=` is where to go on, `?google=` what came of Google (docs/ACCOUNTS.md). */
export default async function SignInPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Search }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { vid, kam, google } = await searchParams;
  const view = viewOf(one(vid));
  const t = await getTranslations("signin");
  const ta = await getTranslations("account");
  return (
    <Wrap className="pb-16">
      <PageHead title={t(`title.${view}`)} />
      <div className="mt-7 max-w-[28rem]">
        <NoJs>{ta("nojs")}</NoJs>
        <ScopedMessages namespaces={["signin"]}>
          <div data-js=""><SignIn key={view} view={view} back={backTo(one(kam))} offer={loginOffer()} google={GOOGLE.find((k) => k === one(google))} /></div>
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
