// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { headers } from "next/headers";
import trustedList from "@/data/kep-trusted-list.json";
import { getFinding } from "./data";
import { SITE_URL } from "./format";
import {
  adjudicating,
  kepSignIn,
  parseLawyerForm,
  registryIssue,
  standingOf,
  verdictIssue,
  type IdentityInput,
  type RegistryRecord,
  type Route,
  type Standing,
  type VerdictInput,
  type VerdictRecord,
} from "./lawyer";
import { randomBytes } from "node:crypto";
import { accountOfHolder, accountSession, endSession, revoked, signInLawyer } from "./accounts";
import { findingFingerprint, lawyerId, personKey, requestRef, lawyerSecret, same, seal, unseal } from "./lawyer-crypto";
import { TLS_REQUEST_TTL, gatewayOrigin, gatewaySecret, gatewayUrl, isToken, readAssertion } from "./kep-tls";
import { dropGrant, readAsked, readGrant, saveAsked, saveGrant, type KepGrant } from "./kep-grant";
import { KEP_MAX_BYTES, NonceLedger, verifyKep, type TrustedList } from "./lawyer-kep";
import { namesMatch } from "./lawyer-names";
import { lookupRoute, registerLookup, type RegisterAnswer } from "./lawyer-register";
import { changeLive, lawyersNow, liveConfigured, readLive } from "./lawyer-live";
import { sendOnce, type Mailed } from "./lawyer-mailer";
import { receivedLetter, teamLetter } from "./lawyer-mails";
import { requestOf, type LiveFile, type LiveLawyer, type LiveVerdict } from "./lawyer-overlay";
import { decisionNow, unitsOf } from "./lawyer-queue";
import type { LawyerState } from "./lawyer-outcome";
import { bindKep, boundKep, currentSession, unbindKep, type ApproveToken, type KepToken, type Session } from "./lawyer-session";
import { fileIssue, issuesConfigured, teamAddresses, teamReachable } from "./lawyer-transport";
import { todayInSofia } from "./legal/check";
import { Once } from "./once";
import { ingressClient } from "./rate-limit";
import { createRateLimiter } from "./review";

/**
 * The lawyer channel's server steps shared by the server actions (app/[locale]/za-yuristi/
 * actions.ts) and the КЕП upload route (app/api/lawyer/kep/route.ts). Not a "use server"
 * module: nothing here is callable from the browser except through those two.
 */

export const APPROVE_TTL = 30 * 24 * 60 * 60 * 1000;

/** Answers of one lawyer: more than anyone reads in an hour, less than a script would send. */
export const verdictLimiter = createRateLimiter({ limit: 200, windowMs: 60 * 60 * 1000 });

/** КЕП statements per address: as many as the email path allows mails. */
export const kepLimiter = createRateLimiter({ limit: 5, windowMs: 60 * 60 * 1000 });
/** КЕП uploads per address: a few tries for each statement. */
export const kepUploadLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000 });
/** Statements already used to sign in on this instance (lawyer-kep.ts). */
const kepLedger = new NonceLedger();
/** Whose КЕП each used statement proved, by nonce: the same person may finish the same sign-in. */
const kepProved = new Map<string, { who: string; until: number }>();
/** Issues and notices already sent for a request that is asked again (once.ts). */
export const sent = new Once();
const TRUSTED = trustedList as TrustedList & { issued?: string; nextUpdate?: string };

let warnedStale = false;
/**
 * The trusted list is refreshed weekly (trusted-list workflow); a failed refresh opens an issue
 * and the site keeps the last good list. Past the list's own next-update date it is stale: say so
 * in the server log (once per process), and go on using it.
 */
function warnIfStale(now = Date.now()): void {
  const next = TRUSTED.nextUpdate ? Date.parse(TRUSTED.nextUpdate) : NaN;
  if (warnedStale || !(next < now)) return;
  warnedStale = true;
  console.warn(`kep: the Bulgarian Trusted List (issued ${TRUSTED.issued}) was due for an update on ${TRUSTED.nextUpdate}; check the trusted-list workflow`);
}

