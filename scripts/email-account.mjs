#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Accounts with an e-mail, by hand (docs/ACCOUNTS.md). The address and the password come from the
// environment, never from the arguments, and are not printed.
//   EMAIL=… LAWYER_SECRET=… node scripts/email-account.mjs hash      the keyed hash of an address, for SIGNUP_ALLOW
//   EMAIL=… REVIEW_PASSWORD=… LAWYER_SECRET=… node scripts/email-account.mjs review      makes the stores' review account, or gives it a new password
//   EMAIL=… REVIEW_PASSWORD=… TEST_HOOK_SECRET=… node scripts/email-account.mjs review --site <address of staging>
// Where the store is: scripts/private-store.mjs (not needed with „hash“ and „--site“).
import { emailKey, plainEmail } from "../apps/web/lib/password.ts";
import { setReviewAccount } from "../apps/web/lib/review-account.ts";

const fail = (s) => {
  console.error(s);
  process.exit(2);
};
const need = (name) => process.env[name] || fail(`Set ${name}.`);
const secret = () => (need("LAWYER_SECRET").length >= 32 ? process.env.LAWYER_SECRET : fail("LAWYER_SECRET is too short to be the site's."));
const [cmd, flag, site] = process.argv.slice(2);

if (cmd === "hash") {
  console.log(emailKey(plainEmail(need("EMAIL")) ?? fail("EMAIL is not an address."), secret()));
} else if (cmd === "review" && flag === "--site" && site) {
  const res = await fetch(new URL("/api/test/review", site), {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Test-Secret": need("TEST_HOOK_SECRET") },
    body: JSON.stringify({ email: need("EMAIL"), password: need("REVIEW_PASSWORD") }),
  });
  if (!res.ok) fail(`${res.status}: not made.`);
  console.log(`The review account is ${(await res.json()).account}.`);
} else if (cmd === "review" && !flag) {
  const [email, password, key] = [need("EMAIL"), need("REVIEW_PASSWORD"), secret()];
  const { read, write } = await import("./private-store.mjs");
  try {
    console.log(`The review account is ${await setReviewAccount({ read, write }, email, password, key)}.`);
  } catch (e) {
    fail(`Not made: ${e.message}.`);
  }
} else fail("usage: email-account.mjs hash | review [--site <address>]");
