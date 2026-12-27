// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DecideForm } from "@/components/lawyer/decide-form";
import { Container } from "@/components/marks";
import { ROUTE_REGISTER_BG } from "@/lib/lawyer";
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
  return (
    <Container className="pt-4 pb-16 md:pt-6">
      <h1 className="t-title tracking-tight">{t("title")}</h1>
      {peek ? (
        <>
          <p className="mt-4 text-[14px]">
            <span className="font-mono">{peek.id}</span> · {ROUTE_REGISTER_BG[peek.route]}
            {peek.name ? ` · ${peek.name}` : ""}
            {peek.ref ? <span className="font-mono"> · {peek.ref}</span> : null}
          </p>
          {approved ? (
            <p role="status" className="mc-panel mt-8 max-w-2xl p-6">{t("already")}</p>
          ) : (
            <>
              <p className="mt-3 max-w-2xl text-text-secondary">{t("lede")}</p>
              {request?.state === "declined" ? <p role="status" className="mt-3 max-w-2xl">{t("wasDeclined")}</p> : null}
              <div className="mt-8 max-w-2xl">
                <DecideForm approve={approveLawyer} decline={declineLawyer} token={token} hasEmail={Boolean(peek.email)} />
              </div>
            </>
          )}
        </>
      ) : (
        <p className="mt-3 max-w-2xl text-text-secondary">{t("expired")}</p>
      )}
    </Container>
  );
}
