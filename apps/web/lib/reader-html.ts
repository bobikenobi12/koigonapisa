// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Finding, Unit, Version } from "@murtvi/schema";
import { bareAmender, issueKey } from "@/lib/legal/changes";
import { citeState, worstFirst } from "@/lib/legal/cite-state";
import { inOrder } from "@/lib/legal/doc-order";
import { splitRuns } from "@/lib/legal/highlight";
import { latinLookalikes } from "@/lib/legal/homoglyph";
import { refMarkAt } from "@/lib/legal/ref-mark";
import { citingSlug, unitHref, withoutIssue } from "@/lib/legal/second-unit";
import { fullRows, headLayout, sliceRuns, tableWidth, textBlocks, versionText, type Cell, type LawTable } from "@/lib/legal/text-table";
import { findingActiveAt, referenceLiveAt, versionAt } from "@/lib/legal/timeline";
import { groupProblems, shortLabel } from "@/lib/problem";
import { isDivision, markerOf } from "@/lib/provision-text";
import { toneOf, type UiState } from "@/lib/ui/state";
import { targetHrefs, targetsFor } from "@/lib/view";

/**
 * The text of an act on a day as one HTML string (#42). Rendered as React elements, the ~3,000
 * paragraphs of a code were serialized twice (HTML and the RSC payload, 1.68 MB of 2.89 MB for
 * ГПК) and hydrated node by node. As a string they go into the payload once, compactly, and
 * React hydrates a single element. The parts of the design system used here are drawn by hand and
 * must stay as components/ui draws them: a citation (CiteLink, `k-cite`), a cell of the „Кой го
 * написа“ column (BlameCell, `k-blame`) and a table in the text (LawTable, `k-lawt`); the rest is components/act/act-text.css (`at-*`).
 */

