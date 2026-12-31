// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { getIndex, getSearchIndex } from "@/lib/data";
import { pathSlug } from "@/lib/legal/path";
import { hitHref, search, searchIndex, snippetOf, stem } from "@/lib/search";
import { matchActs } from "@/lib/search-acts";
import { parseLooseCitation } from "@/lib/search-cite";
import { derivedFrom, editDistance, fold, toCyrillic } from "@/lib/search-text";
import { demoDataset } from "./helpers";

describe("stem", () => {
  const same = (...ws: string[]) => expect(new Set(ws.map(stem)).size, ws.join(", ")).toBe(1);
  it("meets the forms of one noun", () => {
    same("договор", "договора", "договорът", "договори", "договорите");
    same("закон", "закона", "законът", "закони", "законите");
    same("глоба", "глоби", "глобата", "глобите");
    same("задължение", "задължения", "задълженията", "задължението");
    same("наказание", "наказания", "наказанието");
    same("съд", "съдът", "съда");
    same("търговец", "търговци", "търговеца", "търговците");
    same("чужденец", "чужденци", "чужденците");
    same("месец", "месеци", "месеца");
    same("лице", "лица", "лицето", "лицата");
    same("дете", "деца", "детето", "децата");
  });
  it("meets an adjective with its short article", () => {
    same("съдебен", "съдебния", "съдебният", "съдебната", "съдебни");
    same("търговски", "търговския", "търговския");
  });
  it("knows what a word may be made of", () => {
    expect(derivedFrom(stem("клеветник"))).toContain(stem("клевета"));
    expect(derivedFrom(stem("измамник"))).toContain(stem("измама"));
    expect(derivedFrom("иск")).toEqual([]);
  });
  it("leaves short words and numbers alone", () => {
    expect(stem("чл")).toBe("чл");
    expect(stem("2024")).toBe("2024");
  });
});

describe("search on the demo dataset", () => {
  const ds = demoDataset();
  const idx = searchIndex(ds.acts, ds.index.asOf);

  it("a citation query jumps to the provision", () => {
    const r = search(idx, "чл. 7 от ЗПП");
    expect(r.jump).toMatchObject({ act: "zpp", slug: "chl-7" });
  });

  it("finds words in any inflection and ANDs the terms", () => {
    const word = ds.acts[0]!.units.find((u) => u.versions.some((v) => (v.text ?? "").length > 40))!.versions.find((v) => v.text)!.text!.match(/[а-я]{6,}/u)![0];
    const r = search(idx, word);
    expect(r.total).toBeGreaterThan(0);
    const fallback = search(idx, `${word} несъществуващадума`);
    expect(fallback.partial).toBe(true);
    expect(fallback.total).toBe(r.total);
  });

  it("a hit found only in an earlier version opens on a day that has its words", () => {
    const base = ds.acts.find((a) => a.summary.slug === "zpp")!;
    const v = (from: string, text: string, to?: string) => ({ span: { from, ...(to ? { to } : {}) }, status: "live", cause: { type: "enacted" }, text });
    const unit = { slug: "chl-900", path: [{ t: "art", n: 900 }], label: "чл. 900", versions: [v("2015-01-01", "Старата дума щъркелница.", "2020-01-01"), v("2020-01-01", "Новата дума кошница.", "2099-01-01"), v("2099-01-01", "Бъдещата дума люлчица.")] };
    const i2 = searchIndex([{ ...base, units: [unit] } as unknown as typeof base], ds.index.asOf);
    const old = search(i2, "щъркелница").hits[0]!;
    expect(old).toMatchObject({ historic: true, day: "2015-01-01" });
    expect(hitHref(old)).toBe("/akt/zpp/chl-900?den=2015-01-01");
    expect(hitHref(search(i2, "кошница").hits[0]!)).toBe("/akt/zpp/chl-900");
    // a text not yet in force has no day we can show
    expect(search(i2, "люлчица").hits[0]).not.toHaveProperty("day");
  });

  it("a word of today's text weighs more than one only an earlier text has, and old texts make a provision little longer", () => {
    const base = ds.acts.find((a) => a.summary.slug === "zpp")!;
    const v = (from: string, text: string, to?: string) => ({ span: { from, ...(to ? { to } : {}) }, status: "live", cause: { type: "enacted" }, text });
    const unit = (n: number, versions: unknown[]) => ({ slug: `chl-${n}`, path: [{ t: "art", n }], label: `чл. ${n}`, versions });
    const units = [
      unit(900, [v("2015-01-01", "Щъркелница.", "2020-01-01"), v("2020-01-01", "Кошница.")]),
      unit(901, [v("2015-01-01", "Кошница.", "2020-01-01"), v("2020-01-01", "Щъркелница.")]),
      unit(902, [v("2015-01-01", "Щъркелница.")]),
      // repealed: its last text is its text
      unit(903, [v("2015-01-01", "Кошница.", "2020-01-01"), { ...v("2020-01-01", ""), status: "repealed" }]),
    ];
    const i2 = searchIndex([{ ...base, units } as unknown as typeof base], ds.index.asOf);
    expect([...i2.postings(stem("щъркелница"))!.tf]).toEqual([1, 2, 2]);
    expect([0, 1, 2, 3].map((id) => i2.length(id))).toEqual([3, 3, 2, 2]);
    const hits = search(i2, "щъркелница").hits.map((h) => h.slug);
    expect(hits.indexOf("chl-901")).toBeLessThan(hits.indexOf("chl-900"));
    expect(hits).toContain("chl-900");
  });

  it("an empty query returns nothing", () => {
    expect(search(idx, "  ").hits).toEqual([]);
  });
});

