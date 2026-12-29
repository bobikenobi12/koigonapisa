// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { Act } from "@murtvi/schema";
import { amenderOf, articleSlug, bareAmender, changesBetween, changesInIssue, changesUnder, gather, issueKey, issueStats, parseIssueKey, rangeOf } from "@/lib/legal/changes";
import { tokens, wordDiff } from "@/lib/legal/diff";
import { demoDataset } from "./helpers";

const ds = demoDataset();

describe("wordDiff", () => {
  it("marks the changed words and keeps the rest", () => {
    expect(wordDiff("срокът е 7 дни от връчването", "срокът е 14 дни от връчването")).toEqual([
      { op: "same", text: "срокът е " },
      { op: "del", text: "7 " },
      { op: "ins", text: "14 " },
      { op: "same", text: "дни от връчването" },
    ]);
  });

  it("joins back to both texts", () => {
    const a = "Съдът се произнася с решение в едномесечен срок.";
    const b = "Съдът се произнася с определение в тримесечен срок, считано от постъпването.";
    const d = wordDiff(a, b);
    expect(d.filter((r) => r.op !== "ins").map((r) => r.text).join("")).toBe(a);
    expect(d.filter((r) => r.op !== "del").map((r) => r.text).join("")).toBe(b);
  });

  it("handles insertion from nothing and deletion to nothing", () => {
    expect(wordDiff("", "нов текст")).toEqual([{ op: "ins", text: "нов текст" }]);
    expect(wordDiff("стар текст", "")).toEqual([{ op: "del", text: "стар текст" }]);
    expect(tokens("a  b")).toEqual(["a  ", "b"]);
  });
});

describe("changes per ДВ issue", () => {
  it("issue keys round-trip", () => {
    expect(parseIssueKey(issueKey({ year: 2022, number: 5 }))).toEqual({ year: 2022, number: 5 });
    expect(parseIssueKey("2022-x")).toBeNull();
  });

  it("every issue of every demo act lists the provisions its versions name", () => {
    for (const act of ds.acts) {
      for (const row of issueStats(act)) {
        const c = changesInIssue(act, row.dv);
        expect(c?.changes.length).toBe(row.total);
        expect(Object.values(row.kinds).reduce((a, b) => a + b, 0)).toBe(row.total);
        for (const k of ["inserted", "amended", "repealed", "voided", "other"] as const) expect(c?.changes.filter((x) => x.kind === k).length, k).toBe(row.kinds[k]);
        for (const ch of c?.changes ?? []) {
          const u = act.units.find((x) => x.slug === ch.unit.slug)!;
          expect(u.versions.some((v) => v.cause.dv?.year === row.dv.year && v.cause.dv.number === row.dv.number)).toBe(true);
          if (ch.kind === "amended") expect(ch.diff.some((r) => r.op !== "same")).toBe(true);
        }
      }
    }
  });

  it("lists an issue once when several laws in it changed the act", () => {
    const zpp = ds.acts.find((a) => a.summary.slug === "zpp")!;
    const e = zpp.timeline.at(-1)!;
    const twice = { ...zpp, timeline: [...zpp.timeline, { ...e, change: "Изменен с ЗИД на друг закон: 2 приложени промени" }, e] };
    const rows = issueStats(twice);
    expect(rows).toHaveLength(issueStats(zpp).length);
    expect(new Set(rows.map((r) => issueKey(r.dv))).size).toBe(rows.length);
    expect(rows.at(-1)!.by).toContain("ЗИД на друг закон");
    expect(rows.at(-1)!.by).not.toContain("ЗИД на друг закон: 2 приложени промени");
  });

  it("a repeal is reported with the text it removed", () => {
    const zpp = ds.acts.find((a) => a.summary.slug === "zpp")!;
    const all = issueStats(zpp).flatMap((r) => changesInIssue(zpp, r.dv)!.changes);
    const repeal = all.find((c) => c.kind === "repealed" && c.unit.slug === "chl-7");
    expect(repeal?.before).toBeTruthy();
  });

  it("names the amending law without the pipeline's count", () => {
    expect(amenderOf("Изменен с ЗИД на ЗНИ: 3 приложени промени")).toBe("ЗИД на ЗНИ");
    expect(amenderOf("Изменен с Решение № 3 на КС: 1 приложени промени")).toBe("Решение № 3 на КС");
    expect(amenderOf("Обнародван")).toBeUndefined();
    expect(bareAmender("§ 6 от ЗИД на ЗМед (ДВ, бр. 11 от 2023 г.)")).toBe("§ 6 от ЗИД на ЗМед");
  });

  it("an unknown issue gives null", () => {
    expect(changesInIssue(ds.acts[0]!, { year: 1901, number: 1 })).toBeNull();
  });
});

