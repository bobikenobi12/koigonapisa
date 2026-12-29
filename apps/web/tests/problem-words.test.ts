// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding, Segment } from "@murtvi/schema";
import type { z } from "zod";
import { describe, expect, it } from "vitest";
import { timingText } from "@/lib/buckets";
import { getActsLight, getIndex } from "@/lib/data";
import { sentenceStart, unbroken, unitNoun } from "@/lib/legal/unit-noun";
import { findingMarkdown } from "@/lib/markdown";
import { plainFinding } from "@/lib/plain";
import { TIER_DEFINITION, VERDICT, trustBoundary, trustSentence } from "@/lib/trust";

/** The gender of every unit, written here again on purpose: the test must not trust the table it tests. */
const MALE = ["член", "дял", "раздел", "параграф", "ред"];
const FEMALE = ["алинея", "точка", "буква", "част", "глава", "колона", "разпоредба"];
const NEUTER = ["приложение"];

/** What the last part of a citation says the provision is: „чл. 5, ал. 2“ is an алинея. */
const BY_MARK: [RegExp, string][] = [
  [/^чл\./, "член"],
  [/^ал\./, "алинея"],
  [/^т\./, "точка"],
  [/^б\./, "буква"],
  [/^§/, "параграф"],
  [/^приложение/i, "приложение"],
  [/^раздел/i, "раздел"],
  [/^ред/i, "ред"],
  [/^глава/i, "глава"],
  [/^част/i, "част"],
  [/^дял/i, "дял"],
  [/^кол/i, "колона"],
];
const nounOf = (label: string) => {
  const last = label.split(" от ")[0]!.split(", ").at(-1)!;
  return BY_MARK.find(([re]) => re.test(last))?.[1];
};

function agrees(sentence: string, id: string) {
  for (const [, word, noun] of sentence.matchAll(/(този|тази|това|такъв|такава|такова) (член|дял|раздел|параграф|ред|алинея|точка|буква|част|глава|колона|разпоредба|приложение)(?![\p{L}])/gu)) {
    const want = MALE.includes(noun!) ? ["този", "такъв"] : FEMALE.includes(noun!) ? ["тази", "такава"] : NEUTER.includes(noun!) ? ["това", "такова"] : [];
    expect(want, `${id}: ${sentence}`).toContain(word);
  }
  for (const [, noun, p] of sentence.matchAll(/(?<!част от )(?:този|тази|това) (\p{L}+) е (отменен\p{L}*|обявен\p{L}*)/gu)) {
    const end = MALE.includes(noun!) ? "" : FEMALE.includes(noun!) ? "а" : "о";
    expect(p, `${id}: ${sentence}`).toBe((p!.startsWith("отменен") ? "отменен" : "обявен") + end);
  }
}

/** Our own sentence: a capital, one full stop, no Latin word, no long dash, no doubled space. */
function clean(sentence: string, id: string) {
  expect(sentence, id).toMatch(/^[А-Я§„]/u);
  expect(sentence, id).toMatch(/[^.]\.$/);
  expect(sentence, id).not.toMatch(/\.\.|—| {2}|undefined|null|\{|\}/);
  // „раздел III“ is a number
  expect(sentence.replace(/Lean|(?<![A-Za-z])[IVXLC]+(?![A-Za-z])/g, ""), id).not.toMatch(/[A-Za-z]{2,}/);
}

const all = getActsLight().flatMap((a) => a.findings);

