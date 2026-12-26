// The explainer's facts: reads the shortlist in src/data/video-examples.json (the marketing
// lane's picks, by finding id), checks every pick against data/export, and writes
// src/explainer.json with every on-screen string. The labels, the ДВ issue, the date and the tier
// on screen come from the export, never from the shortlist; from the shortlist come only the
// choice, the excerpt of the citing text (it must be the provision's own words, with the
// reference in them) and the one-line `why` shown under the verdict.
//
//   node scripts/explainer-facts.mjs
//
// Env: EXPORT_DIR (default ../../data/export), FILM_ADDRESS (default koigonapisa.bg).
// Fails if a pick is gone from the export, is only „За проверка“, or its excerpt no longer holds
// the reference. Entries whose id starts with PLACEHOLDER are drawn as placeholders (marked on
// screen) and need no export.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const EXPORT = resolve(root, process.env.EXPORT_DIR ?? "../../data/export");
const ADDRESS = process.env.FILM_ADDRESS ?? "koigonapisa.bg";

const fail = (msg) => {
  console.error(`explainer-facts: ${msg}`);
  process.exit(1);
};
const read = (p) => JSON.parse(readFileSync(join(EXPORT, p), "utf8"));
const date = (iso) => iso.split("-").reverse().join(".");
const dv = (d) => `ДВ, бр. ${d.number} от ${d.year} г.`;
const versionOn = (unit, day) =>
  unit.versions.find((v) => v.span.from <= day && (v.span.to === undefined || day < v.span.to));
/** A text cut to about `max` characters at a word, with an ellipsis. */
const cut = (text, max) => {
  if (text.length <= max) return text;
  const at = text.lastIndexOf(" ", max);
  return `${text.slice(0, at > max * 0.6 ? at : max).replace(/[,;:\s]+$/, "")} …`;
};

/** The fixed words for each kind (.claude/skills/bulgarian-copy/SKILL.md §4, messages/bg.json `kind`). */
const KIND = {
  dangling: "Няма такава разпоредба.",
  absent: "На тази дата няма такава разпоредба.",
  repealed: "Сочи към отменена разпоредба.",
  "act-repealed": "Сочи към отменен акт.",
  pending: "Още не е в сила.",
  "ks-voided": "Обявена за противоконституционна.",
  "ks-partial": "Частично обявена за противоконституционна.",
  misdirected: "Сочи към друга разпоредба след преномериране.",
  ambiguous: "Двусмислен номер.",
};
const TIER = { proven: "Потвърдено от юрист", probable: "Вероятно" };

const shortlist = JSON.parse(readFileSync(join(root, "src/data/video-examples.json"), "utf8"));
const picks = Array.isArray(shortlist) ? shortlist : shortlist.examples;
if (!Array.isArray(picks) || picks.length < 3 || picks.length > 5) fail("the shortlist must hold 3 to 5 examples");

const needExport = picks.some((p) => !String(p.id).startsWith("PLACEHOLDER"));
const index = needExport || existsSync(join(EXPORT, "index.json")) ? read("index.json") : null;
const acts = new Map();
const actFile = (slug) => {
  if (!acts.has(slug)) acts.set(slug, read(`acts/${slug}.json`));
  return acts.get(slug);
};

