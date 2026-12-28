// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "next/navigation";
import { countFilters, lawHref, searchHref, withoutAct, type SearchFilters } from "@/components/search/address";
import { DayField } from "@/components/search/day-field";
import { HomeSearch } from "@/components/search/home-search";
import { parseFilters } from "@/components/search/parse";
import { ActRows, FindingRows, HitRow, ProvisionRows, STILL } from "@/components/search/results";
import { Redone, SearchFrame } from "@/components/search/search-frame";
import { ButtonLink } from "@/components/ui/button";
import { Checkbox, Select } from "@/components/ui/field";
import { FilterBar, MultiSelect } from "@/components/ui/filter-bar";
import { PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { ActiveFilters, ChipLink, Pagination } from "@/components/ui/navigation";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/states";
import { getIndex, searchEverything } from "@/lib/data";
import { formatDate, localePath } from "@/lib/format";
import { ACT_KINDS, clampPage, one, pageParam, type RawQuery } from "@/lib/list-query";
import { pageMeta } from "@/lib/meta";
import { places } from "@/lib/nav";
import type { EngineResult } from "@/lib/search-engine";
import { failOnRequest } from "@/lib/e2e-fault";
import { logSearched } from "@/lib/search-log";
import { QUERY_MAX, siteLink } from "@/lib/search-query";
import type { Lang } from "@/lib/trust";
import { num } from "@/lib/ui/num";

type Params = Promise<{ locale: string }>;

const PAGE = 20;
/** What a query can say, each with an example that finds something (docs/SEARCH.md). */
const FORMS = [
  ["cite", "78/3 ГПК"],
  ["quotes", "„добри нрави“"],
  ["or", "наем ИЛИ аренда"],
  ["not", "кражба НЕ взлом"],
  ["act", "давност в ЗЗД"],
  ["day", "погасителна давност към 01.01.2012"],
  ["issue", "ДВ, бр. 64 от 2025 г."],
] as const;
const EXAMPLES = ["чл. 45 ЗЗД", "Кодекс на труда", "погасителна давност"];
/** No text of ours is older. */
const FIRST_DAY = "1900-01-01";

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "search" });
  return { ...pageMeta({ title: t("title"), description: t("lede"), path: "/tarsene" }), robots: { index: false } };
}

/**
 * All the problems of an act: the list of problems filtered by it. That list has no filter by words or by
 * article, so the link promises the act's and not the query's.
 */
const problemsOf = (act: string) => (places().some((p) => p.href === "/problemi") ? `/problemi?akt=${act}` : lawHref(act));

const ask = (q: string, f: SearchFilters, page: number): EngineResult =>
  searchEverything(q, {
    limit: PAGE,
    offset: (page - 1) * PAGE,
    group: "article",
    ...(f.act.length ? { acts: f.act } : {}),
    ...(f.kind.length ? { kinds: f.kind } : {}),
    ...(f.status ? { live: f.status === "in-force" } : {}),
    ...(f.problems ? { problems: true } : {}),
    ...(f.den ? { day: f.den } : {}),
  });

const timed = <T,>(f: () => T): { answer: T; ms: number } => {
  const t0 = performance.now();
  const answer = f();
  return { answer, ms: performance.now() - t0 };
};

/**
 * The results of the site's search engine (lib/search-engine.ts, docs/SEARCH.md), drawn on the
 * server with the state in the address: `?q=&page=` and the filters of the API (`str`, the old page
 * parameter, is still read). A query that is an exact citation goes straight to the provision;
 * that is decided before anything is sent, so it is a real redirect.
 */
