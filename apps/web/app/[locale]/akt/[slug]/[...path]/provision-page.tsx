// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Unit } from "@murtvi/schema";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { DayScope } from "@/components/day";
import { JsonLd } from "@/components/json-ld";
import { MissingPage, missingMeta } from "@/components/missing-page";
import { History, Rulings } from "@/components/provision/history";
import { ProblemList, byRange } from "@/components/provision/problems";
import { OTHER_ACTS, ReferenceList, type RefGroup } from "@/components/provision/references";
import { TextOnDay, type MarkedRef } from "@/components/provision/text";
import { UnitList } from "@/components/provision/unit-list";
import { provisionName, provisionTitle, shortIssue, under } from "@/components/provision/words";
import { ActName, Words } from "@/components/ui/cite";
import { Label } from "@/components/provision/label";
import { FollowButton } from "@/components/watch/follow-button";
import { ButtonLink } from "@/components/ui/button";
import { CopyButton, ShareButton } from "@/components/ui/copy-button";
import { Inspect } from "@/components/ui/inspector";
import { Band, Columns, Meta, PageHead, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Stamp } from "@/components/ui/marks";
import { Breadcrumb, Code, Disclosure } from "@/components/ui/navigation";
import { Notice } from "@/components/ui/notice";
import { EmptyState } from "@/components/ui/states";
import { TimelineScrubber } from "@/components/ui/timeline-scrubber";
import { findingOfReference, findingsForUnit, getAct, getActLight, getCopies, getIndex, incomingRefs, knownFrom } from "@/lib/data";
import { SITE_URL, formatDate, formatDv, localePath } from "@/lib/format";
import { ACTS_CRUMB, breadcrumbLd, legislationObjectLd } from "@/lib/jsonld";
import { dvIssueUrl } from "@/lib/legal/check";
import { dayGap, firstDay } from "@/lib/legal/day-scope";
import { kernelOkOn, refKernel, theoremRef } from "@/lib/legal/ref-kernel";
import { refMarkAt } from "@/lib/legal/ref-mark";
import { comesFirst, isSecond, secondUnder, unitHref } from "@/lib/legal/second-unit";
import { findingActiveAt, referenceLiveAt, versionAt } from "@/lib/legal/timeline";
import { EURO_RULE, readInEuro } from "@/lib/legal/leva";
import { wholeSpan } from "@/lib/legal/newest-change";
import { basisOf, copyWords } from "@/lib/legal/text-basis";
import { struckIssue, struckOn, struckWords } from "@/lib/legal/unit-status";
import { SITE_NAME, cardImage, pageMeta } from "@/lib/meta";
import { axisStart, historyOf, neighbours, rulingsLeft } from "@/lib/provision-history";
import { inWords, versionText, withTabs } from "@/lib/legal/text-table";
import { isDivision, lastTextBy, plainTextOn } from "@/lib/provision-text";
import { readerHrefOf } from "@/lib/reader-html";
import { slugAlias } from "@/lib/slug-alias";
import type { Lang } from "@/lib/trust";
import { bareLabel } from "@/lib/ui/cite-words";
import { actTitle, refsUnder, targetHrefs, targetsFor, unitsUnder } from "@/lib/view";
import { joined } from "@/lib/ui/cite-words";

/**
 * A provision's page for one day, drawn on the server. Two routes draw it, both kept in Next's page
 * cache (docs/RENDERING.md „The page cache“): `page.tsx` for the export's day and
 * `../den/[day]/[...path]` for any other, which proxy.ts rewrites `?den=` to.
 */