describe("the sentences of every problem in the export", () => {
  it("agree in gender with the provision they speak of", () => {
    for (const f of all) {
      const { what, why } = plainFinding(f, "bg");
      clean(what, f.id);
      clean(why, f.id);
      agrees(what, f.id);
      if (f.kind === "act-repealed" && !f.tgt.path.length) {
        // „Закона за банките“ is a whole act: the sentence names no provision
        expect(what, f.id).toMatch(/препраща към Закона .+, но целият акт е отменен\.$/);
        continue;
      }
      const noun = nounOf(f.tgt.label);
      expect(noun, `${f.id}: ${f.tgt.label}`).toBeDefined();
      expect(unitNoun(f.tgt.path).one, `${f.id}: ${f.tgt.label}`).toBe(noun);
    }
  });

  it("say when it broke without contradicting what is wrong", () => {
    for (const f of all) {
      const when = timingText(f, "bg");
      if (!when) continue;
      clean(when, f.id);
      const { what } = plainFinding(f, "bg");
      // what never was did not stop; what is still in force did not end
      if (f.kind === "dangling") expect(when, f.id).not.toMatch(/Спряла|не е действала/);
      if (/действа|в сила/.test(what) === false && f.timing!.case === "born-broken") expect(when, f.id).toMatch(/не е работила още при/);
      if (f.timing!.case === "before-coverage") expect(when, f.id).toMatch(/Не знаем/);
    }
  });

  it("carry the boundary of the proof in Bulgarian", () => {
    for (const f of all) {
      const s = trustSentence(f, "bg");
      clean(s, f.id);
      expect(s, f.id).toMatch(/^(Машинно доказано|Няма машинно доказателство)/);
      expect(s, f.id).toContain("Не е доказано");
    }
  });

  it("the boundary speaks of the provision the reference points to, for every kind and tier: no label in quotes or brackets", () => {
    for (const kind of Object.keys(VERDICT) as Finding["kind"][])
      for (const tier of ["proven", "probable", "signal"] as const) {
        const { proves, doesNotProve } = trustBoundary(kind, tier, "bg", true);
        for (const s of [proves, doesNotProve]) clean(s, `${kind}/${tier}`);
        expect(proves, kind).toMatch(/^Машинно доказано: при тези факти [а-я]/);
        expect(proves, kind).not.toMatch(/[„“()]|резултатът/);
        // the provision is repealed, void or gone, never the reference
        expect(proves, kind).not.toMatch(/препратката е /);
      }
    const say = (kind: Finding["kind"]) => trustBoundary(kind, "probable", "bg", true).proves;
    expect(say("ks-voided")).toBe("Машинно доказано: при тези факти препратката сочи към разпоредба, обявена за противоконституционна.");
    expect(say("repealed")).toBe("Машинно доказано: при тези факти препратката сочи към отменена разпоредба.");
    expect(say("misdirected")).toBe("Машинно доказано: при тези факти под номера, към който сочи препратката, вече стои друга разпоредба.");
  });

  it("read as Bulgarian in the Markdown twin: no name of a field, no long dash", () => {
    for (const f of all) {
      const md = findingMarkdown(f, "bg").split("\n**Доказателство**")[0]!;
      const facts = md.split("\n").filter((l) => !/^- (Проблем|Постоянен адрес):/.test(l)).join("\n").replace(/\]\(\S+\)/g, "]");
      expect(facts, f.id).not.toMatch(/(?<![\p{L}-])(repealed|inserted|amended|renumbered|enacted|lapsed|voided|derived|parliament|proved|mechanical|undetermined|ended-after-source|born-broken|before-coverage)(?![\p{L}-])/u);
      // the law's own quoted words may hold one, and so do the invented facts of the demo
      if (!getIndex().demo) expect(facts.replace(/„[^“]*“/g, ""), f.id).not.toContain("—");
      expect(md, f.id).toContain(plainFinding(f, "bg").what);
    }
  });
});

describe("each kind of problem with each kind of provision", () => {
  const types: z.infer<typeof Segment>["t"][] = ["part", "division", "chapter", "section", "art", "para", "item", "letter", "sec", "annex", "row", "col"];
  const base = { act: "zzd", path: [{ t: "art" as const, n: 1 }], label: "чл. 1 от ЗЗД", slug: "chl-1" };
  it("agrees and stays one clean sentence, in the export or not", () => {
    for (const kind of Object.keys(VERDICT) as Finding["kind"][])
      for (const t of types) {
        const { what, why } = plainFinding({ kind, src: base, tgt: { ...base, path: [{ t, n: 5 }], label: "чл. 5 от ЗЗД" } }, "bg");
        clean(what, `${kind}/${t}`);
        clean(why, `${kind}/${t}`);
        agrees(what, `${kind}/${t}`);
      }
  });

  it("writes the forms a reader expects", () => {
    const say = (kind: Finding["kind"], t: (typeof types)[number], label: string) => plainFinding({ kind, src: base, tgt: { ...base, path: [{ t, n: 5 }], label } }, "bg").what;
    expect(say("repealed", "art", "чл. 5 от ЗЗД")).toBe("Чл. 1 от ЗЗД препраща към чл. 5 от ЗЗД, но този член е отменен.");
    expect(say("repealed", "para", "чл. 5, ал. 2 от ЗЗД")).toBe("Чл. 1 от ЗЗД препраща към чл. 5, ал. 2 от ЗЗД, но тази алинея е отменена.");
    expect(say("ks-voided", "annex", "Приложение № 2 от ЗЗД")).toContain("но това приложение е обявено за противоконституционно.");
    expect(say("absent", "sec", "§ 5 от ЗЗД")).toContain("но такъв параграф вече няма.");
    expect(say("ambiguous", "art", "чл. 5 от ЗЗД")).toContain("но под този номер има два различни члена и двата са в сила.");
  });
});

it("the meanings of the tiers are sentences", () => {
  for (const t of Object.values(TIER_DEFINITION)) for (const s of t.bg.split(/(?<=\.) /)) clean(s, s);
});

it("a number stays with its word", () => {
  expect(unbroken("чл. 5, ал. 2, т. 3, б. „а“ и § 4, бр. 80")).toBe("чл.\u00a05, ал.\u00a02, т.\u00a03, б.\u00a0„а“ и §\u00a04, бр.\u00a080");
  expect(sentenceStart("чл. 5")).toBe("Чл. 5");
});
