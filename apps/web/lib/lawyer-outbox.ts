// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { waitMinutes, type Call } from "./api-client";
import type { LawyerVerdict, Standing } from "./lawyer";
import type { LawyerValues, Store } from "./lawyer-draft";
import type { LawyerState } from "./lawyer-outcome";

/**
 * A signed-in lawyer's answers on their way out. A tap puts one here and the next problem opens at
 * once; it is held for a few seconds, so that a wrong tap can be taken back, and then sent. Kept in
 * the browser until the server confirms it, so a closed tab or a lost connection loses nothing.
 * Pure; components/lawyer/outbox.tsx runs it.
 */

/** How long „Отменете“ is there. Another answer sends the one before it sooner. */
export const HOLD_MS = 6000;
/** Sent answers are remembered this long: the page that skips them was drawn before they arrived. */
export const SENT_MS = 60_000;
/** A reply that never came: after this the answer goes again (the server knows it by `attempt`). */
export const STUCK_MS = 30_000;

/** `wait`: tries again by itself. `lawyer`: needs a sign-in. `ask`: needs „Опитайте отново“. `drop`: can't be filed any more. */
export type Trouble =
  | { key: "offline" | "unsure" | "upstream"; kind: "wait" }
  | { key: "rate"; kind: "wait"; minutes: number }
  | { key: "sessionExpired" | "otherLawyer"; kind: "lawyer" }
  | { key: "notConfigured" | "forbidden"; kind: "ask" }
  | { key: "gone"; kind: "drop" };

export interface OutItem {
  finding: string;
  /** „чл. 5 от ЗЗП“, to say which one is meant when it is no longer on the page. */
  label: string;
  /** The problem's own page, with the lawyer's choice in it: where „Отменете“ leads back to. */
  href: string;
  values: LawyerValues & { verdict: LawyerVerdict };
  seen: boolean;
  attempt: string;
  /** Whose answer it is: sent only under the same lawyer. */
  by: string;
  state: "held" | "sending" | "sent" | "failed";
  /** held: when to send. sending: since when. sent: when. failed: when to try again (0: not by itself). */
  at: number;
  tries: number;
  trouble?: Trouble;
  standing?: Standing;
}

export type Outbox = readonly OutItem[];

export type OutEvent =
  | { type: "answered"; item: Omit<OutItem, "state" | "at" | "tries" | "trouble" | "standing">; now: number }
  | { type: "undone"; finding: string }
  | { type: "sending"; finding: string; now: number }
  | { type: "replied"; finding: string; attempt: string; reply: Call<LawyerState>; now: number }
  /** „Опитайте отново“, the connection back, the lawyer signed in again. */
  | { type: "retry"; now: number }
  | { type: "dropped"; finding: string }
  | { type: "loaded"; items: Outbox; now: number }
  | { type: "tick"; now: number };

const after = (i: OutItem, now: number, trouble: Trouble): OutItem => {
  const tries = i.tries + 1;
  const wait = trouble.key === "rate" ? trouble.minutes * 60_000 : Math.min(5 * 60_000, 4000 * 2 ** (tries - 1));
  return { ...i, state: "failed", tries, trouble, at: trouble.kind === "wait" ? now + wait : 0 };
};

const stuck = (i: OutItem, now: number): OutItem => ({ ...i, state: "failed", trouble: { key: "unsure", kind: "wait" }, at: now });

function replied(i: OutItem, reply: Call<LawyerState>, now: number): OutItem {
  if (!reply.ok) {
    if (reply.reason === "offline") return after(i, now, { key: "offline", kind: "wait" });
    if (reply.reason === "rate-limited") return after(i, now, { key: "rate", kind: "wait", minutes: waitMinutes(reply.retryAfter, 5) });
    return after(i, now, { key: "unsure", kind: "wait" });
  }
  const s = reply.data;
  switch (s.status) {
    case "filed": {
      const { trouble: _trouble, ...rest } = i;
      void _trouble;
      return { ...rest, state: "sent", at: now, ...(s.standing ? { standing: s.standing } : {}) };
    }
    case "session-expired":
      return after(i, now, { key: "sessionExpired", kind: "lawyer" });
    case "other-lawyer":
      return after(i, now, { key: "otherLawyer", kind: "lawyer" });
    case "rate-limited":
      return after(i, now, { key: "rate", kind: "wait", minutes: waitMinutes(s.retryAfter, 5) });
    case "invalid":
      return after(i, now, { key: "gone", kind: "drop" });
    case "not-configured":
      return after(i, now, { key: "notConfigured", kind: "ask" });
    case "forbidden":
      return after(i, now, { key: "forbidden", kind: "ask" });
    case "upstream-error":
      return after(i, now, { key: "upstream", kind: "wait" });
    default:
      return after(i, now, { key: "unsure", kind: "wait" });
  }
}

