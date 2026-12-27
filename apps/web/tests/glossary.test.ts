import { describe, expect, it } from "vitest";
import bg from "@/messages/bg.json";
import { findTerms, getTerm, glossary, plainName } from "@/lib/glossary";
import style from "@/lib/glossary/style.json";

function strings(o: unknown, path: string[] = []): [string, string][] {
  if (typeof o === "string") return [[path.join("."), o]];
  if (Array.isArray(o)) return o.flatMap((v, i) => strings(v, [...path, String(i)]));
  if (o && typeof o === "object") return Object.entries(o).flatMap(([k, v]) => strings(v, [...path, k]));
  return [];
}

const ids = new Set(glossary.terms.map((t) => t.id));
const groups = new Set(glossary.groups.map((g) => g.id));

describe("terms.json", () => {
  it("has unique ids, known groups and sources, and related terms that exist", () => {
    expect(ids.size).toBe(glossary.terms.length);
    for (const t of glossary.terms) {
      expect(t.id).toMatch(/^[a-z0-9-]+$/);
      expect(groups.has(t.group), `${t.id}: group ${t.group}`).toBe(true);
      expect(t.sources.length, `${t.id}: no source`).toBeGreaterThan(0);
      for (const s of t.sources) expect(glossary.sources[s], `${t.id}: source ${s}`).toBeDefined();
      for (const r of t.related) expect(ids.has(r) && r !== t.id, `${t.id}: related ${r}`).toBe(true);
    }
  });

  it("explains each term in at most 25 words, ending with a full stop", () => {
    for (const t of glossary.terms) {
      expect(t.short.split(/\s+/).length, t.id).toBeLessThanOrEqual(25);
      expect(t.short, t.id).toMatch(/[.“]$/);
    }
  });

  it("links only inside the site", () => {
    for (const t of glossary.terms)
      for (const h of [t.example?.href, ...(t.basis ?? []).map((b) => b.href)]) if (h) expect(h, t.id).toMatch(/^\//);
  });

  it("never gives one word to two terms that are explained automatically", () => {
    const owner = new Map<string, string>();
    for (const t of glossary.terms.filter((t) => t.auto))
      for (const f of new Set([plainName(t).toLowerCase(), ...t.forms.map((f) => f.toLowerCase()), ...t.abbr])) {
        expect(owner.get(f) ?? t.id, f).toBe(t.id);
        owner.set(f, t.id);
      }
  });
});

describe("findTerms", () => {
  it("finds a term once, in any of its forms, and abbreviations only with their case", () => {
    expect(findTerms("Неработещи препратки и препратка. Пак неработеща препратка.").map((m) => m.id)).toEqual(["neraboteshta-prepratka", "prepratka"]);
    expect(findTerms("обявена с решение на КС")).toHaveLength(1);
    expect(findTerms("др. и пр.")).toEqual([]);
    expect(getTerm("prepratka")?.term).toBe("препратка");
  });
});

describe("style.json", () => {
  const sources = new Set(Object.keys(style.sources));

  it("has one row per concept, with sources and terms that exist", () => {
    expect(new Set(style.rows.map((r) => r.concept)).size).toBe(style.rows.length);
    for (const r of [...style.rows, ...style.strings]) for (const s of r.source) expect(sources.has(s), s).toBe(true);
    for (const r of style.rows) if ("term" in r && r.term) expect(ids.has(r.term), r.term).toBe(true);
    expect(new Set(style.strings.map((s) => s.id)).size).toBe(style.strings.length);
  });

  const all = strings(bg);
  const every = [...all, ...strings(glossary.terms.map((t) => [t.term, t.short, t.legal ?? "", t.example?.text ?? ""]))];

  // `pending`: keys that still have the form until the page they belong to is rewritten. Take a key out when its string is fixed; never add one.
  for (const b of style.banned) {
    const re = new RegExp(b.pattern, "caseSensitive" in b && b.caseSensitive ? "u" : "iu");
    const pending: string[] = "pending" in b ? (b.pending ?? []) : [];
    it(`bg.json does not say ${b.id}: use ${b.use}`, () => {
      const hits = (pending.length ? all : every).filter(([, s]) => re.test(s)).map(([k]) => k);
      expect(hits.filter((k) => !pending.includes(k)), b.why).toEqual([]);
      const known = new Set(all.map(([k]) => k));
      expect(pending.filter((k) => known.has(k) && !hits.includes(k)), "fixed: remove from pending").toEqual([]);
    });
  }
});
