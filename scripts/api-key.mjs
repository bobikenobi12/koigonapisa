#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Keys for the API and /mcp, given by hand (docs/ACCESS.md „API keys“). The key is printed once, on
// stdout; the private store keeps only its SHA-256 (apikeys/keys.json, read by apps/web/lib/api-keys.ts).
//   node scripts/api-key.mjs mint --label "firm or project" --account U-… [--per-minute 600] [--expires 2027-12-31]
//   node scripts/api-key.mjs list
//   node scripts/api-key.mjs usage [YYYY-MM-DD]
//   node scripts/api-key.mjs revoke <id>
// A key with an account works while the account has access (scripts/access.mjs). Without --account it
// works by itself: for our own tests.
// Where the store is: scripts/private-store.mjs.
import { createHash, randomBytes } from "node:crypto";
import { die, isAccount, number, option, read, today, write } from "./private-store.mjs";

const FILE = "apikeys/keys.json";
const keys = async () => {
  const { data, sha } = await read(FILE);
  return { data: data ?? { v: 1, keys: {} }, sha };
};
const [cmd, ...args] = process.argv.slice(2);

if (cmd === "mint") {
  const [label, account, perMinute, expires] = [option(args, "label")?.trim(), option(args, "account"), number(args, "per-minute"), option(args, "expires")];
  if (!label) die('mint needs --label "whom it is for"');
  if (label.includes("@")) die("The label is not for an e-mail address: name the firm or the project.");
  if (expires !== undefined && !(/^\d{4}-\d{2}-\d{2}$/.test(expires) && expires >= today())) die("--expires is a day to come, YYYY-MM-DD");
  if (account !== undefined) {
    if (!isAccount(account)) die("--account is an account id, U- and ten letters (the profile shows it)");
    const a = (await read(`accounts/${account}.json`)).data;
    if (!a) die(`There is no account ${account}.`);
    if (!a.access?.on) console.error(`${account} has no access yet: the key works after „access.mjs grant ${account}“.`);
  }
  const id = randomBytes(5).toString("hex");
  const key = `kn_${id}_${randomBytes(32).toString("base64url")}`;
  const { data, sha } = await keys();
  data.keys[id] = { hash: createHash("sha256").update(key).digest("hex"), label, created: today(), ...(account ? { account } : {}), ...(expires ? { expires } : {}), ...(perMinute ? { perMinute } : {}) };
  await write(FILE, data, sha, `api key ${id}: new`);
  console.error(`Key ${id} for „${label}“${account ? ` of ${account}` : ", of no account"}. It is shown once; it works within a minute:`);
  console.log(key);
} else if (cmd === "list") {
  for (const [id, k] of Object.entries((await keys()).data.keys)) {
    console.log([id, k.created, k.revoked ? `revoked ${k.revoked}` : k.expires ? `until ${k.expires}` : "no end", k.perMinute ? `${k.perMinute}/min` : "usual", k.account ?? "no account", k.label].join("\t"));
  }
} else if (cmd === "usage") {
  const day = args[0] ?? today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) die("usage takes a day, YYYY-MM-DD");
  const all = (await keys()).data.keys;
  const counts = Object.entries((await read(`usage/${day}.json`)).data?.counts ?? {}).filter(([who]) => who.startsWith("key:"));
  for (const [who, n] of counts.sort((a, b) => b[1] - a[1])) console.log([who.slice(4), n, all[who.slice(4)]?.label ?? "?"].join("\t"));
} else if (cmd === "revoke") {
  const { data, sha } = await keys();
  const k = Object.hasOwn(data.keys, args[0] ?? "") ? data.keys[args[0]] : die("revoke needs the id of a key (see list)");
  k.revoked ??= today();
  await write(FILE, data, sha, `api key ${args[0]}: revoked`);
  console.error(`Key ${args[0]} is revoked; it stops within five minutes.`);
} else die("usage: api-key.mjs mint|list|usage|revoke");
