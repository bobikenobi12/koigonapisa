// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The one search engine behind the home search, the ⌘K palette, /tarsene, /api/v1/search and
 * the MCP search tool (docs/SEARCH.md). One query, four groups:
 *
 * 1. **jump**: the provision a citation names („189з здвп“ → ЗДвП чл. 189з), and next to it the
 *    provisions around it (its paragraphs, „чл. 189а“, „чл. 189б“ …); without an act („чл. 189з“),
 *    that article in the acts that have it;
 * 2. **acts** by abbreviation, title or nickname, with typos and in Latin letters;
 * 3. **findings** (problems): the one a query names by id, those of the cited provision or of
 *    the act asked for, or those whose explanation has the words;
 * 4. **hits**: full text of every version of every provision (lib/search.ts). A query that starts
 *    or ends with an act's abbreviation („ЗДвП глоба“) searches that act only.
 *
 * And what the query says besides (lib/search-query.ts): a day („здвп към 2015“), an issue of ДВ
 * („ДВ бр. 55/2026“), the keyboard on the wrong layout, an act the corpus does not have.
 *
 * Pure: the caller passes the index, the findings and the issues.
 */

import type { DvIssue, Finding } from "@murtvi/schema";
import { isChecked } from "./curation";
import { matchActs, resolveAct, type ActEntry } from "./search-acts";
import { AMENDING, parseBarePath } from "./search-cite";
import { pathSlug } from "./legal/path";
import { firstSlug } from "./legal/second-unit";
import { cutText, hasTable } from "./legal/text-table";
import { citationJump, search, stem, terms, type SearchHit, type SearchIndex, type SearchJump, type SearchResult, textBelow, textOn, type SearchDoc } from "./search";
import { LIVE } from "./search-meta";
import { CORE_ACTS, OUTSIDE } from "./search-lexicon";
import { cleanQuery, layoutReadings, siteLink, takeDay, takeIssue, takeProblems } from "./search-query";
import type { Filter } from "./search-rank";
import { prefixRange } from "./search-rank";
import { fold, toCyrillic } from "./search-text";

export interface EngineAct {
  slug: string;
  short: string;
  title: string;
  automatic: boolean;
}

export interface EngineProvision {
  act: string;
  short: string;
  slug: string;
  label: string;
  heading?: string;
  /** The start of its text in force today, or on the day the query names. */
  text?: string;
  /** „ал. 1“: `text` is of this part, because the article itself has none. */
  part?: string;
  /** Its status today, when it is not in force: `repealed`, `ks-voided`, `pending`, `absent` … */
  status?: string;
}

/** An issue of Държавен вестник a query names, and the acts it changed. */
export interface EngineIssue {
  year: number;
  number: number;
  date?: string;
  acts: { slug: string; short: string; title: string; change: string }[];
}

/** An act asked for that the corpus does not have. */
export interface EngineOutside {
  short: string;
  title: string;
  /** `held-back`: known, its text could not be rebuilt; `not-covered`: not in the corpus. */
  reason: "held-back" | "not-covered";
}

export interface EngineFinding {
  id: string;
  act: string;
  /** „чл. 5 от ЗДвП → чл. 3 от ЗАНН“ */
  label: string;
  tier: Finding["tier"];
  kind: Finding["kind"];
}

