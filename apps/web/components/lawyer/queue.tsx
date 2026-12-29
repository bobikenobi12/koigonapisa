// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { ButtonLink } from "@/components/ui/button";
import { CiteText } from "@/components/ui/cite";
import { Icon } from "@/components/ui/icon";
import { Meta, Rows } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Badge, TierMark } from "@/components/ui/marks";
import { Pagination } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { brokenOn } from "@/lib/broken-since";
import type { LawyerQueueItem, StoredVerdict } from "@/lib/lawyer";
import { problemHref, type Scope } from "@/lib/lawyer-scope";
import type { Paged } from "@/lib/list-query";

/** One page of the lawyers' queue, with the pager. What an automatic act's problem is, is said on its row. */
export async function LawyerQueueList({
  paged,
  href,
  scope,
  mine,
  automatic,
}: {
  paged: Paged<LawyerQueueItem>;
  href: (page: number) => string;
  scope: Scope;
  /** The signed-in lawyer's own answers: marked, not hidden, so they can be changed. */
  mine: ReadonlyMap<string, StoredVerdict>;
  automatic: ReadonlySet<string>;
}) {
  const t = await getTranslations("lawyers");
  const tk = await getTranslations("kind");
  const items = paged.rows;
  if (!items.length) {
    const chosen = scope.akt.length + scope.oblast.length > 0;
    return <EmptyState good={!chosen} title={t("queueEmpty")} actions={chosen ? <ButtonLink href="/za-yuristi#queue">{t("clear")}</ButtonLink> : undefined} />;
  }
  return (
    <>
      <Rows ordered tight testId="results">
        {items.map(({ finding: f, decision: d }) => {
          const answer = mine.get(f.id);
          return (
            <li key={f.id}>
              <TextLink look="quiet" href={problemHref(f.id, scope)} className="block font-semibold">
                <CiteText label={f.src.label} /> <span aria-hidden="true">→</span><span className="sr-only">{t("pointsTo")}</span> <CiteText label={f.tgt.label} />
              </TextLink>
              <Meta>
                {answer ? (
                  <span className="font-semibold text-ink"><Icon name="check" className="mr-1 text-blue" />{t("answeredMark", { answer: t(`verdict.${answer.verdict}`) })}</span>
                ) : null}
                <TierMark tier={f.tier} />
                <span>{tk(f.kind)}</span>
                {brokenOn(f) ? <span>{t("sinceYear", { year: brokenOn(f)!.slice(0, 4) })}</span> : null}
                {d.status === "contested" ? <Badge look="red">{t("stageContested")}</Badge> : null}
                {d.status === "open" && d.confirm.length ? <Badge>{t("stageOne")}</Badge> : null}
                {automatic.has(f.act) ? <span>{t("automatic")}</span> : null}
              </Meta>
            </li>
          );
        })}
      </Rows>
      <Pagination paged={paged} href={href} />
    </>
  );
}
