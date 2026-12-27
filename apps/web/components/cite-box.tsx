// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Card } from "./ui/card";
import { CopyButton } from "./ui/copy-button";
import { TextLink } from "./ui/link";

export interface CiteLine {
  label: string;
  value: string;
  href?: string;
}

/**
 * „Цитирайте“ (docs/DESIGN.md „Cite box“): what a lawyer, a journalist or an AI needs to cite a
 * problem or a provision, one fact per line, and the whole as plain text to copy. `bare`: under a
 * heading of the page's own, so without a second one.
 */
export async function CiteBox({ lines, text, id = "cite", copy = true, bare }: { lines: CiteLine[]; text: string; id?: string; /** Off where the page already has „Копирайте цитата“. */ copy?: boolean; bare?: boolean }) {
  const t = await getTranslations("finding");
  const body = (
    <Card>
      {bare && !copy ? null : (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          {bare ? null : <h2 id={`${id}-h`} className="text-item">{t("citeTitle")}</h2>}
          {copy ? <CopyButton text={text} size="sm">{t("copyCitation")}</CopyButton> : null}
        </div>
      )}
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-[10rem_minmax(0,1fr)]">
        {lines.map((l) => (
          <div key={l.label} className="contents">
            <dt className="text-small text-ink-2 max-sm:-mb-2">{l.label}</dt>
            <dd className="min-w-0 break-words">{l.href ? <TextLink href={l.href}>{l.value}</TextLink> : l.value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
  return bare ? body : <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-20">{body}</section>;
}
