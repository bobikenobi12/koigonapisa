// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The dictionary of the search (data/search-lexicon.json): how it matches, and that every entry holds in the acts it names. */

import { describe, expect, it } from "vitest";
import { getIndex, getSearchIndex } from "@/lib/data";
import { CORE_ACTS, LEXICON, lexiconMatches, lexKey } from "@/lib/search-lexicon";
import { LIVE } from "@/lib/search-meta";
import { phraseAt } from "@/lib/search-rank";
import { fold, stem, WORD } from "@/lib/search-text";

const keys = (q: string) => q.split(" ").map(lexKey);

describe("matching", () => {
  it("meets a phrase in any inflection", () => {
    expect(lexiconMatches(keys("шофьорската книжка"))[0]?.entry.to).toContain("свидетелство за управление");
    expect(lexiconMatches(keys("шофьорски книжки"))).toHaveLength(1);
  });
  it("takes the longest entry and none twice", () => {
    const m = lexiconMatches(keys("отнемане шофьорска книжка глоба"));
    expect(m[0]).toMatchObject({ at: 0, length: 3 });
  });
  it("completes the word being typed, only when told so", () => {
    expect(lexiconMatches(keys("шофьорска кни"))).toEqual([]);
    expect(lexiconMatches(keys("шофьорска кни"), 1)[0]).toMatchObject({ partial: true });
  });
});

describe("the entries", () => {
  it("have a source and a basis", () => {
    for (const e of LEXICON) {
      expect(e.source.length, e.from[0]).toBeGreaterThan(0);
      expect(["law", "abbreviation", "usage", "pin"], e.from[0]).toContain(e.basis);
      expect(!!e.pin, e.from[0]).toBe(e.basis === "pin");
    }
  });
  it("say something and are listed once", () => {
    // The same words in another form are the same entry: the second would never be read.
    const from = LEXICON.flatMap((e, n) => [...new Set(e.from.map((f) => keys(f).join(" ")))].map((k) => [k, n, e.from[0]] as const));
    expect(from.filter(([k, n]) => from.some(([x, m]) => x === k && m < n)).map(([k, , f]) => `${k} (${f})`)).toEqual([]);
    for (const e of LEXICON) expect(e.to.length + (e.pin?.length ?? 0), e.from[0]).toBeGreaterThan(0);
  });
});

describe.runIf(!getIndex().demo)("on the certified export", () => {
  const index = getSearchIndex();
  const have = new Set(index.acts.map((a) => a.slug));
  const words = (s: string) => fold(s).match(WORD) ?? [];
  /** A provision's heading and text in force, or undefined when it is not in the corpus or not in force. */
  const read = (ref: string) => {
    const [act, ...rest] = ref.split("/");
    const u = index.units(act!);
    const i = u?.list.findIndex(([s]) => s === rest.join("/")) ?? -1;
    if (!u || i < 0 || !(index.meta.flags[u.first + i]! & LIVE)) return undefined;
    const d = index.doc(u.first + i);
    return [d.heading ?? "", d.current ?? ""];
  };
  const says = (ref: string, phrase: string) => !!read(ref)?.some((t) => phraseAt(t, words(phrase)));

  it("names acts of the corpus", () => {
    expect([...CORE_ACTS].filter((a) => !have.has(a))).toEqual([]);
  });

  it("every source and pin exists and is in force", () => {
    expect(LEXICON.flatMap((e) => [...e.source, ...(e.pin ?? [])]).filter((p) => !read(p))).toEqual([]);
  });

  it("every phrase of the law stands word for word in a source of its entry", () => {
    expect(LEXICON.flatMap((e) => e.to.filter((t) => !e.source.some((s) => says(s, t))).map((t) => `${e.from[0]} → ${t}`))).toEqual([]);
  });

  it("an entry by the law itself has both in the act: the word and the law's phrase", () => {
    const bad = LEXICON.filter((e) => e.basis === "law").filter((e) => !e.source.some((s) => {
      const u = index.units(s.split("/")[0]!)!;
      return e.from.some((f) => (index.postings(stem(words(f)[0]!))?.ids ?? []).some((id) => id >= u.first && id < u.first + u.list.length));
    }));
    expect(bad.map((e) => e.from[0])).toEqual([]);
  });

  it("an abbreviation is made of the letters of its phrase", () => {
    // „Регламент (ЕС) 2016/679“ is known by the first letters of its subject.
    const bad = LEXICON.filter((e) => e.basis === "abbreviation" && !e.from.includes("gdpr")).filter((e) => {
      // In any order: „ООД“ is „дружество с ограничена отговорност“.
      const left = [...fold(e.to[0]!)];
      return [...e.from[0]!].some((c) => left.indexOf(c) < 0 || !left.splice(left.indexOf(c), 1).length);
    });
    expect(bad.map((e) => e.from[0])).toEqual([]);
  });

  it("pins only the few provisions the data keeps from being found", () => {
    expect(LEXICON.flatMap((e) => e.pin ?? []).sort()).toEqual(["zann/chl-34", "zann/chl-59", "zann/chl-82"]);
  });
});
