#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Invite codes (docs/ACCESS.md): each gives one account access, on https://koigonapisa.bg/dostup. A code
// is printed once, on stdout; the private store keeps only its SHA-256 (invites/codes.json).
//   node scripts/invite.mjs mint --label "whom it is for" [--count 5]
//   node scripts/invite.mjs list
//   node scripts/invite.mjs revoke <id>     a code nobody used; for a used one: access.mjs revoke <account>
// Where the store is: scripts/private-store.mjs.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { die, number, option, read, today, write } from "./private-store.mjs";

const FILE = "invites/codes.json";
/** As in apps/web/lib/codes.ts: no I, O, 0, 1. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const codes = async () => {
  const { data, sha } = await read(FILE);
  return { data: data ?? { v: 1, codes: {} }, sha };
};
const [cmd, ...args] = process.argv.slice(2);

if (cmd === "mint") {
  const [label, count] = [option(args, "label")?.trim(), number(args, "count") ?? 1];
  if (!label) die('mint needs --label "whom it is for"');
  if (count > 100) die("--count is at most 100");
  const { data, sha } = await codes();
  const made = [];
  for (let i = 0; i < count; i++) {
    const code = Array.from({ length: 16 }, () => ALPHABET[randomInt(32)]).join("");
    const id = randomBytes(4).toString("hex");
    data.codes[id] = { hash: createHash("sha256").update(code).digest("hex"), label: count > 1 ? `${label} ${i + 1}` : label, created: today() };
    made.push([id, code.match(/.{4}/g).join("-")]);
  }
  await write(FILE, data, sha, `invite: ${count} new`);
  console.error(`${made.map(([id]) => id).join(", ")} for „${label}“. Shown once; each is for one account:`);
  for (const [, code] of made) console.log(code);
} else if (cmd === "list") {
  for (const [id, c] of Object.entries((await codes()).data.codes)) {
    console.log([id, c.created, c.revoked ? `revoked ${c.revoked}` : c.used ? `used ${c.used.at.slice(0, 10)} by ${c.used.account}` : "not used", c.label].join("\t"));
  }
} else if (cmd === "revoke") {
  const { data, sha } = await codes();
  const c = Object.hasOwn(data.codes, args[0] ?? "") ? data.codes[args[0]] : die("revoke needs the id of a code (see list)");
  if (c.used) die(`Used by ${c.used.account}: take the access back with „access.mjs revoke ${c.used.account}“.`);
  c.revoked ??= today();
  await write(FILE, data, sha, `invite ${args[0]}: revoked`);
  console.error(`Code ${args[0]} no longer works.`);
} else die("usage: invite.mjs mint|list|revoke");
