// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { StateMark } from "@/components/ui/marks";
import { LawLink } from "@/components/act/law-link";
import { formatDate, formatDv } from "@/lib/format";
import { issueKey, type ChangeKind, type IssueStat } from "@/lib/legal/changes";
import { joined } from "@/lib/ui/cite-words";

const KINDS: ChangeKind[] = ["inserted", "amended", "repealed", "voided", "other"];

/** „ЗИД на ЗНИ: 3 изменени, 1 нова“ */
export async function issueWords(s: Pick<IssueStat, "by" | "kinds" | "total" | "start">): Promise<string> {
  const t = await getTranslations("changes");
  if (s.start) return t(`start.${s.start}`);
  const what = KINDS.filter((k) => s.kinds[k]).map((k) => t(`what.${k}`, { count: s.kinds[k] })).join(", ");
  return [s.by.join(", "), what || t("none")].filter(Boolean).join(": ");
}

/**
 * One issue of ДВ in a list of what changed an act: the issue, what it did, and the two ways on
 * (the change word by word, the text on the day it took effect).
 */
export async function IssueRow({ slug, stat, from, asOf, known, broke = 0, current }: { slug: string; stat: IssueStat; /** The first day its changes apply. */ from: string; asOf: string; /** The first day whose text we know, when it is later than the act: an older issue has no text to show. */ known?: string; /** References anywhere that stopped working with it. */ broke?: number; /** The act is shown as this issue left it. */ current?: boolean }) {
  const t = await getTranslations("changes");
  const { dv } = stat;
  const soon = from > asOf;
  return (
    <li aria-current={current || undefined}>
      <p className="flex flex-wrap items-baseline justify-between gap-x-4">
        {dv.number ? <LawLink href={`/akt/${slug}/izmenenia/${issueKey(dv)}`} className="font-semibold">{formatDv(dv, "bg")}</LawLink> : <b className="font-semibold">{joined(formatDv(dv, "bg"))}</b>}
        <span className="text-small text-ink-2">{formatDate(dv.date, "bg")}</span>
      </p>
      <p className="text-small text-ink-2">{await issueWords(stat)}</p>
      {broke ? <p className="mt-1 text-small"><StateMark state="repealed">{t("broke", { count: broke })}</StateMark></p> : null}
      {known && dv.date < known && !stat.start ? null : <p className="mt-0.5 text-small">
        {soon ? <StateMark state="pending">{t("soon", { date: formatDate(from, "bg") })}</StateMark> : <LawLink href={from === asOf ? `/akt/${slug}` : `/akt/${slug}?den=${from}`} look="action">{t("textOn", { date: formatDate(from, "bg") })}</LawLink>}
      </p>}
    </li>
  );
}
