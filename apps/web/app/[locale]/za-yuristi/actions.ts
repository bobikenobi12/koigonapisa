// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use server";

import { createHash, randomBytes } from "node:crypto";
import { getFinding } from "@/lib/data";
import { SITE_URL } from "@/lib/format";
import { parseIdentityForm, parseLawyerForm, registryIssue } from "@/lib/lawyer";
import { lawyerSecret, seal, unseal } from "@/lib/lawyer-crypto";
import { KEP_TTL, kepCode, kepPdf, kepStatement, type KepChallenge } from "@/lib/lawyer-kep";
import { accountSession, endSession, revoked } from "@/lib/accounts";
import { dropGrant, readGrant } from "@/lib/kep-grant";
import type { LawyerOutcome, LawyerState } from "@/lib/lawyer-outcome";
import { bindKep, currentSession, type ApproveToken, type KepToken } from "@/lib/lawyer-session";
import { fileIssue, issuesConfigured } from "@/lib/lawyer-transport";
import { attemptOf, canVerify, clientIp, fileVerdict, finishKep, kepLimiter, kepUploadLimiter, limited, sent, signInKnown, startCardKep } from "@/lib/lawyer-flow";
import { redirect } from "next/navigation";
import { createRateLimiter } from "@/lib/review";


export type ApproveState = { status: "idle" } | { status: "approved"; url: string; id: string } | { status: "expired" } | { status: "upstream-error" };

/** How long the outcome page can be reloaded (as in app/api/lawyer/kep-tls/route.ts). */
const RESULT_TTL = 10 * 60 * 1000;
const verdictLimiter = createRateLimiter({ limit: 60, windowMs: 60 * 60 * 1000 });

/** A problem's id from a form, only if there is such a problem. */
function findingOf(form: FormData | undefined): string | undefined {
  const v = form?.get("finding");
  return typeof v === "string" ? getFinding(v)?.id : undefined;
}

/**
 * „Вход с КЕП“ for a lawyer the registry already knows: to the gateway, which asks the browser for
 * the card's certificate. A holder nobody verified yet lands on the outcome page, which asks for
 * their register and number. `finding`: the problem to go back to.
 */
export async function cardSignIn(form?: FormData): Promise<void> {
  const finding = findingOf(form);
  const started = await startCardKep(undefined, undefined, { finding });
  if ("url" in started) redirect(started.url);
  redirect(`/za-yuristi/vhod?${new URLSearchParams({ e: started.status, ...("retryAfter" in started ? { after: String(started.retryAfter) } : {}), ...(finding ? { ot: finding } : {}) })}`);
}

/** The outcome page's „Опитайте отново“ after the store did not answer: the КЕП is not asked for again. */
export async function resumeSignIn(form: FormData): Promise<void> {
  const secret = lawyerSecret();
  const grant = await readGrant(secret);
  const finding = findingOf(form);
  if (!secret || !grant) redirect(`/za-yuristi/vhod?${new URLSearchParams({ e: "expired", ...(finding ? { ot: finding } : {}) })}`);
  const state: LawyerOutcome = { ...(await signInKnown(grant, secret)), ...(finding ? { finding } : {}) };
  redirect(`/za-yuristi/vhod?k=${seal(state, "kep-result", secret, RESULT_TTL)}`);
}

export async function signOut(): Promise<void> {
  await endSession();
}

/** „Друг КЕП“: forget the one accepted in this browser (a shared computer). */
export async function forgetKep(): Promise<void> {
  await dropGrant();
}

/** A form that gave the lawyer's details while their КЕП is remembered: no second signature. */
async function withGrant(form: FormData, run: (secret: string, attempt: string | undefined, by: string | undefined) => Promise<LawyerState>): Promise<LawyerState> {
  const secret = lawyerSecret();
  if (!secret || !issuesConfigured()) return { status: "not-configured" };
  const ip = await clientIp();
  if (!kepUploadLimiter.check(ip)) return limited(kepUploadLimiter, ip);
  return run(secret, attemptOf(form), (await accountSession())?.a);
}

/**
 * The registration on the outcome page: a КЕП nobody knew yet, accepted a moment ago, now with the
 * register and the number. No answer to a problem is needed for it.
 */
export async function registerLawyer(form: FormData): Promise<LawyerState> {
  const grant = await readGrant(lawyerSecret());
  if (!grant) return { status: "session-expired", was: "proven" };
  const parsed = parseIdentityForm(form);
  if (!parsed.ok) return { status: "invalid", errors: parsed.errors };
  return withGrant(form, (secret, attempt, by) => finishKep(grant, parsed.identity, undefined, secret, by, attempt));
}