/** The address the ingress saw (rate-limit.ts ingressClient); the КЕП and the email path both use it. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return ingressClient(h.get("x-forwarded-for"), h.get("x-real-ip"));
}

export type KepState = LawyerState;

/**
 * The browser's id for one sending of the form (lawyer-draft.ts): a retry carries the same one, so
 * an answer that was filed although its reply was lost is not filed twice.
 */
export function attemptOf(form: FormData): string | undefined {
  const v = form.get("attempt");
  return typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : undefined;
}

/**
 * The public record of a verdict. The third lawyer's flag is decided here, on the answers of this
 * moment, and only for a form that showed both sides (`seen`): a dispute that began while the page
 * was open is not settled by someone who has not read it.
 */
function record(v: VerdictInput, reviewer: string, live: LiveFile): VerdictRecord | undefined {
  const f = getFinding(v.finding);
  if (!f) return undefined;
  return {
    v: 1,
    finding: f.id,
    fingerprint: findingFingerprint(f, unitsOf),
    kind: f.kind,
    tgt: `${f.tgt.act}/${f.tgt.slug}`,
    reviewer,
    verdict: v.verdict,
    classification: v.classification ?? null,
    note: v.note ?? "",
    conflict: v.conflict,
    adjudicates: Boolean(v.seen) && adjudicating(decisionNow(live, f), reviewer),
  };
}

export interface Filed {
  url: string;
  number: number;
  standing: Standing;
}

/** What failed after the public record was made: the site shows it after the next collection instead. */
function lateOnly(what: string, e: unknown): void {
  console.error(JSON.stringify({ event: "lawyer-live-failed", at: new Date().toISOString(), what, error: (e as Error).name }));
}

const sameAnswer = (s: LiveVerdict, r: VerdictRecord) =>
  s.finding === r.finding && s.reviewer === r.reviewer && s.verdict === r.verdict && (s.classification ?? null) === r.classification && (s.note ?? "") === r.note && Boolean(s.conflict) === r.conflict;

/**
 * Files an answer: first the public issue, which is the record, then the live state, so that the
 * queue, the dispute and the next lawyer see it at once. The same sending again (`attempt`) is the
 * same answer, on this server instance (once.ts) or another (the live state).
 */
export async function fileVerdict(v: VerdictInput, reviewer: string, token: string | undefined, attempt?: string): Promise<Filed | undefined> {
  const f = getFinding(v.finding);
  if (!f) return undefined;
  return sent.run(attempt && `verdict:${reviewer}:${v.finding}:${attempt}`, v, async () => {
    const before = await readLive({ fresh: true });
    const rec = record(v, reviewer, before)!;
    const had = attempt ? before.verdicts.find((x) => x.attempt === attempt && sameAnswer(x, rec)) : undefined;
    if (had?.url) return { url: had.url, number: had.issue, standing: standingOf(decisionNow(before, f)) };
    const issue = await fileIssue(verdictIssue(rec, f, SITE_URL), token);
    const at = Date.now();
    const { v: _v, ...stored } = rec;
    void _v;
    const line: LiveVerdict = { ...stored, issue: issue.number, url: issue.url, date: todayInSofia(new Date(at)), at, ...(attempt ? { attempt } : {}) };
    const add = (l: LiveFile): LiveFile => ({ ...l, verdicts: [...l.verdicts.filter((x) => x.issue !== line.issue), line] });
    const after = liveConfigured()
      ? await changeLive(add, "lawyer: answer").catch((e: unknown) => (lateOnly("answer", e), add(before)))
      : add(before);
    return { ...issue, standing: standingOf(decisionNow(after, f)) };
  });
}

/**
 * One answer of a signed-in lawyer, from the form's action or from the outbox (app/api/lawyer/answer).
 * `by` is who the browser believed was signed in when the answer was given: an answer kept on a
 * shared computer is never filed under the next lawyer's name.
 */
export async function answerAs(session: Session, form: FormData): Promise<LawyerState> {
  const by = form.get("by");
  if (typeof by === "string" && by !== session.id) return { status: "other-lawyer" };
  const parsed = parseLawyerForm(form, false);
  if (!parsed.ok) return { status: "invalid", errors: parsed.errors };
  if (!getFinding(parsed.verdict.finding)) return { status: "invalid", errors: { finding: "finding" } };
  if (!verdictLimiter.check(session.id)) return limited(verdictLimiter, session.id);
  const issue = await fileVerdict(parsed.verdict, session.id, process.env.GITHUB_REVIEW_TOKEN, attemptOf(form));
  return issue ? { status: "filed", ...issue } : { status: "upstream-error" };
}

