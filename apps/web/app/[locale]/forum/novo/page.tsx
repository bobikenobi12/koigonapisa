// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ForumForm } from "@/components/forum/forum-form";
import { ErrorState } from "@/components/ui/error-state";
import { Input } from "@/components/ui/field";
import { PageHead, Wrap } from "@/components/ui/layout";
import { Breadcrumb } from "@/components/ui/navigation";
import { Textarea } from "@/components/ui/textarea";
import { FORUM_LIMITS, forumOn } from "@/lib/forum";
import { me } from "@/lib/forum-store";
import { one, type RawQuery } from "@/lib/list-query";
import { submitThread } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("forum");
  return { title: t("submit"), robots: { index: false } };
}

export default async function NewThreadPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<RawQuery> }) {
  if (!forumOn()) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  if (!(await me())) redirect("/forum#profil");
  const t = await getTranslations("forum");
  const e = one((await searchParams).e, 30);
  return (
    <Wrap className="pb-16">
      <PageHead trail={<Breadcrumb items={[{ href: "/forum", label: t("title") }]} />} title={t("submit")} />
      <div className="mt-6 grid max-w-[42em] grid-cols-1 gap-5">
        {e && t.has(`errors.${e}`) ? <ErrorState inline title={t(`errors.${e}` as "errors.invalid")} /> : null}
        <NewThread />
      </div>
    </Wrap>
  );
}

async function NewThread() {
  const t = await getTranslations("forum");
  return (
    <ForumForm action={submitThread} label={t("post")} busy={t("posting")}>
      <div className="mb-4 grid grid-cols-1 gap-4">
        <div>
          <label htmlFor="title" className="mb-1.5 block text-small font-semibold">{t("titleField")}</label>
          <Input id="title" name="title" required minLength={5} maxLength={FORUM_LIMITS.title} aria-describedby="title-hint" autoComplete="off" />
          <p id="title-hint" className="mt-1.5 text-small text-ink-2">{t("titleHint")}</p>
        </div>
        <div>
          <label htmlFor="url" className="mb-1.5 block text-small font-semibold">{t("urlField")} <span className="font-normal text-ink-3">({t("optional")})</span></label>
          <Input id="url" name="url" type="url" maxLength={FORUM_LIMITS.url} />
        </div>
        <div>
          <label htmlFor="body" className="mb-1.5 block text-small font-semibold">{t("bodyField")}</label>
          <Textarea id="body" name="body" rows={8} maxLength={FORUM_LIMITS.body} aria-describedby="body-hint" />
          <p id="body-hint" className="mt-1.5 text-small text-ink-2">{t("bodyHint")}</p>
        </div>
      </div>
    </ForumForm>
  );
}
