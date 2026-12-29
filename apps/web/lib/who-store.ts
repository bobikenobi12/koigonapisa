// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useSyncExternalStore } from "react";
import type { Who } from "./account-client";

/**
 * Who is signed in, as the profile in the bar found it (components/account/account-menu.tsx), for the
 * controls of a page: one question to the server per page, and none more for a reader without a profile.
 */
const LOADING: Who = { at: "loading" };
let who: Who = LOADING;
const listeners = new Set<() => void>();

export function publishWho(now: Who): void {
  if (now === who) return;
  who = now;
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void) {
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

export const useWho = (): Who => useSyncExternalStore(subscribe, () => who, () => LOADING);
