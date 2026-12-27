// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Meta, Rows } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Badge } from "@/components/ui/marks";
import { Disclosure } from "@/components/ui/navigation";
import { commitUrl, testUrl, type Correction } from "@/lib/corrections";
import { formatDate } from "@/lib/format";

/** How many stand open; the older ones are one tap away. */
const OPEN = 5;

function List({ items, short }: { items: Correction[]; short: (act: string) => string | undefined }) {
  const t = useTranslations("corrections");
  return (
    <Rows ordered>
      {items.map((c) => {
        const act = c.act ? short(c.act) : undefined;
        return (
          <li key={c.id} id={c.id} className="target:bg-news">
            <Meta>
              <time dateTime={c.date}>{formatDate(c.date, "bg")}</time>
              <Badge>{t(`area.${c.area}`)}</Badge>
              {act ? <TextLink href={`/akt/${c.act}`}>{act}</TextLink> : null}
            </Meta>
            <h3 className="mt-1.5 text-item">{c.title}</h3>
            <p className="mt-1.5 max-w-[46em]">{c.bg}</p>
            <Meta className="mt-2">
              {c.fix.split(/,\s*/).map((sha) => <TextLink key={sha} href={commitUrl(sha)}>{t("fix", { sha: sha.slice(0, 7) })}</TextLink>)}
              <TextLink href={testUrl(c.test)}>{t("test")}</TextLink>
              <span>{c.id}</span>
            </Meta>
          </li>
        );
      })}
    </Rows>
  );
}

/** Every error of ours that we found and fixed, newest first; a link to #C-2026-003 opens the older ones. */
export function Corrections({ items, short }: { items: Correction[]; short: (act: string) => string | undefined }) {
  const t = useTranslations("corrections");
  const older = items.slice(OPEN);
  return (
    <>
      <List items={items.slice(0, OPEN)} short={short} />
      {older.length ? (
        <div className="mt-4">
          <Disclosure summary={t("more", { count: older.length })}><List items={older} short={short} /></Disclosure>
        </div>
      ) : null}
    </>
  );
}
