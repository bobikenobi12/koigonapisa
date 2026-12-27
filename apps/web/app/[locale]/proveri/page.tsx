// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CheckBox } from "@/components/check/check-box";
import { CheckTabs } from "@/components/check/check-tabs";
import { ScopedMessages } from "@/components/scoped-messages";
import { PageHead, Wrap } from "@/components/ui/layout";
import { Explained } from "@/components/ui/term";
import { getDataset, getIndex } from "@/lib/data";
import { checkCitation, todayInSofia, type CheckResult } from "@/lib/legal/check";
import { defaultDay } from "@/lib/legal/day-scope";
import { looksLikeDocument, MAX_CITATION_CHARS } from "@/lib/legal/document-guard";
import { staticPageMeta } from "@/lib/meta";
import type { Lang } from "@/lib/trust";
import { checkExample } from "@/lib/view";

type Params = Promise<{ locale: string }>;
type Search = Promise<{ q?: string | string[]; den?: string | string[] }>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  // The tool is a page to find; an answer to one query is not.
  const answer = Boolean(one((await searchParams).q));
  return { ...staticPageMeta("proveri"), ...(answer ? { robots: { index: false } } : {}) };
}

/** The acts most often meant when none is named, and a first question to try. */
const COMMON = ["zdvp", "zzd", "gpk", "nk", "kt", "dopk", "apk", "zann"];
const EXAMPLES: [act: string, unit: string][] = [["zzd", "чл. 45"], ["zdvp", "чл. 183, ал. 1"]];

/** What the page does not show stays on the server: the list of every act, the end of a very long article. */
function slim(r: CheckResult): CheckResult {
  if ("covered" in r) return { ...r, covered: r.covered.slice(0, 1) };
  if (r.type !== "verdict" || !r.parts) return r;
  let length = r.text?.length ?? 0;
  return { ...r, parts: r.parts.filter((p) => length < 1500 && (length += p.text.length)) };
}

/** One citation on one day. The answer to the address is drawn here, so it works without JavaScript and as a link. */
export default async function CheckPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const asked = one(sp.q).slice(0, MAX_CITATION_CHARS);
  // a document sent here by the form without JavaScript: it is not repeated on the page
  const q = looksLikeDocument(asked) ? "" : asked;
  const den = one(sp.den).slice(0, 20);
  const t = await getTranslations("check");
  const index = getIndex();
  const today = todayInSofia();
  const short = new Map(index.acts.map((a) => [a.slug, a.short]));
  const common = COMMON.flatMap((s) => short.get(s) ?? []);
  const examples = [...EXAMPLES.flatMap(([act, unit]) => (short.has(act) ? [`${unit} от ${short.get(act)}`] : [])), checkExample()].filter((x): x is string => Boolean(x));
  return (
    <Wrap className="pb-16">
      <PageHead title={t("pageTitle")} deck={<Explained text={t("lede")} />}>
        <CheckTabs current="/proveri" />
      </PageHead>
      <div className="mt-7">
        <ScopedMessages namespaces={["check"]}>
          <CheckBox
            key={`${q}|${den}`}
            lang={locale as Lang}
            demo={index.demo}
            asOf={defaultDay(today, index.asOf)}
            initialQuery={q}
            initialDate={den}
            initialResult={slim(checkCitation(getDataset(), q, den, today))}
            examples={[...new Set(examples)]}
            acts={common.length ? common : index.acts.slice(0, 6).map((a) => a.short)}
          />
        </ScopedMessages>
      </div>
    </Wrap>
  );
}
