// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import type { Finding } from "@murtvi/schema";
import type { Call } from "@/lib/api-client";
import type { Decision, LawyerQueueItem, StoredVerdict } from "@/lib/lawyer";
import { HOLD_MS, SENT_MS, STUCK_MS, allGiven, bodyOf, due, given, loadOutbox, nextAt, reduceOutbox, saveOutbox, type OutEvent, type Outbox } from "@/lib/lawyer-outbox";
import type { LawyerState } from "@/lib/lawyer-outcome";
import { problemHref, scopeOf, scopeOptions, upcoming, workOf } from "@/lib/lawyer-scope";
import { AREAS, areaOf } from "@/lib/practice-areas";
import bg from "@/messages/bg.json";

const item = (finding: string, by = "L-a") => ({ finding, label: finding, href: `/za-yuristi/proverka/${finding}`, values: { verdict: "confirm" as const }, seen: false, attempt: `attempt-${finding}`, by });
const run = (box: Outbox, ...events: OutEvent[]) => events.reduce(reduceOutbox, box);
const answered = (finding: string, now: number): OutEvent => ({ type: "answered", item: item(finding), now });
const ok = (data: LawyerState): Call<LawyerState> => ({ ok: true, status: 200, data });
const replied = (finding: string, reply: Call<LawyerState>, now: number): OutEvent => ({ type: "replied", finding, attempt: `attempt-${finding}`, reply, now });

describe("the outbox (lib/lawyer-outbox.ts)", () => {
  it("a choice is finished when what the page still has is answered here, not while something waits", () => {
    const box = run([], answered("a", 0));
    expect(allGiven([], given(box, "L-a"))).toBe(true);
    expect(allGiven(["a"], given(box, "L-a"))).toBe(true);
    expect(allGiven(["a", "b"], given(box, "L-a"))).toBe(false);
    expect(allGiven(["a"], given(box, "L-b"))).toBe(false);
  });

  it("holds an answer while it can be taken back, then sends it", () => {
    const box = run([], answered("a", 0));
    expect(due(box, "L-a", HOLD_MS - 1)).toBeUndefined();
    expect(nextAt(box, "L-a")).toBe(HOLD_MS);
    expect(due(box, "L-a", HOLD_MS)?.finding).toBe("a");
    expect(reduceOutbox(box, { type: "undone", finding: "a" })).toEqual([]);
    // on its way: it can only be changed
    expect(run(box, { type: "sending", finding: "a", now: HOLD_MS }, { type: "undone", finding: "a" })).toHaveLength(1);
  });

  it("the next answer sends the one before; one goes at a time", () => {
    const box = run([], answered("a", 0), answered("b", 100));
    expect(due(box, "L-a", 100)?.finding).toBe("a");
    const sending = reduceOutbox(box, { type: "sending", finding: "a", now: 100 });
    expect(due(sending, "L-a", 1e9)).toBeUndefined();
    expect(nextAt(sending, "L-a")).toBe(100 + STUCK_MS);
    const sent = reduceOutbox(sending, replied("a", ok({ status: "filed", standing: "one-left" }), 200));
    expect(sent[0]).toMatchObject({ state: "sent", standing: "one-left" });
    expect(given(sent, "L-a")).toEqual(["a", "b"]);
    expect(run(sent, { type: "tick", now: 200 + SENT_MS }).map((i) => i.finding)).toEqual(["b"]);
  });

  it("nothing is lost on a failure: it waits, and goes again by itself or when asked", () => {
    const sending = run([], answered("a", 0), { type: "sending", finding: "a", now: HOLD_MS });
    const off = reduceOutbox(sending, replied("a", { ok: false, reason: "offline" }, 7000));
    expect(off[0]).toMatchObject({ state: "failed", trouble: { key: "offline", kind: "wait" } });
    expect(off[0]!.at).toBeGreaterThan(7000);
    expect(due(reduceOutbox(off, { type: "retry", now: 7100 }), "L-a", 7100)?.finding).toBe("a");
    const rate = reduceOutbox(sending, replied("a", ok({ status: "rate-limited", retryAfter: 120 }), 7000));
    expect(rate[0]).toMatchObject({ at: 7000 + 120_000, trouble: { key: "rate", minutes: 2 } });
    // the session ended: not again until someone signs in
    const out = reduceOutbox(sending, replied("a", ok({ status: "session-expired", was: "lawyer" }), 7000));
    expect(due(out, "L-a", 1e12)).toBeUndefined();
    // a reply to a sending that was replaced meanwhile changes nothing
    expect(reduceOutbox(sending, { type: "replied", finding: "a", attempt: "older", reply: ok({ status: "filed" }), now: 1 })).toEqual(sending);
  });

  it("is sent only under the lawyer who gave it", () => {
    const box = run([], answered("a", 0));
    expect(due(box, "L-b", 1e9)).toBeUndefined();
    expect(due(box, undefined, 1e9)).toBeUndefined();
    expect(nextAt(box, "L-b")).toBeUndefined();
    expect(given(box, "L-b")).toEqual([]);
  });

  it("survives the page: what was on its way is asked about again, what was sent is forgotten", () => {
    const m = new Map<string, string>();
    const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
    saveOutbox(run([], answered("a", 0), { type: "sending", finding: "a", now: 1 }), store);
    const back = reduceOutbox([], { type: "loaded", items: loadOutbox(store), now: 50 });
    expect(back[0]).toMatchObject({ state: "failed", at: 50, trouble: { key: "unsure" } });
    expect(due(back, "L-a", 50)?.attempt).toBe("attempt-a");
    saveOutbox(run(back, { type: "sending", finding: "a", now: 60 }, replied("a", ok({ status: "filed" }), 70)), store);
    expect(m.size).toBe(0);
    m.set("kn-outbox", "{broken");
    expect(loadOutbox(store)).toEqual([]);
  });

  it("every trouble has its text, and the request only the answer's fields", () => {
    const sending = run([], answered("a", 0), { type: "sending", finding: "a", now: 1 });
    const replies: Call<LawyerState>[] = [
      { ok: false, reason: "offline" }, { ok: false, reason: "timeout" }, ok({ status: "upstream-error" }), ok({ status: "session-expired", was: "lawyer" }),
      ok({ status: "other-lawyer" }), ok({ status: "invalid", errors: { finding: "finding" } }), ok({ status: "not-configured" }), ok({ status: "forbidden" }),
    ];
    const keys = replies.map((r) => reduceOutbox(sending, replied("a", r, 2))[0]!.trouble!.key);
    expect([...new Set(keys)].sort()).toEqual(Object.keys(bg.lawyers.outbox.trouble).sort());
    expect(bodyOf({ ...sending[0]!, seen: true })).toEqual({ finding: "a", verdict: "confirm", attempt: "attempt-a", by: "L-a", seen: "on" });
  });
});

