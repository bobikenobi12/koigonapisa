// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { TextLink } from "@/components/ui/link";
import { Meta, Rows } from "@/components/ui/layout";
import { Badge, TierMark } from "@/components/ui/marks";
import { beforeHistory } from "@/lib/broken-since";
import { formatDate } from "@/lib/format";
import { sentenceStart, unbroken } from "@/lib/legal/unit-noun";

export interface ProblemItem {
  finding: Finding;
  /** Problems of the same range this row stands for, besides itself. */
  more?: number;
  automatic?: boolean;
}

/** Problems one under another: which provision leads where, how sure we are, what is wrong, since when. */
export async function ProblemRows({ items, short, testId, tight }: { items: readonly ProblemItem[]; /** Drops the act where it is clear from the page. */ short?: (label: string) => string; testId?: string; tight?: boolean }) {
  const t = await getTranslations("problems");
  const tk = await getTranslations("kind");
  const name = (label: string): ReactNode => unbroken(short ? short(label) : label);
  return (
    <Rows testId={testId} tight={tight}>
      {items.map(({ finding: f, more, automatic }) => (
        <li key={f.id}>
          <TextLink look="quiet" href={`/nahodka/${f.id}`} className={tight ? "font-semibold" : "font-serif text-item"}>
            {sentenceStart(String(name(f.src.label)))} <span aria-hidden="true">→</span><span className="sr-only">{t("to")}</span> {name(f.tgt.label)}
          </TextLink>
          <Meta className="mt-1">
            <TierMark tier={f.tier} />
            <span>{tk(f.kind)}</span>
            {f.brokenSince ? <span>{t(beforeHistory(f) ? "sinceUnknown" : "since", { date: formatDate(f.brokenSince.date, "bg") })}</span> : null}
            {more ? <span>{t("more", { count: more })}</span> : null}
            {automatic ? <Badge>{t("automatic")}</Badge> : null}
          </Meta>
        </li>
      ))}
    </Rows>
  );
}