const examples = picks.map((p, i) => {
  if (String(p.id).startsWith("PLACEHOLDER")) {
    return {
      id: p.id,
      placeholder: true,
      label: `${p.citing_act ?? "Акт"} · ${p.citing_provision ?? "чл. ?"}`,
      before: "",
      quote: p.quote ?? "по чл. ?",
      after: "",
      target: p.points_to ?? "чл. ?",
      targetText: "",
      kind: "Няма такава разпоредба.",
      also: p.why ?? "",
      receipt: p.since_dv ?? "ДВ, бр. ? от ? г.",
      receiptDate: "",
      tier: p.tier ?? "Вероятно",
      url: p.url ?? ADDRESS,
    };
  }
  const slug = index.acts
    .map((a) => a.slug)
    .filter((s) => p.id.startsWith(`${s}-`))
    .sort((a, b) => b.length - a.length)[0];
  if (!slug) fail(`${p.id}: no act in the export has this prefix`);
  const act = actFile(slug);
  const f = act.findings.find((x) => x.id === p.id);
  if (!f) fail(`${p.id} is not in acts/${slug}.json any more; ask for a new pick`);
  if (!TIER[f.tier]) fail(`${p.id} is „За проверка“ (${f.tier}): only „Вероятно“ or above goes on screen`);
  if (!KIND[f.kind]) fail(`${p.id}: kind ${f.kind} has no words yet`);
  const r = act.references.find((x) => x.id === f.reference) ?? fail(`${p.id}: no reference ${f.reference}`);
  const src = act.units.find((u) => u.slug === f.src.slug) ?? fail(`${p.id}: no unit ${f.src.slug}`);
  const srcNow = versionOn(src, f.asOf);
  if (!srcNow?.text) fail(`${p.id}: ${f.src.label} has no text on ${f.asOf}`);

  // The citing text: the shortlist's excerpt if it is the provision's own words and holds the
  // reference; else a window of the provision's text around the reference.
  const shown = (p.quote ?? "").replace(/^[„"]|[“"]$/g, "").trim();
  let text = srcNow.text;
  if (shown && srcNow.text.includes(shown.replace(/^…\s*|\s*…$/g, "")) && shown.includes(r.quote)) text = shown;
  else if (shown) console.warn(`explainer-facts: ${p.id}: the shortlist's quote is not the provision's text with the reference in it; using the provision's own text`);
  let at = text.indexOf(r.quote);
  if (at < 0) fail(`${p.id}: „${r.quote}“ is not in ${f.src.label}`);
  if (text.length > 260) {
    const from = Math.max(0, text.lastIndexOf(" ", Math.max(0, at - 150)));
    const to = Math.min(text.length, (text.indexOf(" ", at + r.quote.length + 70) + 1 || text.length));
    text = `${from > 0 ? "… " : ""}${text.slice(from, to).trim()}${to < text.length ? " …" : ""}`;
    at = text.indexOf(r.quote);
  }

  // The target: its last text while it worked (if it ever had one), and what is there now.
  const tgtAct = f.tgt.act === slug ? act : actFile(f.tgt.act);
  const tgt = tgtAct.units.find((u) => u.slug === f.tgt.slug);
  const broke = f.brokenSince?.date;
  const before = tgt && [...tgt.versions].reverse().find((v) => v.status === "live" && v.text && (!broke || v.span.from < broke));
  const now = tgt && versionOn(tgt, f.asOf);
  // Under the verdict: the shortlist's one-line `why` (its punchline, checked against ДВ by the
  // marketing lane); for a renumbered target, what the number holds now, from the export.
  const also = f.kind === "misdirected" && now?.text ? `Сега там пише: „${cut(now.text, 110)}“` : (p.why ?? "");

  // The receipt: the ДВ issue (or КС ruling) that ended the target; for a target that never
  // existed, the ДВ issue that wrote the citing text.
  const cause = f.brokenSince?.cause;
  let receipt;
  let receiptDate = "";
  if (cause?.ruling) [receipt, receiptDate] = [`КС · ${cause.ruling}`, cause.dv ? `${dv(cause.dv)} · ${date(cause.dv.date)}` : ""];
  else if (cause?.dv) [receipt, receiptDate] = [`Държавен вестник · ${dv(cause.dv)}`, date(cause.dv.date)];
  else if (srcNow.cause?.dv) [receipt, receiptDate] = [`Текстът е от ${dv(srcNow.cause.dv)}`, date(srcNow.cause.dv.date)];
  else fail(`${p.id}: no ДВ issue to show as the receipt`);
  if (p.since_dv && cause?.dv && !String(p.since_dv).includes(String(cause.dv.number)))
    console.warn(`explainer-facts: ${p.id}: the shortlist says ${p.since_dv}, the export ${dv(cause.dv)}; showing the export's`);

  return {
    id: p.id,
    placeholder: false,
    label: `${act.summary.title} · ${f.src.label.replace(/ от [^ ]+$/, "")}`,
    before: text.slice(0, at),
    quote: r.quote,
    after: text.slice(at + r.quote.length),
    target: f.tgt.label,
    targetText: before?.text ? cut(before.text, 150) : "",
    kind: KIND[f.kind],
    also,
    receipt,
    receiptDate,
    tier: TIER[f.tier],
    url: `${ADDRESS}/nahodka/${f.id}`,
  };
});

// The scale over the whole corpus (curated and automatic acts), as the architecture film counts
// it: the picks come from both.
const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const both = (k) => (index?.totals?.[k] ?? 0) + (index?.totalsAutomatic?.[k] ?? 0);
const dead = both("proven") + both("probable");
const actsWith = (index?.acts ?? []).filter((a) => a.health.findings.proven + a.health.findings.probable > 0).length;
const scale = index
  ? {
      dead,
      figure: num(dead),
      label: dead === 1 ? "неработеща препратка" : "неработещи препратки",
      acts: `в ${num(actsWith)} от ${num(both("acts"))} акта`,
      checked: `${num(both("references"))} препратки · данни към ${date(index.asOf)}`,
    }
  : { dead: 0, figure: "?", label: "неработещи препратки", acts: "", checked: "" };
if (index && actsWith > both("acts")) fail(`${actsWith} acts with problems, but only ${both("acts")} acts`);

const EXAMPLE_SECONDS = 12;
const out = {
  asOf: index?.asOf ?? "",
  placeholders: examples.filter((e) => e.placeholder).length,
  examples,
  copy: {
    hook: ["Един член ви праща към друг.", "Отваряте го.", "Там няма нищо."],
    scale,
    tier: "„Вероятно“: машинно проверено, още непотвърдено от юрист.",
    count: examples.map((_, i) => `${i + 1} от ${examples.length}`),
    site: [
      "Всяка сутрин чете новия брой на Държавен вестник.",
      "Показва от кога препратката не работи и кой брой на ДВ е виновен.",
      "Проверява и фиша ви – всяка разпоредба към деня на нарушението.",
    ],
    close: { question: "Къде води законът?", address: ADDRESS, credit: "Борислав Борисов в партньорство с Alethia Labs" },
  },
  beats: [
    { id: "hook", seconds: 5 },
    ...examples.map((_, i) => ({ id: `example-${i}`, seconds: EXAMPLE_SECONDS })),
    { id: "scale", seconds: 6.5 },
    { id: "site", seconds: 9 },
    { id: "close", seconds: 6 },
  ],
};
writeFileSync(join(root, "src/explainer.json"), JSON.stringify(out, null, 2) + "\n");
const total = out.beats.reduce((s, b) => s + b.seconds, 0);
console.log(`explainer-facts: ${examples.length} examples (${out.placeholders} placeholders), ${total} s → src/explainer.json`);
