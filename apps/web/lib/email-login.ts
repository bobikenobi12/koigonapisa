// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash, randomBytes, randomInt } from "node:crypto";
import { cookies } from "next/headers";
import { accountKey } from "./account-id";
import { codeLetter, haveProfileLetter } from "./account-mails";
import { cookieOptions, newAccountId, openMailSession, type Account } from "./accounts";
import { ALPHABET, inFours, plainCode } from "./codes";
import { accountsById } from "./entitlement";
import { mailConfigured, sendMail } from "./lawyer-transport";
import type { Letter } from "./letter";
import { checkPassword, emailKey, hashPassword, keyedHash, loginKey, plainEmail, weakPassword, type Login, type PasswordHash } from "./password";
import { FREE_PLAN } from "./plans";
import { createRateLimiter } from "./review";
import { lawyerSecret, same, seal, unseal } from "./seal";
import { googleOn } from "./google-signin";
import { maySignUp, signupSince } from "./signup";
import { store, StoreConflict, update, type Store } from "./store";

/**
 * Sign-in with an e-mail and a password (docs/ACCOUNTS.md „E-mail and password“). Nothing here tells whether
 * an address has a profile: the answers are the same, the same work is done, and what differs goes by mail,
 * after the answer. The address itself is kept nowhere, only its keyed hash.
 *
 * Nothing is written before the address is confirmed. The code waits in a sealed cookie, so only the browser
 * that asked can use it, bound to the address, to what it is for and to fifteen minutes. It dies with its
 * use on every server: a sign-up's because the address then has a profile, a reset's because it names the
 * password it replaces.
 */

/** `__Host-`: no other address under our name can set it. Browsers ask for HTTPS with it. */
export const CODE_COOKIE = process.env.NODE_ENV === "production" ? "__Host-kn_code" : "kn_code";
/** Of the letters in codes.ts: 32⁸, so that nobody gets there by trying, however many codes are asked for. */
const CODE_LENGTH = 8;
const CODE_TTL = 15 * 60_000;
export const MAX_TRIES = 5;

type Purpose = "sign-up" | "reset";
/** Always of the same shape and length: the cookie's size tells nothing either. */
interface Pending {
  k: Purpose;
  /** The address (emailKey). */
  e: string;
  /** This code's own id, and the keyed hash of the code; of a random one when there is nothing to confirm. */
  n: string;
  c: string;
  /** Wrong tries so far. */
  t: number;
  /** When it was asked for: a cookie sealed again does not live longer. */
  at: number;
  /** sign-up: the password; reset: the version of the one it replaces. */
  p?: PasswordHash;
  w?: string;
}

export type Failure = "not-configured" | "closed" | "email" | "short" | "long" | "simple" | "bad-login" | "bad-code" | "expired" | "rate-limited";
export type Result = { ok: true; /** Sent once the answer has gone. */ mail?: () => Promise<void> } | { ok: false; reason: Failure; retryAfter?: number };

const MINUTES = 60_000;
// one for the process, however many bundles Next makes
const shared = globalThis as unknown as { knLogin?: ReturnType<typeof makeLimits> };
function makeLimits() {
  return {
    /** Passwords tried for one address. */
    login: createRateLimiter({ limit: 10, windowMs: 15 * MINUTES }),
    /** Letters asked for from one place, to one address, and from this server in all: nobody's mailbox is flooded through us. */
    place: createRateLimiter({ limit: 20, windowMs: 60 * MINUTES }),
    letter: createRateLimiter({ limit: 5, windowMs: 60 * MINUTES }),
    day: createRateLimiter({ limit: 10, windowMs: 24 * 60 * MINUTES }),
    /** Counts what is really sent. */
    letters: createRateLimiter({ limit: 200, windowMs: 60 * MINUTES }),
    /** Addresses looked up, known or not: each unknown one is a request of the 5000 an hour that GitHub gives the whole store. */
    lookups: createRateLimiter({ limit: 200, windowMs: 15 * MINUTES }),
    /** Codes tried for one address, whatever cookie they come with. */
    code: createRateLimiter({ limit: 20, windowMs: 60 * MINUTES }),
    /** Wrong tries by code: an older cookie sent again does not bring them back. */
    tries: new Map<string, { n: number; until: number }>(),
  };
}
const limits = () => (shared.knLogin ??= makeLimits());

const limited = (l: ReturnType<typeof createRateLimiter>, key: string): Result | undefined => (l.check(key) ? undefined : { ok: false, reason: "rate-limited", retryAfter: l.retryAfter(key) });
const today = () => new Date().toISOString().slice(0, 10);
/** Which password a login has now; also of one that has none yet. */
const version = (l: Login) => createHash("sha256").update(l.password ? l.password.salt + l.password.hash : `none ${l.account}`).digest("hex").slice(0, 32);
const codeHash = (n: string, code: string, secret: string) => keyedHash("mail-code", `${n}.${code}`, secret).toString("base64url");

