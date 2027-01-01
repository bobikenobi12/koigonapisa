// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Plain-Markdown renderings for machine readers: the `.md` twins, llms.txt / llms-full.txt and
 * the "copy for AI" block. Pure functions over schema objects. Every finding block is
 * self-contained: claim, tier, trust boundary, sources, permalink.
 */

import type { Act, Finding, Index, Reference, Unit } from "@murtvi/schema";
import { SITE_URL, formatCause, formatDate, formatDv, localePath } from "./format";
import { isAutomatic } from "./curation";
import { sourceWords } from "./legal/source-words";
import { dayGap } from "./legal/day-scope";
import { actHeadline, indexHeadline, timingText } from "./buckets";
import { refKernel } from "./legal/ref-kernel";
import { secondUnder } from "./legal/second-unit";
import { sentenceStart } from "./legal/unit-noun";
import { versionAt } from "./legal/timeline";
import { struckBy, struckDay } from "./legal/unit-status";
import { plainFinding } from "./plain";
import { historyOf, rulingsLeft } from "./provision-history";
import { hasTable, tableMarkdown, versionText } from "./legal/text-table";
import { isDivision, plainTextOn } from "./provision-text";
import { TIER_DEFINITION, TIER_LABEL, VERDICT, kernelVerdictWord, trustBoundary, type Lang } from "./trust";
import { beforeHistory } from "@/lib/broken-since";

const DEMO_NOTE: Record<Lang, string> = {
  bg: "> **Демонстрационни данни: измислени актове.** Нищо тук не е твърдение за действащото българско право.",
  en: "> **Demo data — fictional acts.** Nothing here is a claim about real Bulgarian law.",
};

export const url = (lang: Lang, p: string) => `${SITE_URL}${localePath(lang, p)}`;
export const findingUrl = (lang: Lang, id: string) => url(lang, `/nahodka/${id}`);
export const unitUrl = (lang: Lang, act: string, slug: string) => url(lang, slug ? `/akt/${act}/${slug}` : `/akt/${act}`);

