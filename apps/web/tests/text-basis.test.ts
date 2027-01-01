// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { Version, VersionBasis, type ActSummary, type Unit, type Version as V } from "@murtvi/schema";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import { checkCitation } from "@/lib/legal/check";
import { checkDecree } from "@/lib/legal/decree";
import { decreeReport } from "@/lib/legal/report";
import { basisOf, copiesOf, copyWords, isWhole, type BasisNote } from "@/lib/legal/text-basis";
import { toolGetProvision } from "@/lib/mcp-tools";
import messages from "@/messages/bg.json";
import { demoDataset } from "./helpers";

const words = { publisher: "Районен съд – Гълъбово", url: "https://court.test/a.pdf", original: "https://court.test/", origin: "a remark that is not for readers", through: { year: 2007, number: 59 } };
const COPY = { publisher: "Районен съд – Гълъбово", url: "https://court.test/", through: "59/2007" };
const table = { start: "1990-11-23", dv: 1, supported: 1, copyOnly: 1, secondTexts: [{ id: "ns-1950", kind: "adopted" as const, date: "1950-11-03", url: "https://ns.test/" }], copies: [{ id: "rs", ...COPY }] };
const unit = (slug: string, basis?: V["basis"]): Unit => ({
  slug, path: [], label: slug,
  versions: [{ span: { from: "2000-01-01" }, status: "live", text: "Текст.", cause: { type: "seed" }, ...(basis ? { basis } : {}) }],
});
const t = createTranslator({ locale: "bg", messages, namespace: "check" });
const say = (b: BasisNote | undefined) => {
  const w = copyWords(b);
  return w && t("basis", { ...w, act: "ЗАНН" });
};
const on = (units: Unit[], textBasis: ActSummary["textBasis"] = table) => basisOf({ textBasis }, units, "2026-12-28", [COPY]);

describe("the copies an act's words are from", () => {
  it("come from how the act was rebuilt until its table names them, without the registry's remark", () => {
    expect(copiesOf({}, { unknownBase: { from: { year: 1990, number: 94 }, words } })).toEqual([COPY]);
    expect(copiesOf({}, { seed: words })).toEqual([COPY]);
    expect(copiesOf({ textBasis: table }, { seed: words })).toEqual(table.copies);
  });

  it("are none for an act rebuilt from ДВ, or when its table has nothing from a copy", () => {
    expect(copiesOf({}, undefined)).toEqual([]);
    expect(copiesOf({}, { unknownBase: { from: { year: 1990, number: 94 } } })).toEqual([]);
    expect(copiesOf({ textBasis: { ...table, copyOnly: 0 } }, { seed: words })).toEqual([]);
  });
});

describe("what a provision's words rest on", () => {
  it("only the act is known: said of the act", () => {
    const b = on([unit("chl-1")], undefined);
    expect(b).toEqual({ scope: "act", kind: "copy", sources: [COPY] });
    expect(say(b)).toBe("Думите на част от разпоредбите в ЗАНН са от един консолидиран текст (Районен съд – Гълъбово) и не са потвърдени в „Държавен вестник“.");
  });

  it("copy: said of the provision, or of a part of it", () => {
    const copy = { kind: "copy" as const, text: "rs" };
    expect(say(on([unit("chl-1", copy)]))).toBe("Думите тук са от един консолидиран текст (Районен съд – Гълъбово) и не са потвърдени в „Държавен вестник“.");
    const b = on([unit("chl-1", { kind: "dv", dv: ["59/2007"] }), unit("chl-1/al-1", copy)]);
    expect(b).toEqual({ scope: "provision", kind: "copy", part: true, sources: table.copies });
    expect(say(b)).toMatch(/^Част от думите тук са /);
  });

  it("supported and dv: in the field, and nothing to read", () => {
    const b = on([unit("chl-1", { kind: "supported", text: "ns-1950", dv: ["12/1993"] })]);
    expect(b).toEqual({ scope: "provision", kind: "supported", sources: table.secondTexts, dv: ["12/1993"] });
    expect(say(b)).toBeUndefined();
    expect(on([unit("chl-1", { kind: "dv", dv: ["59/2007"] })])).toEqual({ scope: "provision", kind: "dv", dv: ["59/2007"] });
  });

  it("a part that is not marked is not taken as confirmed", () => {
    expect(on([unit("chl-1", { kind: "dv", dv: ["59/2007"] }), unit("chl-1/al-1")])).toMatchObject({ scope: "act", kind: "copy" });
  });

  it("nothing is said of an act without a copy, or of a day without a text", () => {
    expect(basisOf({}, [unit("chl-1")], "2026-12-28", [])).toBeUndefined();
    expect(basisOf({}, [unit("chl-1")], "1999-12-31", [COPY])).toBeUndefined();
  });
});

