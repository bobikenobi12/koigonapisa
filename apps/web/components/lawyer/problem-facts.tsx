// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import type { Facts } from "@/lib/lawyer-dossier";

const label = "text-[13px] font-medium text-text-secondary";

/** Side by side: the words that cite, and what stands where they point, since when and by which issue of ДВ. */
export async function ProblemFacts({ facts }: { facts: Facts }) {
  const t = await getTranslations("lawyers");
  const { citing, target, intended } = facts.view;
  const e = citing.excerpt;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section aria-labelledby="pf-citing">
        <h2 id="pf-citing" className={label}>
          <Link href={citing.href} className="mc-link">{citing.label}</Link>
        </h2>
        {e ? (
          <blockquote className="mt-2 leading-relaxed">
            {e.before}
            {e.match ? <mark className="bg-surface-muted px-0.5 font-medium text-text-primary underline decoration-dashed underline-offset-4">{e.match}</mark> : null}
            {e.after}
          </blockquote>
        ) : (
          <p className="mt-2 text-text-secondary">{t("citingNone")}</p>
        )}
      </section>
      <section aria-labelledby="pf-target">
        <h2 id="pf-target" className={label}>
          {target.href ? <Link href={target.href} className="mc-link">{target.label}</Link> : target.label}
        </h2>
        <p className="mt-2 font-medium">
          {t(`target.${target.state}`)}
          {facts.since ? (
            <span className="font-normal text-text-secondary">
              {" "}
              {t("targetSince", { date: facts.since.date })}
              {facts.since.dv ? <> · <a href={facts.since.dv.url} rel="noopener" className="mc-link">{facts.since.dv.label}</a></> : null}
            </span>
          ) : null}
        </p>
        {facts.targetText ? (
          <blockquote className="mt-2 leading-relaxed text-text-secondary">
            {target.state === "live" ? null : <span className="block text-[13px]">{t("targetLast")}</span>}
            {facts.targetText}
          </blockquote>
        ) : null}
        {intended ? (
          <div className="mt-4">
            <h3 className={label}>
              {t("intended")} <Link href={intended.href} className="mc-link">{intended.label}</Link>
            </h3>
            {facts.intendedText ? <blockquote className="mt-2 leading-relaxed">{facts.intendedText}</blockquote> : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
