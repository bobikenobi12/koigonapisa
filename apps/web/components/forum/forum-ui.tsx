// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { flag, moderateAction, submitReply, upvote } from "@/app/[locale]/forum/actions";
import { Meta } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Badge } from "@/components/ui/marks";
import { Disclosure } from "@/components/ui/navigation";
import { Textarea } from "@/components/ui/textarea";
import { FORUM_LIMITS, ago, authorName, blocks, type Author, type Node, type Post, type Thread, type ThreadSummary } from "@/lib/forum";
import { ForumForm } from "./forum-form";

/** Text-first lists (docs/FORUM.md): one row per thread, nested replies, no pictures. */

export async function Byline({ author, created, now }: { author: Author; created: number; now: number }) {
  const t = await getTranslations("forum");
  const age = ago(created, now);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5">
      <span className="font-semibold text-ink">{author.id === "koigonapisa" ? t("site") : authorName(author)}</span>
      {author.lawyer ? <Badge>{t("lawyer")}</Badge> : null}
      <span>{t(`ago.${age.key}`, { n: age.n })}</span>
    </span>
  );
}

export function Text({ body }: { body: string }) {
  return (
    <div className="max-w-[42em] space-y-2 break-words">
      {blocks(body).map((b, i) => {
        const parts = b.parts.map((p, j) =>
          p.t === "link" ? (
            <a key={j} href={p.href} rel="nofollow ugc noopener noreferrer" target="_blank" className="underline decoration-line underline-offset-[0.18em] hover:text-blue">{p.s}</a>
          ) : (
            <span key={j} className="whitespace-pre-line">{p.s}</span>
          ),
        );
        return b.t === "quote" ? <blockquote key={i} className="border-l-2 border-line pl-3 text-ink-2">{parts}</blockquote> : <p key={i}>{parts}</p>;
      })}
    </div>
  );
}

/** The hidden fields every small form carries. */
function Of({ thread, post, back }: { thread: string; post?: string; back: string }) {
  return (
    <>
      <input type="hidden" name="thread" value={thread} />
      {post ? <input type="hidden" name="post" value={post} /> : null}
      <input type="hidden" name="back" value={back} />
    </>
  );
}

/** One row: title (and domain), then points, author, age, comments, „Гласувайте“. */
export async function ThreadLine({ t: th, now, back, signedIn }: { t: ThreadSummary; now: number; back: string; signedIn: boolean }) {
  const t = await getTranslations("forum");
  const href = th.problem ? `/forum/problem/${th.problem}` : `/forum/t/${th.id}`;
  let domain = "";
  try {
    if (th.url) domain = new URL(th.url).hostname.replace(/^www\./, "");
  } catch {
    // an address we cannot read has no domain to show
  }
  return (
    <li className="flex items-start justify-between gap-x-4 gap-y-1 max-sm:flex-col">
      <div className="min-w-0">
        <p className="font-semibold break-words">
          {th.url ? <a href={th.url} rel="nofollow ugc noopener noreferrer" className="hover:underline">{th.title}</a> : <TextLink look="quiet" href={href}>{th.title}</TextLink>}
          {domain ? <span className="ml-1.5 text-small font-normal text-ink-3">({domain})</span> : null}
        </p>
        <Meta>
          <span>{t("points", { n: th.points })}</span>
          <Byline author={th.author} created={th.created} now={now} />
          <TextLink href={href}>{t("comments", { n: th.comments })}</TextLink>
        </Meta>
      </div>
      {signedIn ? (
        <ForumForm action={upvote} className="shrink-0 max-sm:-ml-2.5" variant="quiet" size="sm" icon="up" label={t("upvote")} name={`${t("upvote")}: ${th.title}`} busy={t("posting")}><Of thread={th.id} back={back} /></ForumForm>
      ) : null}
    </li>
  );
}

