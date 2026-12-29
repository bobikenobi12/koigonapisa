// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { AccountOp } from "./account-ops";
import type { AccountView } from "./account-view";
import { call, type CallOptions } from "./api-client";

/**
 * The profile dialog's logic, without its looks (components/account/account-menu.tsx draws it).
 * Three states, never two: „we could not ask“ is not „signed out“. Someone signed in who is shown
 * the sign-in screen by mistake makes a second account there.
 */
export type Who = { at: "loading" } | { at: "unknown"; /** Asked too often: the seconds to wait. */ retryAfter?: number } | { at: "known"; view: AccountView };

/** What to say after an action; the text is `account.note.<key>`. `good`: it is done. */
export interface Note {
  key: "offline" | "failed" | "rate" | "signedOut" | "name" | "lastPasskey" | "notDeleted" | "deleteUnsure" | "deleted" | "saved" | "passkeyRemoved" | "badCode" | "connected" | "deviceEnded";
  good?: boolean;
  /** Too many requests: the seconds to wait. */
  retryAfter?: number;
}

export interface Outcome {
  who?: Who;
  note?: Note;
  /** The only passkey of a lawyer: ask first, then send again with `confirm`. */
  confirmPasskey?: string;
}

/** The server's own window (app/api/account/route.ts), when a 429 does not say how long. */
export const RATE_WINDOW = 10 * 60;

/** Who is signed in (GET /api/account). */
export async function loadWho(opts?: CallOptions): Promise<Who> {
  const r = await call<AccountView>("/api/account", { cache: "no-store" }, opts);
  if (r.ok && r.status === 200 && typeof r.data?.signedIn === "boolean") return { at: "known", view: r.data };
  const limited = r.ok ? r.status === 429 : r.reason === "rate-limited";
  return { at: "unknown", ...(limited ? { retryAfter: r.retryAfter ?? RATE_WINDOW } : {}) };
}

/** Said by a page where someone signed in or out (components/account/access-panel.tsx), for the avatar in the bar. */
export const ACCOUNT_CHANGED = "kn:account";

/**
 * What to believe after asking again. A failed look keeps what we knew, unless something has just
 * changed (a sign-in finished): then the old answer is wrong for certain.
 */
export const believe = (before: Who, now: Who, changed: boolean): Who => (now.at === "unknown" && before.at === "known" && !changed ? before : now);

/** Does one thing in the profile and says truthfully what came of it. */
export async function runOp(op: AccountOp, opts?: CallOptions): Promise<Outcome> {
  const r = await call<{ ok: boolean; reason?: string; view?: AccountView }>(
    "/api/account",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(op) },
    opts,
  );
  if (r.ok && r.data.ok) {
    const note: Note | undefined =
      op.op === "delete" ? { key: "deleted", good: true } : op.op === "name" ? { key: "saved", good: true } : op.op === "drop-passkey" ? { key: "passkeyRemoved", good: true } : op.op === "connect" ? { key: "connected", good: true } : op.op === "drop-device" ? { key: "deviceEnded", good: true } : undefined;
    // done, but without a view to show: ask for it
    return { who: r.data.view ? { at: "known", view: r.data.view } : await loadWho(opts), ...(note ? { note } : {}) };
  }
  const reason = r.ok ? (r.data.reason ?? (r.status === 429 ? "rate-limited" : undefined)) : r.reason;
  const view = r.ok && r.data.view ? ({ who: { at: "known", view: r.data.view } } as const) : {};
  switch (reason) {
    case "offline":
      return { note: { key: "offline" } };
    case "rate-limited":
      return { note: { key: "rate", retryAfter: r.retryAfter ?? RATE_WINDOW } };
    case "name":
      return { ...view, note: { key: "name" } };
    case "bad-code":
      return { ...view, note: { key: "badCode" } };
    // taken away meanwhile: the view says so, and the page asks for a code
    case "no-access":
      return view;
    case "last-passkey":
      return { ...view, note: { key: "lastPasskey" } };
    case "confirm-last":
      return { ...view, ...(op.op === "drop-passkey" ? { confirmPasskey: op.id } : {}) };
    case "signed-out":
      return { who: await loadWho(opts), note: { key: "signedOut" } };
  }
  // refused by the store, or the reply was lost: look at what is there now before saying anything
  const who = await loadWho(opts);
  const gone = who.at === "known" && !who.view.signedIn;
  if (op.op === "delete") return { who, note: gone ? { key: "deleted", good: true } : who.at === "known" ? { key: "notDeleted" } : { key: "deleteUnsure" } };
  if (op.op === "sign-out" && gone) return { who };
  return { who, note: { key: "failed" } };
}