export function reduceOutbox(box: Outbox, e: OutEvent): Outbox {
  switch (e.type) {
    case "answered":
      // the one before is not held any longer; another answer to the same problem takes its place
      return [
        ...box.filter((i) => i.finding !== e.item.finding).map((i) => (i.state === "held" ? { ...i, at: e.now } : i)),
        { ...e.item, state: "held", at: e.now + HOLD_MS, tries: 0 },
      ];
    case "undone":
      // once it is on its way it can't be taken back, only changed
      return box.filter((i) => i.finding !== e.finding || i.state === "sending" || i.state === "sent");
    case "sending":
      return box.map((i) => (i.finding === e.finding ? { ...i, state: "sending", at: e.now } : i));
    case "replied":
      return box.map((i) => (i.finding === e.finding && i.attempt === e.attempt ? replied(i, e.reply, e.now) : i));
    case "retry":
      return box.map((i) => (i.state === "failed" && i.trouble?.kind !== "drop" ? { ...i, at: e.now } : i));
    case "dropped":
      return box.filter((i) => i.finding !== e.finding);
    case "loaded": {
      const have = new Set(box.map((i) => i.finding));
      // the page that was sending it is gone: what became of it is not known
      const kept = e.items.filter((i) => !have.has(i.finding)).map((i) => (i.state === "sending" ? stuck(i, e.now) : i));
      return kept.length ? [...kept, ...box] : box;
    }
    case "tick": {
      const next = box
        .filter((i) => i.state !== "sent" || e.now - i.at < SENT_MS)
        .map((i) => (i.state === "sending" && e.now - i.at >= STUCK_MS ? stuck(i, e.now) : i));
      return next.length === box.length && next.every((i, k) => i === box[k]) ? box : next;
    }
  }
}

/** The next one to send as `lawyer`, one at a time; undefined while one is on its way or none is due. */
export function due(box: Outbox, lawyer: string | undefined, now: number): OutItem | undefined {
  if (box.some((i) => i.state === "sending")) return undefined;
  return box.find((i) => i.by === lawyer && ((i.state === "held" && i.at <= now) || (i.state === "failed" && i.at > 0 && i.at <= now)));
}

/** When something changes by itself next, to set a timer by. */
export function nextAt(box: Outbox, lawyer: string | undefined): number | undefined {
  // while one is on its way the others wait for its reply
  const busy = box.some((i) => i.state === "sending");
  const times = box.flatMap((i) => {
    if (i.state === "sending") return [i.at + STUCK_MS];
    if (i.state === "sent") return [i.at + SENT_MS];
    return !busy && i.by === lawyer && (i.state === "held" || i.at > 0) ? [i.at] : [];
  });
  return times.length ? Math.min(...times) : undefined;
}

/** Answers this lawyer has given that the page may not know of: the next problem skips them, the count includes them. */
export const given = (box: Outbox, lawyer: string): string[] => box.filter((i) => i.by === lawyer && i.trouble?.kind !== "drop").map((i) => i.finding);

/** Whether every problem the page still has for this lawyer is answered in this browser. */
export const allGiven = (left: readonly string[], answered: readonly string[]): boolean => left.every((id) => answered.includes(id));

/** What the server is sent (app/api/lawyer/answer). */
export const bodyOf = (i: OutItem): Record<string, string> => ({
  ...(Object.fromEntries(Object.entries(i.values).filter(([, v]) => v !== undefined)) as Record<string, string>),
  finding: i.finding,
  attempt: i.attempt,
  by: i.by,
  ...(i.seen ? { seen: "on" } : {}),
});

const KEY = "kn-outbox";

export function saveOutbox(box: Outbox, store: Store | undefined): void {
  try {
    const keep = box.filter((i) => i.state !== "sent");
    if (keep.length) store?.setItem(KEY, JSON.stringify(keep));
    else store?.removeItem(KEY);
  } catch {
    // full or blocked: the answers are still sent from this page
  }
}

export function loadOutbox(store: Store | undefined): Outbox {
  try {
    const raw = JSON.parse(store?.getItem(KEY) ?? "[]") as Outbox;
    return Array.isArray(raw) ? raw.filter((i) => i && typeof i.finding === "string" && typeof i.attempt === "string" && typeof i.by === "string" && i.values?.verdict) : [];
  } catch {
    return [];
  }
}
