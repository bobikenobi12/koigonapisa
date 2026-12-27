// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { ErrorState } from "@/components/ui/error-state";
import { Meta, PageHead, Wrap } from "@/components/ui/layout";
import { Breadcrumb } from "@/components/ui/navigation";
import { tree, type Thread } from "@/lib/forum";
import { me, renderTime } from "@/lib/forum-store";
import { SignInLine } from "./forum-list";
import { Byline, ModButtons, PostTree, ReplyForm, ReportButton, Text } from "./forum-ui";

/** A thread: its title, text or link, and the replies as a tree; a reply box for the signed-in. */
export async function ThreadView({ thread, threadId, title, problem, back, error }: { thread?: Thread; threadId: string; title: string; problem?: string; back: string; error?: string }) {
  const t = await getTranslations("forum");
  const now = await renderTime();
  const who = await me();
  const viewer = who ? { id: who.author.id, maintainer: who.maintainer } : undefined;
  const gone = thread && (thread.deleted || (thread.hidden && !viewer?.maintainer));
  // „invalid“ speaks of a title, which an answer does not have
  const wrong = error === "invalid" ? "empty-reply" : error;
  return (
    <Wrap className="pb-16">
      <PageHead
        trail={<Breadcrumb items={[{ href: "/forum", label: t("title") }, ...(problem ? [{ href: `/nahodka/${problem}`, label: t("openProblem") }] : [])]} />}
        title={gone ? t(thread?.deleted ? "deleted" : "hidden") : thread?.url ? <a href={thread.url} rel="nofollow ugc noopener noreferrer" className="hover:underline">{title}</a> : title}
      >
        {thread ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Meta>
              <span>{t("points", { n: thread.points })}</span>
              <Byline author={thread.author} created={thread.created} now={now} />
            </Meta>
            {viewer && !gone && thread.author.id !== viewer.id && thread.author.id !== "koigonapisa" ? <ReportButton thread={thread.id} back={back} /> : null}
            {viewer?.maintainer && !thread.deleted && !thread.problem ? <ModButtons thread={thread.id} hidden={Boolean(thread.hidden)} back={back} /> : null}
          </div>
        ) : null}
      </PageHead>
      {thread && !gone && thread.body ? <div className="mt-5"><Text body={thread.body} /></div> : null}
      {wrong && t.has(`errors.${wrong}`) ? <div className="mt-5"><ErrorState inline title={t(`errors.${wrong}` as "errors.invalid")} /></div> : null}
      <section aria-label={t("replies")} className="mt-8 grid grid-cols-1 gap-8 border-t border-ink pt-6">
        {/* a new answer draws the form anew, empty; a refused one leaves it as it was typed */}
        {viewer && !gone ? <ReplyForm key={thread?.posts.length ?? 0} thread={threadId} problem={problem} /> : !viewer ? <SignInLine /> : null}
        {thread && thread.posts.length ? <PostTree nodes={tree(thread.posts)} thread={thread} problem={problem} now={now} back={back} viewer={viewer} /> : <p className="text-ink-2">{t("noComments")}</p>}
      </section>
    </Wrap>
  );
}
