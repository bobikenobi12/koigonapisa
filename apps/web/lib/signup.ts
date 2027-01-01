// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Who may make a profile with an e-mail (docs/ACCOUNTS.md „Opening sign-up“). The server's settings, read
 * when asked: SIGNUP_OPEN is the day it opens for everyone (ГГГГ-ММ-ДД), which the terms show as well;
 * SIGNUP_ALLOW is for trying it before that, keyed hashes of addresses separated by commas.
 */
type Env = Record<string, string | undefined>;

/** The day sign-up opened, once it has come. */
export function signupSince(env: Env = process.env, now = new Date()): string | undefined {
  const from = env.SIGNUP_OPEN?.trim() ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(from) && new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Sofia" }).format(now) >= from ? from : undefined;
}

export const maySignUp = (emailKey: string, env: Env = process.env): boolean =>
  signupSince(env) !== undefined || (env.SIGNUP_ALLOW ?? "").split(",").some((k) => k.trim() === emailKey);