export interface EngineResult {
  query: string;
  /** The query as searched, when it was read differently: transliterated, or typed on the wrong keyboard layout. */
  understood?: string;
  /** `understood` is the query with another keyboard layout on. */
  layout?: true;
  /**
   * With a day and words to search: the acts among the matches whose texts here start after it, with
   * the day they start. Nothing can be said of them on the day asked for.
   */
  later?: { act: string; short: string; from: string }[];
  /** The day the query names („към 2015“): open the jump and the acts on it (`?den=`). */
  day?: string;
  issue?: EngineIssue;
  outside?: EngineOutside[];
  jump?: SearchJump;
  /** Searched only in this act (the query named it at its start or end). */
  within?: { act: string; short: string };
  acts: EngineAct[];
  provisions: EngineProvision[];
  findings: EngineFinding[];
  /** How many problems there are in all, when `findings` is a selection. */
  findingsTotal?: number;
  hits: (SearchHit & { problems?: number })[];
  total: number;
  /** The acts with most hits, for a filter. */
  inActs?: { act: string; short: string; count: number }[];
  /** The law's words also searched for an everyday one. */
  also?: string[];
  /**
   * The best hits found only by the words of `also`, when the first of `hits` all say what was
   * typed: „Търсихме и „трудово възнаграждение““. They are further down in `hits` too.
   */
  alsoHits?: (SearchHit & { problems?: number })[];
  partial?: boolean;
  suggestion?: string;
  /** What the query clearly names, so Enter can go straight there: the cited provision or the act. */
  top?: "jump" | "act" | "issue" | "finding";
}

export interface EngineOptions {
  limit?: number;
  offset?: number;
  /** Typing: complete the last word, keep the groups short. */
  prefix?: boolean;
  /** One hit per article, `more` for its other provisions that match. */
  group?: "article";
  /** Hits only in these acts. */
  acts?: readonly string[];
  /** Hits only in acts of these kinds (`kodeks`, `zakon`, `pravilnik` …). */
  kinds?: readonly string[];
  /** Hits only in force today (`true`), or only not in force (`false`). */
  live?: boolean;
  /** Hits only in articles with a problem in them or pointing at them. */
  problems?: boolean;
  /** Search the texts in force on this day (ISO), as „към 1.7.2015“ in the query does. */
  day?: string;
}

export interface EngineContext {
  index: SearchIndex;
  findings: () => readonly Finding[];
  /** The acts each ДВ issue changed, by `year-number`. */
  issues?: () => ReadonlyMap<string, { dv: DvIssue; acts: { act: string; change: string }[] }>;
  /** Acts known and held back (index.heldBack). */
  heldBack?: () => readonly { title: string; short: string }[];
}

const TIER_ORDER: Record<Finding["tier"], number> = { proven: 0, probable: 1, signal: 2 };

// the label; the order of the results still goes by how the recipe was made
const asAct = (a: ActEntry): EngineAct => ({ slug: a.slug, short: a.short, title: a.title, automatic: !!a.automatic && !isChecked(a.slug) });
const findingOf = (f: Finding): EngineFinding => ({ id: f.id, act: f.act, label: `${f.src.label} → ${f.tgt.label}`, tier: f.tier, kind: f.kind });
const byTier = (a: Finding, b: Finding) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier] || a.id.localeCompare(b.id);

/** Stems of each finding's explanation and labels, built once per findings list. */
const findingTerms = new WeakMap<readonly Finding[], Set<string>[]>();
function termsOf(list: readonly Finding[]): Set<string>[] {
  let t = findingTerms.get(list);
  if (!t) findingTerms.set(list, (t = list.map((f) => new Set(terms(`${f.explanation.bg} ${f.src.label} ${f.tgt.label}`)))));
  return t;
}

function findingsFor(list: readonly Finding[], q: string, jump: SearchJump | undefined, act: ActEntry | undefined): Finding[] {
  if (jump) {
    const under = (u: { act: string; slug: string }) => u.act === jump.act && (u.slug === jump.slug || u.slug.startsWith(`${jump.slug}/`));
    return list.filter((f) => under(f.src) || under(f.tgt)).sort(byTier);
  }
  if (act) return list.filter((f) => f.act === act.slug).sort(byTier);
  const words = (fold(q).match(/[\p{L}\d]+/gu) ?? []).filter((w) => w.length > 3).map(stem);
  if (!words.length) return [];
  const t = termsOf(list);
  return list.filter((_, i) => words.every((w) => t[i]!.has(w))).sort(byTier);
}

