// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Finding } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import { PrintButton } from "@/components/ui/copy-button";
import { Inspect } from "@/components/ui/inspector";
import { Section } from "@/components/ui/layout";
import { Disclosure } from "@/components/ui/navigation";
import { TextLink } from "@/components/ui/link";
import { formatDate, formatDv, localePath, SITE_URL } from "@/lib/format";
import { dvIssueUrl } from "@/lib/legal/check";
import { issuesOf } from "@/lib/legal/changes";
import { TableHints } from "@/components/ui/table-hint";
import { partHref, partName, readerHtml, type ReaderLayout, type Zone } from "@/lib/reader-html";
import type { Lang } from "@/lib/trust";
import { HashPage } from "./hash-page";
import { LawButton, LawChip, LawLink } from "./law-link";

/** More parts than this stand folded: the contents above lead to each of them anyway. */
const MANY = 8;

/** What the string of the text needs in words; the function's other half is lib/reader-html.ts. */
async function readerLabels() {
  const t = await getTranslations("act");
  const law = await getTranslations("ui.law");
  const state = await getTranslations("ui.state");
  const tier = await getTranslations("tier");
  const kind = await getTranslations("kind");
  return {
    repealed: t("repealedText"),
    voided: t("voidedText"),
    wrote: t("wrote"),
    original: t("original"),
    table: (label: string) => law("tableIn", { label }),
    tableHint: law("tableHint"),
    seed: t("seed"),
    state: (s: Parameters<typeof state>[0]) => state(s),
    tier: (x: Finding["tier"]) => tier(x),
    kind: (k: Finding["kind"]) => kind(k),
    more: (count: number) => t("more", { count }),
    zone: (z: Zone) => t(`zone.${z}`),
  };
}

/**
 * The text of the act on the day: who wrote each line on the left, its problems on the right, every
 * citation a link drawn by where it leads. A long act comes in parts of about 220 provisions, each a
 * cached page of its own (lib/act-part.ts), so that a phone never lays out a whole code.
 */
export async function ActText({ act, layout, part, day, asOf, lang }: { act: Act; layout: ReaderLayout; part: number | "vsichki"; day: string; asOf: string; lang: Lang }) {
  const t = await getTranslations("act");
  const { slug } = act.summary;
  const { shown, pages } = layout;
  const page = part === "vsichki" ? undefined : pages[part - 1]!;
  const n = part === "vsichki" ? 0 : part;
  const href = (p: number | "vsichki") => partHref(slug, { day, asOf, part: p, anchor: "tekst" });
  const at = day === asOf ? "" : `&den=${day}`;
  const html = readerHtml(act, { day, prefix: localePath(lang, "").replace(/\/$/, ""), slug, labels: await readerLabels(), units: page ? shown.slice(page.start, page.end) : shown }, asOf);

  const chips = pages.map((p, i) => <li key={p.start}><LawChip href={href(i + 1)} current={i + 1 === n}>{partName(p, i)}</LawChip></li>);
  const whole = <li><LawChip href={href("vsichki")} current={n === 0}>{t("wholeText")}</LawChip></li>;

  return (
    <Section id="tekst" title={day === asOf ? t("text") : t("textOn", { date: formatDate(day, lang) })} action={<span className="print:hidden"><PrintButton size="sm" variant="quiet">{t("print")}</PrintButton></span>}>
      <p className="max-w-[46em] text-small text-ink-2">{t("textNote", { asOf: formatDate(asOf, lang) })} <span className="print:hidden">{t("blameNote")}</span></p>
      {pages.length > 1 ? (
        <nav aria-label={t("parts")} className="mt-4 print:hidden">
          {pages.length > MANY ? (
            <>
              <Disclosure summary={n ? `${t("parts")}: ${partName(pages[n - 1]!, n - 1)}` : t("parts")} note={pages.length}><ul className="flex flex-wrap items-center gap-2">{chips}</ul></Disclosure>
              <ul className="mt-2 flex">{whole}</ul>
            </>
          ) : (
            <ul className="flex flex-wrap items-center gap-2">{chips}{whole}</ul>
          )}
          {n ? <p className="mt-2 text-small text-ink-2 max-lg:hidden">{t("partHint")}</p> : null}
        </nav>
      ) : null}
      <HashPage />
      <Inspect src={`/api/inspect?akt=${slug}&ref={id}${at}`}>
        {/* one HTML string, not thousands of React elements: serialized once, hydrated as one node (#42) */}
        <article lang="bg" data-testid="act-text" className="mt-2" dangerouslySetInnerHTML={{ __html: html }} />
        {html.includes("k-lawt") ? <TableHints of={`${slug} ${part} ${day}`} /> : null}
      </Inspect>
      {pages.length > 1 ? (
        <p className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-rule pt-4 print:hidden">
          {n && n < pages.length ? <LawButton href={href(n + 1)} variant="primary">{t("nextPart", { name: partName(pages[n]!, n) })}</LawButton> : null}
          {n > 1 ? <LawLink href={href(n - 1)} look="action">{t("prevPart", { name: partName(pages[n - 2]!, n - 2) })}</LawLink> : null}
          <TextLink href="#sadarzhanie" look="action">{t("backToContents")}</TextLink>
        </p>
      ) : null}
      {/* printed only: where the text comes from, so that a printout can be checked against ДВ */}
      <div className="mt-8 hidden border-t border-rule pt-4 text-tiny print:block">
        <p>{t("printed", { url: `${SITE_URL}/akt/${slug}?den=${day}`, asOf: formatDate(asOf, lang) })}</p>
        <p className="mt-2 font-semibold">{t("sources")}</p>
        <ol className="mt-1 columns-2 gap-6">
          {issuesOf(act.timeline).filter((e) => e.dv.date <= day).map((e) => (
            <li key={`${e.dv.year}-${e.dv.number}`}>{[formatDv(e.dv, lang), dvIssueUrl(e.dv)].filter(Boolean).join(", ")}</li>
          ))}
        </ol>
      </div>
    </Section>
  );
}