describe("what a lawyer chose to check (lib/lawyer-scope.ts)", () => {
  const open: Decision = { status: "open", confirm: [], dispute: [], unclear: [], counted: [] };
  const q = (id: string, act: string): LawyerQueueItem => ({ finding: { id, act } as Finding, decision: open });
  const queue = [q("kt--r1", "kt"), q("kt--r2", "kt"), q("nk--r1", "nk"), q("kso--r1", "kso")];
  const area = (act: string) => (act === "nk" ? "nakazatelno" : "trud") as "trud" | "nakazatelno";
  const mine = new Map([["kt--r1", {} as StoredVerdict], ["kt--r9", {} as StoredVerdict]]);

  it("reads the URL, and keeps the choice from problem to problem", () => {
    expect(scopeOf({ akt: "kt,nk", oblast: "trud,nyama" })).toEqual({ akt: ["kt", "nk"], oblast: ["trud"] });
    expect(scopeOf({ akt: "<x>" })).toEqual({ akt: [], oblast: [] });
    expect(problemHref("kt--r1", { akt: ["kt"], oblast: [] })).toBe("/za-yuristi/proverka/kt--r1?akt=kt");
  });

  it("skips what this lawyer answered, and still counts it, settled or not", () => {
    const w = workOf(queue, mine, { akt: ["kt"], oblast: [] }, area);
    expect(w.left.map((x) => x.finding.id)).toEqual(["kt--r2"]);
    expect([w.items.length, w.done, w.total]).toEqual([2, 2, 3]);
    expect(workOf(queue, new Map(), { akt: [], oblast: ["trud"] }, area).left.map((x) => x.finding.act)).toEqual(["kt", "kt", "kso"]);
  });

  it("next is below the present one, then from the top", () => {
    expect(upcoming(queue, queue, "kt--r2", 9)).toEqual(["nk--r1", "kso--r1", "kt--r1"]);
    expect(upcoming(queue.slice(0, 1), queue, "kt--r1", 9)).toEqual([]);
  });

  it("offers acts and areas with what is left in each", () => {
    expect(scopeOptions(queue, mine, area)).toEqual({ areas: [{ id: "trud", left: 2 }, { id: "nakazatelno", left: 1 }], acts: [{ slug: "kso", left: 1 }, { slug: "kt", left: 1 }, { slug: "nk", left: 1 }] });
  });

  it("puts acts where a lawyer looks for them", () => {
    const of = (title: string, slug = "x") => areaOf({ slug, title });
    expect(of("Кодекс на труда")).toBe("trud");
    expect(of("Наказателен кодекс")).toBe("nakazatelno");
    expect(of("Правилник за прилагане на Закона за данък върху добавената стойност")).toBe("danatsi");
    expect(of("Семеен кодекс")).toBe("grazhdansko");
    expect(of("Закон за движението по пътищата")).toBe("transport");
    expect(of("Закон за нещо ново")).toBe("administrativno");
    for (const a of AREAS) expect(bg.lawyers.areas[a]).toBeTruthy();
  });
});