/** How many problems are in or point at each article, `act/chl-5` → count. Built once per findings list. */
const problemCounts = new WeakMap<readonly Finding[], Map<string, number>>();
const articleKey = (act: string, slug: string) => `${act}/${/^(?:[a-z]+\/)?(?:chl|par)-[^/]+/.exec(firstSlug(slug))?.[0] ?? firstSlug(slug)}`;
function problemsOf(list: readonly Finding[]): Map<string, number> {
  let m = problemCounts.get(list);
  if (!m) {
    problemCounts.set(list, (m = new Map()));
    for (const f of list) for (const k of new Set([articleKey(f.src.act, f.src.slug), articleKey(f.tgt.act, f.tgt.slug)])) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** The articles with problems, as documents of the index. */
const problemArticles = new WeakMap<SearchIndex, { list: readonly Finding[]; ids: Set<number> }>();
function articlesWithProblems(index: SearchIndex, list: readonly Finding[]): Set<number> {
  const kept = problemArticles.get(index);
  if (kept?.list === list) return kept.ids;
  const slugs = new Map<string, Set<string>>();
  for (const f of list)
    for (const u of [f.src, f.tgt]) {
      const s = slugs.get(u.act);
      if (s) s.add(u.slug);
      else slugs.set(u.act, new Set([u.slug]));
    }
  const ids = new Set<number>();
  for (const [act, want] of slugs) {
    const u = index.units(act);
    u?.list.forEach(([slug], i) => {
      if (want.has(slug)) ids.add(index.meta.root[u.first + i]!);
    });
  }
  problemArticles.set(index, { list, ids });
  return ids;
}

const NOTHING: ReadonlySet<string> = new Set();

/** The start of a provision's text: its own, or its first paragraph's. */
function startOf(index: SearchIndex, id: number, d: SearchDoc, day?: string): Pick<EngineProvision, "text" | "part"> {
  const own = day ? textOn(d, day) : d.current;
  const { text, part } = own ? { text: own, part: undefined } : (day || !d.status ? textBelow(index, id, d, NOTHING, day) : undefined) ?? { text: undefined, part: undefined };
  return text ? { text: text.length <= 200 ? text : hasTable(text) ? cutText(text, 0, 200).text : `${text.slice(0, 200)}…`, ...(part ? { part } : {}) } : {};
}

/** The cited provision and the ones around it: its own parts, or the articles that share its number. */
function provisionsFor(index: SearchIndex, jump: SearchJump, limit: number, day?: string): EngineProvision[] {
  const units = index.units(jump.act);
  if (!units) return [];
  const short = index.acts.find((a) => a.slug === jump.act)?.short ?? jump.act;
  const at = units.list.findIndex(([slug]) => slug === jump.slug);
  if (at < 0) return [];
  const rows: number[] = [at];
  // Its parts (ал., т.), then for an article its lettered siblings (чл. 189а, 189б …).
  for (let i = at + 1; i < units.list.length && rows.length < limit; i++) {
    if (!units.list[i]![0].startsWith(`${jump.slug}/`)) break;
    if (units.list[i]![0].split("/").length === jump.slug.split("/").length + 1) rows.push(i);
  }
  const art = /^chl-(\d+)[a-z]*$/.exec(jump.slug);
  if (art && rows.length < limit) {
    const sib = new RegExp(`^chl-${art[1]}[a-z]+\\d*$`);
    for (let i = 0; i < units.list.length && rows.length < limit; i++) if (i !== at && sib.test(units.list[i]![0])) rows.push(i);
  }
  return rows.map((i, k) => {
    const [slug, label, heading] = units.list[i]!;
    const id = units.first + i;
    const d = k === 0 || !(index.meta.flags[id]! & LIVE) ? index.doc(id) : undefined;
    return { act: jump.act, short, slug, label, ...(heading ? { heading } : {}), ...(k === 0 ? startOf(index, id, d!, day) : {}), ...(d?.status ? { status: d.status } : {}) };
  });
}

/** „чл. 189з“ with no act: the article in the acts that have it, the most cited first. */
function anywhere(index: SearchIndex, q: string, limit: number, day?: string): EngineProvision[] {
  const path = parseBarePath(q);
  if (!path) return [];
  const { articles, cites, flags } = index.meta;
  const article = path.slice(0, path.findIndex((s) => s.t === "art" || s.t === "sec") + 1);
  const automatic = new Set(index.acts.filter((a) => a.automatic).map((a) => a.slug));
  const slug = pathSlug(article);
  const actOf = (id: number) => {
    let lo = 0;
    let hi = index.firsts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (index.firsts[mid]![1] <= id) lo = mid;
      else hi = mid - 1;
    }
    return index.firsts[lo]![0];
  };
  const worth = (id: number) => (flags[id]! & LIVE ? 1000 : 0) + (automatic.has(actOf(id)) ? 0 : 20) + (CORE_ACTS.has(actOf(id)) ? 300 : 0) + Math.min(250, cites[id]!);
  return [...(Object.hasOwn(articles, slug) ? articles[slug]! : [])]
    .sort((a, b) => worth(b) - worth(a) || a - b)
    .slice(0, limit)
    .map((id) => {
      const d = index.doc(id);
      return { act: d.act, short: d.short, slug: d.slug, label: d.label, ...(d.heading ? { heading: d.heading } : {}), ...startOf(index, id, d, day), ...(d.status ? { status: d.status } : {}) };
    });
}

/** While „чл. 45 зз“ is typed: the same provision of the acts whose abbreviation goes on, „ЗЗД“ … */
function longerActs(index: SearchIndex, q: string, jump: SearchJump): EngineProvision[] {
  const typed = fold(/[\p{L}]+$/u.exec(q)?.[0] ?? "");
  if (typed.length < 2 || !jump.exact) return [];
  const out: EngineProvision[] = [];
  for (const a of [...index.acts].sort((x, y) => Number(CORE_ACTS.has(y.slug)) - Number(CORE_ACTS.has(x.slug)) || x.short.length - y.short.length)) {
    if (out.length >= 3) break;
    if (a.slug === jump.act || a.automatic || !fold(a.short).startsWith(typed)) continue;
    const u = index.units(a.slug)?.list.find(([s]) => s === jump.slug);
    if (u) out.push({ act: a.slug, short: a.short, slug: u[0], label: u[1], ...(u[2] ? { heading: u[2] } : {}) });
  }
  return out;
}

/** How much of a query the index knows: the share of its letters in words it has, 0–1. */
function known(index: SearchIndex, q: string, prefix: boolean): number {
  const words = fold(q).match(/[\p{L}\d]+/gu) ?? [];
  const vocab = index.vocabulary();
  let have = 0;
  let all = 0;
  words.forEach((w, i) => {
    if (/^\d+$/.test(w)) return;
    all += w.length;
    const s = stem(w);
    const last = prefix && i === words.length - 1 && w.length > 2;
    if (index.df(s) > 2 || (last && ((r) => r[1] - r[0] > 2)(prefixRange(vocab, w))) || /^(?:чл|ал|т|пар|дв|бр|на|в|и|от|за|по|\d+[а-я])$/u.test(w) || (w.length > 1 && index.acts.some((a) => fold(a.short) === w || a.slug === w))) have += w.length;
  });
  return all ? have / all : 0;
}

/** The query as it was meant, when it was typed with another keyboard layout on. */
function relayout(index: SearchIndex, q: string, prefix: boolean): string | undefined {
  const readings = layoutReadings(q);
  if (!readings.length || parseBarePath(q) || citationJump(index, q)) return undefined;
  const now = Math.max(known(index, q, prefix), known(index, toCyrillic(q), prefix));
  if (now > 0.6) return undefined;
  const best = readings.map((r) => [r, known(index, r, prefix)] as const).sort((a, b) => b[1] - a[1])[0]!;
  return best[1] >= 0.85 && best[1] - now >= 0.4 && (q.trim().length > 3 || citationJump(index, best[0]) || matchActs(index.acts, best[0], 1)[0]?.by === "short") ? best[0] : undefined;
}

const nameKey = (title: string) => terms(title).join(" ");

/** Acts asked for by name or abbreviation that the corpus does not have. */
function outsideOf(ctx: EngineContext, q: string): EngineOutside[] {
  const text = ` ${fold(/[a-z]/i.test(q) ? toCyrillic(q) : q).replace(/[^\p{L}\d]+/gu, " ").trim()} `;
  const out: EngineOutside[] = [];
  const have = new Set(ctx.index.acts.map((a) => nameKey(a.title)));
  // An act added to the corpus since is no longer outside it.
  for (const o of OUTSIDE) if (!have.has(nameKey(o.title)) && ([o.short, o.title, ...o.names].some((n) => text.includes(` ${fold(n).replace(/[^\p{L}\d]+/gu, " ")} `)))) out.push({ short: o.short, title: o.title, reason: "not-covered" });
  const asked = terms(text);
  for (const h of ctx.heldBack?.() ?? []) {
    const name = terms(h.title).filter((w) => w.length > 2);
    if (text.includes(` ${fold(h.short)} `) || (asked.length > 1 && asked.filter((w) => w.length > 2).every((w) => name.includes(w)) && asked.filter((w) => name.includes(w)).length >= Math.min(3, name.length))) out.push({ short: h.short, title: h.title, reason: "held-back" });
  }
  return out;
}

const ACT_WORD = /(?<!\p{L})(?:закон|кодекс|конституци|правилник|наредб)/iu;
/** „давност от“, „глоба в“ before the act's name: the preposition goes with the name. */
const bareEnd = (s: string) => s.replace(/[\s,]+(?:в|във|от|на|по|съгласно|според)\s*$/iu, "");

/**
 * An act named at the start or the end with words around it: by its abbreviation („ЗДвП глоба“,
 * „давност в ЗЗД“) or in full („неустойка Търговски закон“, „отпуск от Кодекса на труда“).
 */
function scoped(acts: readonly ActEntry[], q: string): { act: ActEntry; rest: string } | undefined {
  const words = q.trim().split(/\s+/);
  if (words.length < 2) return undefined;
  for (const [word, rest] of [
    [words[0]!, words.slice(1).join(" ")],
    [words.at(-1)!, words.slice(0, -1).join(" ")],
  ] as const) {
    const m = matchActs(acts, word, 1)[0];
    if (m && (m.by === "short" || m.by === "slug") && /\p{L}{2}/u.test(rest)) return { act: m.act, rest: bareEnd(rest) };
  }
  if (ACT_WORD.test(q) && !resolveAct(acts, q))
    for (let k = Math.min(words.length - 1, 12); k >= 2; k--)
      for (const [name, rest] of [
        [words.slice(-k).join(" "), words.slice(0, -k).join(" ")],
        [words.slice(0, k).join(" "), words.slice(k).join(" ")],
      ] as const) {
        if (!ACT_WORD.test(name) || ACT_WORD.test(rest) || !/\p{L}{3}/u.test(rest) || /^(?:за|на|в|от|и)$/iu.test(name.split(" ").at(-1)!)) continue;
        const act = resolveAct(acts, name);
        if (act) return { act, rest: bareEnd(rest) };
      }
  return undefined;
}

const EMPTY: SearchResult = { query: "", hits: [], total: 0, inActs: [] };

/** Search everything at once. Groups other than the hits come only with the first page. */
export function searchAll(ctx: EngineContext, query: string, opts: EngineOptions = {}): EngineResult {
  const { index } = ctx;
  const limit = opts.limit ?? 20;
  const offset = opts.offset ?? 0;
  const prefix = !!opts.prefix;
  const typed = cleanQuery(query);
  const out: EngineResult = { query: typed.trim(), acts: [], provisions: [], findings: [], hits: [], total: 0 };
  if (!/[\p{L}\d§]/u.test(typed)) return out;
  const first = offset === 0;
  const few = prefix ? 5 : 8;
  const show = (fs: Finding[], n: number) => {
    out.findings = fs.slice(0, n).map(findingOf);
    if (fs.length > out.findings.length) out.findingsTotal = fs.length;
  };

  // An address or an id of this site.
  const link = siteLink(typed) ?? (/^\s*[a-z0-9-]+--[a-z0-9-]+\s*$/i.test(typed) ? { finding: typed.trim().toLowerCase() } : undefined);
  if (link?.finding) {
    const f = ctx.findings().find((x) => x.id === link.finding);
    if (f) {
      show([f], 1);
      out.top = "finding";
      return out;
    }
  }
  const linked = link?.act ? index.acts.find((a) => a.slug === link.act) : undefined;
  if (linked) {
    const unit = link!.slug ? index.units(linked.slug)?.list.find(([s]) => s === link!.slug) : undefined;
    if (unit) {
      out.jump = { act: linked.slug, slug: unit[0], label: `${unit[1]} от ${linked.short}`, ...(unit[2] ? { heading: unit[2] } : {}), exact: true };
      out.provisions = provisionsFor(index, out.jump, few, out.day);
      show(findingsFor(ctx.findings(), "", out.jump, undefined), prefix ? 3 : 5);
    } else out.acts = [asAct(linked)];
    out.top = unit ? "jump" : "act";
    return out;
  }

  let q = typed;
  const meant = relayout(index, q, prefix);
  if (meant) {
    q = meant;
    out.understood = meant.trim();
    out.layout = true;
  }

  // An issue of Държавен вестник, alone or beside an act.
  const issue = takeIssue(q);
  if (issue) {
    const known = ctx.issues?.().get(`${issue.year}-${issue.number}`);
    const act = issue.rest ? matchActs(index.acts, issue.rest, 1)[0] : undefined;
    if (!issue.rest || (act && act.score >= 60)) {
      const entry = new Map(index.acts.map((a) => [a.slug, a]));
      out.issue = {
        year: issue.year,
        number: issue.number,
        ...(known ? { date: known.dv.date } : {}),
        acts: (known?.acts ?? [])
          .filter((x) => entry.has(x.act) && (!act || x.act === act.act.slug))
          .map((x) => ({ slug: x.act, short: entry.get(x.act)!.short, title: entry.get(x.act)!.title, change: x.change })),
      };
      if (act) out.acts = [asAct(act.act)];
      if (out.issue.acts.length) out.top = "issue";
      return out;
    }
  }

  // A day: kept only when the rest names a provision or an act.
  const dated = opts.day ? undefined : takeDay(q);
  let day = opts.day;
  if (day) out.day = day;
  if (dated?.rest) {
    const m = matchActs(index.acts, dated.rest, 1)[0];
    if (citationJump(index, dated.rest) || (m && (m.by === "short" || m.by === "slug" || (dated.explicit && m.score >= 60)))) {
      q = dated.rest;
      out.day = dated.day;
    } else if (dated.asOf && /\p{L}{3}/u.test(dated.rest)) {
      // „погасителна давност към 1.1.2015“: the texts of that day.
      q = dated.rest;
      day = out.day = dated.day;
    }
  }

  const about = takeProblems(q);
  if (about) {
    const m = matchActs(index.acts, about, 1)[0];
    if (citationJump(index, about) || (m && m.score >= 60)) q = about;
  }

  if (first) {
    const outside = outsideOf(ctx, q);
    if (outside.length) out.outside = outside;
  }
  const filter: Filter | undefined =
    opts.acts?.length || opts.kinds?.length || opts.live !== undefined || opts.problems
      ? {
          ...(opts.acts?.length || opts.kinds?.length
            ? { acts: new Set(index.acts.filter((a) => (!opts.acts?.length || opts.acts.includes(a.slug)) && (!opts.kinds?.length || opts.kinds.includes(a.kind ?? ""))).map((a) => a.slug)) }
            : {}),
          ...(opts.live !== undefined ? { live: opts.live } : {}),
          ...(opts.problems ? { articles: { name: "problems", ids: articlesWithProblems(index, ctx.findings()) } } : {}),
        }
      : undefined;
  const text = { prefix, ...(filter ? { filter } : {}), ...(opts.group ? { group: opts.group } : {}), ...(day ?? out.day ? { day: (day ?? out.day)! } : {}) };

  let jump = citationJump(index, q);
  // „чл. 79 ЗС“: not the act of the corpus that happens to have the same letters.
  if (jump && !jump.exact && out.outside?.some((o) => fold(o.short) === fold(index.acts.find((a) => a.slug === jump!.act)?.short ?? ""))) jump = undefined;
  const bare = jump || !first ? [] : anywhere(index, q, few, out.day);
  // An amending act's §: not in the corpus; what it amends is.
  const amended = AMENDING.test(q) && /\d/.test(q) ? matchActs(index.acts, q.replace(/^.*(?:изменение(?:\s+и\s+допълнение)?|(?<![а-я])зи?д)(?:\s+на)?/iu, ""), 1)[0] : undefined;

  const scope = jump || amended || bare.length ? undefined : scoped(index.acts, q);
  let r: SearchResult = EMPTY;
  if (!jump && !bare.length && !amended && !(out.outside && parseBarePath(q.replace(/\s+(?:от\s+)?(?:зс|закона?)(?![а-я]).*$/iu, "")))) {
    r = search(index, scope ? scope.rest : q, limit, offset, { ...text, ...(scope ? { within: scope.act.slug } : {}) });
    if (scope && r.total) out.within = { act: scope.act.slug, short: scope.act.short };
    else if (scope) r = search(index, q, limit, offset, text);
  }
  const problems = problemsOf(ctx.findings());
  const counted = (h: SearchHit) => {
    const n = problems.get(articleKey(h.act, h.slug));
    return n ? { ...h, problems: n } : h;
  };
  out.hits = r.hits.map(counted);
  if (r.alsoHits) out.alsoHits = r.alsoHits.map(counted);
  out.total = r.total;
  if (r.inActs.length) out.inActs = r.inActs;
  if (jump) out.jump = jump;
  if (r.understood && !out.understood) out.understood = r.understood;
  if (r.partial) out.partial = true;
  if (r.also?.length) out.also = r.also;
  if (r.later?.length) out.later = r.later;
  if (!first) return out;

  const acts = jump || bare.length ? [] : amended ? [amended] : matchActs(index.acts, q, few);
  out.acts = acts.map((m) => asAct(m.act));
  // A query that is an act's name or abbreviation and nothing else.
  const named = acts[0] && (acts[0].score >= 88 || (about && acts[0].score >= 60)) ? acts[0].act : undefined;
  if (r.suggestion && !named && !(acts[0] && acts[0].score >= 60)) out.suggestion = r.suggestion;
  if (jump) out.provisions = [...provisionsFor(index, jump, prefix ? 4 : 8, out.day), ...(prefix ? longerActs(index, q, jump) : [])];
  else if (bare.length) out.provisions = bare;
  if (jump?.exact) out.top = "jump";
  else if (acts[0] && (acts[0].by === "short" || acts[0].by === "slug") && !amended) out.top = "act";
  if (!bare.length) show(findingsFor(ctx.findings(), q, jump, named ?? scope?.act), prefix ? 3 : 5);
  return out;
}