// Attributes are single-quoted: a `"` in the payload is escaped twice over (JSON inside a JS
// string), a `'` not at all.
const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;" };
export const esc = (s: string) => s.replace(/[&<>']/g, (c) => ESC[c]!);

const key = (r: { act: string; slug: string }) => `${r.act}/${r.slug}`;

const DIVISIONS = new Set(["part", "division", "chapter", "section"]);

export type Zone = "dr" | "pr" | "zr" | "pzr" | "pdr" | "dzr" | "annex";

export interface ReaderLabels {
  repealed: string;
  voided: string;
  /** The word of a state, as in `ui.state.*`. */
  state: (state: UiState) => string;
  tier: (tier: Finding["tier"]) => string;
  kind: (kind: Finding["kind"]) => string;
  /** „и още 4“ */
  more: (count: number) => string;
  /** Said before the ДВ issue, for a screen reader. */
  wrote: string;
  /** For a provision that nobody has changed. */
  original: string;
  /** For the official text we start from; the issue it is up to stands under it. */
  seed: string;
  zone: (zone: Zone) => string;
  /** The name of a table in the text of a provision. */
  table: (label: string) => string;
  /** Over a table that is moved sideways. */
  tableHint: string;
}

/** The markup of components/ui/law-text.tsx LawTable, as a string. */
function tableHtml(table: LawTable, text: string, draw: (from: number, to: number) => string, label: string, labels: ReaderLabels): string {
  const { head } = table;
  const filled = table.rows.map((r) => r.map((c) => c.start < c.end));
  const cols = table.rows[0]!.length;
  const caption = esc(labels.table(label));
  const full = fullRows(table, text);
  const width = tableWidth(table.rows.map((r) => r.map((c) => text.slice(c.start, c.end))), head, full);
  const cell = (tag: string, c: Cell) => `<${tag}>${draw(c.start, c.end)}</${tag.split(" ")[0]}>`;
  return (
    `<div class='k-lawt'${width ? ` data-cols='${Math.min(cols, 6)}' style='--k-lawt-w:${width}em'` : ""}><p class='k-lawt__hint' aria-hidden='true'>${esc(labels.tableHint)}</p>` +
    `<div class='k-lawt__box'${width ? ` role='group' aria-label='${caption}' tabindex='0'` : ""}><table class='k-table'><caption class='sr-only'>${caption}</caption>` +
    (head
      ? `<thead>${headLayout(filled.slice(0, head))
          .map(
            (row, i) =>
              `<tr>${row
                .map((x) => {
                  const span = `${x.cols > 1 ? ` colspan='${x.cols}'` : ""}${x.rows > 1 ? ` rowspan='${x.rows}'` : ""}`;
                  return filled[i]![x.col] ? cell(`th scope='${x.cols > 1 ? "colgroup" : "col"}'${span}`, table.rows[i]![x.col]!) : `<td${span}></td>`;
                })
                .join("")}</tr>`,
          )
          .join("")}</thead>`
      : "") +
    `<tbody>${table.rows
      .slice(head)
      .map((r, k) => `<tr>${full.includes(k + head) ? cell(`th scope='row' colspan='${cols}'`, r[0]!) : r.map((c, i) => cell(i ? "td" : "th scope='row'", c)).join("")}</tr>`)
      .join("")}</tbody></table></div></div>`
  );
}

/** A unit the reader shows on `day`, in document order. */
export interface Shown {
  unit: Unit;
  structure: boolean;
}

const shownOn = new WeakMap<Act["units"], { day: string; shown: Shown[] }>();

export function shownUnits(act: Pick<Act, "units">, day: string): Shown[] {
  const kept = shownOn.get(act.units);
  if (kept?.day === day) return kept.shown;
  const shown: Shown[] = [];
  for (const u of inOrder(act)) {
    const v = versionAt(u, day);
    const structure = isDivision(u);
    if (structure ? !v && !u.heading : !v || v.status === "pending") continue;
    shown.push({ unit: u, structure });
  }
  shownOn.set(act.units, { day, shown });
  return shown;
}

/** One page of a long act: shown units [start, end), named by its first heading and articles. */
export interface ReaderPage {
  start: number;
  end: number;
  heading?: string;
  first?: string;
  last?: string;
}

/** Provisions per page; an act at most 1.5 times this is one page. */
export const PAGE_UNITS = 220;

/** Which of the act's last parts a unit is in: „ДР“, „ПЗР“ …, an annex, or none. */
export const zoneOf = (u: Unit): Zone | "" => (u.path[0]!.t === "annex" ? "annex" : ((u.path[0]!.zone as Zone | undefined) ?? ""));
const isArticle = (u: Unit) => u.path.length > 0 && ["art", "sec"].includes(u.path.at(-1)!.t);
/** „чл. 5“, „§ 6“: the article a unit is in, without the name of the zone. */
export const articleLabel = (u: Unit) => u.path.find((s) => s.t === "art" || s.t === "sec") && bareNumber(u.label.split(", ")[0]!);
/** The zone is said by the heading above: „§ 6 от ПЗР“ → „§ 6“. */
export const bareNumber = (label: string) => withoutIssue(label).replace(/ от (?:ДР|ПР|ЗР|ПЗР|ПДР|ДЗР)$/u, "");

/**
 * Split a long act into pages of about `limit` shown units, breaking only before a heading
 * (част, раздел, глава) or where the supplementary provisions begin, so a page never starts
 * inside an article. A short act is one page. A chapter longer than a page breaks before an article.
 */
export function readerPages(shown: Shown[], limit = PAGE_UNITS): ReaderPage[] {
  const cuts = [0];
  if (shown.length > limit * 1.5) {
    let since = 0;
    for (let i = 1; i < shown.length; i++) {
      const { unit, structure } = shown[i]!;
      const breakable = structure || zoneOf(unit) !== zoneOf(shown[i - 1]!.unit) || (i - since >= limit * 1.2 && isArticle(unit));
      if (breakable && i - since >= limit && shown.length - i >= limit / 3) {
        cuts.push(i);
        since = i;
      }
    }
  }
  return cuts.map((start, k) => {
    const end = cuts[k + 1] ?? shown.length;
    const slice = shown.slice(start, end);
    const h = slice.find((x) => x.structure)?.unit;
    const arts = slice.map((x) => articleLabel(x.unit)).filter((x): x is string => Boolean(x));
    return {
      start,
      end,
      ...(h ? { heading: [h.label, h.heading].filter(Boolean).join(" ") } : {}),
      ...(arts.length ? { first: arts[0], last: arts.at(-1) } : {}),
    };
  });
}

/** „чл. 1 – чл. 124“, or the page's first heading when it holds no articles. */
export function partName(p: ReaderPage, i: number): string {
  if (p.first && p.last) return p.first === p.last ? p.first : `${p.first} – ${p.last}`;
  return p.heading ?? String(i + 1);
}

/** The number as the law prints it: „Чл. 5.“, „(2)“, „1.“, „а)“ (lib/provision-text.ts markerOf). Anything else keeps its label. */
export function numberOf(u: Pick<Unit, "label" | "path">): string {
  const marker = markerOf(u.path);
  if (marker) return marker;
  const last = bareNumber(u.label.split(", ").at(-1)!);
  return /^чл\. /u.test(last) ? `Ч${last.slice(1)}.` : /^§ /u.test(last) ? `${last}.` : last;
}

/** The diamonds of components/ui/icon.tsx (`t-*`): how sure we are of a problem. */
const DIAMOND = "M12 2.5 21.5 12 12 21.5 2.5 12z";
const TIER_ICON: Record<Finding["tier"], string> = {
  proven: `<path d='${DIAMOND}' fill='currentColor'/><path d='m8.3 12.2 2.6 2.5 4.7-5' stroke='var(--paper)' stroke-width='2'/>`,
  probable: `<path d='${DIAMOND}'/><path d='M12 2.5v19L2.5 12z' fill='currentColor'/>`,
  signal: `<path d='${DIAMOND}' stroke-dasharray='3.2 2.6'/>`,
};

/** Every problem of the act that holds on `day`, by the provision its words are in. */
export function problemsOn(act: Act, day: string): Map<string, Finding[]> {
  const refs = new Map(act.references.map((r) => [r.id, r]));
  const targets = targetsFor(act.findings);
  const out = new Map<string, Finding[]>();
  for (const f of act.findings) {
    if (!findingActiveAt(f, refs.get(f.reference), targets[key(f.tgt)], day)) continue;
    const ref = refs.get(f.reference);
    const at = (ref && citingSlug(act.units, ref, day)) ?? f.src.slug;
    const list = out.get(at);
    if (list) list.push(f);
    else out.set(at, [f]);
  }
  return out;
}

/** How new an issue is among those that changed the act: 4 the newest quarter (lib/ui/blame.ts ageOf, once per act). */
const ages = new WeakMap<Act, Map<string, number>>();
function agesOf(act: Act): Map<string, number> {
  const kept = ages.get(act);
  if (kept) return kept;
  const days = [...new Set(act.units.flatMap((u) => u.versions.flatMap((v) => (v.cause.dv ? [v.cause.dv.date] : []))))].sort();
  const out = new Map(days.map((d, i) => [d, days.length < 2 ? 1 : 1 + Math.min(3, Math.floor((i / (days.length - 1)) * 3.999))]));
  ages.set(act, out);
  return out;
}

export interface ReaderOptions {
  day: string;
  prefix: string;
  slug: string;
  labels: ReaderLabels;
  /** The units of this page; all of the text when left out. */
  units?: Shown[];
}

export function readerHtml(act: Act, { day, prefix, slug, labels, units }: ReaderOptions, asOf: string): string {
  const dayQuery = day === asOf ? "" : `?den=${day}`;
  const base = `${prefix}/akt/${slug}`;
  const list = units ?? shownUnits(act, day);
  const here = new Set(list.map((x) => x.unit.slug));
  const refsBySrc = new Map<string, typeof act.references>();
  for (const r of act.references) {
    if (!referenceLiveAt(r, day)) continue;
    const at = citingSlug(act.units, r, day);
    if (at === undefined || !here.has(at)) continue;
    const of = refsBySrc.get(at);
    if (of) of.push(r);
    else refsBySrc.set(at, [r]);
  }
  const cited = [...refsBySrc.values()].flat();
  // On a past day, or without a certificate, a reference works only if its target was in force: read
  // the cited units too. On the data's day the certificate has already said it.
  const judged = day === asOf && cited.every((r) => r.kernel);
  const targets = targetsFor(judged ? act.findings : [...act.findings, ...cited]);
  const hrefs = targetHrefs(cited);
  const findings = new Map<string, Finding[]>();
  for (const f of act.findings) findings.set(f.reference, [...(findings.get(f.reference) ?? []), f]);
  const problems = problemsOn(act, day);
  const age = agesOf(act);
  const depthOf = (u: Unit) => (zoneOf(u) === "annex" ? u.path.length : u.path.filter((s) => !DIVISIONS.has(s.t)).length) - 1;
  // an annex that is a table: a cell (`pril/t-5/kol-6`) is labelled by its column's name, the
  // column's own unit (`pril/kol-6`), and keeps its lines (paragraphs, values of sub-rows)
  const bySlug = new Map(act.units.map((u) => [u.slug, u]));
  const columnName = (u: Unit): string | undefined => {
    const last = u.path.at(-1)!;
    if (last.t !== "col" || u.path.length < 3) return undefined;
    const col = bySlug.get(`${u.slug.split("/")[0]}/kol-${u.slug.split("/").at(-1)!.slice(4)}`);
    return col ? (versionAt(col, day)?.text ?? undefined) : undefined;
  };

  /** Who wrote the line. Said once for lines one after another in an article; then only the stripe goes on. */
  let wrote = "";
  const blame = (u: Unit, v: Version): string => {
    const { type, dv, by } = v.cause;
    const dead = v.status === "repealed" || v.status === "voided";
    const tone = dead ? " data-tone='dead'" : "";
    const stripe = type === "seed" || !dv ? 1 : (age.get(dv.date) ?? 1);
    const who = by ? bareAmender(by.label) : (v.cause.ruling ?? (type === "enacted" ? labels.original : ""));
    const said = `${dv ? issueKey(dv) : ""}|${type === "seed" ? `${type} ${who}` : who}|${tone}`;
    const same = said === wrote;
    wrote = said;
    if (same) return `<div class='k-blame' data-age='${stripe}'${tone} data-same='true' aria-hidden='true'></div>`;
    const issue = dv ? `ДВ, бр. ${dv.number}/${dv.year}` : "";
    const words = type === "seed" ? `<b>${esc(labels.seed)}</b>${issue ? `<span>${issue}</span>` : ""}${who ? `<span>${esc(who)}</span>` : ""}` : `<span class='sr-only'>${esc(labels.wrote)} </span><b>${issue || esc(who)}</b>${issue && who ? `<span>${esc(who)}</span>` : ""}`;
    // the act's first text is not a change: nothing to compare it with
    const link = dv && dv.number && type !== "seed" && type !== "enacted";
    return link
      ? `<a class='k-blame' data-age='${stripe}'${tone} href='${base}/izmenenia/${issueKey(dv)}#${esc(u.slug)}'>${words}</a>`
      : `<div class='k-blame' data-age='${stripe}'${tone}>${words}</div>`;
  };

  const note = (u: Unit): string => {
    const mine = problems.get(u.slug);
    if (!mine) return "";
    const rows = groupProblems(mine).map(({ first: f, items }) => {
      const what = `${shortLabel(f.tgt.label, act.summary.short ?? "")}: ${labels.kind(f.kind).toLowerCase()}`;
      return `<p><span class='k-tier'><svg class='k-i' viewBox='0 0 24 24' aria-hidden='true'>${TIER_ICON[f.tier]}</svg><span>${esc(labels.tier(f.tier))}</span></span> <a class='k-link' href='${prefix}/nahodka/${esc(f.id)}${dayQuery}'>${esc(what)}</a>${items.length > 1 ? ` ${esc(labels.more(items.length - 1))}` : ""}</p>`;
    });
    return `<aside class='at-note'>${rows.join("")}</aside>`;
  };

  const out: string[] = [];
  /** Rows since the last heading, for the height the browser reserves before it draws them. */
  let rows: string[] = [];
  let chars = 0;
  let title = "";
  const close = () => {
    if (title || rows.length) out.push(`<section class='at-s' style='--n:${rows.length};--c:${Math.ceil(chars / 100)}'>${title}${rows.join("")}</section>`);
    rows = [];
    chars = 0;
    title = "";
  };
  let zone: Zone | "" = "";
  let chapter = false;
  for (const { unit: u, structure } of list) {
    const v = versionAt(u, day);
    const kind = u.path.at(-1)!.t;
    const id = esc(u.slug);
    const z = zoneOf(u);
    if (z !== zone) {
      zone = z;
      wrote = "";
      if (z && z !== "annex") {
        close();
        title = `<h3 id='${z}' class='at-h'><b>${esc(labels.zone(z))}</b></h3>`;
        chapter = true;
      }
    }
    if (structure) {
      // two headings one after another (част, глава) stand in one block
      if (rows.length) close();
      wrote = "";
      // „глава втора, раздел I“: the chapter has just been said
      const name = u.label.split(", ").at(-1)!;
      const h = kind === "section" && chapter ? "h4" : "h3";
      if (h === "h3") chapter = true;
      title += `<${h} id='${id}' class='at-h'><span>${esc(name)}</span> <b>${esc(latinLookalikes(u.heading ?? ""))}</b></${h}>`;
      continue;
    }
    if (!v) continue;
    const depth = Math.min(4, Math.max(0, depthOf(u)));
    const article = kind === "art" || kind === "sec" || depth === 0;
    if (article) wrote = "";
    const colName = columnName(u);
    const tip = colName ?? u.label;
    const number = `<a class='at-n' href='${esc(`${prefix}${unitHref(slug, u.slug, dayQuery)}`)}' title='${esc(tip)}'>${esc(numberOf(u))}</a>`;
    const cls = `at-r${article ? " at-a" : ""}${depth ? ` at-${depth}` : ""}`;
    if (v.status === "repealed" || v.status === "voided") {
      const word = v.status === "repealed" ? labels.repealed : labels.voided;
      rows.push(`<div id='${id}' class='${cls} at-x'>${blame(u, v)}<p class='at-t'>${number} (${esc(word)})</p>${note(u)}</div>`);
      continue;
    }
    const txt = kind === "col" ? (s: string) => esc(s).replace(/\n/g, "<br>") : esc;
    const refs = refsBySrc.get(u.slug) ?? [];
    const text = versionText(v) ?? "";
    const runs = splitRuns(
      text,
      worstFirst(refs.map((r) => ({ ref: r, ...refMarkAt(r, findings.get(r.id) ?? [], targets[key(r.tgt)], day, asOf) }))).map((m) => ({
        quote: m.ref.quote,
        hint: m.ref.start !== undefined && m.ref.end !== undefined ? { start: m.ref.start, end: m.ref.end } : undefined,
        mark: m,
      })),
    );
    let body = number;
    if (u.heading && isArticle(u)) body += ` <b>${esc(u.heading)}</b>`;
    if (v.text) body += " ";
    chars += v.text?.length ?? 0;
    const draw = (from: number, to: number) => {
      let html = "";
      for (const run of sliceRuns(runs, from, to)) {
        if (!run.mark) {
          html += txt(run.text);
          continue;
        }
        const { ref, mark, finding } = run.mark;
        const state = citeState(mark, finding);
        const target = hrefs[key(ref.tgt)];
        // where the words lead; when there is nothing there, to the page that says so
        const href = target ? `${prefix}${target}${dayQuery}` : finding ? `${prefix}/nahodka/${finding.id}${dayQuery}` : undefined;
        const said = state && state !== "live" ? `<span class='sr-only'> (${esc(labels.state(state))})</span>` : "";
        const attrs = `class='k-cite' data-tone='${state ? toneOf(state) : "none"}'`;
        html += href ? `<a href='${esc(href)}' ${attrs} data-inspect='${esc(ref.id)}'>${txt(run.text)}${said}</a>` : `<span ${attrs}>${txt(run.text)}${said}</span>`;
      }
      return html;
    };
    const blocks = textBlocks(text);
    body += blocks.map((b) => (b.kind === "prose" ? draw(b.start, b.end) : tableHtml(b, text, draw, u.label, labels))).join("");
    // a table cannot stand in a paragraph
    const box = blocks.some((b) => b.kind === "table") ? "div" : "p";
    // an article whose text is in its paragraphs is only its number and name: nobody to name beside it
    rows.push(`<div id='${id}' class='${cls}'>${v.text ? blame(u, v) : "<div></div>"}<${box} class='at-t'>${body}</${box}>${note(u)}</div>`);
  }
  close();
  return out.join("");
}

/** The parts of an act's text on a day, and which one a provision is in. Kept for the last day asked for. */
const layouts = new WeakMap<Act, Map<string, ReaderLayout>>();
export interface ReaderLayout {
  shown: Shown[];
  pages: ReaderPage[];
  /** Unit slug → its part, from 1. */
  partOf: Map<string, number>;
}

export function readerLayout(act: Act, day: string): ReaderLayout {
  // Thousands of provision pages ask about the same act and day while prerendering.
  let byDay = layouts.get(act);
  if (!byDay) layouts.set(act, (byDay = new Map()));
  let layout = byDay.get(day);
  if (!layout) {
    const shown = shownUnits(act, day);
    const pages = readerPages(shown);
    const partOf = new Map<string, number>();
    pages.forEach((p, i) => {
      for (let k = p.start; k < p.end; k++) partOf.set(shown[k]!.unit.slug, i + 1);
    });
    layout = { shown, pages, partOf };
    // a visitor may walk through hundreds of days: keep the last few
    if (byDay.size >= 4) byDay.delete(byDay.keys().next().value!);
    byDay.set(day, layout);
  }
  return layout;
}

/** The address of a part of the text; `anchor`: a provision in it. */
export function partHref(slug: string, { day, asOf, part, anchor }: { day: string; asOf: string; part?: number | "vsichki"; anchor?: string }): string {
  const q = [...(day === asOf ? [] : [`den=${day}`]), ...(part && part !== 1 ? [`chast=${part}`] : [])].join("&");
  return `/akt/${slug}${q ? `?${q}` : ""}${anchor ? `#${anchor}` : ""}`;
}

/** Where a provision stands in the act's text on `day`. `asOf`: the data's day; the link carries `?den=` for any other. */
export function readerHrefOf(act: Act, day: string, slug: string, asOf = day): string {
  const { partOf } = readerLayout(act, day);
  let at = slug;
  // not shown on its own (pending): its nearest shown ancestor
  while (!partOf.has(at) && at.includes("/")) at = at.slice(0, at.lastIndexOf("/"));
  const part = partOf.get(at);
  return partHref(act.summary.slug, { day, asOf, part, ...(part ? { anchor: at } : {}) });
}
