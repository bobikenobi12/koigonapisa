// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { initialForm, needsNewFile, reduceForm, settled, type FormEvent, type FormState, type Who } from "@/lib/lawyer-form-state";
import type { LawyerState } from "@/lib/lawyer-outcome";
import bg from "@/messages/bg.json";

const values = { verdict: "dispute", note: "дълга бележка", name: "Анна Ивнова" };
const kep = { token: "t", statement: "s", pdf: "cA==", code: "AB", expires: 1 };
const lawyer: Who = { as: "lawyer", id: "L-1", verified: true };
const start = (who: Who = { as: "new" }) => reduceForm(initialForm(who, "a-1"), { type: "edited", values });
const run = (s: FormState, ...events: FormEvent[]) => events.reduce(reduceForm, s);
const reply = (state: LawyerState): FormEvent[] => [{ type: "sent" }, { type: "answered", state }];

/** Every outcome there is: a new one must be added here too (the type checks it). */
const EVERY: { [K in LawyerState["status"]]: Extract<LawyerState, { status: K }>[] } = {
  idle: [{ status: "idle" }],
  filed: [{ status: "filed", number: 1, url: "u" }, { status: "filed", id: "L-1", verified: true }],
  card: [{ status: "card", url: "https://kep.example.invalid/" }],
  kep: [{ status: "kep", ...kep }],
  invalid: [{ status: "invalid", errors: { note: "too_big" } }],
  "session-expired": [{ status: "session-expired", was: "lawyer" }, { status: "session-expired", was: "proven" }],
  pending: [{ status: "pending", mail: "sent", ref: "KN-ABCDEF" }],
  waiting: [{ status: "waiting", ref: "KN-ABCDEF" }],
  "other-lawyer": [{ status: "other-lawyer" }],
  refused: [{ status: "refused", reason: "signature" }, { status: "refused", reason: "name-mismatch", kepName: "Anna Ivanova", typedName: "Анна Ивнова" }],
  unknown: [{ status: "unknown", kepName: "Anna" }, { status: "unknown" }, { status: "unknown", kepName: "Anna", declined: "not-found" }],
  "no-team": [{ status: "no-team" }, { status: "no-team", kepName: "Anna" }],
  expired: [{ status: "expired" }],
  forbidden: [{ status: "forbidden" }],
  "rate-limited": [{ status: "rate-limited", retryAfter: 61 }, { status: "rate-limited" }],
  "not-configured": [{ status: "not-configured" }],
  "upstream-error": [{ status: "upstream-error" }, { status: "upstream-error", kepName: "Anna" }, { status: "upstream-error", signedIn: "L-1" }],
};