/**
 * „Изпратете“ on a finding: filed at once for a signed-in lawyer (an account a КЕП made a
 * lawyer's). Anyone else gives their register and number and proves them with a КЕП (card or
 * signed file); the answer waits for that. A reader's account without a КЕП can't answer.
 *
 * `as` is what the form believed when it was sent (`lawyer`: signed in; `proven`: a КЕП already
 * accepted). When that has ended, the answer says so instead of asking for fields the form does
 * not show. The browser keeps the text until the server confirms it (lawyer-draft.ts).
 */
export async function submitVerdict(form: FormData): Promise<LawyerState> {
  try {
    return await answer(form);
  } catch {
    // the account store did not answer: nothing was filed
    return { status: "upstream-error" };
  }
}

async function answer(form: FormData): Promise<LawyerState> {
  const secret = lawyerSecret();
  if (!secret || !issuesConfigured()) return { status: "not-configured" };
  const session = await currentSession({ fresh: true });
  const grant = session ? undefined : await readGrant(secret);
  const as = form.get("as");
  if (!session && (as === "lawyer" || (as === "proven" && !grant))) {
    // a session of an older generation still names the lawyer: end it, or the page goes on believing it
    const stale = await accountSession();
    if (as === "lawyer" && stale?.l && !revoked(stale.l)) await endSession();
    return { status: "session-expired", was: as };
  }
  const parsed = parseLawyerForm(form, !session);
  if (!parsed.ok) return { status: "invalid", errors: parsed.errors };
  if (!getFinding(parsed.verdict.finding)) return { status: "invalid", errors: { finding: "finding" } };

  const attempt = attemptOf(form);
  if (session) {
    if (!verdictLimiter.check(session.id)) return limited(verdictLimiter, session.id);
    const issue = await fileVerdict(parsed.verdict, session.id, process.env.GITHUB_REVIEW_TOKEN, attempt);
    return issue ? { status: "filed", ...issue } : { status: "upstream-error" };
  }

  const identity = parsed.identity!;
  if (grant) return withGrant(form, (s, a, by) => finishKep(grant, identity, parsed.verdict, s, by, a));
  // nobody could confirm this lawyer: say so before the PIN or the signature, not after
  if (!canVerify(identity.route)) return { status: "no-team" };
  if (parsed.how === "card") {
    const started = await startCardKep(identity, parsed.verdict, { attempt });
    return "url" in started ? { status: "card", url: started.url } : started;
  }
  const ip = await clientIp();
  if (!kepLimiter.check(ip)) return limited(kepLimiter, ip);
  const now = Date.now();
  const challenge: KepChallenge = {
    v: 1,
    nonce: randomBytes(10).toString("hex"),
    issued: now,
    expires: now + KEP_TTL,
    name: identity.name,
    route: identity.route,
    number: identity.number,
  };
  const by = (await accountSession())?.a;
  const token = seal(
    { challenge, identity, verdict: parsed.verdict, ...(by ? { by } : {}), ...(attempt ? { attempt } : {}) } satisfies KepToken,
    "kep",
    secret,
    KEP_TTL,
    now,
  );
  await bindKep(challenge.nonce, secret);
  return {
    status: "kep",
    token,
    statement: kepStatement(challenge),
    pdf: Buffer.from(kepPdf(challenge)).toString("base64"),
    code: kepCode(challenge.nonce),
    expires: challenge.expires,
  };
}

/**
 * The maintainer's link: the lawyer is in the register. Record it publicly by pseudonym (with the
 * КЕП holder's key, so their next КЕП sign-in opens the session) and file the answer that waited.
 * Pressed again (a double click, or after GitHub failed half-way), only what is missing is filed.
 */
export async function approveLawyer(form: FormData): Promise<ApproveState> {
  const secret = lawyerSecret();
  const token = process.env.GITHUB_REVIEW_TOKEN;
  const raw = form.get("t");
  const data = secret && typeof raw === "string" ? unseal<ApproveToken>(raw, "approve", secret) : undefined;
  if (!secret || !data || typeof raw !== "string") return { status: "expired" };
  if (!issuesConfigured()) return { status: "upstream-error" };
  const link = createHash("sha256").update(raw).digest("hex").slice(0, 32);
  try {
    const issue = await sent.run(`approve:${link}`, data.id, () =>
      fileIssue(
        registryIssue(
          { v: 1, id: data.id, route: data.route, by: "maintainer", ...(data.name ? { name: data.name } : {}), ...(data.holder ? { holder: data.holder } : {}) },
          SITE_URL,
        ),
        token,
      ),
    );
    if (data.verdict) await fileVerdict(data.verdict, data.id, token, link);
    return { status: "approved", url: issue.url, id: data.id };
  } catch {
    return { status: "upstream-error" };
  }
}
