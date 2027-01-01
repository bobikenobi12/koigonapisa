// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EuAct } from "@murtvi/schema";
import { findEuCitations } from "@/lib/legal/eu-cite";
import { eurLexUrl, euStatus, nextDay, resolveEu } from "@/lib/legal/eu-status";

const TAKEN = "2027-01-01";
// as CELLAR returned them on 1.01.2027 (measures and titles cut)
const GDPR = EuAct.parse({ celex: "32016R0679", kind: "R", year: 2016, number: 679, types: ["REG"], inForce: true, entryIntoForce: ["2016-05-24", "2018-05-25"], openEnded: true });
const DIR_95_46 = EuAct.parse({ celex: "31995L0046", kind: "L", year: 1995, number: 46, inForce: false, entryIntoForce: ["1995-12-13"], endOfValidity: "2018-05-24", repealedBy: ["32016R0679"] });
const NO_FLAG = EuAct.parse({ celex: "31995R0001", kind: "R", year: 1995, number: 1, eli: "http://data.europa.eu/eli/reg/1995/1/oj" });
const table = new Map([GDPR, DIR_95_46, NO_FLAG].map((a) => [a.celex, a]));
const lookup = (celex: string) => table.get(celex);

describe("euStatus", () => {
  it("in force: the flag and an open end; both entry days are kept and none is named", () => {
    expect(euStatus(GDPR, TAKEN, TAKEN)).toEqual({ state: "in-force", starts: ["2016-05-24", "2018-05-25"] });
    expect(euStatus(GDPR, "2017-01-01", TAKEN)).toEqual({ state: "in-force", starts: ["2016-05-24", "2018-05-25"] });
  });
  it("not yet in force before the first day CELLAR gives", () => {
    expect(euStatus(GDPR, "2016-05-23", TAKEN)).toEqual({ state: "not-yet", starts: ["2016-05-24", "2018-05-25"] });
  });
  it("not in force from the day after the last day, with who repealed it", () => {
    expect(euStatus(DIR_95_46, TAKEN, TAKEN)).toEqual({ state: "not-in-force", starts: ["1995-12-13"], until: "2018-05-24", since: "2018-05-25", by: ["32016R0679"] });
    expect(euStatus(DIR_95_46, "2018-05-25", TAKEN).state).toBe("not-in-force");
  });
  it("was in force on its last day and before it", () => {
    expect(euStatus(DIR_95_46, "2018-05-24", TAKEN)).toEqual({ state: "in-force", starts: ["1995-12-13"], until: "2018-05-24", by: ["32016R0679"] });
    expect(euStatus(DIR_95_46, "1995-12-12", TAKEN).state).toBe("not-yet");
  });
  it("no flag is no data, never in force", () => {
    expect(euStatus(NO_FLAG, TAKEN, TAKEN)).toEqual({ state: "no-data", reason: "no-flag" });
    expect(euStatus({ ...NO_FLAG, openEnded: true, entryIntoForce: ["1995-01-04"] }, TAKEN, TAKEN)).toEqual({ state: "no-data", reason: "no-flag", starts: ["1995-01-04"] });
  });
  it("two ends, two flags, no end, and a flag against its end are no data", () => {
    const base = { celex: "32001D0001", kind: "D" as const, year: 2001, number: 1 };
    expect(euStatus({ ...base, inForce: false, endsStated: ["2000-03-27", "9999-12-31"], conflicts: ["endOfValidity"] }, TAKEN, TAKEN).reason).toBe("two-ends");
    expect(euStatus({ ...base, conflicts: ["inForce"] }, TAKEN, TAKEN).reason).toBe("two-flags");
    expect(euStatus({ ...base, inForce: true }, TAKEN, TAKEN).reason).toBe("no-end");
    expect(euStatus({ ...base, inForce: false }, TAKEN, TAKEN).reason).toBe("no-end");
    // flagged in force, yet ended before the snapshot (32016R0079 on 1.01.2027)
    expect(euStatus({ ...base, inForce: true, endOfValidity: "2016-12-31" }, TAKEN, TAKEN).reason).toBe("disagree");
    // flagged not in force, yet no end is set
    expect(euStatus({ ...base, inForce: false, openEnded: true, entryIntoForce: ["2001-01-01"] }, TAKEN, TAKEN).reason).toBe("disagree");
  });
  it("a past day needs a first day; an end still to come is said", () => {
    const base = { celex: "32016L0774", kind: "L" as const, year: 2016, number: 774, inForce: true };
    expect(euStatus({ ...base, openEnded: true }, "2020-01-01", TAKEN)).toEqual({ state: "no-data", reason: "no-start" });
    expect(euStatus({ ...base, openEnded: true }, TAKEN, TAKEN)).toEqual({ state: "in-force" });
    expect(euStatus({ ...base, entryIntoForce: ["2016-06-08"], endOfValidity: "2028-08-31" }, TAKEN, TAKEN)).toEqual({ state: "in-force", starts: ["2016-06-08"], until: "2028-08-31" });
  });
  it("counts days across months and years", () => {
    expect(nextDay("2018-05-24")).toBe("2018-05-25");
    expect(nextDay("2020-02-28")).toBe("2020-02-29");
    expect(nextDay("2026-12-31")).toBe("2027-01-01");
  });
});

describe("resolveEu", () => {
  it("finds the act by type and number", () => {
    expect(resolveEu(findEuCitations("Директива 95/46/ЕО")[0]!, lookup)).toEqual({ found: true, act: DIR_95_46 });
    expect(resolveEu(findEuCitations("Регламент (ЕС) 2016/679")[0]!, lookup)).toMatchObject({ found: true });
  });
  it("does not know an act the table lacks", () => {
    expect(resolveEu(findEuCitations("Регламент (ЕС) 2099/1")[0]!, lookup)).toEqual({ found: false, why: "not-in-table" });
  });
  it("takes the other reading when only it exists, and chooses none when both do", () => {
    const a = EuAct.parse({ celex: "31987D0095", kind: "D", year: 1987, number: 95 });
    const b = EuAct.parse({ celex: "31995D0087", kind: "D", year: 1995, number: 87 });
    const c = findEuCitations("Решение № 87/95/ЕИО")[0]!;
    expect(resolveEu(c, (x) => (x === a.celex ? a : undefined))).toEqual({ found: true, act: a });
    expect(resolveEu(c, (x) => (x === a.celex ? a : x === b.celex ? b : undefined))).toEqual({ found: false, why: "two-readings" });
  });
  it("links to the act on EUR-Lex", () => {
    expect(eurLexUrl("32016R0679")).toBe("https://eur-lex.europa.eu/legal-content/BG/TXT/?uri=CELEX:32016R0679");
  });
});

describe("the schema of a snapshot line", () => {
  it("is the one in packages/schema/murtvi.schema.json", () => {
    const REPO = path.resolve(__dirname, "../../..");
    const json = JSON.parse(readFileSync(path.join(REPO, "packages/schema/murtvi.schema.json"), "utf8")) as { $defs: Record<string, { properties: object; required: string[] }> };
    expect(Object.keys(json.$defs.EuAct!.properties).sort()).toEqual(Object.keys(EuAct.shape).sort());
    expect(json.$defs.EuAct!.required).toEqual(["celex", "kind", "year", "number"]);
    expect(() => EuAct.parse({ celex: "32016R0679R(01)", kind: "R", year: 2016, number: 679 })).toThrow();
  });
});