export async function ReplyForm({ thread, problem, parent }: { thread: string; problem?: string; parent?: string }) {
  const t = await getTranslations("forum");
  const id = `body-${parent ?? "new"}`;
  return (
    <ForumForm action={submitReply} label={t(parent ? "reply" : "post")} busy={t("posting")} className={parent ? "max-w-[42em] pb-3" : "max-w-[42em]"}>
      <input type="hidden" name="thread" value={thread} />
      {problem ? <input type="hidden" name="problem" value={problem} /> : null}
      {parent ? <input type="hidden" name="parent" value={parent} /> : null}
      <label htmlFor={id} className="mb-1.5 block text-small font-semibold">{t("replyField")}</label>
      <Textarea id={id} name="body" required minLength={2} maxLength={FORUM_LIMITS.body} rows={parent ? 3 : 5} className="mb-2" />
    </ForumForm>
  );
}

export async function ModButtons({ thread, post, hidden, back }: { thread: string; post?: string; hidden: boolean; back: string }) {
  const t = await getTranslations("forum");
  return (
    <>
      {([hidden ? "show" : "hide", "delete"] as const).map((a) => (
        <ForumForm key={a} action={moderateAction} variant={a === "delete" ? "danger" : "quiet"} size="sm" label={t(a)} busy={t("posting")}>
          <Of thread={thread} post={post} back={back} />
          <input type="hidden" name="action" value={a} />
        </ForumForm>
      ))}
    </>
  );
}

export async function ReportButton({ thread, post, back }: { thread: string; post?: string; back: string }) {
  const t = await getTranslations("forum");
  return <ForumForm action={flag} variant="quiet" size="sm" label={t("report")} busy={t("posting")}><Of thread={thread} post={post} back={back} /></ForumForm>;
}

/** Replies, nested; the indent stops growing on a phone, where there is no room for it. */
export async function PostTree({ nodes, thread, problem, now, back, viewer }: { nodes: Node[]; thread: Thread; problem?: string; now: number; back: string; viewer?: { id: string; maintainer: boolean } }) {
  const t = await getTranslations("forum");
  const one = async (n: Node, depth: number): Promise<ReactNode> => {
    const p: Post = n.post;
    const gone = p.deleted || (p.hidden && !viewer?.maintainer);
    const own = viewer?.id === p.author.id;
    return (
      <li key={p.id} id={p.id}>
        <p className="mb-1 flex flex-wrap gap-x-3 text-small text-ink-2">
          <Byline author={p.author} created={p.created} now={now} />
          <span>{t("points", { n: p.points })}</span>
        </p>
        {gone ? <p className="text-ink-3">{p.deleted ? t("deleted") : t("hidden")}</p> : <Text body={p.body} />}
        {viewer && !p.deleted ? (
          <div className="mt-1 grid grid-cols-1 gap-1">
            <div className="-ml-2.5 flex flex-wrap items-center gap-1">
              {gone || own ? null : (
                <>
                  <ForumForm action={upvote} variant="quiet" size="sm" icon="up" label={t("upvote")} busy={t("posting")}><Of thread={thread.id} post={p.id} back={`${back}#${p.id}`} /></ForumForm>
                  <ReportButton thread={thread.id} post={p.id} back={`${back}#${p.id}`} />
                </>
              )}
              {viewer.maintainer ? <ModButtons thread={thread.id} post={p.id} hidden={Boolean(p.hidden)} back={back} /> : null}
            </div>
            {gone ? null : <Disclosure summary={t("reply")}><ReplyForm key={n.children.length} thread={thread.id} problem={problem} parent={p.id} /></Disclosure>}
          </div>
        ) : null}
        {n.children.length ? <ul className={depth < 3 ? "mt-4 grid grid-cols-1 gap-5 border-l border-rule pl-3 sm:pl-5" : "mt-4 grid grid-cols-1 gap-5 border-l border-rule pl-3 max-sm:border-l-0 max-sm:pl-0"}>{await Promise.all(n.children.map((c) => one(c, depth + 1)))}</ul> : null}
      </li>
    );
  };
  return <ul className="grid grid-cols-1 gap-6">{await Promise.all(nodes.map((n) => one(n, 1)))}</ul>;
}
