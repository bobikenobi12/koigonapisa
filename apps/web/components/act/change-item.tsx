// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { CiteText } from "@/components/ui/cite";
import { LawQuote } from "@/components/ui/law";
import { Meta } from "@/components/ui/layout";
import { Badge, StateMark, Strike } from "@/components/ui/marks";
import { WordDiff } from "@/components/ui/word-diff";
import { articleSlug, type ChangeKind, type Gathered } from "@/lib/legal/changes";
import { wordDiff } from "@/lib/legal/diff";
import { markerOf } from "@/lib/provision-text";
import type { Unit } from "@murtvi/schema";
import { LawLink } from "./law-link";

interface Change {
  unit: Pick<Unit, "slug" | "label" | "path">;
  kind: ChangeKind;
  before?: string;
  after?: string;
}

/** The runs of a comparison; words put in the place of others stand apart from them. */
const runsOf = (before: string, after: string) => wordDiff(before, after).map((r, i, all) => (r.op === "del" && all[i + 1]?.op === "ins" && !/\s$/.test(r.text) ? { ...r, text: `${r.text} ` } : r));

/**
 * One changed provision: what happened to it and its words. An amended one word by word, a new one
 * as it reads, a repealed one struck through.
 */
export async function ChangeItem({ change: c, href, first, meta }: { change: Gathered<Change>; href: (slug: string) => string; /** The first change of its article: it answers to the article's address too. */ first: boolean; /** From when, and which law or issue did it. */ meta?: ReactNode }) {
  const t = await getTranslations("changes.kind");
  const unit = c.whole ?? c.unit;
  const article = articleSlug(c.unit);
  const own = c.whole ? [c, ...c.under] : c.under;
  return (
    <li id={unit.slug} className="scroll-mt-24">
      {first && article !== unit.slug ? <span id={article} className="block scroll-mt-24" /> : null}
      <h3 className="text-item"><LawLink href={href(unit.slug)} look="quiet"><CiteText label={unit.label} /></LawLink></h3>
      <Meta className="mt-1">
        {c.kind === "repealed" || c.kind === "voided" ? <StateMark state={c.kind}>{t(c.kind)}</StateMark> : <Badge>{t(c.kind)}</Badge>}
        {meta}
      </Meta>
      <div className="mt-2 max-w-[42em]">
        {c.before && c.after ? (
          <WordDiff runs={runsOf(c.before, c.after)} small />
        ) : c.before || c.after || own.length ? (
          <LawQuote small>
            {c.whole ? null : words(c)}
            {own.map((u) => (
              <span key={u.unit.slug} id={u.unit.slug} className="mt-1.5 block scroll-mt-24">
                <span className="text-ink-3">{markerOf(u.unit.path)}</span> {words(u)}
              </span>
            ))}
          </LawQuote>
        ) : null}
      </div>
    </li>
  );
}

const words = (c: Change) => c.after ?? (c.before ? <Strike text={c.before} /> : null);