/** An answer that needs a session: without one it says so, and nothing else is asked for. */
export async function answerSignedIn(form: FormData): Promise<LawyerState> {
  if (!lawyerSecret() || !issuesConfigured()) return { status: "not-configured" };
  const session = await currentSession({ fresh: true });
  if (session) return answerAs(session, form);
  await dropStaleSession();
  return { status: "session-expired", was: "lawyer" };
}

/** A session of an older generation still names the lawyer: end it, or the page goes on believing it. */
export async function dropStaleSession(): Promise<void> {
  const stale = await accountSession();
  if (stale?.l && !revoked(stale.l)) await endSession();
}

/** Puts a checked lawyer in the public registry, once, and in force on the site. */
export async function fileLawyer(rec: RegistryRecord, token: string | undefined): Promise<{ url: string; number: number; now: boolean }> {
  const issue = await sent.run(`registry:${rec.id}:${rec.by}`, rec, () => fileIssue(registryIssue(rec, SITE_URL), token));
  if (!liveConfigured()) return { ...issue, now: false };
  const at = Date.now();
  const line: LiveLawyer = {
    route: rec.route,
    verified: todayInSofia(new Date(at)),
    by: rec.by,
    ...(rec.holder ? { holder: rec.holder } : {}),
    ...(rec.name ? { name: rec.name } : {}),
    at,
    issue: issue.number,
    url: issue.url,
  };
  await changeLive((l) => ({ ...l, lawyers: { ...l.lawyers, [rec.id]: line } }), "lawyer: checked");
  return { ...issue, now: true };
}

const REGISTER_ANSWER_BG: Record<RegisterAnswer, string> = {
  listed: "името от КЕП е вписано под номера",
  "not-listed": "името от КЕП НЕ е намерено под номера",
  unavailable: "регистърът не отговори или няма търсене по номер",
};

/**
 * Asks the team to look a lawyer up: their private notice with the approval link, which carries what
 * waits for it (the answer, the КЕП holder's key, the typed email), sealed. Throws when it can't be
 * sent: the answer waits nowhere else, so the lawyer must be told. Then the request is noted and
 * the lawyer gets a letter, if they gave an address; neither can undo what the team already has.
 */
export async function askMaintainer(
  c: { id: string; identity: IdentityInput; verdict?: VerdictInput; holder?: string; certName: string; tsp: string; answer: RegisterAnswer; taken: boolean; ref: string },
  secret: string,
): Promise<Mailed> {
  if (!teamReachable()) throw new Error("team mail not configured");
  const { id, identity, ref } = c;
  const url = `${SITE_URL}/za-yuristi/odobri?t=${seal(
    {
      id,
      route: identity.route,
      ref,
      ...(identity.publicName ? { name: identity.name } : {}),
      ...(identity.email ? { email: identity.email } : {}),
      ...(c.holder ? { holder: c.holder } : {}),
      ...(c.verdict ? { verdict: c.verdict } : {}),
    } satisfies ApproveToken,
    "approve",
    secret,
    APPROVE_TTL,
  )}`;
  const told = await sendOnce(
    `team:${ref}`,
    teamAddresses(),
    () => teamLetter({ ref, id, identity, certName: c.certName, tsp: c.tsp, register: REGISTER_ANSWER_BG[c.answer], taken: c.taken, url }),
    identity.email ? { replyTo: identity.email } : {},
  );
  if (told !== "sent") throw new Error("team not told");
  const at = Date.now();
  await changeLive(
    (l) => ({ ...l, requests: { ...l.requests, [ref]: l.requests[ref] ?? { id, route: identity.route, ...(c.holder ? { holder: c.holder } : {}), at, state: "waiting" } } }),
    "lawyer: request",
  ).catch((e: unknown) => lateOnly("request", e));
  return sendOnce(`received:${ref}`, identity.email, () => receivedLetter({ ref, lookup: lookupRoute(identity.route), answer: answerLabel(c.verdict), url: `${SITE_URL}/za-yuristi` }));
}

