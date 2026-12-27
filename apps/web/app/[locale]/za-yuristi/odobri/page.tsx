// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DecideForm } from "@/components/lawyer/decide-form";
import { EmptyState } from "@/components/ui/states";
import { Card } from "@/components/ui/card";
import { Facts } from "@/components/ui/figure";
import { PageHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Notice } from "@/components/ui/notice";
import { ROUTE_REGISTER_BG, ROUTE_REGISTER_URL } from "@/lib/lawyer";
import { readLive } from "@/lib/lawyer-live";
import { peekApproveToken } from "@/lib/lawyer-session";
import { approveLawyer, declineLawyer } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("lawyers.approve");
  return { title: t("title"), robots: { index: false } };
}

/**
 * A maintainer's approval link, from the team's private email: after looking the lawyer up in
 * the public register, one button records the pseudonym as checked, in force at once (actions.ts
 * approveLawyer); another says why not.
 */
export default async function ApprovePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("lawyers.approve");
  const sp = await searchParams;
  const token = typeof sp.t === "string" ? sp.t.slice(0, 12000) : "";
  const peek = token ? peekApproveToken(token) : undefined;
  const live = await readLive();
  const request = peek?.ref ? live.requests[peek.ref] : undefined;
  const approved = peek && request?.state === "approved";
  const register = peek ? ROUTE_REGISTER_URL[peek.route] : undefined;
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={peek && !approved ? t("lede") : undefined} />
      <div className="mt-6 max-w-[42rem]">
        {!peek ? (
          <EmptyState icon="clock" title={t("expired")} />
        ) : (
          <Card>
            <Facts
              items={[
                ...(peek.name ? [{ key: "name", label: t("facts.name"), value: peek.name }] : []),
                { key: "register", label: t("facts.register"), value: register ? <TextLink href={register}>{ROUTE_REGISTER_BG[peek.route]}</TextLink> : ROUTE_REGISTER_BG[peek.route] },
                { key: "id", label: t("facts.id"), value: peek.id },
                ...(peek.ref ? [{ key: "ref", label: t("facts.ref"), value: peek.ref }] : []),
              ]}
            />
            <div className="mt-5 border-t border-rule pt-5">
              {approved ? (
                <p role="status">{t("already")}</p>
              ) : (
                <div className="grid grid-cols-1 gap-5">
                  {request?.state === "declined" ? <Notice>{t("wasDeclined")}</Notice> : null}
                  <DecideForm approve={approveLawyer} decline={declineLawyer} token={token} hasEmail={Boolean(peek.email)} />
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </Wrap>
  );
}
