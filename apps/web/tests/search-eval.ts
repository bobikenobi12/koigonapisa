// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The evaluation of the search engine (tests/fixtures/search-eval.json, docs/SEARCH.md): one case,
 * one answer, why it fails. Used by tests/search-eval.test.ts on the certified export and by
 * bench/search-eval.ts on any running site. Only types are imported, so plain Node runs it.
 */

export interface EvalCase {
  /** How the expectation was chosen. */
  why?: string;
  cat: string;
  q: string;
  mode?: "instant";
  split?: "holdout";
  name?: string;
  /** Any of these articles among the first `within` (default 5) different articles answered. */
  art?: string[];
  within?: number;
  /** And its first hit shows today's text, not an old one. */
  today?: boolean;
  jump?: string;
  jump_or_any?: string[];
  act?: string[];
  /** An act among the first five hits. */
  act_any?: string[];
  issue?: string;
  day?: string;
  outside?: string;
  finding?: string;
  findings?: string;
  none?: boolean;
  any?: boolean;
  ok?: boolean;
}

/** The part of the answer the evaluation reads: the engine's result and the API's body alike. */
export interface EvalAnswer {
  jump?: { act: string; slug: string; exact: boolean };
  acts?: { slug: string }[];
  provisions?: { act: string; slug: string }[];
  findings?: { id: string; act: string }[];
  hits?: { act: string; slug: string; historic?: boolean }[];
  /** The best found by the law's words, shown beside the first hits that say what was typed. */
  alsoHits?: { act: string; slug: string }[];
  answers?: { act: string; slug: string }[];
  total?: number;
  day?: string;
  issue?: { year: number; number: number };
  outside?: { short: string }[];
  error?: unknown;
}

/** `zdvp/chl-182/al-1` → `zdvp/chl-182`; `zut/pr/par-16/al-1` → `zut/pr/par-16`. */
export function articleOf(act: string, slug: string): string {
  const parts = slug.split("/");
  const n = parts.findIndex((p) => /^(chl|par)-/.test(p));
  return `${act}/${n < 0 ? slug : parts.slice(0, n + 1).join("/")}`;
}

/** The different articles an answer shows, in the order it shows them. */
export function articlesOf(r: EvalAnswer): string[] {
  const rows = [...(r.jump ? [r.jump] : []), ...(r.answers ?? []), ...(r.provisions ?? []), ...(r.hits ?? [])];
  return [...new Set(rows.map((x) => articleOf(x.act, x.slug)))];
}

/** Rank (from 1) of the first wanted article, or 0. */
export function rankOf(c: EvalCase, r: EvalAnswer): number {
  const seen = articlesOf(r);
  return seen.findIndex((a) => c.art!.includes(a)) + 1;
}

/** Why a case fails, or null when it passes. */
export function judge(c: EvalCase, r: EvalAnswer): string | null {
  if (r.error) return "error";
  if (c.ok) return null;
  const nothing = !r.total && !r.jump && !r.acts?.length && !r.provisions?.length && !r.findings?.length;
  if (c.none) return nothing ? null : "expected nothing";
  if (c.any && nothing) return "nothing";
  if (c.art) {
    const rank = rankOf(c, r);
    const also = r.alsoHits?.some((h) => c.art!.includes(articleOf(h.act, h.slug)));
    if (!also) if (!rank || rank > (c.within ?? 5)) return `rank ${rank || "–"}: ${articlesOf(r).slice(0, 5).join(" ") || "nothing"}`;
  }
  if (c.today && r.hits?.find((h) => c.art!.includes(articleOf(h.act, h.slug)))?.historic) return "an old text";
  if (c.jump && (!r.jump?.exact || `${r.jump.act}/${r.jump.slug}` !== c.jump)) return `jump ${r.jump ? `${r.jump.act}/${r.jump.slug}${r.jump.exact ? "" : " (near)"}` : "none"}`;
  if (c.jump_or_any && !articlesOf(r).slice(0, 5).some((a) => c.jump_or_any!.includes(a))) return `none of ${c.jump_or_any.join(" ")}`;
  if (c.act && !(r.acts?.[0] && c.act.includes(r.acts[0].slug))) return `first act ${r.acts?.[0]?.slug ?? "none"}`;
  if (c.act_any && !r.hits?.slice(0, 5).some((h) => c.act_any!.includes(h.act))) return `no hit in ${c.act_any.join(" ")}`;
  if (c.issue && `${r.issue?.year}-${r.issue?.number}` !== c.issue) return `issue ${r.issue ? `${r.issue.year}-${r.issue.number}` : "none"}`;
  if (c.day && r.day !== c.day) return `day ${r.day ?? "none"}`;
  if (c.outside && !r.outside?.some((o) => o.short === c.outside)) return "not said to be outside the corpus";
  if (c.finding && r.findings?.[0]?.id !== c.finding) return `finding ${r.findings?.[0]?.id ?? "none"}`;
  if (c.findings && !(r.findings?.length && r.findings.every((f) => f.act === c.findings))) return "no findings of the act";
  return null;
}

export interface EvalRow {
  c: EvalCase;
  r: EvalAnswer;
  fail: string | null;
  ms: number;
}

export interface CategoryScore {
  cat: string;
  n: number;
  pass: number;
  rate: number;
  /** Mean reciprocal rank of the cases that ask for an article. */
  mrr?: number;
  holdout: string;
}

/** Pass rates per category, the totals last. */
export function score(rows: EvalRow[]): CategoryScore[] {
  const cats = [...new Set(rows.map((x) => x.c.cat))];
  const line = (cat: string, xs: EvalRow[]): CategoryScore => {
    const pass = xs.filter((x) => !x.fail).length;
    const ranked = xs.filter((x) => x.c.art);
    const hold = xs.filter((x) => x.c.split === "holdout");
    return {
      cat,
      n: xs.length,
      pass,
      rate: Math.round((1000 * pass) / xs.length) / 10,
      ...(ranked.length ? { mrr: Math.round((1000 * ranked.reduce((s, x) => s + (rankOf(x.c, x.r) ? 1 / rankOf(x.c, x.r) : 0), 0)) / ranked.length) / 1000 } : {}),
      holdout: `${hold.filter((x) => !x.fail).length}/${hold.length}`,
    };
  };
  return [...cats.map((c) => line(c, rows.filter((x) => x.c.cat === c))), line("all", rows)];
}

/** The scores as a Markdown table. */
export function table(scores: CategoryScore[]): string {
  return ["| Category | Queries | Pass | Rate | MRR | Holdout |", "| --- | --- | --- | --- | --- | --- |", ...scores.map((s) => `| ${s.cat} | ${s.n} | ${s.pass} | ${s.rate}% | ${s.mrr ?? ""} | ${s.holdout} |`)].join("\n");
}
