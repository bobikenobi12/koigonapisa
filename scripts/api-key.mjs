#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Keys for the API and /mcp, given by hand (docs/ACCOUNTS.md „API keys“). The key is printed once,
// on stdout; the private store keeps only its SHA-256 (apikeys/keys.json, read by apps/web/lib/api-keys.ts).
//   node scripts/api-key.mjs mint --label "firm or project" [--per-minute 600] [--expires 2027-12-31]
//   node scripts/api-key.mjs list
//   node scripts/api-key.mjs revoke <id>
// Where: ACCOUNTS_REPO=owner/repo, with ACCOUNTS_TOKEN or the token of `gh auth`; or ACCOUNTS_DIR=<folder>.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const FILE = "apikeys/keys.json";
const die = (s) => {
  console.error(s);
  process.exit(2);
};
const { ACCOUNTS_DIR, ACCOUNTS_REPO } = process.env;
if (!ACCOUNTS_DIR && !/^[\w.-]+\/[\w.-]+$/.test(ACCOUNTS_REPO ?? "")) die("Set ACCOUNTS_REPO=owner/repo (or ACCOUNTS_DIR).");

const url = `https://api.github.com/repos/${ACCOUNTS_REPO}/contents/${FILE}`;
let token;
async function github(init = {}) {
  token ??= process.env.ACCOUNTS_TOKEN || execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
  return fetch(url, { ...init, headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": "koigonapisa-api-key", "Content-Type": "application/json" } });
}
async function read() {
  if (ACCOUNTS_DIR) {
    const f = path.join(ACCOUNTS_DIR, FILE);
    return { data: existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { v: 1, keys: {} } };
  }
  const res = await github();
  if (res.status === 404) {
    // no such file yet, or no such repository for this token: tell the two apart before writing
    const repo = await fetch(`https://api.github.com/repos/${ACCOUNTS_REPO}`, { headers: { Authorization: `Bearer ${token}`, "User-Agent": "koigonapisa-api-key" } });
    if (!repo.ok) die(`${ACCOUNTS_REPO}: GitHub ${repo.status}`);
    if ((await repo.json()).private !== true) die(`${ACCOUNTS_REPO} is not private: refusing.`);
    return { data: { v: 1, keys: {} } };
  }
  if (!res.ok) die(`GitHub ${res.status}`);
  const j = await res.json();
  return { data: JSON.parse(Buffer.from(j.content, "base64").toString("utf8")), sha: j.sha };
}
async function write(data, sha, message) {
  const text = `${JSON.stringify(data, null, 2)}\n`;
  if (ACCOUNTS_DIR) {
    const f = path.join(ACCOUNTS_DIR, FILE);
    mkdirSync(path.dirname(f), { recursive: true });
    return writeFileSync(f, text);
  }
  const res = await github({ method: "PUT", body: JSON.stringify({ message, content: Buffer.from(text).toString("base64"), ...(sha ? { sha } : {}) }) });
  if (!res.ok) die(res.status === 409 || res.status === 422 ? "The file changed meanwhile: run it again." : `GitHub ${res.status}`);
}

const [cmd, ...args] = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : (args[i + 1] ?? "");
};
const today = new Date().toISOString().slice(0, 10);

if (cmd === "mint") {
  const [label, perMinute, expires] = [opt("label")?.trim(), opt("per-minute"), opt("expires")];
  if (!label) die('mint needs --label "whom it is for"');
  if (label.includes("@")) die("The label is not for an e-mail address: name the firm or the project.");
  if (perMinute !== undefined && !/^[1-9]\d{0,5}$/.test(perMinute)) die("--per-minute is a whole number");
  if (expires !== undefined && !(/^\d{4}-\d{2}-\d{2}$/.test(expires) && expires >= today)) die("--expires is a day to come, YYYY-MM-DD");
  const id = randomBytes(5).toString("hex");
  const key = `kn_${id}_${randomBytes(32).toString("base64url")}`;
  const { data, sha } = await read();
  data.keys[id] = { hash: createHash("sha256").update(key).digest("hex"), label, created: today, ...(expires ? { expires } : {}), ...(perMinute ? { perMinute: Number(perMinute) } : {}) };
  await write(data, sha, `api key ${id}: new`);
  console.error(`Key ${id} for „${label}“. It is shown once; it works within a minute:`);
  console.log(key);
} else if (cmd === "list") {
  for (const [id, k] of Object.entries((await read()).data.keys)) {
    console.log([id, k.created, k.revoked ? `revoked ${k.revoked}` : k.expires ? `until ${k.expires}` : "no end", k.perMinute ? `${k.perMinute}/min` : "usual", k.label].join("\t"));
  }
} else if (cmd === "revoke") {
  const { data, sha } = await read();
  const k = Object.hasOwn(data.keys, args[0] ?? "") ? data.keys[args[0]] : die("revoke needs the id of a key (see list)");
  k.revoked ??= today;
  await write(data, sha, `api key ${args[0]}: revoked`);
  console.error(`Key ${args[0]} is revoked; it stops within five minutes.`);
} else die("usage: api-key.mjs mint|list|revoke");