export async function provisionMetadata(locale: string, slug: string, path: string[], day?: string): Promise<Metadata> {
  const act = getAct(slug);
  const unitSlug = path.join("/");
  const unit = act?.units.find((u) => u.slug === unitSlug);
  if (!act || !unit) return missingMeta(locale);
  const lang = locale as Lang;
  const on = day ?? getIndex().asOf;
  const text = inWords(versionText(versionAt(unit, on)) || (isDivision(unit) ? undefined : plainTextOn(unitsUnder(act, unitSlug), on)) || "").text;
  const t = await getTranslations({ locale, namespace: "seo" });
  return pageMeta({
    title: `${act.summary.short}, ${unit.label}${unit.heading ? ` – ${unit.heading}` : ""}`,
    description: text ? (text.length > 180 ? `${text.slice(0, 177).trimEnd()}…` : text) : t("provision", { label: unit.label, title: actTitle(act, lang) }),
    path: `/akt/${slug}/${unitSlug}`,
    type: "article",
    image: cardImage(`/akt/${slug}`),
    imageAlt: `${SITE_NAME} · ${act.summary.short}`,
  });
}

/** The provisions at the other end, by act: this act first, then the acts with most of them. */
function grouped(ends: { act: string; end: RefGroup["ends"][number] }[], self: string, dayQuery: string): RefGroup[] {
  const by = new Map<string, RefGroup>();
  for (const { act, end } of ends) {
    const light = getActLight(act);
    // acts we do not publish have no name in the data beyond the citation itself
    const k = light ? act : OTHER_ACTS;
    let g = by.get(k);
    if (!g) by.set(k, (g = { act: { slug: k, short: light?.summary.short ?? "", title: light?.summary.title ?? "" }, ...(light ? { href: `/akt/${act}${dayQuery}` } : {}), ends: [] }));
    // two places of one provision, or two references to one, are one line; the problem wins
    const seen = g.ends.find((e) => e.key === end.key);
    if (!seen) g.ends.push(end);
    else if (end.finding && !seen.finding) Object.assign(seen, end);
  }
  // in the order of the act: чл. 9 before чл. 10
  for (const g of by.values()) g.ends.sort((a, b) => a.label.localeCompare(b.label, "bg", { numeric: true }));
  const auto = (slug: string) => getActLight(slug)?.summary.curation === "automatic";
  return [...by.values()].sort(
    (a, b) => Number(a.act.slug === OTHER_ACTS) - Number(b.act.slug === OTHER_ACTS) || Number(b.act.slug === self) - Number(a.act.slug === self) || Number(auto(a.act.slug)) - Number(auto(b.act.slug)) || b.ends.length - a.ends.length || a.act.short.localeCompare(b.act.short, "bg"),
  );
}

