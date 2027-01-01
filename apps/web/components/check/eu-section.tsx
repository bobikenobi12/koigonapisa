// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { TextLink } from "@/components/ui/link";
import { formatDate } from "@/lib/format";
import type { EuLink } from "@/lib/legal/decree";
import { euDetails, euHeadline, euMeasureLine } from "@/lib/legal/eu-words";
import { EU_MEASURES_SHOWN } from "@/lib/legal/report";
import type { Words } from "@/lib/legal/version-line";
import type { Lang } from "@/lib/trust";

/**
 * The EU acts a document cites: one line an act, from the snapshot of CELLAR, with the day of the
 * data and the credit under them (docs/EU.md). Nothing when none is cited.
 */
export function EuSection({ eu, lang }: { eu: EuLink[]; lang: Lang }) {
  const t = useTranslations("check") as unknown as Words;
  if (!eu.length) return null;
  const first = eu[0]!.answer;
  return (
    <section data-testid="eu-acts" className="np-keep mt-6 text-small">
      <h3 className="font-sans text-small">{t("euTitle")}</h3>
      <ul className="mt-1.5 grid grid-cols-1 gap-1.5">
        {eu.map(({ answer: a }) => {
          const details = euDetails(a, t, lang).slice(0, -1);
          return (
            <li key={a.label} className="break-words">
              {a.href ? <TextLink href={a.href}>{euHeadline(a, t, lang)}</TextLink> : euHeadline(a, t, lang)}
              {details.length ? <span className="text-ink-2">. {details.join(" ")}</span> : null}
              {a.measures?.length ? (
                <details className="mt-1 text-ink-2 print:hidden">
                  <summary>{t("euMeasures")}</summary>
                  <ul className="mt-1 list-disc pl-5">
                    {a.measures.slice(0, EU_MEASURES_SHOWN).map((m) => (
                      <li key={m.id}>{euMeasureLine(m, t, lang)}</li>
                    ))}
                    {a.measures.length > EU_MEASURES_SHOWN ? <li>{t("euMore", { count: a.measures.length - EU_MEASURES_SHOWN })}</li> : null}
                  </ul>
                  <p className="mt-1">{t("euMeasuresNote")}</p>
                </details>
              ) : null}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-ink-2">
        {t("euArticle")} {t("euAsOf", { date: formatDate(first.asOf, lang), source: first.source })}
      </p>
    </section>
  );
}