/** Whether letters can be sent: without them nobody new gets in and no password is replaced. */
export const mailLogin = (): boolean => Boolean(lawyerSecret() && store() && mailConfigured());

/** The login of an address. Refused before the store is asked, the same for an address that has one and one that has not. */
async function look(s: Store, key: string): Promise<{ login?: Login } | Extract<Result, { ok: false }>> {
  const over = limited(limits().lookups, "all");
  if (over && !over.ok) return over;
  return { login: (await s.get<Login>(loginKey(key)))?.data };
}

async function send(kind: string, to: string, letter: Letter): Promise<void> {
  limits().letters.check("all");
  try {
    await sendMail({ to: [to], ...letter });
    console.info(JSON.stringify({ event: "mail-sent", at: new Date().toISOString(), letter: kind }));
  } catch (e) {
    // the kind of the error only: what SES says can quote the address
    console.error(JSON.stringify({ event: "mail-failed", at: new Date().toISOString(), letter: kind, error: (e as Error).name }));
  }
}

// --------------------------------------------------------------------------- signing in

export async function signInWithPassword(typed: string, password: string): Promise<Result> {
  const secret = lawyerSecret();
  const s = store();
  if (!secret || !s) return { ok: false, reason: "not-configured" };
  const email = plainEmail(typed);
  if (!email) return { ok: false, reason: "bad-login" };
  const key = emailKey(email, secret);
  const over = limited(limits().login, key);
  if (over) return over;
  const found = await look(s, key);
  if ("ok" in found) return found;
  const { login } = found;
  if (!(await checkPassword(password, login?.password, secret))) return { ok: false, reason: "bad-login" };
  const account = (await s.get<Account>(accountKey(login!.account)))?.data;
  // a login its account does not name is a leftover of a deleted one
  if (!account || account.login !== key) return { ok: false, reason: "bad-login" };
  await openMailSession(account, secret);
  return { ok: true };
}

// --------------------------------------------------------------------------- asking for a code

async function wait(p: Pending, secret: string): Promise<void> {
  const left = p.at + CODE_TTL - Date.now();
  (await cookies()).set(CODE_COOKIE, seal(p, "mail-code", secret, left), cookieOptions(left));
}

function newCode(k: Purpose, e: string, real: boolean, secret: string): { code: string; pending: Pending } {
  const code = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  const n = randomBytes(16).toString("base64url");
  return { code, pending: { k, e, n, c: real ? codeHash(n, code, secret) : randomBytes(32).toString("base64url"), t: 0, at: Date.now() } };
}

function overLetters(key: string, from: string): Result | undefined {
  const { place, letter, day, letters } = limits();
  if (letters.full("all")) return { ok: false, reason: "rate-limited", retryAfter: letters.retryAfter("all") };
  return limited(place, from) ?? limited(letter, key) ?? limited(day, key);
}

/** A new profile: nothing is written yet. `from`: the network address that asks. An address that has one gets a letter that says so. */
export async function askSignUp(typed: string, password: string, from: string): Promise<Result> {
  const secret = lawyerSecret();
  const s = store();
  if (!secret || !s || !mailLogin()) return { ok: false, reason: "not-configured" };
  const email = plainEmail(typed);
  if (!email) return { ok: false, reason: "email" };
  const weak = weakPassword(password, email);
  if (weak) return { ok: false, reason: weak };
  const key = emailKey(email, secret);
  const may = maySignUp(key);
  // while single addresses are let in, which ones is not told: the others get the same answer and no letter
  if (!may && !process.env.SIGNUP_ALLOW?.trim()) return { ok: false, reason: "closed" };
  const over = overLetters(key, from);
  if (over) return over;
  const found = await look(s, key);
  if ("ok" in found) return found;
  const taken = Boolean(found.login);
  const p = await hashPassword(password, secret);
  const { code, pending } = newCode("sign-up", key, may && !taken, secret);
  await wait({ ...pending, p }, secret);
  if (!may) return { ok: true };
  return { ok: true, mail: () => send(taken ? "have-profile" : "sign-up", email, taken ? haveProfileLetter() : codeLetter("signUp", inFours(code))) };
}

/** A new password: an address without a profile gets no letter, and the same answer. */
export async function askReset(typed: string, from: string): Promise<Result> {
  const secret = lawyerSecret();
  const s = store();
  if (!secret || !s || !mailLogin()) return { ok: false, reason: "not-configured" };
  const email = plainEmail(typed);
  if (!email) return { ok: false, reason: "email" };
  const key = emailKey(email, secret);
  const over = overLetters(key, from);
  if (over) return over;
  const found = await look(s, key);
  if ("ok" in found) return found;
  const { login } = found;
  const { code, pending } = newCode("reset", key, Boolean(login), secret);
  await wait({ ...pending, w: login ? version(login) : randomBytes(16).toString("hex") }, secret);
  return { ok: true, ...(login ? { mail: () => send("reset", email, codeLetter("reset", inFours(code))) } : {}) };
}

