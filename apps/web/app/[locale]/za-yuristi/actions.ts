// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use server";

import { createHash, randomBytes } from "node:crypto";
import { getFinding } from "@/lib/data";
import { SITE_URL, formatDate } from "@/lib/format";
import { DECLINE_REASONS, LAWYER_LIMITS, VERDICT_BG, parseIdentityForm, parseLawyerForm } from "@/lib/lawyer";
import { lawyerSecret, seal, unseal } from "@/lib/lawyer-crypto";
import { KEP_TTL, kepCode, kepPdf, kepStatement, type KepChallenge } from "@/lib/lawyer-kep";
import { accountSession, revoked } from "@/lib/accounts";
import { dropGrant, readGrant } from "@/lib/kep-grant";
import type { LawyerOutcome, LawyerState } from "@/lib/lawyer-outcome";
import { bindKep, currentSession, type ApproveToken, type KepToken } from "@/lib/lawyer-session";
import { answersNow, changeLive, readLive } from "@/lib/lawyer-live";
import { sendOnce, type Mailed } from "@/lib/lawyer-mailer";
import { approvedLetter, declinedLetter, receiptLetter } from "@/lib/lawyer-mails";
import type { LiveFile, LiveRequest } from "@/lib/lawyer-overlay";
import { issuesConfigured } from "@/lib/lawyer-transport";
import { answerAs, answerLabel, askedHere, attemptOf, canVerify, clientIp, dropStaleSession, fileLawyer, fileVerdict, finishKep, kepLimiter, kepUploadLimiter, limited, signInKnown, startCardKep } from "@/lib/lawyer-flow";
import { todayInSofia } from "@/lib/legal/check";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createRateLimiter } from "@/lib/review";

/** `now`: in force on the site already; else after the daily collection. `mail`: what became of the letter to the lawyer. */
export type ApproveState =
  | { status: "idle" | "expired" | "revoked" | "no-reason" | "already-approved" | "upstream-error" }
  | { status: "approved"; url: string; id: string; now: boolean; mail: Mailed }
  | { status: "declined"; id: string; mail: Mailed };

/** How long the outcome page can be reloaded (as in app/api/lawyer/kep-tls/route.ts). */
const RESULT_TTL = 10 * 60 * 1000;
/** Lists of answers mailed at a lawyer's request. */
const receiptLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000 });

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
  if (!grant) {
    // sent already, and the reply was lost or it was another tab: the request is there
    const ref = await askedHere();
    return ref ? { status: "waiting", ref } : { status: "session-expired", was: "proven" };
  }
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
    if (as === "lawyer") await dropStaleSession();
    return { status: "session-expired", was: as };
  }
  if (session) return answerAs(session, form);
  const parsed = parseLawyerForm(form, true);
  if (!parsed.ok) return { status: "invalid", errors: parsed.errors };
  if (!getFinding(parsed.verdict.finding)) return { status: "invalid", errors: { finding: "finding" } };

  const attempt = attemptOf(form);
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

/** What the approval link opens, only while it is valid; `link` tells one link from another. */
function openLink(form: FormData): { data: ApproveToken; link: string } | undefined {
  const secret = lawyerSecret();
  const raw = form.get("t");
  const data = secret && typeof raw === "string" ? unseal<ApproveToken>(raw, "approve", secret) : undefined;
  return data && { data, link: createHash("sha256").update(raw as string).digest("hex").slice(0, 32) };
}

const requestState = (live: LiveFile, d: ApproveToken, ref: string, change: Pick<LiveRequest, "state" | "reason">): LiveFile => {
  const { reason: _reason, ...cur }: Omit<LiveRequest, "state"> = live.requests[ref] ?? { id: d.id, route: d.route, ...(d.holder ? { holder: d.holder } : {}), at: Date.now() };
  void _reason;
  return { ...live, requests: { ...live.requests, [ref]: { ...cur, ...change } } };
};

/**
 * The maintainer's link: the lawyer is in the register. Recorded publicly by pseudonym (with the
 * КЕП holder's key, so their next КЕП sign-in opens the session) and in force on the site at once;
 * the answer that waited is filed; the lawyer gets a letter, if they gave an address. Pressed again
 * (a double click, or after GitHub failed half-way), only what is missing is done.
 */
