// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import { accountKey, relyingParty } from "./account-id";
import type { Account } from "./accounts";
import { ALPHABET, APP_CODE_LENGTH, inFours, plainCode } from "./codes";
import { accountsById, entitlementOf } from "./entitlement";
import { lawyerSecret, same, seal, sealKey, unseal } from "./seal";
import { store, update } from "./store";

/**
 * Applications linked to an account (docs/ACCESS.md „Linking an application“): the Word and Outlook panes, the browser
 * extension and the Google Docs add-on cannot use a passkey, so they show a code, the person
 * confirms it at /svurzhi, and the application gets a token of its own.
 *
 * Asking for a code writes nothing, so nobody without an account can make this server write to the
 * store: `device_code` is sealed, and `user_code` carries its client and a checksum over the ten
 * minutes it was made in. Only the confirmation is written (`devices/approved.json`), then the
 * token's hash on the account.
 */
/** A code says which by its place here: new ones at the end, and there is room for these four. */
export const CLIENTS = ["word", "extension", "gdocs", "outlook"] as const;
export type Client = (typeof CLIENTS)[number];

export interface Device {
  id: string;
  /** SHA-256 of the token. */
  hash: string;
  client: Client;
  label?: string;
  created: string;
  /** The last day it was used. */
  last: string;
  /** Moves on with use. */
  expires: string;
  revoked?: string;
}

export const INTERVAL = 5;
export const CODE_TTL = 10 * 60_000;
export const TOKEN_TTL = 90 * 24 * 60 * 60_000;
export const MAX_DEVICES = 20;
const APPROVED = "devices/approved.json";

interface Approved {
  v: 1;
  codes: Record<string, { account: string; at: number }>;
}
interface Asked {
  /** The user code. */
  u: string;
  c: Client;
  l?: string;
  /** Where this application's id and token come from: asked again after a lost answer, it gets the same. */
  n: string;
}

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const mac = (secret: string, label: string, text: string) => createHmac("sha256", sealKey(secret, label)).update(text).digest();
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

// ------------------------------------------------------------------- the code a person types

const RANDOM = 2 ** 28;
/** Ten bits over the client, the random part and the ten minutes. */
const checksum = (secret: string, client: number, random: number, period: number) => mac(secret, "user-code", `${client}.${random}.${period}`).readUInt16BE(0) & 0x3ff;

export function newUserCode(client: Client, secret: string, now = Date.now()): string {
  const c = CLIENTS.indexOf(client);
  const r = randomInt(RANDOM);
  let v = (c * RANDOM + r) * 1024 + checksum(secret, c, r, Math.floor(now / CODE_TTL));
  let out = "";
  for (let i = 0; i < 8; i++) {
    out = ALPHABET[v % 32]! + out;
    v = Math.floor(v / 32);
  }
  return out;
}

/** The code, plain, and the application that shows it; undefined when mistyped or more than twenty minutes old. */
export function readUserCode(typed: string, secret = lawyerSecret(), now = Date.now()): { code: string; client: Client } | undefined {
  const code = plainCode(typed, APP_CODE_LENGTH);
  if (!code || !secret) return undefined;
  const v = [...code].reduce((n, x) => n * 32 + ALPHABET.indexOf(x), 0);
  const [sum, rest] = [v % 1024, Math.floor(v / 1024)];
  const [r, c] = [rest % RANDOM, Math.floor(rest / RANDOM)];
  const client = CLIENTS[c];
  const period = Math.floor(now / CODE_TTL);
  return client && [period, period - 1].some((p) => checksum(secret, c, r, p) === sum) ? { code, client } : undefined;
}

// ------------------------------------------------------------------- asking, confirming, taking

export function startDevice(client: Client, label: string | undefined, secret: string, now = Date.now()) {
  const user = newUserCode(client, secret, now);
  const uri = `${relyingParty().origin}/svurzhi`;
  // one line, no control characters: it is shown in the profile
  const l = label?.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 60);
  return {
    device_code: seal({ u: user, c: client, n: randomBytes(16).toString("base64url"), ...(l ? { l } : {}) } satisfies Asked, "device-code", secret, CODE_TTL, now),
    user_code: inFours(user),
    verification_uri: uri,
    verification_uri_complete: `${uri}?code=${inFours(user)}`,
    interval: INTERVAL,
    expires_in: CODE_TTL / 1000,
  };
}

const approvedKey = (code: string) => sha256(`user-code:${code}`).slice(0, 32);

/** The confirmations, read at most every two seconds however many applications ask. */
const shared = globalThis as unknown as { knApproved?: { at: number; codes: Promise<Approved["codes"]> } };
function approvals(now: number): Promise<Approved["codes"]> {
  const k = shared.knApproved;
  if (k && now - k.at < 2000) return k.codes;
  const codes = (async () => (await store()!.get<Approved>(APPROVED))?.data.codes ?? {})();
  const mine = (shared.knApproved = { at: now, codes });
  codes.catch(() => {
    if (shared.knApproved === mine) shared.knApproved = undefined;
  });
  return codes;
}

/** The holder of `account` confirms the application that shows `code` (already read with readUserCode). */
export async function approveDevice(code: string, account: string, now = Date.now()): Promise<void> {
  await update<Approved>(
    store()!,
    APPROVED,
    (cur) => ({
      v: 1,
      codes: { ...Object.fromEntries(Object.entries(cur?.codes ?? {}).filter(([, a]) => now - a.at < 2 * CODE_TTL)), [approvedKey(code)]: { account, at: now } },
    }),
    "device: confirmed",
  );
  shared.knApproved = undefined;
}

