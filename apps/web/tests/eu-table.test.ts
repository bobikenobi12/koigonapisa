// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openEuTable } from "@/lib/eu";

function snapshot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "eu-"));
  mkdirSync(path.join(dir, "shards"));
  writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ takenAt: "2027-01-01T03:00:00Z", attribution: "Source: Publications Office of the European Union", attributionBg: "Източник: Служба за публикации на Европейския съюз", partial: false }));
  writeFileSync(
    path.join(dir, "shards", "R2016.jsonl"),
    `${JSON.stringify({ celex: "32016R0679", kind: "R", year: 2016, number: 679, inForce: true, entryIntoForce: ["2016-05-24", "2018-05-25"], openEnded: true })}\n${JSON.stringify({ celex: "32016R0052", kind: "R", year: 2016, number: 52 })}\n`,
  );
  return dir;
}

describe("the EU snapshot on disk", () => {
  it("is absent when nothing was fetched: nothing is said", () => {
    expect(openEuTable(path.join(tmpdir(), "no-such-eu-snapshot"))).toBeNull();
  });
  it("gives an act by its CELEX number, the day it was taken and the credit", () => {
    const t = openEuTable(snapshot())!;
    expect(t.takenAt).toBe("2027-01-01");
    expect(t.attributionBg).toContain("Служба за публикации");
    expect(t.get("32016R0679")).toMatchObject({ inForce: true, entryIntoForce: ["2016-05-24", "2018-05-25"] });
    expect(t.get("32016R0052")).toEqual({ celex: "32016R0052", kind: "R", year: 2016, number: 52 });
    expect(t.get("32016R0052")).not.toHaveProperty("inForce");
  });
  it("does not know what it does not hold", () => {
    const t = openEuTable(snapshot())!;
    expect(t.get("32016R9999")).toBeUndefined();
    expect(t.get("31995L0046")).toBeUndefined();
    expect(t.get("../../etc/passwd")).toBeUndefined();
    expect(t.get("62016CJ0001")).toBeUndefined();
  });
});