export default async function SearchPage({ params, searchParams }: { params: Params; searchParams: Promise<RawQuery> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lang = locale as Lang;
  const sp = await searchParams;
  const t = await getTranslations("search");

  // longer than a query may be: an address of ours can be, and the engine cuts the rest itself
  const typed = one(sp.q, 4000);
  if (!typed)
    return (
      <SearchFrame>
        <Wrap>
          <PageHead title={t("title")}>
            <HomeSearch label={t("title")} placeholder={t("placeholder")} submit={t("submit")} autoFocus />
          </PageHead>
          <Redone>
            <Section title={t("exactly")} id="kak" className="!mt-10">
              <Rows tight>
                {FORMS.map(([key, q]) => (
                  <li key={key} className="grid grid-cols-1 items-center gap-x-6 gap-y-1.5 sm:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
                    <span><ChipLink href={searchHref(q)}>{q}</ChipLink></span>
                    <span className="text-ink-2">{t(`form.${key}`)}</span>
                  </li>
                ))}
              </Rows>
            </Section>
          </Redone>
        </Wrap>
      </SearchFrame>
    );

  await failOnRequest();
  const index = getIndex();
  const acts = new Map(index.acts.map((a) => [a.slug, a]));
  const titleOf = (act: string) => acts.get(act)?.title;
  const filters = parseFilters(sp, (s) => acts.has(s));
  const asked = pageParam({ str: sp.page ?? sp.str });
  const first = timed(() => ask(typed, filters, asked));
  let r = first.answer;
  const pages = Math.max(1, Math.ceil(r.total / PAGE));
  // a page past the last is the last, as in every other list
  const page = clampPage(asked, pages);
  if (page !== asked) r = ask(typed, filters, page);
  if (page === 1) logSearched(typed, r, first.ms);
  if (r.jump?.exact && page === 1) redirect(localePath(lang, lawHref(r.jump.act, r.jump.slug, r.day)));

  const tk = await getTranslations("actKind");
  const q = r.query || typed.slice(0, QUERY_MAX);
  const { jump, issue, day, within } = r;
  const words = (w: readonly string[]) => t("also", { words: w.map((x) => `„${x}“`).join(", ") });
  const at = jump ? r.provisions.find((p) => p.act === jump.act && p.slug === jump.slug) : undefined;
  const around = r.provisions.filter((p) => p !== at);
  const outside = r.outside ?? [];
  const also = r.alsoHits ?? [];
  const alsoTitle = words([...new Set(also.map((h) => h.via).filter((v) => v !== undefined))]);
  const chosen = countFilters(filters);
  const nothing = !r.total && !r.acts.length && !jump && !r.provisions.length && !r.findings.length && !issue;
  const everywhere = within ? withoutAct(q, { short: within.short, title: titleOf(within.act) ?? within.short }) : undefined;
  const oneAct = new Set(r.findings.map((f) => f.act)).size === 1 ? acts.get(r.findings[0]!.act) : undefined;

  const inActs = [...new Set([...(r.inActs ?? []).map((a) => a.act), ...filters.act])];
  const kinds = new Set(index.acts.map((a) => a.kind));
  const without = (change: Partial<SearchFilters>) => searchHref(q, { ...filters, ...change });
  const active = [
    ...filters.act.map((a) => ({ key: `act-${a}`, label: acts.get(a)!.short, href: without({ act: filters.act.filter((x) => x !== a) }) })),
    ...filters.kind.map((k) => ({ key: `kind-${k}`, label: tk(k), href: without({ kind: filters.kind.filter((x) => x !== k) }) })),
    ...(filters.status ? [{ key: "status", label: t(filters.status), href: without({ status: undefined }) }] : []),
    ...(filters.problems ? [{ key: "problems", label: t("withProblems"), href: without({ problems: false }) }] : []),
    ...(filters.den ? [{ key: "den", label: t("onDay", { day: formatDate(filters.den, lang) }), href: without({ den: undefined }) }] : []),
  ];

  const texts = r.total > 0 || (chosen > 0 && !nothing);
  const aside = r.findings.length > 0 || also.length > 0;
  // on a phone what stands at the side comes after twenty rows: a way to it from the top
  const below = texts
    ? [
        ...(also.length ? [{ href: "#oshte", label: alsoTitle }] : []),
        ...(r.findings.length ? [{ href: "#problemi", label: `${t("findings")} (${num(r.findingsTotal ?? r.findings.length)})` }] : []),
      ]
    : [];

  const filterBar = (
    <div className="grid grid-cols-1 gap-2.5">
      <FilterBar action="/tarsene" label={t("filters")} count={chosen}>
        <input type="hidden" name="q" value={q} />
        {inActs.length ? <MultiSelect name="act" label={t("act")} options={inActs.map((slug) => ({ value: slug, label: acts.get(slug)?.short ?? slug }))} selected={filters.act} /> : null}
        <MultiSelect name="kind" label={t("kind")} options={ACT_KINDS.filter((k) => kinds.has(k)).map((k) => ({ value: k, label: tk(k) }))} selected={filters.kind} />
        <Select key={`s-${filters.status}`} name="status" aria-label={t("status")} defaultValue={filters.status ?? ""} className="sm:!w-auto">
          <option value="">{t("statusAll")}</option>
          <option value="in-force">{t("in-force")}</option>
          <option value="historic">{t("historic")}</option>
        </Select>
        {/* a day in the words is the day; a second one would argue with it */}
        {day && !filters.den ? null : <DayField key={`d-${filters.den}`} label={t("asOfDay")} day={filters.den} min={FIRST_DAY} max={index.asOf} />}
        <Checkbox key={`p-${filters.problems}`} name="problems" value="1" defaultChecked={filters.problems}>{t("withProblems")}</Checkbox>
      </FilterBar>
      <ActiveFilters items={active} clearHref={searchHref(q)} />
    </div>
  );

  return (
    <SearchFrame>
      <Wrap className="pt-6">
        <h1 className="sr-only">{t("titleFor", { q })}</h1>
        <HomeSearch label={t("title")} placeholder={t("placeholder")} submit={t("submit")} initial={q} filters={filters} />

        <Redone>
          {typed.length > QUERY_MAX && !siteLink(typed) ? <Notice testId="notice" className="mt-4">{t("cut", { max: QUERY_MAX })}</Notice> : null}
          {page !== asked && r.total ? <Notice testId="notice" className="mt-4">{t("lastPage", { asked: num(asked), page: num(page) })}</Notice> : null}
          {outside.map((o) => (
            <Notice key={o.title} testId="notice" className="mt-4">
              {t(o.reason === "held-back" ? "heldBack" : "outside", { title: o.title, short: o.short })} <TextLink href="/pokritie" {...STILL}>{t("coverage")}</TextLink>
            </Notice>
          ))}

          {r.understood || (day && !filters.den) ? (
            <p data-testid="notice" className="mt-3 text-ink-2">
              {r.understood ? `${t("understood", { q: r.understood })}${r.layout ? ` ${t("layout")}` : ""}` : t("day", { day: formatDate(day!, lang) })}
            </p>
          ) : r.also?.length && !also.length ? (
            <p className="mt-3 text-ink-2">{words(r.also)}</p>
          ) : null}
          {within ? (
            <p className="mt-3 text-ink-2">
              {t("within", { short: within.short })} {everywhere ? <TextLink href={searchHref(everywhere, { ...filters, act: [] })} {...STILL}>{t("everywhere")}</TextLink> : null}
            </p>
          ) : null}
          {r.later?.length ? (
            <Notice testId="notice" className="mt-4">
              {t("later", { day: formatDate(day!, lang), acts: r.later.slice(0, 6).map((l) => t("laterAct", { short: l.short, from: formatDate(l.from, lang) })).join(", ") })}{r.later.length > 6 ? ` ${t("laterMore", { count: r.later.length - 6 })}` : ""}
            </Notice>
          ) : null}

          {nothing && !outside.length ? (
            <div className="mt-6">
              <EmptyState
                title={chosen ? t("noneFiltered") : t("none", { q })}
                actions={
                  <>
                    {r.suggestion ? <ButtonLink variant="primary" href={searchHref(r.suggestion, filters)}>{t("didYouMean", { q: r.suggestion })}</ButtonLink> : null}
                    {chosen ? <ButtonLink href={searchHref(q)}>{t("clear")}</ButtonLink> : null}
                    <TextLink look="action" href="/aktove">{t("browse")}</TextLink>
                  </>
                }
              />
            </div>
          ) : r.suggestion ? (
            <p className="mt-3"><TextLink look="action" href={searchHref(r.suggestion, filters)} {...STILL}>{t("didYouMean", { q: r.suggestion })}</TextLink></p>
          ) : null}
          {nothing ? (
            <>
              {chosen ? <div className="mt-6">{filterBar}</div> : null}
              <p className="mt-6 flex flex-wrap items-center gap-2">
                <span className="mr-1 text-small text-ink-2">{t("try")}</span>
                {EXAMPLES.map((e) => <ChipLink key={e} href={searchHref(e)}>{e}</ChipLink>)}
              </p>
            </>
          ) : null}

          {below.length ? (
            <nav aria-label={t("onPage")} className="mt-4 flex flex-wrap gap-2 lg:hidden">
              {below.map((j) => <ButtonLink key={j.href} size="sm" icon="down" href={j.href}>{j.label}</ButtonLink>)}
            </nav>
          ) : null}

          <div className={aside ? "grid grid-cols-1 gap-x-9 lg:grid-cols-[minmax(0,2.095fr)_minmax(0,1fr)]" : undefined}>
            <div className="min-w-0">
              {jump && at ? (
                <Section id="razporedba" title={t("closest")} className="!mt-8">
                  <ProvisionRows rows={[at]} lead titleOf={titleOf} day={day} />
                  <p className="mt-2"><TextLink look="action" href={`/proveri?${new URLSearchParams({ q })}`} {...STILL}>{t("checkDate")}</TextLink></p>
                </Section>
              ) : jump && !jump.exact ? (
                // the act has nothing near it, so there is no address to offer but the act's
                <div className="mt-6">
                  <EmptyState title={t("missing", { label: jump.label })} actions={<ButtonLink variant="primary" href={lawHref(jump.act, undefined, day)}>{t("openAct", { short: acts.get(jump.act)?.short ?? "" })}</ButtonLink>} />
                </div>
              ) : null}
              {around.length ? (
                <Section id="razporedbi" title={t(jump ? "near" : "which")} className="!mt-8">
                  <ProvisionRows rows={around} titleOf={titleOf} day={day} />
                </Section>
              ) : null}
              {issue ? (
                <Section id="broy" title={t("issue", { number: issue.number, year: issue.year })} action={issue.date ? <span className="text-small text-ink-2">{formatDate(issue.date, lang)}</span> : null} className="!mt-8">
                  <p className="text-ink-2">{issue.acts.length ? t("issueActs", { count: issue.acts.length }) : t("issueNone", { number: issue.number, year: issue.year })}</p>
                  {issue.acts.length ? <ActRows rows={issue.acts} issue={issue} /> : null}
                </Section>
              ) : null}
              {r.acts.length ? (
                <Section id="aktove" title={t("acts")} className="!mt-8">
                  <ActRows rows={r.acts} day={day} />
                </Section>
              ) : null}
              {texts ? (
                <Section id="teksti" title={t("texts")} action={<p aria-live="polite" className="text-small text-ink-2">{t("total", { count: r.total, n: num(r.total) })}</p>} className="!mt-8">
                  {filterBar}
                  {r.partial ? <p className="mt-4 text-ink-2">{t("partial")}</p> : null}
                  {r.total ? (
                    <>
                      <Rows ordered testId="results" className="mt-2">
                        {r.hits.map((h) => <HitRow key={`${h.act}/${h.slug}`} hit={h} day={day} titleOf={titleOf} />)}
                      </Rows>
                      <Pagination paged={{ page, pages, total: r.total, from: (page - 1) * PAGE + 1, to: Math.min(r.total, page * PAGE) }} href={(n) => searchHref(q, filters, n)} />
                    </>
                  ) : (
                    <p className="mt-4">{t("noneFiltered")}</p>
                  )}
                </Section>
              ) : null}
            </div>
            {aside ? (
              <div className="min-w-0">
                {also.length ? (
                  <Section id="oshte" title={alsoTitle} className="!mt-8">
                    <Rows tight>{also.map((h) => <HitRow key={`${h.act}/${h.slug}`} hit={h} day={day} titleOf={titleOf} apart />)}</Rows>
                  </Section>
                ) : null}
                {r.findings.length ? (
                  <Section id="problemi" title={t("findings")} className="!mt-8">
                    <FindingRows rows={r.findings} />
                    {r.findingsTotal ? (
                      <p className="mt-2 text-small text-ink-2">
                        {t("findingsSome", { shown: r.findings.length, total: num(r.findingsTotal) })} {oneAct ? <TextLink look="action" href={problemsOf(oneAct.slug)} {...STILL}>{t("findingsAll", { short: oneAct.short })}</TextLink> : null}
                      </p>
                    ) : null}
                  </Section>
                ) : null}
              </div>
            ) : null}
          </div>
        </Redone>
      </Wrap>
    </SearchFrame>
  );
}
