// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { LawyerQueueItem, StoredVerdict } from "@/lib/lawyer";
import { problemHref, type Scope } from "@/lib/lawyer-scope";
import type { Paged } from "@/lib/list-query";
import { EmptyState, Pagination } from "../list-ui";

/** One page of the lawyers' queue, as a hairline list (DESIGN.md „Lists“), with the pager. */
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
  if (!items.length) return <EmptyState text={t("queueEmpty")} clearHref={scope.akt.length || scope.oblast.length ? "/za-yuristi#queue" : undefined} />;
  return (
    <>
      <ol className="mt-4 divide-y divide-border-faint border-y border-border text-[14px]" data-testid="results">
        {items.map(({ finding: f, decision: d }) => {
          const answer = mine.get(f.id);
          return (
            <li key={f.id}>
              <Link href={problemHref(f.id, scope)} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1 py-2.5 hover:bg-surface-muted">
                <span>{f.src.label}</span>
                <span className="text-text-tertiary">→</span>
                <span>{f.tgt.label}</span>
                <span className="ml-auto text-[12.5px] text-text-secondary">
                  {answer ? <strong className="font-medium text-text-primary">{t("answeredMark", { answer: t(`verdict.${answer.verdict}`) })} · </strong> : null}
                  {d.status === "contested" ? <strong className="font-medium text-text-primary">{t("stageContested")} · </strong> : null}
                  {d.status === "open" && d.confirm.length ? <strong className="font-medium text-text-primary">{t("stageOne")} · </strong> : null}
                  {tk(f.kind)} · <span className="font-mono tabular">{(f.brokenSince?.date ?? f.asOf).slice(0, 4)}</span> · {t(automatic.has(f.act) ? "automatic" : "curated")}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
      <Pagination paged={paged} href={href} />
    </>
  );
}
