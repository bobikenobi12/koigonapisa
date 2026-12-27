// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { DRAFT_TTL, clearDraft, editedValues, loadDraft, newAttempt, saveDraft, toForm, valuesOf, withDefaultProof, type Stores } from "@/lib/lawyer-draft";

const memory = () => {
  const m = new Map<string, string>();
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
};
const stores = () => ({ local: memory(), session: memory() });
const answer = { verdict: "dispute", note: "ДВ, бр. 1 от 2020 г.", classification: "other", conflict: "on" };
const identity = { how: "kep", name: "Анна Петрова", route: "advocate", number: "1100012345", consent: "on" };
const kep = { token: "t", statement: "s", pdf: "cA==", code: "AB", expires: 1000 };

describe("the lawyer's draft (lib/lawyer-draft.ts)", () => {
  it("a reload brings back the answer, who the lawyer is, the sending's id and the file being signed", () => {
    const s = stores();
    saveDraft("f-1", { values: { ...answer, ...identity }, attempt: "a-1", kep }, s, 0);
    expect(loadDraft("f-1", s, 10)).toEqual({ values: { ...answer, ...identity }, attempt: "a-1", kep });
  });

  it("each problem has its own answer; the identity is the same person's", () => {
    const s = stores();
    saveDraft("f-1", { values: { ...answer, ...identity }, attempt: "a-1" }, s, 0);
    expect(loadDraft("f-2", s, 10)).toEqual({ values: identity });
    saveDraft("f-2", { values: { verdict: "confirm", ...identity }, attempt: "a-2" }, s, 0);
    expect(loadDraft("f-1", s, 10)?.values).toMatchObject(answer);
  });

  it("no name, number or email outlives the tab", () => {
    const s = stores();
    saveDraft("f-1", { values: { ...answer, ...identity, email: "a@example.invalid" }, attempt: "a-1", kep }, s, 0);
    expect([...s.local.m.values()].join()).not.toMatch(/Анна|1100012345|example|consent/);
    // the tab closed, the browser opened again: the answer is still there
    expect(loadDraft("f-1", { local: s.local, session: memory() }, 10)).toEqual({ values: answer, attempt: "a-1" });
  });

  it("an old draft and a statement past its time are not brought back", () => {
    const s = stores();
    saveDraft("f-1", { values: answer, attempt: "a-1", kep }, s, 0);
    expect(loadDraft("f-1", s, 1000)?.kep).toBeUndefined();
    expect(loadDraft("f-1", s, DRAFT_TTL)).toBeUndefined();
    expect(s.local.m.size).toBe(0);
  });

  it("once the server has it, nothing stays", () => {
    const s = stores();
    saveDraft("f-1", { values: { ...answer, ...identity }, attempt: "a-1", kep }, s, 0);
    clearDraft("f-1", s);
    expect(s.local.m.size + s.session.m.size).toBe(0);
    expect(loadDraft("f-1", s, 1)).toBeUndefined();
  });

  it("blocked, full or broken storage never breaks the form", () => {
    const boom = () => { throw new Error("SecurityError"); };
    const blocked: Stores = { local: { getItem: boom, setItem: boom, removeItem: boom }, session: undefined };
    expect(() => saveDraft("f-1", { values: answer }, blocked)).not.toThrow();
    expect(loadDraft("f-1", blocked)).toBeUndefined();
    expect(() => clearDraft("f-1", blocked)).not.toThrow();
    const s = stores();
    s.local.setItem("kn-answer:f-1", "{not json");
    expect(loadDraft("f-1", s)).toBeUndefined();
  });

  it("reads the form's own fields, and the way to sign from the visible choice", () => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ ...answer, how: "card", proof: "kep", finding: "f-1", as: "new", email: "" })) f.set(k, v);
    expect(valuesOf(f)).toEqual({ ...answer, how: "kep" });
  });

  it("a signed-in lawyer's form keeps the identity it does not show, and does not send it", () => {
    const f = new FormData();
    f.set("verdict", "confirm");
    // unticked and emptied fields are gone, not left over
    expect(editedValues({ ...answer, ...identity }, f, false)).toEqual({ ...identity, verdict: "confirm" });
    expect(editedValues({ ...answer, ...identity }, f, true)).toEqual({ verdict: "confirm" });
    expect([...toForm({ ...answer, ...identity }, false, { finding: "f-1", as: "lawyer", x: undefined }).keys()].sort()).toEqual(["as", "classification", "conflict", "finding", "note", "verdict"]);
    expect(toForm({ ...answer, ...identity }, true).get("name")).toBe("Анна Петрова");
  });

  it("a phone starts at the signed file, not at a card it can't read", () => {
    expect(withDefaultProof(undefined, true)).toEqual({ values: { how: "kep" } });
    expect(withDefaultProof({ values: { how: "card", note: "x" }, attempt: "a" }, true)?.values.how).toBe("card");
    expect(withDefaultProof(undefined, false)).toBeUndefined();
  });

  it("the id of a sending is one the server takes", () => {
    expect(newAttempt()).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect(newAttempt()).not.toBe(newAttempt());
  });
});
