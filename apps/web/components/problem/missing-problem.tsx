// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import { MissingPage } from "@/components/missing-page";
import { Keep404 } from "@/components/problem/keep-404";
import { Button, ButtonLink } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/field";
import { PageHead, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { getActsLight } from "@/lib/data";

async function Throw404(): Promise<never> {
  notFound();
}

/** The act a problem's id starts with: „zdvp-chl-45--r1“ → zdvp. */
function actOf(id: string) {
  if (!/--r\d+$/.test(id)) return undefined;
  return getActsLight()
    .map((a) => a.summary)
    .filter((s) => id.startsWith(`${s.slug}-`))
    .sort((a, b) => b.slug.length - a.slug.length)[0];
}

async function Gone({ act }: { act: { slug: string; short: string } }) {
  const t = await getTranslations("problems.gone");
  const u = await getTranslations("ui.states");
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("text", { act: act.short })}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <ButtonLink href={`/problemi?akt=${act.slug}`} variant="primary">{t("problems", { act: act.short })}</ButtonLink>
          <TextLink look="action" href={`/akt/${act.slug}`}>{t("act", { act: act.short })}</TextLink>
          <TextLink look="action" href="/aktove">{u("acts")}</TextLink>
        </div>
      </PageHead>
      <form action="/tarsene" method="get" role="search" className="mt-8 max-w-[46rem]">
        <SearchInput name="q" label={u("searchLabel")} placeholder={u("searchHint")}>
          <Button type="submit">{u("search")}</Button>
        </SearchInput>
      </form>
    </Wrap>
  );
}

/**
 * The 404 of a problem. An address that was once a problem of an act we hold is in people's letters:
 * it says what happened and leads to the act. The status is made as in components/missing-page.tsx.
 */
export function MissingProblem({ id }: { id: string }) {
  const act = actOf(id);
  if (!act) return <MissingPage />;
  return (
    <Keep404 page={<Gone act={act} />}>
      <Suspense fallback={<Gone act={act} />}>
        <Throw404 />
      </Suspense>
    </Keep404>
  );
}
