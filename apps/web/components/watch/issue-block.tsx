// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import { LawLink } from "@/components/act/law-link";
import { ProblemRows } from "@/components/problem/problem-rows";
import { under } from "@/components/provision/words";
import { Disclosure } from "@/components/ui/navigation";
import { ActName, CiteText } from "@/components/ui/cite";
import { Meta, Rows } from "@/components/ui/layout";
import { Badge, StateMark } from "@/components/ui/marks";
import { Whole } from "@/components/ui/whole";
import { labelledAutomatic, getActLight } from "@/lib/data";
import { formatDate, formatDv } from "@/lib/format";
import { issueKey } from "@/lib/legal/changes";
import { dayBefore, slugLabel, type ChangeLine, type FollowNews, type IssueNews, type LineKind } from "@/lib/legal/watch";
import { oneRowPerRange } from "@/lib/problem-list";
import { shortCitation } from "@/lib/ui/cite-words";

/** Up to this many changed parts are named; more are counted. */
const NAMED = 4;
const KINDS: LineKind[] = ["inserted", "amended", "repealed", "voided", "renumbered", "other"];

/** Which parts changed and how: „ал. 4: отменена“, or „12 изменени“ for many. */
async function Marks({ base, lines }: { base: string; lines: ChangeLine[] }) {
  const t = await getTranslations("changes");
  const tw = await getTranslations("watch");
  const mark = (kind: LineKind, words: string) => (kind === "repealed" || kind === "voided" ? <StateMark key={words} state={kind}>{words}</StateMark> : <Badge key={words}>{words}</Badge>);
  const holder = slugLabel(base);
  if (base && lines.length <= NAMED)
    return lines.map((c) => {
      const what = c.kind === "renumbered" ? (c.was ? tw("renumberedFrom", { was: under(slugLabel(c.was), holder) }) : tw("renumbered")) : t(`kind.${c.kind}`);
      return mark(c.kind, c.slug === base ? what : `${under(slugLabel(c.slug), holder)}: ${what}`);
    });
  return KINDS.flatMap((k) => {
    const count = lines.filter((c) => c.kind === k).length;
    return count ? [mark(k, k === "renumbered" ? tw("renumberedCount", { count }) : t(`what.${k}`, { count }))] : [];
  });
}

/** Up to this many problems are shown at once; the rest open. */
const SHOWN = 4;

/** The references that stopped working: those of one range („чл. 5 – 9“) in one row. */
async function Broke({ findings }: { findings: Finding[] }) {
  const t = await getTranslations("provision");
  const auto = labelledAutomatic();
  const items = oneRowPerRange(findings.map((finding) => ({ act: getActLight(finding.act)!.summary, finding }))).map((r) => ({ finding: r.finding, more: r.more, automatic: auto.has(r.finding.act) }));
  return (
    <>
      <ProblemRows tight testId="follow-broke" items={items.slice(0, SHOWN)} />
      {items.length > SHOWN ? <Disclosure summary={t("moreProblems", { count: items.length - SHOWN })}><ProblemRows tight items={items.slice(SHOWN)} /></Disclosure> : null}
    </>
  );
}

/** One followed place in one issue: what changed in it, what no longer works because of that, what works again. */
async function Row({ news: n, dv, asOf }: { news: FollowNews<Finding>; dv: IssueNews["dv"]; asOf: string }) {
  const t = await getTranslations("watch");
  const tc = await getTranslations("changes");
  const act = getActLight(n.follow.act)!.summary;
  const base = `/akt/${act.slug}`;
  const issue = `${base}/izmenenia/${issueKey(dv)}`;
  return (
    <li data-follow={`${act.slug}/${n.follow.slug}`}>
      <p><LawLink href={n.slug ? `${base}/${n.slug}` : base} look="quiet" className="font-semibold">{n.slug ? <CiteText label={slugLabel(n.slug)} act={act} /> : <ActName act={act} />}</LawLink></p>
      {n.days.map((d) => (
        <Meta key={d.from} className="mt-1">
          <Marks base={n.slug} lines={d.lines} />
          <span>{d.lines.every((c) => c.pending) ? t("pending") : tc(d.from > asOf ? "soon" : "from", { date: formatDate(d.from, "bg") })}</span>
          <LawLink look="action" href={!n.slug ? issue : d.from > asOf ? `${issue}#${d.lines[0]!.slug}` : `${base}/izmenenia/mezhdu?ot=${dayBefore(d.from)}&do=${d.from}&tekst=${n.slug}`}>{t("compare")}</LawLink>
        </Meta>
      ))}
      {n.broke.length ? (
        <div className="mt-2">
          <p className="text-small"><StateMark state="repealed">{tc("broke", { count: n.broke.length })}</StateMark></p>
          <Broke findings={n.broke} />
        </div>
      ) : null}
      {n.mended.length ? (
        <ul className="mt-2 grid grid-cols-1 gap-1 text-small" data-testid="follow-mended">
          {n.mended.map((m) => {
            const cite = (e: typeof m.src) => shortCitation(slugLabel(e.slug), getActLight(e.act)?.summary.short ?? "");
            return <li key={`${m.src.act}/${m.src.slug}|${m.tgt.slug}`}><StateMark state="live"><Whole>{t(`mended.${m.state}`, { src: cite(m.src), tgt: cite(m.tgt) })}</Whole></StateMark></li>;
          })}
        </ul>
      ) : null}
    </li>
  );
}

/** What one issue of ДВ did to what is followed. */
export async function IssueBlock({ news, asOf }: { news: IssueNews<Finding>; asOf: string }) {
  return (
    <section className="mt-8 first:mt-4" data-issue={issueKey(news.dv)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 className="text-item"><Whole>{formatDv(news.dv, "bg")}</Whole></h3>
        <span className="text-small text-ink-2">{formatDate(news.dv.date, "bg")}</span>
      </div>
      <Rows tight className="mt-1">{news.follows.map((n) => <Row key={`${n.follow.act}/${n.follow.slug}`} news={n} dv={news.dv} asOf={asOf} />)}</Rows>
    </section>
  );
}