describe("changesBetween", () => {
  const dates = (act: (typeof ds.acts)[number]) => [...new Set(act.units.flatMap((u) => u.versions.map((v) => v.span.from)))].sort();

  it("is empty for the same day and matches the per-issue changes across one issue", () => {
    for (const act of ds.acts) {
      const ds_ = dates(act);
      expect(changesBetween(act, ds_.at(-1)!, ds_.at(-1)!)).toEqual([]);
      for (const e of act.timeline) {
        const issue = changesInIssue(act, e.dv)!;
        for (const c of issue.changes) {
          if (c.kind === "other") continue;
          const day = c.from;
          const prev = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10);
          const r = changesBetween(act, prev, day).find((x) => x.unit.slug === c.unit.slug);
          expect(r, `${act.summary.slug} ${c.unit.label} on ${day}`).toBeDefined();
          expect(r!.after).toBe(c.after);
          expect(r!.by.some((d) => d.year === e.dv.year && d.number === e.dv.number)).toBe(true);
        }
      }
    }
  });

  it("joins the diff back to the texts on both days", () => {
    for (const act of ds.acts) {
      const d = dates(act);
      for (const r of changesBetween(act, d[0]!, d.at(-1)!)) {
        expect(r.diff.filter((x) => x.op !== "ins").map((x) => x.text).join("")).toBe(r.before ?? "");
        expect(r.diff.filter((x) => x.op !== "del").map((x) => x.text).join("")).toBe(r.after ?? "");
      }
    }
  });
});

describe("changesUnder", () => {
  it("keeps the changes of one provision and its parts, not of its neighbours", () => {
    const at = (slug: string) => ({ unit: { slug } });
    const all = ["chl-18", "chl-183", "chl-183/al-1", "chl-183/al-1/t-1", "chl-183/al-10", "chl-183a"].map(at);
    const under = (slug: string) => changesUnder(all, slug).map((c) => c.unit.slug);
    expect(under("chl-183")).toEqual(["chl-183", "chl-183/al-1", "chl-183/al-1/t-1", "chl-183/al-10"]);
    expect(under("chl-183/al-1")).toEqual(["chl-183/al-1", "chl-183/al-1/t-1"]);
    expect(under("chl-9")).toEqual([]);
  });
});

describe("rangeOf", () => {
  it("orders the days and defaults to the year before the data's date", () => {
    expect(rangeOf("2024-05-01", "2023-01-01", "2026-06-01")).toEqual(["2023-01-01", "2024-05-01"]);
    expect(rangeOf(undefined, undefined, "2026-06-01")).toEqual(["2025-06-01", "2026-06-01"]);
    expect(rangeOf("nonsense", "2026-02-01", "2026-06-01")).toEqual(["2025-02-01", "2026-02-01"]);
    expect(rangeOf(undefined, "2024-02-29", "2026-06-01")).toEqual(["2023-02-28", "2024-02-29"]);
  });

  it("stays within the days the act is known on", () => {
    expect(rangeOf("2025-01-01", "2030-01-01", "2026-06-01")).toEqual(["2025-01-01", "2026-06-01"]);
    expect(rangeOf("1960-01-01", "2024-05-01", "2026-06-01", "2021-06-02")).toEqual(["2021-06-02", "2024-05-01"]);
    expect(rangeOf("1960-01-01", "1970-01-01", "2026-06-01", "2021-06-02")).toEqual(["2021-06-02", "2021-06-02"]);
  });
});

describe("gather", () => {
  const seg = (t: string, n: number) => ({ t, n, s: 0 });
  const unit = (slug: string, path: ReturnType<typeof seg>[], from: string) => ({ slug, label: slug, path, versions: [{ span: { from } }] });
  const units = [unit("chl-5", [seg("art", 5)], "2020-01-01"), unit("chl-5/al-1", [seg("art", 5), seg("para", 1)], "2020-01-01"), unit("chl-5/al-1/t-1", [seg("art", 5), seg("para", 1), seg("item", 1)], "2020-01-01"), unit("chl-6", [seg("art", 6)], "2000-01-01"), unit("chl-6/al-2", [seg("art", 6), seg("para", 2)], "2020-01-01")];
  const act = { units } as unknown as Act;
  const change = (slug: string) => ({ unit: units.find((u) => u.slug === slug)! as unknown as Act["units"][number], kind: "inserted" as const, by: "§ 1" });
  it("makes a new article one entry, and leaves a new алинея of an old one to itself", () => {
    const got = gather(act, [change("chl-5/al-1"), change("chl-5/al-1/t-1"), change("chl-6/al-2")], (a) => a.versions[0]!.span.from >= "2020-01-01");
    expect(got.map((g) => [(g.whole ?? g.unit).slug, g.under.length])).toEqual([["chl-5", 1], ["chl-6/al-2", 0]]);
  });
  it("knows the article of a provision", () => {
    expect(articleSlug(units[2] as never)).toBe("chl-5");
    expect(articleSlug({ slug: "dr/par-1/t-3", path: [seg("sec", 1), seg("item", 3)] as never })).toBe("dr/par-1");
  });
});
