// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Passwords and addresses of accounts as they are kept (docs/ACCOUNTS.md „E-mail and password“): neither can
 * be read back. Node only, no Next.js, imports with their `.ts` extension: scripts/email-account.mjs runs
 * it with Node's type stripping too.
 */

import { createHmac, hkdfSync, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/** One key for each use, derived from LAWYER_SECRET (HKDF-SHA256): none leads to another or back to the secret. */
type KeyUse = "email-address" | "password-pepper" | "mail-code" | "google-person";
const keys = new Map<string, Buffer>();
function keyFor(use: KeyUse, secret: string): Buffer {
  const id = `${use}\u0000${secret}`;
  let k = keys.get(id);
  if (!k) keys.set(id, (k = Buffer.from(hkdfSync("sha256", secret, "koigonapisa.bg accounts", `${use}/v1`, 32))));
  return k;
}
export const keyedHash = (use: KeyUse, text: string, secret: string): Buffer => createHmac("sha256", keyFor(use, secret)).update(text).digest();

// --------------------------------------------------------------------------- the address

/** The address as it is compared, or undefined when nothing could be sent to it. */
export function plainEmail(typed: string): string | undefined {
  const s = typed.normalize("NFC").trim().toLowerCase();
  return s.length <= 254 && /^[^\s\p{C}@,;:<>()[\]\\"]{1,64}@[^\s\p{C}@,;:<>()[\]\\"]+\.[^\s\p{C}@,;:<>()[\]\\".]{2,}$/u.test(s) ? s : undefined;
}

/** What is kept of an address: 32 hex digits, the name of `logins/<…>.json`. */
export const emailKey = (email: string, secret: string): string => keyedHash("email-address", email, secret).toString("hex").slice(0, 32);

// --------------------------------------------------------------------------- the password

export const MIN_PASSWORD = 12;
const MAX_PASSWORD = 200;

/** Why a new password is refused; undefined when it may be used. Nothing outside is asked. */
export function weakPassword(password: string, email?: string): "short" | "long" | "simple" | undefined {
  const s = [...password.normalize("NFC")];
  if (s.length < MIN_PASSWORD) return "short";
  if (s.length > MAX_PASSWORD) return "long";
  return new Set(s).size < 5 || (email && password.trim().toLowerCase() === email) ? "simple" : undefined;
}

/** scrypt, with its parameters beside it so that they can be raised later. */
export interface PasswordHash {
  n: number;
  r: number;
  p: number;
  salt: string;
  hash: string;
}
/** 32 MB and about a tenth of a second: OWASP's choice for scrypt where memory is shared. */
const COST = { n: 2 ** 15, r: 8, p: 3 };

/** At most this many at once (32 MB each) and waiting: more is a flood, not people. */
const AT_ONCE = 2;
const WAITING = 30;
export class Busy extends Error {
  constructor() {
    super("password: busy");
  }
}
let running = 0;
const queue: (() => void)[] = [];
async function turn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) {
    if (queue.length >= WAITING) throw new Busy();
    await new Promise<void>((go) => queue.push(go));
  } else running++;
  try {
    return await work();
  } finally {
    // the place goes to the next in line, or is free
    const next = queue.shift();
    if (next) next();
    else running--;
  }
}

function derive(password: string, c: Omit<PasswordHash, "hash">, secret: string): Promise<Buffer> {
  // the server's own key first: whoever has only the store cannot try passwords
  const peppered = keyedHash("password-pepper", password.normalize("NFC"), secret);
  return turn(() => new Promise((done, fail) => scrypt(peppered, Buffer.from(c.salt, "base64url"), 32, { N: c.n, r: c.r, p: c.p, maxmem: 256 * c.n * c.r }, (e, k) => (e ? fail(e) : done(k)))));
}

export async function hashPassword(password: string, secret: string): Promise<PasswordHash> {
  const c = { ...COST, salt: randomBytes(16).toString("base64url") };
  return { ...c, hash: (await derive(password, c, secret)).toString("base64url") };
}

/** Without a hash (no such account) it takes as long, and is false. */
export async function checkPassword(password: string, kept: PasswordHash | undefined, secret: string): Promise<boolean> {
  const c = kept ?? { ...COST, salt: "AAAAAAAAAAAAAAAAAAAAAA", hash: "" };
  const got = await derive(password.slice(0, 4 * MAX_PASSWORD), c, secret);
  const want = Buffer.from(c.hash, "base64url");
  return want.length === got.length && timingSafeEqual(want, got) && kept !== undefined;
}

// --------------------------------------------------------------------------- what is written

/** `logins/<emailKey>.json`: which account an address opens, and how. */
export interface Login {
  v: 1;
  account: string;
  /** None: it was made with Google, and a password was never chosen. */
  password?: PasswordHash;
  /** The keyed hash of Google's number of the person (google-signin.ts). */
  google?: string;
  changed: string;
}
export const loginKey = (email: string): string => `logins/${email}.json`;
