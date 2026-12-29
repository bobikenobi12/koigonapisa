// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// The private accounts store for scripts/api-key.mjs, invite.mjs and access.mjs (docs/ACCESS.md): one
// JSON file at a time, each write naming the version it replaces, as apps/web/lib/store.ts does.
// Where: ACCOUNTS_REPO=owner/repo, with ACCOUNTS_TOKEN or the token of `gh auth`; or ACCOUNTS_DIR=<folder>.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const die = (s) => {
  console.error(s);
  process.exit(2);
};
const { ACCOUNTS_DIR, ACCOUNTS_REPO } = process.env;
if (!ACCOUNTS_DIR && !/^[\w.-]+\/[\w.-]+$/.test(ACCOUNTS_REPO ?? "")) die("Set ACCOUNTS_REPO=owner/repo (or ACCOUNTS_DIR).");

const repo = `https://api.github.com/repos/${ACCOUNTS_REPO}`;
let token;
function github(url, init = {}) {
  token ??= process.env.ACCOUNTS_TOKEN || execFileSync("gh", ["auth", "token"], { encoding: "utf8" }).trim();
  return fetch(url, { ...init, headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": "koigonapisa-scripts", "Content-Type": "application/json" } });
}

/** `{ data, sha }`; no data when there is no such file. */
export async function read(file) {
  if (ACCOUNTS_DIR) {
    const f = path.join(ACCOUNTS_DIR, file);
    return existsSync(f) ? { data: JSON.parse(readFileSync(f, "utf8")) } : {};
  }
  const res = await github(`${repo}/contents/${file}`);
  if (res.status === 404) {
    // no such file, or no such repository for this token: tell the two apart before anything is written
    const r = await github(repo);
    if (!r.ok) die(`${ACCOUNTS_REPO}: GitHub ${r.status}`);
    if ((await r.json()).private !== true) die(`${ACCOUNTS_REPO} is not private: refusing.`);
    return {};
  }
  if (!res.ok) die(`GitHub ${res.status}`);
  const j = await res.json();
  return { data: JSON.parse(Buffer.from(j.content, "base64").toString("utf8")), sha: j.sha };
}

export async function write(file, data, sha, message) {
  const text = `${JSON.stringify(data, null, 2)}\n`;
  if (ACCOUNTS_DIR) {
    const f = path.join(ACCOUNTS_DIR, file);
    mkdirSync(path.dirname(f), { recursive: true });
    return writeFileSync(f, text);
  }
  const res = await github(`${repo}/contents/${file}`, { method: "PUT", body: JSON.stringify({ message, content: Buffer.from(text).toString("base64"), ...(sha ? { sha } : {}) }) });
  if (!res.ok) die(res.status === 409 || res.status === 422 ? "The file changed meanwhile: run it again." : `GitHub ${res.status}`);
}

/** The files of a folder, without `.json`. */
export async function names(folder) {
  const clean = (l) => l.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
  if (ACCOUNTS_DIR) return existsSync(path.join(ACCOUNTS_DIR, folder)) ? clean(readdirSync(path.join(ACCOUNTS_DIR, folder))) : [];
  // the tree of the folder: the contents API lists at most a thousand files
  const res = await github(`${repo}/git/trees/HEAD:${folder}`);
  if (res.status === 404) return [];
  if (!res.ok) die(`GitHub ${res.status}`);
  return clean((await res.json()).tree.map((t) => t.path));
}

/** `--name value` in the arguments. */
export const option = (args, name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : (args[i + 1] ?? "");
};
export const today = () => new Date().toISOString().slice(0, 10);
export const isAccount = (id) => /^U-[0-9a-f]{10}$/.test(id ?? "");
export const number = (args, name) => {
  const v = option(args, name);
  if (v !== undefined && !/^[1-9]\d{0,6}$/.test(v)) die(`--${name} is a whole number`);
  return v === undefined ? undefined : Number(v);
};
