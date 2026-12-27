// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { PageHead, Rows, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Pagination, TabLinks } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { FORUM_LIMITS, front, newest } from "@/lib/forum";
import { forumIndex, me, renderTime } from "@/lib/forum-store";
import { hrefWith, paginate } from "@/lib/list-query";
import { ThreadLine } from "./forum-ui";

/** „Най-обсъждани“ (time-decayed score) or, with `?podredba=novi`, „Нови“; 30 a page, `?str=` pages. */
export async function ForumList({ mode, page: asked, error }: { mode: "top" | "new"; page: number; error?: string }) {
  const t = await getTranslations("forum");
  const now = await renderTime();
  const index = await forumIndex();
  const who = await me();
  const paged = paginate(mode === "top" ? front(index.threads, now) : newest(index.threads), asked, FORUM_LIMITS.perPage);
  const sort = mode === "new" ? "novi" : undefined;
  const href = (page: number) => hrefWith("/forum", {}, { podredba: sort, str: page });
  return (
    <Wrap className="pb-16">
      <PageHead title={t("title")} deck={t("lede")}>
        {who ? <ButtonLink variant="primary" href="/forum/novo">{t("submit")}</ButtonLink> : <SignInLine />}
      </PageHead>
      {error && t.has(`errors.${error}`) ? <div className="mt-5"><ErrorState inline title={t(`errors.${error}` as "errors.invalid")} /></div> : null}
      <div className="mt-6">
        <TabLinks
          label={t("sort")}
          current={mode}
          items={[
            { key: "top", href: "/forum", label: t("top") },
            { key: "new", href: "/forum?podredba=novi", label: t("new") },
          ]}
        />
      </div>
      {paged.rows.length ? (
        <>
          <Rows ordered tight testId="results">
            {paged.rows.map((th) => (
              <ThreadLine key={th.id} t={th} now={now} back={href(paged.page)} signedIn={Boolean(who)} />
            ))}
          </Rows>
          <Pagination paged={paged} href={href} />
        </>
      ) : (
        <div className="mt-6"><EmptyState title={t("empty")} /></div>
      )}
    </Wrap>
  );
}

/** Signed out: how to take part. */
export async function SignInLine() {
  const t = await getTranslations("forum");
  return <p className="text-ink-2">{t("signIn")} <TextLink look="action" href="#profil">{t("signInLink")}</TextLink></p>;
}
