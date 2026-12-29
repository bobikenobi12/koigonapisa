// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { AccessPanel } from "@/components/account/access-panel";
import { ScopedMessages } from "@/components/scoped-messages";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { PageHead, Wrap } from "@/components/ui/layout";
import { NoJs } from "@/components/ui/notice";
import { inFours } from "@/lib/codes";
import { readUserCode } from "@/lib/devices";
import { localePath } from "@/lib/format";
import type { Lang } from "@/lib/trust";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("access");
  return { title: t("connectTitle"), robots: { index: false } };
}

/** Links the application that shows `?code=` to the signed-in account (docs/ACCESS.md). */
export default async function ConnectPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ code?: string | string[] }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { code: raw } = await searchParams;
  const typed = (Array.isArray(raw) ? raw[0] : raw)?.trim().slice(0, 60) ?? "";
  const asked = typed ? readUserCode(typed) : undefined;
  const t = await getTranslations("access");
  const ta = await getTranslations("account");
  return (
    <Wrap className="pb-16">
      <PageHead title={t("connectTitle")} />
      <div className="mt-7 max-w-[28rem]">
        {asked ? (
          <>
            <NoJs>{ta("nojs")}</NoJs>
            <ScopedMessages namespaces={["access"]}>
              <div data-js=""><AccessPanel asked={{ code: inFours(asked.code), client: asked.client }} /></div>
            </ScopedMessages>
          </>
        ) : (
          <form method="get" action={localePath(locale as Lang, "/svurzhi")} className="grid grid-cols-1 gap-4">
            <Field label={t("shown")} error={typed ? t("old") : undefined}>
              {(ids) => <Input {...ids} name="code" defaultValue={typed} required maxLength={60} autoComplete="off" autoCapitalize="characters" spellCheck={false} />}
            </Field>
            <div><Button type="submit" variant="primary">{t("next")}</Button></div>
          </form>
        )}
      </div>
    </Wrap>
  );
}