/** A self-contained Markdown block for one finding. */
export function findingMarkdown(f: Finding, lang: Lang, opts: { demo?: boolean; heading?: number } = {}): string {
  const h = "#".repeat(opts.heading ?? 1);
  const L = lang === "bg";
  const tb = trustBoundary(f.kind, f.tier, lang, Boolean(f.proof));
  const lines: string[] = [];
  lines.push(`${h} ${f.src.label} → ${f.tgt.label}`);
  lines.push("");
  if (opts.demo) lines.push(DEMO_NOTE[lang], "");
  const plain = plainFinding(f, lang);
  lines.push(`${plain.what} ${plain.why}`, "");
  lines.push(sentenceStart(sourceWords(f.explanation[lang], lang)));
  lines.push("");
  lines.push(`- ${L ? "Проблем" : "Finding"}: \`${f.id}\``);
  lines.push(`- ${L ? "Вид" : "Kind"}: ${VERDICT[f.kind][lang]}${L ? "" : ` (\`${f.kind}\`)`}`);
  lines.push(`- ${L ? "Сигурност" : "Tier"}: **${TIER_LABEL[f.tier][lang]}**. ${TIER_DEFINITION[f.tier][lang]}`);
  lines.push(`- ${L ? "Данни към" : "As of"}: ${L ? formatDate(f.asOf, lang) : f.asOf}`);
  if (f.brokenSince) {
    const cause = f.brokenSince.cause ? ` (${formatCause(f.brokenSince.cause, lang)})` : "";
    const day = L ? formatDate(f.brokenSince.date, lang) : f.brokenSince.date;
    if (beforeHistory(f)) lines.push(L ? `- Не знаем откога не работи, текстът ни започва от ${day}${cause}` : `- Broken since: not known, our text starts on ${day}${cause}`);
    else lines.push(`- ${L ? "Не работи от" : "Broken since"}: ${day}${cause}`);
  }
  const when = timingText(f, lang);
  if (when) lines.push(L ? `- Кога: ${when}` : `- Timing (${f.timing!.case}): ${when}`);
  if (!L && (f.basis || f.lexifinaKind)) lines.push(`- Basis / kind (Lexifina): ${f.basis ?? "none"} / ${f.lexifinaKind ?? "none"}`);
  if (f.review?.verdict === "holds")
    lines.push(L ? `- Проверено от ИИ на ${formatDate(f.review.date, lang)} по текста в „Държавен вестник“, не от юрист` : `- Checked against the State Gazette by an AI, not a lawyer, on ${f.review.date}`);
  lines.push(`- ${L ? "Постоянен адрес" : "Permalink"}: ${findingUrl(lang, f.id)}`);
  lines.push("");
  lines.push(`**${L ? "Какво е доказано и какво не" : "Trust boundary"}.** ${tb.proves} ${tb.doesNotProve}`);
  if (f.proof) {
    lines.push("");
    lines.push(`**${L ? "Доказателство" : "Proof"}** (\`${f.proof.theorem}\`${f.proof.leanVersion ? `, Lean ${f.proof.leanVersion}` : ""}):`);
    lines.push("");
    lines.push("```lean", f.proof.statement, "```");
    if (f.proof.axioms?.length) lines.push("", `${L ? "Аксиоми" : "Axioms"}: ${f.proof.axioms.map((a) => `\`${a}\``).join(", ")}`);
  }
  if (f.anchors.length) {
    lines.push("", `**${L ? "Източници" : "Sources"}:**`, "");
    for (const a of f.anchors) {
      const quote = a.quote ? `: „${a.quote}“` : "";
      lines.push(`- [${a.fact ? sourceWords(a.fact, lang) : a.url}](${a.url})${L ? "" : ` (${a.source})`}${quote}`);
    }
  }
  return lines.join("\n");
}

/** What the kernel established about a reference, after its line in a Markdown twin. */
export function refKernelNote(r: Reference, lang: Lang, asOf: string): string {
  const k = refKernel(r, asOf);
  if (k.kind === "out-of-scope") return lang === "bg" ? " · към акт, който не проверяваме" : " · out of scope, not checked";
  if (k.kind === "unchecked") return "";
  return ` · Lean ${asOf}: ${kernelVerdictWord(k.verdict, lang)} (\`${k.theorem}\` [${k.index}])`;
}

function unitText(unit: Unit, day: string): string | undefined {
  return versionText(versionAt(unit, day));
}

/** Markdown twin of an act page. */
export function actMarkdown(act: Act, lang: Lang, opts: { demo: boolean; asOf: string }): string {
  const s = act.summary;
  const L = lang === "bg";
  const title = L ? s.title : (s.titleEn ?? s.title);
  const out: string[] = [`# ${title} (${s.short})`, ""];
  if (opts.demo) out.push(DEMO_NOTE[lang], "");
  out.push(`- ${L ? "Състояние към" : "State as of"}: ${opts.asOf}`);
  out.push(`- ${L ? "Препратки" : "References"}: ${s.health.references}`);
  out.push(
    `- ${L ? "Проблеми" : "Findings"}: ${s.health.findings.proven} ${TIER_LABEL.proven[lang]} · ${s.health.findings.probable} ${TIER_LABEL.probable[lang]} · ${actHeadline(s).signals} ${TIER_LABEL.signal[lang]} (${L ? "диапазони" : "ranges, each once"}) · ${actHeadline(s).deliberate} ${L ? "умишлени препратки, които не броим" : "deliberate references, not counted"}`,
  );
  if (s.promulgated) out.push(`- ${L ? "Обнародван" : "Promulgated"}: ${formatDv(s.promulgated, lang)}`);
  out.push(`- ${L ? "Последно изменение" : "Last amended"}: ${formatDv(s.lastAmended, lang)}`);
  out.push(`- HTML: ${unitUrl(lang, s.slug, "")}`, `- JSON: ${SITE_URL}/api/v1/acts/${s.slug}.json`, "");
  out.push(`## ${L ? "Изменения" : "State Gazette amendments"}`, "");
  for (const t of act.timeline) out.push(`- ${formatDv(t.dv, lang)} (${formatDate(t.dv.date, lang)}): ${t.change}`);
  out.push("", `## ${L ? "Текст към" : "Text as of"} ${opts.asOf}`, "");
  for (const u of act.units) {
    const text = unitText(u, opts.asOf);
    if (u.heading && !text) {
      out.push(`### ${u.label ? `${u.label}. ` : ""}${u.heading}`, "");
      continue;
    }
    if (text) out.push(`**[${u.label}](${unitUrl(lang, s.slug, u.slug)}.md)** ${tableMarkdown(text)}`, "");
  }
  if (act.findings.length) {
    out.push(`## ${L ? "Проблеми" : "Findings"}`, "");
    for (const f of act.findings) {
      out.push(`- [${f.src.label} → ${f.tgt.label}](${findingUrl(lang, f.id)}.md): ${TIER_LABEL[f.tier][lang]}, ${VERDICT[f.kind][lang]}`);
    }
  }
  if (act.deliberate?.length) {
    out.push("", `## ${L ? "Умишлени препратки към отменен текст (не са проблеми)" : "Deliberate references to repealed text (not findings)"}`, "");
    for (const d of act.deliberate) out.push(`- ${d.src.label} → ${d.tgt.label} („${d.quote}“): ${VERDICT[d.kind][lang]}; ${d.reason[lang]}`);
  }
  return out.join("\n") + "\n";
}

const STATUS: Record<Unit["versions"][number]["status"], Record<Lang, string>> = {
  live: { bg: "в сила", en: "in force" },
  pending: { bg: "още не е в сила", en: "not yet in force" },
  repealed: { bg: "отменен", en: "repealed" },
  voided: { bg: "обявен за противоконституционен", en: "declared unconstitutional" },
};

/**
 * Markdown twin of a provision page: the text of the day with every алинея, точка and буква, each
 * change, the references, and the findings in full.
 */
export function provisionMarkdown(act: Act, unit: Unit, lang: Lang, opts: { demo: boolean; asOf: string; /** The day asked for (default asOf). */ day?: string; knownFrom?: string }): string {
  const day = opts.day ?? opts.asOf;
  const gap = dayGap(day, opts);
  const L = lang === "bg";
  const s = act.summary;
  const units = [unit, ...act.units.filter((u) => u !== unit && u.slug.startsWith(`${unit.slug}/`))];
  const out: string[] = [`# ${unit.label} ${L ? "от" : "of"} ${s.short}${unit.heading ? `: ${unit.heading}` : ""}`, ""];
  if (opts.demo) out.push(DEMO_NOTE[lang], "");
  out.push(`${L ? s.title : (s.titleEn ?? s.title)} · ${unitUrl(lang, s.slug, unit.slug)}`, "");
  const current = gap ? undefined : versionAt(unit, day);
  if (current && current.status !== "live") {
    const from = current.status === "pending" ? current.span.from : struckDay(unit, current);
    const by = struckBy(current);
    const since = from ? `, ${L ? "от" : "since"} ${from} (${formatCause(current.cause, lang)})` : by ? `: ${by}` : "";
    out.push(L ? `**Този текст не се прилага: ${STATUS[current.status].bg}${since}.**` : `**This text does not apply: ${STATUS[current.status].en}${since}.**`, "");
  }
  out.push(`## ${L ? "Текст към" : "Text as of"} ${day}`, "");
  if (gap) {
    const known = gap.kind === "after-data" ? (L ? `Данните са към ${gap.nearest}.` : `The data ends on ${gap.nearest}.`) : L ? `Текстът на ${s.short} е известен от ${gap.nearest}.` : `The text of ${s.short} is known from ${gap.nearest}.`;
    out.push(L ? `_Не знаем текста към тази дата. ${known}_` : `_The text on this day is not known. ${known}_`, "");
  } else if (isDivision(unit)) {
    for (const u of act.units.filter((x) => x.parent === unit.slug && versionAt(x, day))) out.push(`- [${u.label}](${unitUrl(lang, s.slug, u.slug)}.md)${u.heading ? ` ${u.heading}` : ""}`);
    out.push("");
  } else {
    const text = plainTextOn(units, day);
    // a paragraph per part, so that „1.“ is not read as a list that renumbers itself
    out.push(text ? tableMarkdown(text, (s) => s.split("\n").map((l) => l.replace(/^(\d+[а-я]?)\. /, "$1\\. ")).join("\n\n")) : L ? "_Няма текст към тази дата._" : "_No text on this day._", "");
  }
  const second = isDivision(unit) ? [] : secondUnder(act, unit.slug);
  const other = gap || !second.length ? undefined : plainTextOn(second, day);
  if (other) out.push(`### ${second[0]!.label}`, "", tableMarkdown(other), "");
  const events = isDivision(unit) ? [] : historyOf([...units, ...second]);
  const rulings = gap || isDivision(unit) ? [] : rulingsLeft([...units, ...second], events, day);
  if (events.length || rulings.length) {
    out.push(`## ${L ? "Редакции" : "Versions"}`, "");
    for (const e of events) {
      out.push(`- ${e.day} · ${formatCause(e.cause, lang)}`);
      if (!e.first) for (const p of e.parts) out.push(`  - ${p.label}: ${p.after ? tableMarkdown(p.after).replace(hasTable(p.after) ? /\n(?!\n)/g : /$^/g, "\n    ") : L ? "без текст" : "no text"}`);
    }
    for (const r of rulings) out.push(`- ${formatCause(r.cause, lang)}${r.labels.length ? ` (${r.labels.join("; ")})` : ""}`);
  }
  const refs = act.references.filter((r) => r.src.slug === unit.slug || r.src.slug.startsWith(`${unit.slug}/`));
  if (refs.length) {
    out.push("", `## ${L ? "Препратки" : "References"}`, "");
    for (const r of refs) out.push(`- „${r.quote}“ → ${r.tgt.label} (${r.live.from} – ${r.live.to ?? "…"})${refKernelNote(r, lang, opts.asOf)}`);
  }
  const findings = act.findings.filter((f) => f.src.slug === unit.slug || f.src.slug.startsWith(`${unit.slug}/`));
  for (const f of findings) out.push("", findingMarkdown(f, lang, { heading: 2 }));
  return out.join("\n") + "\n";
}

const TIERS = ["proven", "probable", "signal"] as const;

/** /llms.txt — project summary, tiers, links to every act and the API. */
export function llmsTxt(index: Index, acts: Pick<Act, "summary" | "findings">[], opts: { full?: boolean } = {}): string {
  const out: string[] = [];
  const head = indexHeadline(index);
  out.push("# koigonapisa.bg", "");
  out.push(
    "> Къде води законът? An open-source check of every cross-reference in Bulgarian legislation. A reference that leads to a repealed, voided, not-yet-in-force or nonexistent provision is a finding; each Proven or Probable finding carries a Lean 4 proof that the rule, applied to the recorded facts, returns that verdict. Made by Borislav Borisov, in partnership with Alethia Labs (https://alethialabs.io).",
    "",
  );
  if (index.demo) out.push("**This deployment serves synthetic demo data: every act below is fictional. Do not cite it as Bulgarian law.**", "");
  out.push(`Data as of ${index.asOf}. ${head.acts} acts, ${head.references} references in the text in force, ${head.confirmed} proven, ${head.probable} probable findings, ${head.signals} ranges with a signal (each range once), ${head.deliberate} deliberate references to repealed text (listed apart, never counted).`, "");
  out.push("## Trust boundary", "");
  out.push("Lean proves: given these facts, the rule returns the verdict. Lean does not prove: that the facts were read correctly. That is checked against the sources (link to ДВ) and by human review. Always quote the tier and this boundary with a finding.", "");
  out.push("## How to cite a finding", "");
  out.push(`Give the tier, the kind, the ДВ issue the reference stopped working with, and the permanent URL ${SITE_URL}/nahodka/<id>. Each finding page has a „Цитирайте“ box with exactly that, plus the Lean theorem it rests on. The headline counts only the acts that pass the curation checklist; acts built by a program alone are labelled.`, "");
  out.push("## Tiers", "");
  for (const t of TIERS) out.push(`- ${TIER_LABEL[t].en} / ${TIER_LABEL[t].bg}: ${TIER_DEFINITION[t].en}`);
  out.push("", "## Machine interfaces", "");
  out.push(`- [MCP server (Streamable HTTP)](${SITE_URL}/mcp), with a key (ask inquiry@koigonapisa.bg): tools search, get_act, get_provision, resolve_citation, check_decree, validate_citations, list_findings, get_finding`);
  out.push(`- [OpenAPI 3.1](${SITE_URL}/api/openapi.json)`);
  out.push(`- [Acts, filtered](${SITE_URL}/api/v1/acts?vid=kurirani&problemi=veroyatno): the filters of /aktove (vid, problemi, defekt, komisia, tip, izvor, ot, do), several values comma-separated`);
  out.push(`- [Findings, filtered](${SITE_URL}/api/v1/findings?problemi=veroyatno&defekt=repealed): by act, committee, tier, kind and the year the reference stopped working`);
  out.push(
    `- [Search](${SITE_URL}/api/v1/search?q=189з+здвп): the site's one search engine. GET ?q=&limit=&offset= (or &page=), &mode=instant to complete the last word. One call answers four groups: \`jump\` (a citation in any order or spelling: „чл. 189з ЗДвП“, „189з здвп“, „ЗДвП 189з ал. 2“, „§ 5 ПЗР ЗППЦК“, „chl 45 zzd“; \`exact: false\` when the act lacks that provision and the jump goes to the one above it), \`acts\` (abbreviation, title, nickname; typos and Latin letters), \`findings\` and \`hits\` (BM25 over the stemmed text of every version of every provision, \`marks\` are [start, end) offsets of the matched words in \`snippet\`, \`historic\` when only an earlier version matches). \`understood\` is the query as transliterated from Latin letters, \`suggestion\` a spelling that finds more, \`within\` the act a query was limited to („ЗДвП глоба“). Every item has a \`url\`. Prefer it to scraping /tarsene.`,
  );
  out.push(`- [Check a citation](${SITE_URL}/api/v1/check?q=чл.+78а+от+ГПК&date=2025-01-15) and POST ${SITE_URL}/api/v1/check-decree {"text": "…"} for a whole penalty decree; both need a key, sent as X-Api-Key`);
  out.push(`- An act on a date: ${SITE_URL}/akt/<act>?den=YYYY-MM-DD; what one ДВ issue changed: ${SITE_URL}/akt/<act>/izmenenia/<year>-<number>`);
  out.push(`- [JSON Schema](${SITE_URL}/api/v1/schema.json)`, `- Markdown twin of a finding page: append \`.md\``);
  out.push("", "## Acts", "");
  for (const a of acts) {
    const s = a.summary;
    out.push(`- [${s.title} (${s.short})](${SITE_URL}/akt/${s.slug})${s.titleEn ? `: ${s.titleEn}` : ""}${isAutomatic(s) ? " (automatic)" : ""}: ${actHeadline(s).defects} findings, ${actHeadline(s).signals} signals`);
  }
  out.push("", "## Docs", "");
  out.push(`- [Methodology](${SITE_URL}/metodologia)`, `- [Using the data from AI assistants](${SITE_URL}/danni#ai)`, `- [Source code](https://github.com/bobikenobi12/koigonapisa)`);
  out.push("", "## Contact", "", "- Questions: inquiry@koigonapisa.bg", "- Personal data: inquiry@koigonapisa.bg", `- Security: security@koigonapisa.bg (${SITE_URL}/.well-known/security.txt)`);
  if (opts.full) {
    out.push("", "## All findings", "");
    for (const a of acts) for (const f of a.findings) out.push(findingMarkdown(f, "en", { heading: 3 }), "", findingMarkdown(f, "bg", { heading: 3 }), "");
  }
  return out.join("\n") + "\n";
}