/** „чл. 5 от ЗЗП“: the problem of a waiting answer, for the letters. */
export function answerLabel(v: VerdictInput | undefined): string | undefined {
  return v && getFinding(v.finding)?.src.label;
}

/** Whether a КЕП sign-in under this route can end at all: a register to look in, or a team to ask. */
export const canVerify = (route: Route): boolean => lookupRoute(route) || teamReachable();

/** The refusal for an address over its limit, with when to try again. */
export const limited = (limiter: { retryAfter(key: string): number }, key: string) => ({ status: "rate-limited" as const, retryAfter: limiter.retryAfter(key) });

/**
 * Step 2 of a КЕП sign-in: the signed statement. Checked in memory (lawyer-kep.ts), then one
 * register lookup; a match verifies advocates and notaries at once, anything else goes to a
 * maintainer. The file, the certificate and its serialNumber (the ЕГН) are never kept or logged.
 */
export async function submitKep(form: FormData): Promise<LawyerState> {
  const secret = lawyerSecret();
  if (!secret || !issuesConfigured()) return { status: "not-configured" };
  const ip = await clientIp();
  if (!kepUploadLimiter.check(ip)) return limited(kepUploadLimiter, ip);
  const raw = form.get("t");
  const data = typeof raw === "string" ? unseal<KepToken>(raw, "kep", secret) : undefined;
  if (!data) return { status: "expired" };
  const { challenge, identity, verdict, by, attempt } = data;
  // this very statement was accepted a moment ago and something after it failed: go on from there
  const before = await readGrant(secret);
  if (before && same(before.nonce, challenge.nonce)) return finishKep(before, identity, verdict, secret, by, attempt);
  if (!(await boundKep(challenge.nonce, secret))) return { status: "expired" };
  const upload = form.get("file");
  if (!(upload instanceof File) || upload.size === 0) return { status: "refused", reason: "no-file" };
  if (upload.size > KEP_MAX_BYTES) return { status: "refused", reason: "too-large" };

  warnIfStale();
  const result = await verifyKep(new Uint8Array(await upload.arrayBuffer()), challenge, {
    trusted: TRUSTED,
    person: (serial, name) => personKey(serial, name, secret),
  });
  if (!result.ok) return { status: "refused", reason: result.reason };
  if (!firstUse(challenge.nonce, challenge.expires, result.person ?? result.name)) return { status: "refused", reason: "replay" };
  await unbindKep();
  const grant: KepGrant = { v: 1, nonce: challenge.nonce, name: result.name, tsp: result.tsp, ...(result.person ? { person: result.person } : {}) };
  await saveGrant(grant, secret);
  return finishKep(grant, identity, verdict, secret, by, attempt);
}

/**
 * Marks a statement used. Used before: only the browser it is bound to gets here (boundKep), so when
 * the file proves the same person again its first reply was lost on the way, and it may finish;
 * finishing twice changes nothing (docs/REVIEW-LAWYERS.md §3 „Replays“). Anyone else's is a replay.
 */
function firstUse(nonce: string, until: number, who: string, now = Date.now()): boolean {
  for (const [k, v] of kepProved) if (v.until <= now) kepProved.delete(k);
  if (!kepLedger.use(nonce, until)) return kepProved.get(nonce)?.who === who;
  kepProved.set(nonce, { who, until });
  return true;
}

/** The name typed is the name the team sees and, if asked, the site shows: it must be the КЕП's. */
const sameName = (kep: string, typed: string) => namesMatch(kep, typed) || namesMatch(typed, kep);

/**
 * After a КЕП (signed file or card) proved who the person is: one register lookup; a match
 * verifies advocates and notaries at once, a returning holder signs in, anything else goes to a
 * maintainer. Shared by the file route (submitKep), the card route (submitCardKep) and a form sent
 * again with a КЕП already accepted (za-yuristi/actions.ts).
 *
 * The grant stays until the sign-in or the notice to the team is done, so any failure on the way is
 * retried without another КЕП. The registry record is filed before the session opens: a session
 * whose record was lost would file answers that never count.
 */
