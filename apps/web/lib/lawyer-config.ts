// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the lawyer channel needs from the environment (docs/REVIEW-LAWYERS.md §5): pure, so the
 * server's start (instrumentation.ts) can check it as well as the transport (lawyer-transport.ts).
 */

import { isProduction } from "./test-hook";

type Env = Record<string, string | undefined>;

/** LAWYER_DRY_RUN: mails and issues are written to this folder instead of being sent. Never on production, whatever is set. */
export function dryRunDir(env: Env = process.env): string | undefined {
  return (env.LAWYER_DRY_RUN && !isProduction(env as NodeJS.ProcessEnv) && env.LAWYER_DRY_RUN) || undefined;
}

/** Whether issues can be filed: a token, or a dry run. */
export function issuesConfigured(env: Env = process.env): boolean {
  return Boolean(env.GITHUB_REVIEW_TOKEN || dryRunDir(env));
}

export function mailConfigured(env: Env = process.env): boolean {
  return Boolean(dryRunDir(env) || (env.SES_REGION && (env.LAWYER_MAIL_FROM || env.REVIEW_NOTIFY_FROM)));
}

/** The team's private addresses, or none. */
export function teamAddresses(env: Env = process.env): string[] {
  if (dryRunDir(env) && !env.REVIEW_NOTIFY_TO) return ["team@example.invalid"];
  return (env.REVIEW_NOTIFY_TO ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Whether a lawyer the register does not confirm can reach a maintainer. Their details may go only
 * to the team's mailbox (docs/REVIEW-LAWYERS.md §4), so without mail there is no other way: the
 * lawyer must be told, not thanked.
 */
export function teamReachable(env: Env = process.env): boolean {
  return mailConfigured(env) && teamAddresses(env).length > 0;
}

/** What is missing for the channel to work, in English for the server log. Empty when off or complete. */
export function lawyerConfigWarnings(env: Env = process.env): string[] {
  // no secret, or no way to file an answer: the channel is off, and says so on the page
  if (!env.LAWYER_SECRET || !issuesConfigured(env)) return [];
  const out: string[] = [];
  if (!teamReachable(env)) {
    const missing = [
      ...(mailConfigured(env) ? [] : ["SES_REGION and LAWYER_MAIL_FROM"]),
      ...(teamAddresses(env).length ? [] : ["REVIEW_NOTIFY_TO"]),
    ];
    out.push(`lawyer channel: team mail is not configured (${missing.join(", ")}); a lawyer the register does not confirm is refused, and magistrates and academics cannot answer`);
  }
  if (!env.ACCOUNTS_DIR && !(env.ACCOUNTS_REPO && env.ACCOUNTS_TOKEN)) {
    out.push("accounts: no store is configured (ACCOUNTS_REPO, ACCOUNTS_TOKEN); passkeys are off and a lawyer session has no account behind it");
  }
  return out;
}
