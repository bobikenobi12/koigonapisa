// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { appCode } from "./codes";

/** The pages that send a signed-out person to /vlizane, and where they return: nothing else is followed. */
export function backTo(kam: string | undefined): string | undefined {
  if (kam === "/dostup" || kam === "/sledeni") return kam;
  const code = /^\/svurzhi\?code=([^&#]{1,60})$/.exec(kam ?? "")?.[1];
  const app = code && appCode(code);
  return app ? `/svurzhi?code=${app}` : undefined;
}

export type SignInView = "in" | "new" | "reset";
/** The address of a view of /vlizane, with the way back kept. */
export function signInHref(view: SignInView = "in", back?: string): string {
  const q = new URLSearchParams({ ...(view === "new" ? { vid: "nov" } : view === "reset" ? { vid: "parola" } : {}), ...(back ? { kam: back } : {}) }).toString();
  return `/vlizane${q ? `?${q}` : ""}`;
}