export async function finishKep(grant: KepGrant, identity: IdentityInput, verdict: VerdictInput | undefined, secret: string, startedBy?: string, attempt?: string): Promise<LawyerState> {
  const kepName = grant.name;
  if (!sameName(kepName, identity.name)) return { status: "refused", reason: "name-mismatch", kepName, typedName: identity.name };
  const token = process.env.GITHUB_REVIEW_TOKEN;
  const id = lawyerId(identity.route, identity.number, secret);
  // the person (certificate's personal number and name, keyed): undefined if it has none
  const holder = grant.person;
  try {
    const stored = lawyersNow(await readLive({ fresh: true }))[id];
    const answer: RegisterAnswer =
      stored || !lookupRoute(identity.route) ? "unavailable" : await registerLookup(identity.route, identity.number, kepName);
    const outcome = kepSignIn(stored, holder, answer);
    if (outcome === "pending") {
      // no session under this number: a maintainer checks, and the answer waits in their link
      if (!teamReachable()) return { status: "no-team", kepName };
      const ref = requestRef(id, attempt ?? grant.nonce, secret);
      const mail = await askMaintainer({ id, holder, identity, verdict, certName: kepName, tsp: grant.tsp, answer, taken: Boolean(stored), ref }, secret);
      await dropGrant();
      await saveAsked(ref, secret);
      return { status: "pending", mail, ref };
    }
    if (outcome === "listed") {
      const rec: RegistryRecord = { v: 1, id, route: identity.route, by: "kep", ...(holder ? { holder } : {}), ...(identity.publicName ? { name: identity.name } : {}) };
      await fileLawyer(rec, token);
    }
    await signInLawyer({ id, route: identity.route, ...(holder ? { holder } : {}) }, secret, startedBy);
    await dropGrant();
  } catch {
    return { status: "upstream-error", kepName };
  }
  if (!verdict) return { status: "filed", id, verified: true };
  try {
    const issue = await fileVerdict(verdict, id, token, attempt);
    if (issue) return { status: "filed", id, verified: true, ...issue };
  } catch {
    // told below: signed in, the answer not yet recorded
  }
  return { status: "upstream-error", signedIn: id };
}

/**
 * A КЕП with no form: signs in the lawyer who holds it, an account this КЕП linked or a holder the
 * registry knows. Its request still waits for a maintainer: say so, with its number. Unknown (or
 * declined): the grant stays, so the register and number are asked for next.
 */
export async function signInKnown(grant: KepGrant, secret: string, by?: string): Promise<LawyerState> {
  const { person, name: kepName } = grant;
  if (!person) return { status: "unknown", kepName };
  try {
    const live = await readLive({ fresh: true });
    const registry = lawyersNow(live);
    const linked = (await accountOfHolder(person))?.lawyer;
    const found: [string, { route: Route }] | undefined =
      linked?.holder !== undefined && same(linked.holder, person) && !registry[linked.id]?.revoked
        ? [linked.id, linked]
        : Object.entries(registry).find(([, l]) => !l.revoked && l.holder !== undefined && same(l.holder, person));
    if (!found) {
      const asked = requestOf(live, person);
      if (asked?.request.state === "waiting") {
        await saveAsked(asked.ref, secret);
        return { status: "waiting", ref: asked.ref };
      }
      return { status: "unknown", kepName, ...(asked?.request.reason ? { declined: asked.request.reason } : {}) };
    }
    await signInLawyer({ id: found[0], route: found[1].route, holder: person }, secret, by);
    await dropGrant();
    return { status: "filed", id: found[0], verified: true };
  } catch {
    return { status: "upstream-error", kepName };
  }
}

/**
 * The request this browser sent, while nobody has decided it (kep-grant.ts saveAsked). Decided, it is
 * not told here: what came of it is for its КЕП holder, at the next sign-in.
 */
export async function askedHere(): Promise<string | undefined> {
  const ref = await readAsked(lawyerSecret());
  if (!ref) return undefined;
  const state = (await readLive()).requests[ref]?.state;
  return state === undefined || state === "waiting" ? ref : undefined;
}