// --------------------------------------------------------------------------- using it

/** The code this browser waits for, when `typed` is it. A wrong one is counted in the cookie and on this server. */
async function takeCode(k: Purpose, typed: string, secret: string): Promise<{ ok: true; pending: Pending; done: () => Promise<void> } | Extract<Result, { ok: false }>> {
  const raw = (await cookies()).get(CODE_COOKIE)?.value;
  const p = raw ? unseal<Pending>(raw, "mail-code", secret) : undefined;
  if (!p || p.k !== k || Date.now() > p.at + CODE_TTL) return { ok: false, reason: "expired" };
  const over = limited(limits().code, p.e);
  if (over && !over.ok) return over;
  const { tries } = limits();
  const before = tries.get(p.n)?.n ?? 0;
  if (Math.max(before, p.t) >= MAX_TRIES) return { ok: false, reason: "expired" };
  // counted before it is compared: many at once do not get more
  if (tries.size > 10_000) for (const [n, t] of tries) if (Date.now() > t.until) tries.delete(n);
  tries.set(p.n, { n: before + 1, until: p.at + CODE_TTL });
  if (!same(codeHash(p.n, plainCode(typed, CODE_LENGTH) ?? "", secret), p.c)) {
    await wait({ ...p, t: Math.max(before, p.t) + 1 }, secret);
    return { ok: false, reason: Math.max(before, p.t) + 1 >= MAX_TRIES ? "expired" : "bad-code" };
  }
  return {
    ok: true,
    pending: p,
    async done() {
      tries.set(p.n, { n: MAX_TRIES, until: p.at + CODE_TTL });
      // written over, not deleted: a browser heeds no `__Host-` cookie that comes without `Secure`
      (await cookies()).set(CODE_COOKIE, "", cookieOptions(0));
    },
  };
}

/** The address is confirmed: the profile is made and signed in. */
export async function finishSignUp(code: string): Promise<Result> {
  const secret = lawyerSecret();
  const s = store();
  if (!secret || !s) return { ok: false, reason: "not-configured" };
  const got = await takeCode("sign-up", code, secret);
  if (!got.ok) return got;
  const { e: key, p: password } = got.pending;
  if (!maySignUp(key)) return { ok: false, reason: "closed" };
  const account: Account = {
    v: 1,
    id: newAccountId(),
    created: today(),
    passkeys: [],
    login: key,
    access: { on: true, plan: FREE_PLAN, granted_at: new Date().toISOString(), source: "sign-up" },
  };
  const sha = await s.put(accountKey(account.id), account, undefined, "account: new");
  try {
    await s.put(loginKey(key), { v: 1, account: account.id, password: password!, changed: today() } satisfies Login, undefined, "login: new");
  } catch (e) {
    await s.del(accountKey(account.id), sha, "account: not finished").catch(() => undefined);
    // the address has a profile by now: this code, or another, was used
    if (e instanceof StoreConflict) return { ok: false, reason: "expired" };
    throw e;
  }
  await got.done();
  await openMailSession(account, secret);
  return { ok: true };
}

/** A new password with the code: every older session of the account ends. */
export async function finishReset(code: string, password: string): Promise<Result> {
  const secret = lawyerSecret();
  const s = store();
  if (!secret || !s) return { ok: false, reason: "not-configured" };
  const weak = weakPassword(password);
  if (weak) return { ok: false, reason: weak };
  const got = await takeCode("reset", code, secret);
  if (!got.ok) return got;
  const { e: key, w } = got.pending;
  // the address itself is not at hand, only its hash
  const address = plainEmail(password);
  if (address && emailKey(address, secret) === key) return { ok: false, reason: "simple" };
  const next = await hashPassword(password, secret);
  const old = (await s.get<Login>(loginKey(key)))?.data;
  if (!old || version(old) !== w) return { ok: false, reason: "expired" };
  // the sessions first: if the second write fails, the code still works and nobody else is left inside
  const account = await update<Account>(s, accountKey(old.account), (cur) => (cur?.login === key ? { ...cur, gen: (cur.gen ?? 0) + 1 } : undefined), "account: sessions ended");
  if (account?.login !== key) return { ok: false, reason: "expired" };
  let changed = false;
  await update<Login>(
    s,
    loginKey(key),
    (cur) => {
      changed = Boolean(cur && version(cur) === w);
      // the letter proved who holds the address now: whoever Google vouched for before must be asked again
      return changed ? { v: 1, account: cur!.account, password: next, changed: today() } : undefined;
    },
    "login: new password",
  );
  if (!changed) return { ok: false, reason: "expired" };
  await got.done();
  accountsById.forget(account.id);
  await openMailSession(account, secret);
  return { ok: true };
}

/** What the page offers. */
export const loginOffer = () => ({ signUp: mailLogin() && signupSince() !== undefined, mail: mailLogin(), google: googleOn() });
