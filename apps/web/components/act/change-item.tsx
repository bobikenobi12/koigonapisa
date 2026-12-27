// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { CiteText } from "@/components/ui/cite";
import { LawQuote } from "@/components/ui/law";
import { Meta } from "@/components/ui/layout";
import { Badge, StateMark, Strike } from "@/components/ui/marks";
import { WordDiff } from "@/components/ui/word-diff";
import type { ChangeKind } from "@/lib/legal/changes";
import { LawLink } from "./law-link";

/**
 * One changed provision: what happened to it and its words. An amended one word by word, a new one
 * as it reads, a repealed one struck through.
 */
export async function ChangeItem({ label, slug, href, kind, before, after, meta }: { label: string; slug: string; href: string; kind: ChangeKind; before?: string; after?: string; /** From when, and which law or issue did it. */ meta?: ReactNode }) {
  const t = await getTranslations("changes.kind");
  return (
    <li id={slug} className="scroll-mt-24">
      <h3 className="text-item"><LawLink href={href} look="quiet"><CiteText label={label} /></LawLink></h3>
      <Meta className="mt-1">
        {kind === "repealed" || kind === "voided" ? <StateMark state={kind}>{t(kind)}</StateMark> : <Badge>{t(kind)}</Badge>}
        {meta}
      </Meta>
      <div className="mt-2 max-w-[42em]">
        {before && after ? <WordDiff before={before} after={after} small /> : after ? <LawQuote small>{after}</LawQuote> : before ? <LawQuote small><Strike text={before} /></LawQuote> : null}
      </div>
    </li>
  );
}
