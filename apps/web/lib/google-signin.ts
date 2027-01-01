// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash, createPublicKey, randomBytes, verify, type JsonWebKey } from "node:crypto";
import { cookies } from "next/headers";
import { accountKey, relyingParty } from "./account-id";
import { cookieOptions, newAccountId, openMailSession, type Account } from "./accounts";
import { emailKey, keyedHash, loginKey, plainEmail, type Login } from "./password";
import { FREE_PLAN } from "./plans";
import { lawyerSecret, same, seal, unseal } from "./seal";
import { maySignUp } from "./signup";
import { store, StoreConflict, update } from "./store";

/**
 * „Вход с Google“ (docs/ACCOUNTS.md): OpenID Connect, authorization code with PKCE. We ask only who it is
 * (`openid email`), keep keyed hashes of the address and of Google's number of the person, and no token of
 * Google's. The address leads to the same account as an e-mail and a password.
 */

/** `__Host-`, as CODE_COOKIE of email-login.ts. */
export const GOOGLE_COOKIE = process.env.NODE_ENV === "production" ? "__Host-kn_google" : "kn_google";
const TTL = 10 * 60_000;
const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const KEYS = "https://www.googleapis.com/oauth2/v3/certs";

type Env = Record<string, string | undefined>;
function client(env: Env = process.env): { id: string; secret: string } | undefined {
  const [id, secret] = [env.GOOGLE_CLIENT_ID?.trim(), env.GOOGLE_CLIENT_SECRET?.trim()];
  return id && secret ? { id, secret } : undefined;
}
/** Without the client's id and secret there is no button. */
export const googleOn = (): boolean => Boolean(client() && lawyerSecret() && store());

const redirectUri = () => `${relyingParty().origin}/api/account/google/callback`;
const random = () => randomBytes(32).toString("base64url");

/** What this browser asked Google with. */
interface Asked {
  s: string;
  n: string;
  v: string;
  /** Where to go on (lib/back-to.ts). */
  b?: string;
}

/** The address at Google to send this browser to. */
export async function askGoogle(back?: string): Promise<string | undefined> {
  const [c, secret] = [client(), lawyerSecret()];
  if (!c || !secret || !store()) return undefined;
  const a: Asked = { s: random(), n: random(), v: random(), ...(back ? { b: back } : {}) };
  (await cookies()).set(GOOGLE_COOKIE, seal(a, "google", secret, TTL), cookieOptions(TTL));
  return `${AUTHORIZE}?${new URLSearchParams({
    client_id: c.id,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: "openid email",
    state: a.s,
    nonce: a.n,
    code_challenge: createHash("sha256").update(a.v).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  })}`;
}

// --------------------------------------------------------------------------- Google's word

interface Key extends JsonWebKey {
  kid?: string;
}
const shared = globalThis as unknown as { knGoogleKeys?: { at: number; until: number; keys: Key[] } };

/** Google's public keys, kept as long as Google says; asked for again at most once a minute for a key we do not know. */
async function keyOf(kid: string): Promise<Key | undefined> {
  const now = Date.now();
  const kept = shared.knGoogleKeys;
  const hit = kept && now < kept.until ? kept.keys.find((k) => k.kid === kid) : undefined;
  if (hit || (kept && now < kept.until && now - kept.at < 60_000)) return hit;
  const res = await fetch(KEYS, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`google: keys ${res.status}`);
  const age = Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1] ?? 300);
  const { keys } = (await res.json()) as { keys: Key[] };
  shared.knGoogleKeys = { at: now, until: now + Math.min(age, 86_400) * 1000, keys };
  return keys.find((k) => k.kid === kid);
}

export interface GooglePerson {
  sub: string;
  email: string;
  /** Google itself gives out this address, so whoever Google lets in holds it now. */
  own: boolean;
}