describe("the lawyer's form (lib/lawyer-form-state.ts)", () => {
  it("no reply and no failure empties what was typed or leaves the form stuck", () => {
    for (const who of [{ as: "new" }, { as: "proven", name: "Anna" }, lawyer] as Who[])
      for (const a of Object.values(EVERY).flat()) {
        const s = run(start(who), ...reply(a));
        expect(s.values, a.status).toEqual(values);
        expect(s.busy, a.status).toBe(false);
        // each has something to show: a step, a sentence, or a field to correct
        if (a.status !== "idle") expect(s.phase.at !== "answer" || s.notice || Object.keys(s.errors).length, JSON.stringify(a)).toBeTruthy();
      }
    for (const reason of ["offline", "network", "timeout", "server", "rate-limited"] as const) {
      const s = run(start(), { type: "sent" }, { type: "failed", reason });
      expect([s.values, s.busy, s.phase.at]).toEqual([values, false, "answer"]);
    }
  });

  it("every notice has its Bulgarian text", () => {
    const said = new Set<string>();
    for (const a of Object.values(EVERY).flat()) {
      const n = run(start(), ...reply(a)).notice;
      if (n && n.key !== "refused") said.add(n.key);
    }
    for (const reason of ["offline", "network"] as const) said.add(run(start(), { type: "failed", reason }).notice!.key);
    expect([...said].filter((k) => !(k in bg.lawyers.notice))).toEqual([]);
    expect(Object.keys(bg.lawyers.notice).filter((k) => !said.has(k))).toEqual(["gone"]);
  });

  it("offline: nothing was sent. A lost reply: we do not know, and say so", () => {
    expect(run(start(), { type: "failed", reason: "offline" }).notice).toEqual({ key: "offline" });
    for (const reason of ["network", "timeout", "server"] as const) expect(run(start(), { type: "failed", reason }).notice).toEqual({ key: "unsure" });
  });

  it("a name that is not the КЕП's: both names, the field marked, and no second КЕП", () => {
    const s = run(start(), ...reply(EVERY.refused[1]!));
    expect(s).toMatchObject({ phase: { at: "answer" }, who: { as: "proven", name: "Anna Ivanova" }, errors: { name: "mismatch" }, notice: { key: "nameMismatch", kep: "Anna Ivanova", typed: "Анна Ивнова" } });
    expect(s.refusals).toBe(1);
    // the mark goes when the name is corrected
    expect(reduceForm(s, { type: "edited", values: { ...values, name: "Анна Иванова" }, field: "name" }).errors).toEqual({});
  });

  it("the КЕП passed and something after it failed: only the answer is sent again", () => {
    expect(run(start(), ...reply({ status: "kep", ...kep }), ...reply({ status: "upstream-error", kepName: "Anna" }))).toMatchObject({ phase: { at: "answer" }, who: { as: "proven" }, notice: { key: "provenNotFiled" } });
    expect(run(start(), ...reply({ status: "upstream-error", signedIn: "L-2" }))).toMatchObject({ who: { as: "lawyer", id: "L-2" }, notice: { key: "signedInNotFiled" } });
  });

  it("a session that ended: the form asks who they are, and stops saying so once they sign in", () => {
    const s = run(start(lawyer), ...reply({ status: "session-expired", was: "lawyer" }));
    expect(s).toMatchObject({ who: { as: "new" }, notice: { key: "sessionExpired" }, values });
    // the page drawn again without a session keeps the explanation
    expect(reduceForm(s, { type: "who", who: { as: "new" } }).notice).toEqual({ key: "sessionExpired" });
    expect(reduceForm(s, { type: "who", who: lawyer })).toMatchObject({ who: lawyer, notice: undefined, values });
  });

  it("a refused file stays at the file; only a used or late one asks for a new", () => {
    const at = run(start(), ...reply({ status: "kep", ...kep }));
    expect(run(at, ...reply({ status: "refused", reason: "signature" })).phase.at).toBe("sign");
    const need = (a: LawyerState) => needsNewFile(run(at, ...reply(a)).notice);
    expect(need({ status: "refused", reason: "signature" })).toBe(false);
    expect(need({ status: "refused", reason: "revocation-unavailable" })).toBe(false);
    expect(need({ status: "refused", reason: "replay" })).toBe(true);
    expect(need({ status: "refused", reason: "time" })).toBe(true);
    expect(need({ status: "expired" })).toBe(true);
  });

  it("Back from the card: the filled form again; a finished page stays finished", () => {
    const card = run(start(), ...reply(EVERY.card[0]!));
    expect(card.phase.at).toBe("card");
    expect(reduceForm(card, { type: "returned" })).toMatchObject({ phase: { at: "answer" }, values });
    expect(reduceForm(card, { type: "back", how: "kep" }).values.how).toBe("kep");
    const filed = run(start(), ...reply(EVERY.filed[0]!));
    expect(reduceForm(filed, { type: "returned" }).phase.at).toBe("filed");
    // the cookie the КЕП left is used up, the page is drawn again: the outcome stays
    expect(reduceForm(run(start({ as: "proven", name: "Anna" }), ...reply(EVERY.pending[0]!)), { type: "who", who: { as: "new" } }).phase.at).toBe("pending");
  });

  it("a draft brings the lawyer back to the file being signed, unless it is not needed any more", () => {
    const draft = { values, attempt: "a-9", kep };
    const s = reduceForm(initialForm({ as: "new" }, ""), { type: "restored", draft });
    expect(s).toMatchObject({ phase: { at: "sign", kep }, values, attempt: "a-9", version: 1 });
    expect(reduceForm(initialForm(lawyer, ""), { type: "restored", draft })).toMatchObject({ phase: { at: "answer" }, values });
  });

  it("the draft goes only when the server or the team has the answer", () => {
    expect(Object.values(EVERY).flat().filter(settled).map((a) => a.status)).toEqual(["filed", "filed", "pending"]);
  });

  it("a reply that is none of ours never breaks the form", () => {
    expect(run(start(), ...reply({ error: "x" } as never))).toMatchObject({ notice: { key: "unsure" }, busy: false, values });
  });

  it("the wait is in minutes", () => {
    expect(run(start(), ...reply({ status: "rate-limited", retryAfter: 61 })).notice).toEqual({ key: "rate", minutes: 2 });
  });
});