const TOKEN = /^knd_([0-9a-f]{10})([0-9a-f]{8})([A-Za-z0-9_-]{43})([A-Za-z0-9_-]{22})$/;
/** Lets a made-up token be refused without asking the store. */
const tokenMac = (secret: string, body: string) => mac(secret, "device-token", body).subarray(0, 16).toString("base64url");

function deviceOf(nonce: string, account: string, secret: string): { id: string; token: string } {
  const id = mac(secret, "device-id", nonce).toString("hex").slice(0, 8);
  const body = `${account.slice(2)}${id}${mac(secret, "device-secret", `${nonce}.${account}`).toString("base64url")}`;
  return { id, token: `knd_${body}${tokenMac(secret, body)}` };
}

export type Taken = { status: "pending" | "expired" | "no_access" } | { status: "ok"; token: string; plan: string; expiresIn: number };

/** What the application gets when it asks whether it was confirmed. */
export async function takeToken(deviceCode: string, secret: string, now = Date.now()): Promise<Taken> {
  const asked = unseal<Asked>(deviceCode, "device-code", secret, now);
  if (!asked) return { status: "expired" };
  const hit = (await approvals(now))[approvedKey(asked.u)];
  if (!hit || now - hit.at > 2 * CODE_TTL) return { status: "pending" };
  const { id, token } = deviceOf(asked.n, hit.account, secret);
  let out: Taken = { status: "expired" };
  await update<Account>(
    store()!,
    accountKey(hit.account),
    (cur) => {
      if (!cur) return (out = { status: "expired" }), undefined;
      const e = entitlementOf(cur);
      if (!e.access) return (out = { status: "no_access" }), undefined;
      const before = cur.devices?.find((d) => d.id === id);
      if (before?.revoked) return (out = { status: "expired" }), undefined;
      out = { status: "ok", token, plan: e.plan, expiresIn: TOKEN_TTL / 1000 };
      if (before) return undefined;
      const device: Device = { id, hash: sha256(token), client: asked.c, ...(asked.l ? { label: asked.l } : {}), created: day(now), last: day(now), expires: new Date(now + TOKEN_TTL).toISOString() };
      // a revoked one is kept a while, so that its code cannot bring it back; past the most, the longest unused goes
      const kept = (cur.devices ?? []).filter((d) => (d.revoked ? d.revoked >= day(now - 2 * 86_400_000) : Date.parse(d.expires) > now));
      const alive = kept.filter((d) => !d.revoked).sort((a, b) => b.last.localeCompare(a.last)).slice(0, MAX_DEVICES - 1);
      return { ...cur, devices: [...kept.filter((d) => d.revoked).slice(-MAX_DEVICES), ...alive, device] };
    },
    "device: linked",
  );
  accountsById.forget(hit.account);
  return out;
}

// ------------------------------------------------------------------- using, listing, ending

const usable = (d: Device, now: number) => !d.revoked && Date.parse(d.expires) > now;

/** The account and the device behind a token, or undefined. Throws when the store does not answer. */
export async function findDevice(token: string, secret = lawyerSecret(), now = Date.now()): Promise<{ account: Account; device: Device } | undefined> {
  const m = TOKEN.exec(token);
  if (!m || !secret || !same(m[4]!, tokenMac(secret, `${m[1]}${m[2]}${m[3]}`))) return undefined;
  const id = `U-${m[1]}`;
  const find = (a: Account | undefined) => a?.devices?.find((d) => d.id === m[2]);
  let account = await accountsById.read(id);
  // linked a moment ago, on another server
  if (!find(account)) account = await accountsById.read(id, 5000);
  const device = find(account);
  if (!account || !device || !usable(device, now) || !same(device.hash, sha256(token))) return undefined;
  void touch(id, device, now);
  return { account, device };
}

const touched = new Set<string>();
/** Once a day per device: the day it was last used, and ninety more days. */
async function touch(account: string, device: Device, now: number): Promise<void> {
  const mark = `${account}.${device.id}.${day(now)}`;
  if (device.last >= day(now) || touched.has(mark)) return;
  if (touched.size > 10_000) touched.clear();
  touched.add(mark);
  try {
    await update<Account>(
      store()!,
      accountKey(account),
      (cur) => (cur?.devices?.some((d) => d.id === device.id && !d.revoked && d.last < day(now)) ? { ...cur, devices: cur.devices.map((d) => (d.id === device.id ? { ...d, last: day(now), expires: new Date(now + TOKEN_TTL).toISOString() } : d)) } : undefined),
      "device: used",
    );
    accountsById.forget(account);
  } catch {
    touched.delete(mark);
  }
}

/** Ends one application's link, or all of them. False: there was none. */
export async function revokeDevice(account: string, id: string | "all", now = Date.now()): Promise<boolean> {
  let found = false;
  await update<Account>(
    store()!,
    accountKey(account),
    (cur) => {
      const hit = (d: Device) => (id === "all" || d.id === id) && !d.revoked;
      found = Boolean(cur?.devices?.some(hit));
      return cur && found ? { ...cur, devices: cur.devices!.map((d) => (hit(d) ? { ...d, revoked: day(now) } : d)) } : undefined;
    },
    "device: ended",
  );
  accountsById.forget(account);
  return found;
}

/** What the profile shows of them, the last used first. */
export const deviceList = (a: Pick<Account, "devices"> | undefined, now = Date.now()) =>
  (a?.devices ?? [])
    .filter((d) => usable(d, now))
    .sort((x, y) => y.last.localeCompare(x.last))
    .map(({ id, client, label, last }) => ({ id, client, ...(label ? { label } : {}), last }));