export async function approveLawyer(form: FormData): Promise<ApproveState> {
  const opened = openLink(form);
  if (!opened) return { status: "expired" };
  const { data, link } = opened;
  if (!issuesConfigured()) return { status: "upstream-error" };
  // a revocation is public and is lifted there, not by an old link
  if (revoked(data.id)) return { status: "revoked" };
  const token = process.env.GITHUB_REVIEW_TOKEN;
  const ref = data.ref ?? link;
  try {
    const live = await readLive({ fresh: true });
    const had = live.lawyers[data.id];
    const lawyer =
      had?.by === "maintainer" && had.holder === data.holder
        ? { url: had.url, now: true }
        : await fileLawyer({ v: 1, id: data.id, route: data.route, by: "maintainer", ...(data.name ? { name: data.name } : {}), ...(data.holder ? { holder: data.holder } : {}) }, token);
    if (data.verdict) await fileVerdict(data.verdict, data.id, token, link);
    await changeLive((l) => requestState(l, data, ref, { state: "approved" }), "lawyer: approved");
    const mail = await sendOnce(`approved:${ref}`, data.email, () => approvedLetter({ now: lawyer.now, answer: answerLabel(data.verdict), url: `${SITE_URL}/za-yuristi` }));
    return { status: "approved", url: lawyer.url, id: data.id, now: lawyer.now, mail };
  } catch {
    return { status: "upstream-error" };
  }
}

/**
 * The maintainer's link: the register does not confirm the lawyer. Nothing is made public; the
 * lawyer gets the reason and what to do, if they gave an address, and sees it at their next КЕП.
 */
export async function declineLawyer(form: FormData): Promise<ApproveState> {
  const opened = openLink(form);
  if (!opened) return { status: "expired" };
  const { data, link } = opened;
  const reason = DECLINE_REASONS.find((r) => r === form.get("reason"));
  const typed = form.get("note");
  const note = typeof typed === "string" ? typed.trim().slice(0, LAWYER_LIMITS.note) : "";
  if (!reason || (reason === "other" && !note)) return { status: "no-reason" };
  const ref = data.ref ?? link;
  try {
    let approved = false;
    await changeLive((l) => {
      approved = l.requests[ref]?.state === "approved";
      return approved ? undefined : requestState(l, data, ref, { state: "declined", reason });
    }, "lawyer: declined");
    if (approved) return { status: "already-approved" };
    const mail = await sendOnce(`declined:${ref}`, data.email, () =>
      declinedLetter({ ref, reason, note: note || undefined, answer: answerLabel(data.verdict), url: `${SITE_URL}${data.verdict ? `/za-yuristi/proverka/${data.verdict.finding}` : "/za-yuristi"}` }),
    );
    return { status: "declined", id: data.id, mail };
  } catch {
    return { status: "upstream-error" };
  }
}

export type ReceiptState = { status: "idle" | "sent" | "failed" | "nothing" | "invalid" | "session-expired" } | { status: "rate-limited"; retryAfter: number };

/** „Изпратете ми списък“: today's answers of the signed-in lawyer, to an address used for this one letter and not kept. */
export async function sendReceipt(form: FormData): Promise<ReceiptState> {
  try {
    const session = await currentSession({ fresh: true });
    if (!session) return { status: "session-expired" };
    const to = z.email().max(LAWYER_LIMITS.email).safeParse(String(form.get("email") ?? "").trim());
    if (!to.success) return { status: "invalid" };
    const today = todayInSofia();
    const mine = answersNow(await readLive({ fresh: true })).filter((v) => v.reviewer === session.id && v.date === today);
    // the latest on each problem: the one that counts
    const answers = [...new Map(mine.map((v) => [v.finding, v])).values()];
    if (!answers.length) return { status: "nothing" };
    if (!receiptLimiter.check(session.id)) return limited(receiptLimiter, session.id);
    const key = createHash("sha256").update(`${to.data.toLowerCase()} ${answers.map((v) => v.issue).join(" ")}`).digest("hex").slice(0, 24);
    const mail = await sendOnce(`receipt:${key}`, to.data, () =>
      receiptLetter({
        date: formatDate(today, "bg"),
        answers: answers.map((v) => {
          const f = getFinding(v.finding);
          return { label: f ? `${f.src.label} → ${f.tgt.label}` : v.finding, answer: VERDICT_BG[v.verdict] };
        }),
        url: `${SITE_URL}/za-yuristi`,
      }),
    );
    return { status: mail === "sent" ? "sent" : "failed" };
  } catch {
    return { status: "failed" };
  }
}
