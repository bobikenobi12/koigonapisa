// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Which problems the home page shows, and what it calls them. By rule, never by hand, so a new export
 * chooses again by itself:
 *
 * - only acts the figures count (lib/curation.ts), never „За проверка“, never one our own check of ДВ rejected;
 * - only citations in the articles of the act: a § of the final provisions says little to a stranger;
 * - the lead: first a rule the Constitutional Court struck down, first of all when the citing text was
 *   written after the ruling; then the first whose two texts can be read whole;
 * - the short list: one problem of each other kind, each from another act, the act with the shortest
 *   name first (Семеен кодекс, Закон за здравето: the ones people know by name).
 *
 * The day a problem began plays no part: for some it is only where our history begins. Pure.
 */

import type { ActSummary, DefectKind, Finding } from "@murtvi/schema";
import type { Excerpt, ProblemView } from "./problem";
import { definiteTitle } from "./ui/cite-words";

type Named = Pick<ActSummary, "short" | "title">;

/** The kinds from the one a stranger grasps at once to the most technical. */
const KINDS: DefectKind[] = ["ks-voided", "repealed", "misdirected", "absent", "dangling", "act-repealed", "ambiguous", "pending", "ks-partial", "orphan-delegation", "expired-deadline", "cycle"];

/** A text longer than this is greyed, not struck (components/ui/marks.tsx), and fills a phone. */
const READABLE = 220;

const rank = (f: Finding) => KINDS.indexOf(f.kind);
const byId = (a: Finding, b: Finding) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Those that may stand on the home page at all. */
export function presentable(findings: readonly Finding[]): Finding[] {
  return findings.filter((f) => f.tier !== "signal" && f.review?.verdict !== "false" && f.src.slug.startsWith("chl-"));
}

/**
 * The lead problem. `view` reads the two acts, so it is asked only until one fits (at most `tries`);
 * when none does, the first in the order stands.
 */
export function pickLead(findings: readonly Finding[], view: (f: Finding) => ProblemView, tries = 24): { finding: Finding; view: ProblemView } | undefined {
  const born = (f: Finding) => (f.timing?.case === "born-broken" ? 0 : 1);
  const order = presentable(findings).sort((a, b) => rank(a) - rank(b) || born(a) - born(b) || byId(a, b));
  let first: { finding: Finding; view: ProblemView } | undefined;
  for (const finding of order.slice(0, tries)) {
    const v = view(finding);
    first ??= { finding, view: v };
    if (v.citing.excerpt?.match && v.target.text && v.target.text.length <= READABLE) return { finding, view: v };
  }
  return first;
}

export function pickMore(findings: readonly Finding[], acts: ReadonlyMap<string, Named>, lead: Finding | undefined, limit = 4): Finding[] {
  const out: Finding[] = [];
  const used = new Set(lead ? [lead.act] : []);
  const name = (f: Finding) => acts.get(f.act)?.title.length ?? Infinity;
  const all = presentable(findings);
  for (const kind of KINDS) {
    if (out.length >= limit) break;
    if (kind === lead?.kind) continue;
    const best = all.filter((f) => f.kind === kind && !used.has(f.act)).sort((a, b) => name(a) - name(b) || byId(a, b))[0];
    if (!best) continue;
    used.add(best.act);
    out.push(best);
  }
  return out;
}

/**
 * The words to ring: „чл. 189, ал. 1 – 3 и ал. 13 – 16“ cites much that works, so when one part of the
 * list names the text in question („ал. 13“), only that part is the match and the rest goes back to
 * the words before and after. Otherwise the excerpt as it is.
 */
export function narrow(ex: Excerpt, target: string): Excerpt {
  const last = target.replace(/ от \S+$/, "").split(", ").pop() ?? "";
  if (!last || ex.match.length <= last.length) return ex;
  const parts = ex.match.split(/( и |, |; )/);
  let at = 0;
  for (const p of parts) {
    if (p === last || (p.startsWith(last) && !/^[\d\p{L}]/u.test(p.slice(last.length))))
      return { before: ex.before + ex.match.slice(0, at), match: p, after: ex.match.slice(at + p.length) + ex.after };
    at += p.length;
  }
  return ex;
}

