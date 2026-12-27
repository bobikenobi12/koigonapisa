// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import { Fragment, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SearchInput, Select } from "@/components/ui/field";
import { MultiSelect } from "@/components/ui/filter-bar";
import { ActiveFilters } from "@/components/ui/navigation";
import { Notice } from "@/components/ui/notice";
import { GlossaryTerm } from "@/components/ui/term";
import type { Chip, Facet } from "@/lib/act-filter-ui";
import { FilterSync } from "./filter-sync";

/** The parts /aktove, /komisii and /pokritie share around the design system's own. */

/** The words a list of acts is searched by, with a button for everybody. */
export async function NameField({ value }: { value: string }) {
  const t = await getTranslations("list");
  return (
    <SearchInput name="q" label={t("name")} placeholder={t("namePlaceholder")} defaultValue={value} className="min-w-0 sm:max-w-[36rem]">
      <Button type="submit" variant="primary" size="sm">{t("search")}</Button>
    </SearchInput>
  );
}

/** The multi-selects, the years and what the form carries along unseen. */
export async function Fields({ facets, years, hidden = {}, q }: { facets: Facet[]; years?: { label: string; list: number[]; ot?: number; do?: number }; hidden?: Record<string, string | undefined>; q?: string }) {
  const t = await getTranslations("list");
  const ot = years?.ot === undefined ? "" : String(years.ot);
  const to = years?.do === undefined ? "" : String(years.do);
  // a year of the address that no act has is still what the list is filtered by
  const options = (years?.list ?? []).concat([years?.ot, years?.do].filter((y): y is number => y !== undefined && !years!.list.includes(y))).sort((a, b) => b - a);
  return (
    <>
      {facets.map((x) => <MultiSelect key={x.name} {...x} />)}
      {years && options.length > 1
        ? ([["ot", t("yearsFrom", { what: years.label }), ot], ["do", t("yearsTo", { what: years.label }), to]] as const).map(([name, label, value]) => (
            <Select key={name} name={name} aria-label={label} defaultValue={value} className="sm:!w-auto">
              <option value="">{label}</option>
              {options.map((y) => <option key={y} value={y}>{y}</option>)}
            </Select>
          ))
        : null}
      {Object.entries(hidden).map(([name, value]) => (value ? <input key={name} type="hidden" name={name} value={value} /> : null))}
      <FilterSync values={{ ...(q === undefined ? {} : { q }), ...(years ? { ot, do: to } : {}) }} />
    </>
  );
}

/** What is chosen and how many rows it gives; the number is read aloud when it changes. */
export function ResultLine({ chips, clearHref, count, extra }: { chips: Chip[]; clearHref: string; count: string; extra?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5">
      <ActiveFilters items={chips} clearHref={clearHref} />
      <p aria-live="polite" className="text-small text-ink-2">{count}</p>
      {extra}
    </div>
  );
}

/** The page shows something other than the address asked for: said once, above the list. */
export async function AddressNotice({ unknown, asked, page, extra }: { /** Parameters with a value nobody knows. */ unknown: string[]; asked: number; page: number; extra?: string }) {
  const t = await getTranslations("list");
  const says = [extra, unknown.length ? t("unknownFilter") : undefined, asked > page ? t("beyondLast", { asked, page }) : undefined].filter((s): s is string => Boolean(s));
  if (!says.length) return null;
  return <Notice testId="notice">{says.map((s, i) => <Fragment key={s}>{i ? " " : ""}{s}</Fragment>)}</Notice>;
}

/** Under a list of problems or of their numbers: who has looked at them and who has not. */
export async function TrustNote({ findings }: { findings: Pick<Finding, "tier" | "review">[] }) {
  const probable = findings.filter((f) => f.tier === "probable").length;
  const checked = findings.filter((f) => f.tier === "probable" && f.review?.verdict === "holds").length;
  const proven = findings.filter((f) => f.tier === "proven").length;
  if (!probable && !proven) return null;
  const t = await getTranslations("list");
  return (
    <p className="max-w-[46em] text-small text-ink-2">
      {t.rich("trust.found", { v: (c) => <GlossaryTerm id="veroyatno">{c}</GlossaryTerm> })} {checked && checked === probable ? t("trust.aiAll") : checked ? t("trust.ai", { checked, probable }) : ""} {t("trust.lawyer", { proven })}
    </p>
  );
}
