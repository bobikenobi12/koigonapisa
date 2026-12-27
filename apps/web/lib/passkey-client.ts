// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { call, type CallOptions } from "./api-client";

/**
 * One passkey ceremony in the browser (docs/ACCOUNTS.md), apart from the button that starts it
 * (components/account/passkey-button.tsx). The server's options are used as they come, user
 * verification included: it refuses a key that was not unlocked with a PIN, finger or face.
 */

export type PasskeyKind = "create" | "login" | "add";
export type CeremonyResult = { ok: true } | { ok: false; reason: string; retryAfter?: number };
type Reply = { ok: boolean; reason?: string; options?: Record<string, unknown> };

const toBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));
const toB64u = (b: ArrayBuffer | null | undefined) =>
  b ? btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : null;

export const passkeysSupported = () => typeof window !== "undefined" && typeof window.PublicKeyCredential === "function" && Boolean(navigator.credentials);

export function requestOptions(o: Record<string, unknown>): PublicKeyCredentialRequestOptions {
  return {
    challenge: toBytes(o.challenge as string),
    rpId: o.rpId as string,
    userVerification: o.userVerification as UserVerificationRequirement,
    timeout: o.timeout as number,
  };
}

export function creationOptions(o: Record<string, unknown>): PublicKeyCredentialCreationOptions {
  const user = o.user as { id: string; name: string; displayName: string };
  return {
    challenge: toBytes(o.challenge as string),
    rp: o.rp as PublicKeyCredentialRpEntity,
    user: { ...user, id: toBytes(user.id) },
    pubKeyCredParams: o.pubKeyCredParams as PublicKeyCredentialParameters[],
    authenticatorSelection: o.authenticatorSelection as AuthenticatorSelectionCriteria,
    attestation: "none",
    excludeCredentials: ((o.excludeCredentials as { id: string }[]) ?? []).map((c) => ({ type: "public-key" as const, id: toBytes(c.id) })),
    timeout: o.timeout as number,
  };
}

/** What the browser's own refusal means; browsers tell a closed dialog and a timeout apart no further. */
export function domReason(e: unknown): string {
  switch ((e as Error | undefined)?.name) {
    case "NotAllowedError":
    case "AbortError":
      return "cancelled";
    case "InvalidStateError":
      return "taken";
    case "NotSupportedError":
      return "unsupported";
    // the authenticator can't check who holds it
    case "ConstraintError":
      return "verification";
    default:
      return "failed";
  }
}

export async function ceremony(
  kind: PasskeyKind,
  { credentials = navigator.credentials, supported = passkeysSupported, ...opts }: CallOptions & { credentials?: Pick<CredentialsContainer, "create" | "get">; supported?: () => boolean } = {},
): Promise<CeremonyResult> {
  const post = (body: unknown) => call<Reply>("/api/account/passkey", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, opts);
  if (!supported()) return { ok: false, reason: "unsupported" };

  const start = await post({ step: "options", kind });
  if (!start.ok) return { ok: false, reason: start.reason, retryAfter: start.retryAfter };
  // adding a key to an account nobody is signed in to any more
  if (kind === "add" && start.data.reason === "unknown") return { ok: false, reason: "signed-out" };
  if (!start.data.ok || !start.data.options) return { ok: false, reason: start.data.reason ?? (start.status === 429 ? "rate-limited" : "failed"), retryAfter: start.retryAfter };
  const o = start.data.options;

  let credential: Record<string, unknown>;
  try {
    if (kind === "login") {
      const cred = (await credentials.get({ publicKey: requestOptions(o) })) as PublicKeyCredential | null;
      if (!cred) return { ok: false, reason: "cancelled" };
      const r = cred.response as AuthenticatorAssertionResponse;
      credential = { id: cred.id, clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature), userHandle: toB64u(r.userHandle) };
    } else {
      const cred = (await credentials.create({ publicKey: creationOptions(o) })) as PublicKeyCredential | null;
      if (!cred) return { ok: false, reason: "cancelled" };
      const r = cred.response as AuthenticatorAttestationResponse;
      credential = { id: cred.id, clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject) };
    }
  } catch (e) {
    return { ok: false, reason: domReason(e) };
  }

  const end = await post(kind === "login" ? { step: "login", credential } : { step: "create", kind, credential });
  if (end.ok && end.data.ok) return { ok: true };
  const reason = end.ok ? (end.data.reason ?? (end.status === 429 ? "rate-limited" : "failed")) : end.reason;
  // the key is on the device and the account may exist: creating again would make a second one
  if (kind === "create" && ["offline", "network", "timeout", "server", "upstream-error"].includes(reason)) return { ok: false, reason: "create-unsure" };
  return { ok: false, reason, retryAfter: end.retryAfter };
}

/** Reasons after which the session may have changed although no success was reported. */
export const mayHaveChanged = (reason: string) => ["create-unsure", "signed-out", "network", "timeout", "server"].includes(reason);