/** Who an id_token speaks of, or undefined when anything about it is not as it must be. */
export async function readIdToken(token: string, want: { audience: string; nonce: string }, now = Date.now()): Promise<GooglePerson | undefined> {
  const [h, p, sig, more] = token.split(".");
  if (!h || !p || !sig || more !== undefined) return undefined;
  const json = <T>(part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as T;
  let head: { alg?: string; kid?: string };
  let c: { iss?: string; aud?: unknown; azp?: string; sub?: unknown; exp?: number; iat?: number; nonce?: string; email?: unknown; email_verified?: unknown; hd?: unknown };
  try {
    head = json(h);
    c = json(p);
  } catch {
    return undefined;
  }
  // the algorithm is ours to choose, not the token's
  if (head?.alg !== "RS256" || typeof head.kid !== "string" || !c) return undefined;
  const key = await keyOf(head.kid);
  if (!key || key.kty !== "RSA" || !verify("RSA-SHA256", Buffer.from(`${h}.${p}`), createPublicKey({ key, format: "jwk" }), Buffer.from(sig, "base64url"))) return undefined;
  const s = now / 1000;
  const SKEW = 120;
  if (c.iss !== "https://accounts.google.com" && c.iss !== "accounts.google.com") return undefined;
  if (c.aud !== want.audience || (c.azp !== undefined && c.azp !== want.audience)) return undefined;
  if (typeof c.exp !== "number" || s > c.exp + SKEW || typeof c.iat !== "number" || c.iat > s + SKEW) return undefined;
  if (typeof c.nonce !== "string" || !same(c.nonce, want.nonce)) return undefined;
  if (typeof c.sub !== "string" || !c.sub || c.email_verified !== true || typeof c.email !== "string") return undefined;
  const email = plainEmail(c.email);
  return email ? { sub: c.sub, email, own: email.endsWith("@gmail.com") || (typeof c.hd === "string" && c.hd !== "") } : undefined;
}

// --------------------------------------------------------------------------- back from Google

/** `closed`: no new accounts; `password`: the address has an account that Google does not open. */
export type GoogleEnd = { ok: true; back?: string } | { ok: false; reason: "failed" | "cancelled" | "closed" | "password"; back?: string };

export async function backFromGoogle(q: URLSearchParams): Promise<GoogleEnd> {
  const [c, secret, s] = [client(), lawyerSecret(), store()];
  const jar = await cookies();
  const raw = jar.get(GOOGLE_COOKIE)?.value;
  jar.set(GOOGLE_COOKIE, "", cookieOptions(0));
  const asked = raw && secret ? unseal<Asked>(raw, "google", secret) : undefined;
  if (!c || !secret || !s || !asked || !same(q.get("state") ?? "", asked.s)) return { ok: false, reason: "failed" };
  const back = asked.b ? { back: asked.b } : {};
  const code = q.get("code");
  if (!code) return { ok: false, reason: q.get("error") === "access_denied" ? "cancelled" : "failed", ...back };
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, client_id: c.id, client_secret: c.secret, redirect_uri: redirectUri(), code_verifier: asked.v }),
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return { ok: false, reason: "failed", ...back };
  const { id_token } = (await res.json()) as { id_token?: unknown };
  const who = typeof id_token === "string" ? await readIdToken(id_token, { audience: c.id, nonce: asked.n }) : undefined;
  if (!who) return { ok: false, reason: "failed", ...back };
  const got = await accountFor(who, secret);
  if (typeof got === "string") return { ok: false, reason: got, ...back };
  await openMailSession(got, secret);
  return { ok: true, ...back };
}

const today = () => new Date().toISOString().slice(0, 10);

/** The account of a person Google vouches for: theirs, the one their address already opens, or a new one. */
async function accountFor(who: GooglePerson, secret: string): Promise<Account | "closed" | "password"> {
  const s = store()!;
  const key = emailKey(who.email, secret);
  const sub = keyedHash("google-person", who.sub, secret).toString("hex").slice(0, 32);
  for (let i = 0; i < 2; i++) {
    const login = (await s.get<Login>(loginKey(key)))?.data;
    if (login) {
      // another person at Google: the address was given to somebody else since
      if (login.google && login.google !== sub) return "password";
      // Google checked this address once, but does not give it out: it does not prove who holds it today
      if (!login.google && !who.own) return "password";
      const account = (await s.get<Account>(accountKey(login.account)))?.data;
      // the stores' shared account opens only with its password
      if (!account || account.login !== key || account.review) return "password";
      if (!login.google) {
        const now = await update<Login>(s, loginKey(key), (cur) => (cur && !cur.google && cur.account === account.id ? { ...cur, google: sub } : undefined), "login: Google");
        if (now?.google !== sub) return "password";
      }
      return account;
    }
    if (!maySignUp(key)) return "closed";
    const account: Account = { v: 1, id: newAccountId(), created: today(), passkeys: [], login: key, access: { on: true, plan: FREE_PLAN, granted_at: new Date().toISOString(), source: "sign-up" } };
    const sha = await s.put(accountKey(account.id), account, undefined, "account: new");
    try {
      await s.put(loginKey(key), { v: 1, account: account.id, google: sub, changed: today() } satisfies Login, undefined, "login: new");
      return account;
    } catch (e) {
      await s.del(accountKey(account.id), sha, "account: not finished").catch(() => undefined);
      // made meanwhile, in another tab: look once more
      if (!(e instanceof StoreConflict)) throw e;
    }
  }
  return "password";
}