export async function ProvisionPage({ locale, slug, path, day, badDay }: { locale: string; slug: string; path: string[]; /** Unset: the export's day. */ day?: string; /** `?den=` was not a day: the page shows the export's and says so. */ badDay?: boolean }) {
  setRequestLocale(locale);
  const act = getAct(slug);
  const unitSlug = path.join("/");
  const units = act ? unitsUnder(act, unitSlug) : [];
  const unit = units[0];
  if (act && !unit) {
    const alias = slugAlias(new Set(act.units.map((u) => u.slug)), unitSlug);
    if (alias) permanentRedirect(localePath(locale as Lang, `/akt/${slug}/${alias}${day ? `?den=${day}` : ""}`));
  }
  if (!act || !unit) return <MissingPage />;
  // both texts under a number are on its page
  if (isSecond(unitSlug)) permanentRedirect(localePath(locale as Lang, unitHref(slug, unitSlug, day ? `?den=${day}` : "")));
  const lang = locale as Lang;
  const t = await getTranslations("provision");
  const tc = await getTranslations("check");
  const ta = await getTranslations("act");
  const { summary } = act;
  const names = { short: summary.short, title: summary.title };
  const { asOf, demo } = getIndex();
  const on = day ?? asOf;
  const date = (d: string) => formatDate(d, lang);
  const known = knownFrom(slug);
  const gap = dayGap(on, { asOf, knownFrom: known, first: firstDay(act) });
  const dayQuery = on === asOf ? "" : `?den=${on}`;
  const page = `/akt/${slug}/${unitSlug}`;
  const url = `${SITE_URL}${localePath(lang, page)}${dayQuery}`;
  const at = (d: string) => (d === asOf ? page : `${page}?den=${d}`);
  const title = provisionTitle(unit, names);
  const parent = unit.parent ? act.units.find((u) => u.slug === unit.parent) : undefined;
  const chain: Unit[] = [];
  for (let p = parent; p; p = p.parent ? act.units.find((u) => u.slug === p!.parent) : undefined) chain.unshift(p);
  const division = isDivision(unit);
  const local = (u: { label: string }) => bareLabel(u.label, summary.short);

  const jsonLd = [
    legislationObjectLd(act, unit, asOf, { demo }),
    breadcrumbLd([ACTS_CRUMB, [summary.short, `/akt/${slug}`], ...(parent ? [[parent.label, `/akt/${slug}/${parent.slug}`] as [string, string]] : []), [unit.label, page]]),
  ];
  const trail = (
    <Breadcrumb
      items={[
        { href: "/aktove", label: t("acts") },
        { href: `/akt/${slug}${dayQuery}`, label: <ActName act={names} /> },
        ...chain.map((u, i) => ({ href: `/akt/${slug}/${u.slug}${dayQuery}`, label: <Label label={under(local(u), i ? local(chain[i - 1]!) : "")} /> })),
      ]}
    />
  );
  const heading = <Words short={title.short} full={title.full} />;
  const bad = badDay ? <Notice testId="notice" className="mb-5">{t("badDay", { date: date(asOf) })}</Notice> : null;

  if (gap) {
    const say = { date: date(on), nearest: date(gap.nearest), act: summary.short };
    return (
      <Wrap className="pb-16">
        <JsonLd data={jsonLd} />
        <PageHead trail={trail} title={heading} deck={unit.heading} />
        <div data-testid="notice" data-day-gap={gap.kind} className="mt-6">
          <EmptyState icon="calendar" title={ta(`gap.${gap.kind}.title`, say)} actions={<ButtonLink variant="primary" href={at(gap.nearest)}>{t("seeOn", { date: date(gap.nearest) })}</ButtonLink>}>
            {ta(`gap.${gap.kind}.text`, say)}
          </EmptyState>
        </div>
      </Wrap>
    );
  }

  const version = versionAt(unit, on);
  const { own } = struckOn(units, on);
  const second = division ? [] : secondUnder(act, unitSlug);
  const plain = division ? undefined : plainTextOn(units, on);
  const last = own ? lastTextBy(units, on) : undefined;
  const events = division ? [] : historyOf([...units, ...second]);
  // one entry is not listed, so it says no ruling
  const rulings = division ? [] : rulingsLeft([...units, ...second], events.length > 1 ? events : [], on);
  const coming = events.find((e) => e.day > asOf);
  const { prev, next } = neighbours(act.units, unit, on);

  // the references written here, on the day
  const written = division ? [] : refsUnder(act, units).filter((r) => referenceLiveAt(r, on));
  const targets = targetsFor(written);
  const hrefs = targetHrefs(written);
  const refs: MarkedRef[] = written.map((ref) => {
    const f = findingOfReference(ref.id);
    const key = `${ref.tgt.act}/${ref.tgt.slug}`;
    return { ref, ...refMarkAt(ref, f ? [f] : [], targets[key], on, asOf), ...(hrefs[key] ? { href: `${hrefs[key]}${dayQuery}` } : {}) };
  });
  const out = grouped(
    // „този закон“ is a way of speaking, not a place to go
    refs.filter(({ ref }) => ref.tgt.slug || ref.tgt.act !== slug).map(({ ref, mark, finding, href }) => ({ act: ref.tgt.act, end: { key: `${ref.tgt.act}/${ref.tgt.slug || ref.tgt.label}`, label: ref.tgt.label, mark, ...(finding ? { finding } : {}), ...(href ? { href } : {}), ...(href || finding ? { inspect: ref.id } : {}) } })),
    slug,
    dayQuery,
  );
  // the references of every act that lead here
  const incoming = division ? [] : incomingRefs(slug, unitSlug).filter((r) => referenceLiveAt(r, on));
  const bySlug = new Map(units.map((u) => [u.slug, u]));
  const into = grouped(
    incoming.map((r) => {
      const f = findingOfReference(r.id);
      const m = refMarkAt({ ...r, kind: "explicit", quote: "" }, f ? [f] : [], bySlug.get(r.tgt.slug), on, asOf);
      return { act: r.src.act, end: { key: r.src.slug, label: r.src.label, href: `/akt/${r.src.act}/${r.src.slug}${dayQuery}`, inspect: `${r.src.act}/${r.id}`, ...m } };
    }),
    slug,
    dayQuery,
  );
  const count = (groups: RefGroup[]) => groups.reduce((n, g) => n + g.ends.length, 0);

  // the problems of this text and of the texts that cite it, on the day
  const inside = new Set(units.map((u) => u.slug));
  const refOf = new Map([...written, ...incoming].map((r) => [r.id, r]));
  const problems = division
    ? []
    : findingsForUnit(slug, unitSlug).filter((f) => refOf.has(f.reference) && findingActiveAt(f, refOf.get(f.reference), f.tgt.act === slug && inside.has(f.tgt.slug) ? bySlug.get(f.tgt.slug) : targets[`${f.tgt.act}/${f.tgt.slug}`], on));
  const mine = problems.filter((f) => f.src.act === slug && inside.has(f.src.slug));
  const theirs = problems.filter((f) => !mine.includes(f));

  // the citation as a lawyer writes it, on one line, for the day shown
  const edition = own ? own.version.cause.dv : version ? wholeSpan(version, units.slice(1), on).dv : undefined;
  const name = provisionName(unit, names);
  const citation = [name.long, edition ? t(own ? `citeState.${own.version.status}` : "citeEdition", { issue: formatDv(edition, lang) }) : "", t("citeDay", { date: date(on) }), url]
    .filter(Boolean)
    .join(", ");
  const stops = events.filter((e) => e.day <= asOf).map((e) => ({ day: e.day, label: e.cause.dv ? shortIssue(e.cause.dv) : t("cause.seed"), changed: e.parts.length }));
  const byDay = [...new Map(stops.map((s) => [s.day, s])).values()];
  const axis = axisStart(byDay[0]?.day ?? asOf, on, asOf);
  const children = act.units.filter((u) => u.parent === unitSlug && versionAt(u, on));
  // the rows of a printed table are read in the table
  const named = children.filter((c) => !["row", "col"].includes(c.path.at(-1)!.t));
  const ai = units.some((u) => versionAt(u, on)?.consolidation === "ai");
  const partial = units.some((u) => versionAt(u, on)?.consolidation === "partial");
  const copies = getCopies(slug);
  const basis = basisOf(summary, units, on, copies);
  const copy = copyWords(basis);
  const euro = version?.status === "live" && readInEuro(units, on) && Boolean(getActLight(EURO_RULE.act));
  const checked = refs.map(({ ref }) => refKernel(ref, asOf)).filter((k) => k.kind === "checked");
  const firstLive = unit.versions.find((v) => v.span.from > on);

  const around = prev || next ? (
    <nav aria-label={t("around")} className="flex flex-wrap gap-x-5 gap-y-1 text-ui">
      {prev ? <TextLink look="action" rel="prev" href={`/akt/${slug}/${prev.slug}${dayQuery}`}>← <Label label={local(prev)} /></TextLink> : null}
      {next ? <TextLink look="action" rel="next" href={`/akt/${slug}/${next.slug}${dayQuery}`}><Label label={local(next)} /> →</TextLink> : null}
    </nav>
  ) : null;

  const older = comesFirst(second, unit);
  const other =
    second[0] && versionAt(second[0], on) ? (
      <section id={second[0].slug} data-testid="second-text" className={`${older ? "mb-8" : "mt-8"} scroll-mt-24`}>
        <h2 className="mb-2 text-item"><Label label={under(local(second[0]), parent ? local(parent) : "")} /></h2>
        <TextOnDay act={act} units={second} day={on} refs={refs} />
      </section>
    ) : null;

  return (
    <DayScope asOf={asOf} day={on}>
      <JsonLd data={jsonLd} />
      <Wrap>
        <PageHead trail={trail} title={heading} deck={unit.heading} aside={around}>
          {bad}
          {own ? (
            <div data-struck={own.version.status} className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-3">
              <Stamp>{t(`stamp.${own.version.status}`)}{struckIssue(own.version) ? <>, {joined(shortIssue(struckIssue(own.version)!))}</> : null}</Stamp>
              <p className="max-w-[38em] text-deck">
                {t(`struck.${own.version.status}`, struckWords(own.unit, own.version))}
                {own.version.cause.ruling ? ` ${own.version.cause.ruling.replace(/\.$/, "")}.` : ""}
              </p>
            </div>
          ) : version?.status === "pending" ? (
            <Notice className="mb-5">{firstLive ? t("pendingUntil", { date: date(firstLive.span.from) }) : t("pending")}</Notice>
          ) : null}
          {coming && !own ? <Notice tone="info" className="mb-5">{t("comingChange", { date: date(coming.day) })} <a href="#promeni" className="k-link">{t("comingLink")}</a></Notice> : null}
          {problems.length ? (
            <p className="mb-5"><a href="#problemi" className="k-link">{t("problemsLead", { count: byRange(problems).length })}</a></p>
          ) : null}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
            {version || division ? <CopyButton text={citation} variant="primary">{t("copyCite")}</CopyButton> : null}
            <ShareButton url={`${localePath(lang, page)}${dayQuery}`} title={`${name.short} · ${SITE_NAME}`} />
            <ButtonLink variant="quiet" icon="book" href={readerHrefOf(act, on, unitSlug, asOf)}>{t("inText")}</ButtonLink>
            {division ? null : <FollowButton act={slug} unit={unitSlug} name={name.short} />}
          </div>
        </PageHead>
      </Wrap>

      <Inspect src={`/api/inspect?akt=${slug}&ref={id}${on === asOf ? "" : `&den=${on}`}`}>
        <Wrap>
          <div className="mt-6">
            {older ? other : null}
            {division || !version ? null : (
              <p className="mb-2 flex flex-wrap items-baseline gap-x-4 text-small text-ink-2">
                <span>{on === asOf ? t("textToday", { date: date(on) }) : t("textOn", { date: date(on) })}</span>
                {known ? <span>{ta("textFrom", { date: date(known) })}</span> : null}
                {byDay.length > 1 ? <a href="#vreme" className="k-link">{t("otherDay")}</a> : null}
              </p>
            )}
            {division ? (
              <UnitList act={act} units={act.units} parent={unitSlug} day={on} dayQuery={dayQuery} />
            ) : !version ? (
              <div data-testid="provision-text">
                <EmptyState
                  icon="calendar"
                  title={firstLive ? t("notYet.title", { date: date(on) }) : t("gone.title", { date: date(on) })}
                  actions={<ButtonLink variant="primary" href={at(firstLive && firstLive.span.from <= asOf ? firstLive.span.from : unit.versions.at(-1)?.span.from ?? asOf)}>{t("seeOn", { date: date(firstLive && firstLive.span.from <= asOf ? firstLive.span.from : unit.versions.at(-1)?.span.from ?? asOf) })}</ButtonLink>}
                >
                  {firstLive ? t("notYet.text", { date: date(firstLive.span.from) }) : t("gone.text")}
                </EmptyState>
              </div>
            ) : (
              <>
                {last ? <p className="mb-2 text-small text-ink-2">{t("lastText", { date: date(last.until) })}</p> : null}
                {plain || last || units.some((u, i) => i > 0 && versionAt(u, on)) ? (
                  <TextOnDay act={act} units={units} day={on} refs={refs} dead={last} />
                ) : (
                  <p data-testid="provision-text" className="py-4 text-ink-2">{own ? t("noLastText") : t("noText")}</p>
                )}
                {summary.partial ? <Notice tone="warning" className="mt-6">{t(copies.length ? "referencesUnread" : "partialAct")}</Notice> : partial ? <Notice tone="warning" className="mt-6">{t("partialText")}</Notice> : null}
                {euro ? <p className="mt-4 text-small text-ink-2">{tc.rich("euro", { law: EURO_RULE.label, a: (c) => <TextLink href={EURO_RULE.href}>{c}</TextLink> })}</p> : null}
                {copy && basis?.scope === "provision" ? <p className="mt-4 text-small text-ink-2">{tc("basis", { ...copy, act: summary.short })}</p> : null}
                {ai ? <Notice className="mt-6">{t("aiText")}</Notice> : null}
                {plain ? <div className="mt-5"><CopyButton text={`${title.short}\n${withTabs(plain)}`} size="sm">{t("copyText")}</CopyButton></div> : null}
                <Meta className="mt-5">
                  <span>{t("unofficial")}</span>
                  {edition && dvIssueUrl(edition) ? <TextLink href={dvIssueUrl(edition)!}>{t("openDv", { issue: shortIssue(edition) })}</TextLink> : null}
                </Meta>
                {named.length > 1 ? (
                  <nav aria-label={t("partsLabel")} className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-small">
                    <span className="text-ink-2">{t("parts")}</span>
                    {named.map((c) => <TextLink key={c.slug} href={unitHref(slug, c.slug, dayQuery)}><Label label={under(local(c), local(unit))} /></TextLink>)}
                  </nav>
                ) : null}
              </>
            )}
            {older ? null : other}
          </div>

          {division || problems.length ? null : (
            <p id="problemi" className="mt-4 max-w-[42em] text-small text-ink-2">
              {summary.partial ? t("noProblemUnchecked") : on === asOf ? (own ? t("noProblemStruck") : t("noProblem")) : t("noProblemPast", { date: date(on), asOf: date(asOf) })}
            </p>
          )}
        </Wrap>
        {byDay.length > 1 ? (
          <Band className="mt-10">
            <div id="vreme" className="scroll-mt-24">
              <TimelineScrubber title={t("otherDay")} stops={byDay} from={byDay[0]!.day} axis={axis} asOf={asOf} path={page} day={on} />
            </div>
          </Band>
        ) : null}
        <Wrap className="pb-16">
          {division ? null : (
            <>
              {problems.length ? (
                <Section id="problemi" title={t("problems")}>
                  <ProblemList findings={[...mine, ...theirs]} />
                </Section>
              ) : null}

              <Columns split="half" className="mt-12">
                <Section id="kam-tozi-tekst" title={into.length ? t("into", { count: count(into) }) : t("intoNone")} className="!mt-0">
                  <ReferenceList groups={into} testId="refs-in" empty={t("noInto")} />
                </Section>
                <Section id="prepratki" title={out.length ? t("out", { count: count(out) }) : t("outNone")} className="!mt-0">
                  <ReferenceList groups={out} testId="refs-out" empty={t("noOut")} />
                </Section>
              </Columns>

              <Section id="promeni" title={t("history")}>
                {rulings.length ? <Rulings rulings={rulings} self={unit.label} /> : null}
                {events.length > 1 ? (
                  <History act={{ slug, short: names.short }} units={[...units, ...second]} events={events} day={on} asOf={asOf} from={axis} />
                ) : rulings.length ? null : (
                  <p className="py-4 text-ink-2">{joined(events[0] ? t("neverChanged", { date: date(events[0].day), issue: events[0].cause.dv ? formatDv(events[0].cause.dv, lang) : t("cause.seed") }) : t("noText"))}</p>
                )}
              </Section>
            </>
          )}

          {checked.length ? (
            <div className="mt-6">
              <Disclosure summary={t("howChecked")}>
                <p className="max-w-[42em]">{t("howCheckedText", { checked: checked.length, all: refs.length, ok: checked.filter((k) => kernelOkOn(k, asOf)).length, date: date(asOf) })}</p>
                <div className="mt-3"><Code label={t("theorems")}>{checked.map((k) => (k.kind === "checked" ? `${theoremRef(k)} = ${k.verdict}` : "")).join("\n")}</Code></div>
              </Disclosure>
            </div>
          ) : null}
        </Wrap>
      </Inspect>
    </DayScope>
  );
}
