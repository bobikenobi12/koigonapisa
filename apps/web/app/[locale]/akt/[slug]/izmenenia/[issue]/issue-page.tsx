// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { ChangeContents } from "@/components/act/change-contents";
import { ChangeItem } from "@/components/act/change-item";
import { HashPage } from "@/components/act/hash-page";
import { issueWords } from "@/components/act/issue-row";
import { LawButton } from "@/components/act/law-link";
import { MissingPage, missingMeta } from "@/components/missing-page";
import { ButtonLink } from "@/components/ui/button";
import { ActName } from "@/components/ui/cite";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { Breadcrumb, Pagination } from "@/components/ui/navigation";
import { EmptyState } from "@/components/ui/states";
import { DiffLegend } from "@/components/ui/word-diff";
import { getAct, getIndex } from "@/lib/data";
import { formatDate, formatDv, localePath } from "@/lib/format";
import { articleSlug, bareAmender, changesInIssue, gather, issueStats, parseIssueKey } from "@/lib/legal/changes";
import { dvIssueUrl } from "@/lib/legal/check";
import { paginate } from "@/lib/list-query";
import { cardImage, pageMeta } from "@/lib/meta";
import { effectiveDays } from "@/lib/effective-days";
import type { Lang } from "@/lib/trust";

/** Provisions on one page. The tax laws change by the hundred. */
const PER_PAGE = 50;

function load(slug: string, issue: string) {
  const act = getAct(slug);
  const key = parseIssueKey(issue);
  if (!act || !key) return null;
  const changes = changesInIssue(act, key, false);
  return changes ? { act, changes } : null;
}

export async function issueMetadata(locale: string, slug: string, issue: string): Promise<Metadata> {
  const hit = load(slug, issue);
  if (!hit) return missingMeta(locale);
  const lang = locale as Lang;
  const t = await getTranslations({ locale, namespace: "changes" });
  const ts = await getTranslations({ locale, namespace: "seo" });
  const dv = formatDv(hit.changes.dv, lang);
  return pageMeta({
    title: t("issueTitle", { dv, act: hit.act.summary.short }),
    description: ts("issue", { dv, short: hit.act.summary.short }),
    path: localePath(lang, `/akt/${slug}/izmenenia/${issue}`),
    type: "article",
    image: cardImage(`/akt/${slug}`),
  });
}

/**
 * What one ДВ issue changed in one act: provision by provision, word by word. Two routes draw it,
 * both cached: `page.tsx` and `str/[page]` for the pages after the first (lib/act-part.ts).
 */
export async function IssuePage({ locale, slug, issue, page: asked = 1 }: { locale: string; slug: string; issue: string; page?: number }) {
  setRequestLocale(locale);
  const hit = load(slug, issue);
  if (!hit) return <MissingPage />;
  const { act, changes: { dv, changes } } = hit;
  const lang = locale as Lang;
  const t = await getTranslations("changes");
  const { asOf } = getIndex();
  const { short } = act.summary;
  const url = dvIssueUrl(dv);
  const stat = issueStats(act).find((s) => s.dv.year === dv.year && s.dv.number === dv.number);
  const from = effectiveDays(act)[issue] ?? dv.date;
  const base = `/akt/${slug}/izmenenia/${issue}`;
  const href = (n: number) => (n > 1 ? `${base}?str=${n}` : base);
  // the act's first text: there is nothing older to compare it with
  const listed = stat?.start ? [] : gather(act, changes, (article, c) => article.versions.every((v) => v.span.from >= c.from));
  const paged = paginate(listed, asked, PER_PAGE);
  const actions = (
    <div className="flex flex-wrap gap-2.5">
      {from <= asOf ? <LawButton href={from === asOf ? `/akt/${slug}` : `/akt/${slug}?den=${from}`}>{t("textAfter")}</LawButton> : null}
      {url ? <ButtonLink href={url} variant="quiet" className="max-sm:-ml-2.5">{t("source")}</ButtonLink> : null}
    </div>
  );
  return (
    <Wrap>
      <PageHead
        trail={<Breadcrumb items={[{ href: `/akt/${slug}`, label: <ActName act={act.summary} /> }, { href: `/akt/${slug}/izmenenia`, label: t("eyebrow") }]} />}
        title={t("issueTitle", { dv: formatDv(dv, lang), act: short })}
        deck={[stat && !stat.start && stat.total ? await issueWords(stat) : null, t("published", { date: formatDate(dv.date, lang) })].filter(Boolean).join(". ")}
      >
        {actions}
      </PageHead>
      {listed.length ? (
        <Section id="promeni" title={t("contents")}>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
            <DiffLegend />
            <p className="text-small text-ink-2">{t("legend")}</p>
          </div>
          <ChangeContents changes={listed} perPage={PER_PAGE} page={paged.page} href={href} label={t("jump")} />
          <HashPage />
          <Rows className="mt-4" testId="changes">
            {paged.rows.map((c, i) => (
              <ChangeItem
                key={c.unit.slug}
                change={c}
                first={!i || articleSlug(paged.rows[i - 1]!.unit) !== articleSlug(c.unit)}
                href={(u) => `/akt/${slug}/${u}${c.from >= asOf ? "" : `?den=${c.from}`}`}
                meta={<span>{[t(c.from > asOf ? "soon" : "from", { date: formatDate(c.from, lang) }), c.by ? bareAmender(c.by) : null].filter(Boolean).join(", ")}</span>}
              />
            ))}
          </Rows>
          <Pagination paged={paged} href={href} label={t("pagesLabel")} />
        </Section>
      ) : (
        <div className="mt-8 max-w-[46rem]">
          <EmptyState icon="calendar" title={t(stat?.start === "seed" ? "issueSeed" : stat?.start ? "issueStart" : "issueEmpty")} />
        </div>
      )}
    </Wrap>
  );
}
