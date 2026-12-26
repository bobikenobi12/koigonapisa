// The architecture film's facts: the numbers from data/export/index.json (curated and automatic
// acts together) and the Lean statement of the film's own example (finding sk-chl-130-al-5--r1,
// the one scripts/facts.mjs checks), written with every on-screen string to src/architecture.json.
// Run scripts/facts.mjs first: the consolidation and reference beats reuse its src/film.json.
//
//   node scripts/architecture-facts.mjs
//
// Env: EXPORT_DIR (default ../../data/export), FILM_ADDRESS (default koigonapisa.bg).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const EXPORT = resolve(root, process.env.EXPORT_DIR ?? "../../data/export");
const ADDRESS = process.env.FILM_ADDRESS ?? "koigonapisa.bg";
const FINDING = "sk-chl-130-al-5--r1";

const fail = (msg) => {
  console.error(`architecture-facts: ${msg}`);
  process.exit(1);
};
const read = (p) => JSON.parse(readFileSync(join(EXPORT, p), "utf8"));
const date = (iso) => iso.split("-").reverse().join(".");
const num = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

const index = read("index.json");
const film = JSON.parse(readFileSync(join(root, "src/film.json"), "utf8"));
if (film.finding !== FINDING) fail(`the film's example is ${film.finding} now; update FINDING here`);

// Curated and automatic acts together: the whole corpus the pipeline builds.
const both = (k) => (index.totals[k] ?? 0) + (index.totalsAutomatic?.[k] ?? 0);
const acts = both("acts");
const references = both("references");
const applied = both("steps") - both("failedSteps");
const checked = both("checked");
const probable = both("probable");
const proven = both("proven");
if (!acts || !references || !applied || !checked) fail("index.json lacks the totals this film shows");

const f = read("acts/sk.json").findings.find((x) => x.id === FINDING) ?? fail(`${FINDING} is gone`);
if (!f.proof?.statement) fail(`${FINDING} has no Lean statement`);
const name = f.proof.theorem.split(".").pop();
// The theorem as emitted (pipeline/src/murtvi/certify/lean.py), its proof shortened to the tactic
// that closes it; the full source is in the export (`proof.source`).
const statement = f.proof.statement.split("\n");
const lean = [
  `theorem ${name} :`,
  `  ${statement[0]} :=`,
  "  … (by decide +kernel)",
  ...(statement[1] ? [`theorem ${name}_blame :`, `  ${statement[1]} :=`, "  … (by decide +kernel)"] : []),
];

const out = {
  asOf: index.asOf,
  numbers: { acts, references, applied, checked, probable, proven },
  copy: {
    title: ["Как проверяваме", "всяка препратка"],
    strip: ["ДВ и КС", "Изтегляне", "Консолидиран текст", "Препратки", "Lean 4", "AI преглед", "Юрист с КЕП", "Данни", ADDRESS],
    sources: {
      dv: { name: "Държавен вестник", host: "dv.parliament.bg" },
      ks: { name: "Конституционен съд", host: "constcourt.bg" },
      line: "Само официални източници.",
      note: "всеки изтеглен документ · sha256",
      daily: "Всяка сутрин – новият брой на ДВ.",
    },
    crawl: {
      headline: ["Всеки акт.", "Всяко негово изменение."],
      figure: num(acts),
      label: "акта – от Конституцията до правилниците",
    },
    consolidation: {
      headline: ["Изменение по изменение,", "ден по ден."],
      figure: num(applied),
      label: "приложени изменения",
    },
    references: {
      headline: ["Всяка препратка –", "и къде води на всяка дата."],
      figure: num(references),
      label: "препратки",
    },
    lean: {
      headline: ["Lean 4 проверява", "всяко заключение."],
      code: lean,
      proof: "машинно проверено",
      label: `данни към ${date(index.asOf)}`,
    },
    ai: {
      headline: ["AI сверява всеки проблем", "с текста в ДВ."],
      line: "Най-много до „Вероятно“.",
      tiers: ["За проверка", "Вероятно", "Потвърдено от юрист"],
      label: `${num(probable)} проблема „Вероятно“`,
      never: "AI не потвърждава",
    },
    lawyers: {
      headline: ["Юрист с КЕП потвърждава."],
      line: ["Две потвърждения –", "„Потвърдено от юрист“."],
      label: proven ? `${num(proven)} потвърдени от юрист` : "",
    },
    export: {
      headline: ["Всичко излиза като данни."],
      chips: ["JSON", "SQLite", "Markdown", "REST API", "MCP"],
      label: "CC0 · всяка версия с SHA256SUMS",
    },
    close: { question: "Къде води законът?", address: ADDRESS, credit: "Борислав Борисов в партньорство с Alethia Labs" },
  },
};
writeFileSync(join(root, "src/architecture.json"), JSON.stringify(out, null, 2) + "\n");
console.log(`architecture-facts: ${acts} acts, ${references} references, ${applied} steps, ${checked} checked, as of ${index.asOf} → src/architecture.json`);