/** „Закон за …“ → „Законът за …“, „Търговски закон“ → „Търговският закон“: the act as the subject of a sentence. */
export function subjectTitle(title: string): string {
  const definite = definiteTitle(title);
  if (definite === title) return title;
  const [first = "", ...rest] = definite.split(" ");
  const full = /[ая]$/.test(first) && !/та$/.test(first) ? first.replace(/а$/, "ът").replace(/я$/, "ят") : first;
  return [full, ...rest].join(" ");
}

type Gender = "m" | "f" | "n";
const UNITS: [RegExp, string, Gender][] = [
  [/^chl-/, "член", "m"],
  [/^al-/, "алинея", "f"],
  [/^t-/, "точка", "f"],
  [/^b-/, "буква", "f"],
  [/^par-/, "параграф", "m"],
  [/^pril/, "приложение", "n"],
];

/** What the citation points to, by the last part of its address: „al-13“ → алинея. */
function unitOf(slug: string): [string, Gender] {
  const last = slug.split("/").pop() ?? "";
  const u = UNITS.find(([re]) => re.test(last));
  return u ? [u[1], u[2]] : ["разпоредба", "f"];
}

const FORMS: Record<Gender, { repealed: string; gone: string; none: string; voided: string; other: string; that: string }> = {
  m: { repealed: "отменен", gone: "отпаднал", none: "несъществуващ", voided: "обявен за противоконституционен", other: "друг", that: "който" },
  f: { repealed: "отменена", gone: "отпаднала", none: "несъществуваща", voided: "обявена за противоконституционна", other: "друга", that: "която" },
  n: { repealed: "отменено", gone: "отпаднало", none: "несъществуващо", voided: "обявено за противоконституционно", other: "друго", that: "което" },
};

/** The problem as a headline: „Семейният кодекс препраща към отменена алинея“. No full stop. */
export function headline(f: Pick<Finding, "kind" | "src" | "tgt">, acts: ReadonlyMap<string, Named>): string {
  const src = acts.get(f.src.act);
  // a title that ends inside a participle clause closes it: „… за лицата, подаващи сигнали, препраща“
  const who = src ? subjectTitle(src.title) + (/, \p{L}+щи(?=\s)[^,]*$/u.test(src.title) ? "," : "") : f.src.label;
  const [unit, g] = unitOf(f.tgt.slug);
  const w = FORMS[g];
  const tgt = f.tgt.act === f.src.act ? undefined : acts.get(f.tgt.act);
  const of = tgt ? ` от ${definiteTitle(tgt.title)}` : "";
  switch (f.kind) {
    case "ks-voided":
      return `${who} препраща към ${unit}${of}, ${w.voided}`;
    case "ks-partial":
      return `${who} препраща към ${unit}${of}, отчасти ${w.voided}`;
    case "repealed":
      return `${who} препраща към ${w.repealed} ${unit}${of}`;
    case "misdirected":
      return `${who} препраща към ${unit}${of}, на чието място вече стои ${w.other}`;
    case "absent":
      return `${who} препраща към ${w.gone} ${unit}${of}`;
    case "dangling":
      return `${who} препраща към ${w.none} ${unit}${of}`;
    case "act-repealed":
      return `${who} препраща към отменен акт`;
    case "ambiguous":
      return `${who} препраща към номер, който носят две разпоредби`;
    case "pending":
      return `${who} препраща към ${unit}${of}, ${w.that} още не е в сила`;
    case "orphan-delegation":
      return `${who} вече няма основание в закон`;
    case "expired-deadline":
      return `${who} зависи от изтекъл срок`;
    case "cycle":
      return `${who} препраща в кръг`;
  }
}