describe("the answers", () => {
  const ds = { ...demoDataset(), copies: () => [COPY] };
  const act = ds.acts[0]!;
  const u = act.units.find((x) => x.versions.at(-1)!.status === "live" && x.versions.at(-1)!.text && x.path.length === 1)!;

  it("the check and get_provision carry the field; without copies they do not", () => {
    const q = `${u.label.split(" ").slice(0, 2).join(" ")} от ${act.summary.short}`;
    const day = ds.index.asOf;
    expect(checkCitation(ds, q, day, day)).toMatchObject({ type: "verdict", verdict: "ok", basis: { scope: "act", kind: "copy", sources: [COPY] } });
    expect(checkCitation(demoDataset(), q, day, day)).not.toHaveProperty("basis");
    expect(JSON.stringify(toolGetProvision(ds, act.summary.slug, u.slug, day))).toContain('"basis":{"scope":"act","kind":"copy"');
  });

  it("a decree's report says it once for each act", () => {
    const live = act.units.filter((x) => x.path.length === 1 && x.path[0]!.t === "art" && x.versions.at(-1)!.status === "live" && x.versions.at(-1)!.text).slice(0, 2);
    const text = live.map((x) => `${x.label.split(" ").slice(0, 2).join(" ")} от ${act.summary.short}`).join("; ");
    const r = checkDecree(ds, text, ds.index.asOf, ds.index.asOf);
    if (r.type !== "decree") throw new Error(r.type);
    const rep = decreeReport(r, { lang: "bg" });
    expect(rep.rows.length).toBe(2);
    expect(rep.rows.map((x) => Boolean(x.copy))).toEqual([true, false]);
  });
});

describe("an act is whole", () => {
  const coverage = { failedSteps: 6, supersededSteps: 6 } as ActSummary["coverage"];
  it("when every failed step was on a text replaced since", () => {
    expect(isWhole({ consolidation: "partial", coverage })).toBe(true);
    expect(isWhole({ consolidation: "partial", coverage: { ...coverage!, supersededSteps: 5 } })).toBe(false);
    expect(isWhole({ consolidation: "partial" })).toBe(false);
    expect(isWhole({ consolidation: "complete" })).toBe(true);
  });
});

describe("Version.basis", () => {
  it("names a text with supported and copy, and only with them", () => {
    expect(VersionBasis.safeParse({ kind: "copy", text: "rs" }).success).toBe(true);
    expect(VersionBasis.safeParse({ kind: "dv", dv: ["12/1993"] }).success).toBe(true);
    expect(VersionBasis.safeParse({ kind: "copy" }).success).toBe(false);
    expect(VersionBasis.safeParse({ kind: "dv", text: "rs" }).success).toBe(false);
    expect(VersionBasis.safeParse({ kind: "dv", dv: ["ДВ 12"] }).success).toBe(false);
    expect(Version.safeParse(unit("chl-1", { kind: "copy", text: "rs" }).versions[0]).success).toBe(true);
  });
});