describe("text helpers", () => {
  it("folds case and accents but keeps й", () => {
    expect(fold("ЗДвП")).toBe("здвп");
    expect(fold("ѝ Йордан")).toBe("и йордан");
  });
  it("transliterates Latin words, numbers with a letter suffix and nothing Cyrillic", () => {
    expect(toCyrillic("zakon za dvizhenieto po patishtata")).toBe("закон за движението по патищата");
    expect(toCyrillic("zdvp 189z")).toBe("здвп 189з");
    expect(toCyrillic("chl 45 zzd")).toBe("чл 45 ззд");
    expect(toCyrillic("чл. 45 ЗЗД")).toBe("чл. 45 ЗЗД");
  });
  it("counts typos, transpositions one, transliteration pairs nothing", () => {
    expect(editDistance("здвп", "здпв", 2)).toBe(1);
    expect(editDistance("обжалвне", "обжалване", 2)).toBe(1);
    expect(editDistance("патищата", "пътищата", 1, true)).toBe(0);
    expect(editDistance("абвгд", "еёжзи", 1)).toBe(2);
  });
});

describe("acts and citations as people type them", () => {
  const acts = [
    { slug: "zdvp", short: "ЗДвП", title: "Закон за движението по пътищата" },
    { slug: "zzd", short: "ЗЗД", title: "Закон за задълженията и договорите" },
    { slug: "kt", short: "КТ", title: "Кодекс на труда" },
    { slug: "zppck", short: "ЗППЦК", title: "Закон за публичното предлагане на ценни книжа" },
    { slug: "zdp", short: "ЗДП", title: "Закон за държавния протокол", automatic: true },
  ];
  it("finds an act by abbreviation, typo, Latin letters, title words and nickname", () => {
    for (const [q, slug] of [["ЗДвП", "zdvp"], ["здвп", "zdvp"], ["zdvp", "zdvp"], ["ЗДПВ", "zdvp"], ["закон за движ по път", "zdvp"], ["кодекса на труда", "kt"], ["трудовия кодекс", "kt"], ["zakon za zadalzheniyata", "zzd"]] as const)
      expect(matchActs(acts, q)[0]?.act.slug, q).toBe(slug);
  });
  it("reads citations in any order and spelling", () => {
    const at = (q: string) => {
      const c = parseLooseCitation(q, acts);
      return c ? `${c.act.slug}/${pathSlug(c.path)}` : null;
    };
    expect(at("чл. 189з ЗДвП")).toBe("zdvp/chl-189z");
    expect(at("189з здвп")).toBe("zdvp/chl-189z");
    expect(at("ЗДвП 189з ал. 2")).toBe("zdvp/chl-189z/al-2");
    expect(at("здвп чл 189з, ал 2, т 1")).toBe("zdvp/chl-189z/al-2/t-1");
    expect(at("§ 5 ПЗР ЗППЦК")).toBe("zppck/pzr/par-5");
    expect(at("ЗППЦК § 5 ПЗР")).toBe("zppck/pzr/par-5");
    expect(at("chl 45 zzd")).toBe("zzd/chl-45");
    expect(at("чл. 45 от Закона за задълженията и договорите")).toBe("zzd/chl-45");
    expect(at("срок 14 дни")).toBeNull();
    expect(at("чл. 5 зд")).toBeNull();
  });
  it("marks the matched words in a snippet", () => {
    const { snippet, marks } = snippetOf("Наказателното постановление се обжалва пред районния съд.", new Set([stem("постановление"), stem("обжалва")]));
    expect(marks.map(([a, b]) => snippet.slice(a, b))).toEqual(["постановление", "обжалва"]);
  });
});

describe.runIf(!getIndex().demo)("search on the real corpus", () => {
  const idx = getSearchIndex();

  it("ignores function words and falls back to the closest matches", () => {
    const r = search(idx, "срок за обжалване на наказателно постановление");
    expect(r.total).toBeGreaterThan(0);
    expect(search(idx, "медиация несъществуващадумаху").partial).toBe(true);
  });

  it("completes the last word as you type and corrects a typo", () => {
    expect(search(idx, "наказателно постановл", 5, 0, { prefix: true }).total).toBeGreaterThan(0);
    expect(search(idx, "наказателно постановлние").total).toBeGreaterThan(0);
  });
});