/** The main site's own state for a card sign-in (`s`, kep-tls.ts): the code, and the form's details if any. */
export interface CardState {
  v: 1;
  nonce: string;
  identity?: IdentityInput;
  verdict?: VerdictInput;
  /** The account signed in when the sign-in started (accounts.ts signInLawyer). */
  by?: string;
  /** The problem the lawyer came from, to go back to; set also when there is no answer yet. */
  finding?: string;
  attempt?: string;
}

/**
 * Step 1 of a card sign-in: a fresh code bound to this browser, and the gateway's address with
 * `r` and `s` (kep-tls.ts). Without `identity` it is a returning lawyer's sign-in: the КЕП
 * holder must already be in the registry.
 */
export async function startCardKep(
  identity: IdentityInput | undefined,
  verdict: VerdictInput | undefined,
  from: { finding?: string; attempt?: string } = {},
): Promise<{ url: string } | { status: "not-configured" } | { status: "rate-limited"; retryAfter: number }> {
  const secret = lawyerSecret();
  const gsecret = gatewaySecret();
  const origin = gatewayOrigin();
  if (!secret || !gsecret || !origin || !issuesConfigured()) return { status: "not-configured" };
  const ip = await clientIp();
  if (!kepLimiter.check(ip)) return limited(kepLimiter, ip);
  const nonce = randomBytes(10).toString("hex");
  // only a form that named the account it joins may link the КЕП to it (the returning button doesn't)
  const by = identity ? (await accountSession())?.a : undefined;
  const finding = verdict?.finding ?? from.finding;
  const s = seal(
    {
      v: 1,
      nonce,
      ...(identity ? { identity } : {}),
      ...(verdict ? { verdict } : {}),
      ...(by ? { by } : {}),
      ...(finding ? { finding } : {}),
      ...(from.attempt ? { attempt: from.attempt } : {}),
    } satisfies CardState,
    "kep-tls-state",
    secret,
    TLS_REQUEST_TTL,
  );
  await bindKep(nonce, secret);
  return { url: gatewayUrl(origin, nonce, s, gsecret) };
}

/** The problem a card sign-in started from, as sealed in its `s`; undefined when it can't be read. */
export function cardFinding(form: FormData): string | undefined {
  const secret = lawyerSecret();
  const raw = form.get("s");
  return secret && isToken(raw) ? unseal<CardState>(raw, "kep-tls-state", secret)?.finding : undefined;
}

/**
 * Step 3 of a card sign-in: the gateway's answer `a` and the main site's own `s`, posted by the
 * gateway's page. Both carry the code bound to this browser's cookie; the code is used once. The
 * request's headers (X-Forwarded-Client-Cert above all) are never read: only the sealed answer
 * counts, and only the gateway can seal one (KEP_GATEWAY_SECRET).
 */
export async function submitCardKep(form: FormData): Promise<LawyerState> {
  const secret = lawyerSecret();
  const gsecret = gatewaySecret();
  if (!secret || !gsecret || !issuesConfigured()) return { status: "not-configured" };
  const ip = await clientIp();
  if (!kepUploadLimiter.check(ip)) return limited(kepUploadLimiter, ip);
  const raw = form.get("s");
  const state = isToken(raw) ? unseal<CardState>(raw, "kep-tls-state", secret) : undefined;
  const answer = readAssertion(form.get("a"), gsecret);
  if (!state || !answer || !same(answer.nonce, state.nonce)) return { status: "expired" };
  if (!(await boundKep(state.nonce, secret))) return { status: "expired" };
  if (!kepLedger.use(state.nonce, Date.now() + TLS_REQUEST_TTL)) return { status: "refused", reason: "replay" };
  await unbindKep();
  if (!answer.ok) return { status: "refused", reason: answer.reason };
  const person = answer.serial ? personKey(answer.serial, answer.name, secret) : undefined;
  const grant: KepGrant = { v: 1, nonce: state.nonce, name: answer.name, tsp: answer.tsp, ...(person ? { person } : {}) };
  await saveGrant(grant, secret);
  // a returning lawyer: an account this КЕП holder linked, or the registry knows the holder
  if (!state.identity) return signInKnown(grant, secret, state.by);
  warnIfStale();
  return finishKep(grant, state.identity, state.verdict, secret, state.by, state.attempt);
}
