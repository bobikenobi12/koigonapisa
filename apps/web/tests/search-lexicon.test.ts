// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The everyday-to-legal dictionary (data/search-lexicon.json): how it matches, and that it holds on the real corpus. */

import { describe, expect, it } from "vitest";
import { getIndex, getSearchIndex } from "@/lib/data";
import { CORE_ACTS, LEXICON, lexiconMatches, lexKey, OUTSIDE } from "@/lib/search-lexicon";
import { LIVE } from "@/lib/search-meta";
import { stem, terms } from "@/lib/search-text";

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

  it("names acts of the corpus, and as outside only acts not in it", () => {
    expect([...CORE_ACTS, ...LEXICON.flatMap((e) => e.acts ?? [])].filter((a) => !have.has(a))).toEqual([]);
    expect(OUTSIDE.filter((o) => index.acts.some((a) => a.title.toLowerCase() === o.title.toLowerCase())).map((o) => o.short)).toEqual([]);
  });

  it("pins provisions that exist and are in force", () => {
    const bad = LEXICON.flatMap((e) => e.pin ?? []).filter((p) => {
      const [act, ...rest] = p.split("/");
      const u = index.units(act!);
      const i = u?.list.findIndex(([s]) => s === rest.join("/")) ?? -1;
      return i < 0 || !(index.meta.flags[u!.first + i]! & LIVE);
    });
    expect(bad).toEqual([]);
  });

  it("searches words the law uses", () => {
    const bad = LEXICON.flatMap((e) => e.to).filter((t) => terms(t).some((w) => w.length > 2 && !index.df(stem(w)) && !index.df(w)));
    expect(bad).toEqual([]);
  });
});
