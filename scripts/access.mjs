#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Who may use the paid features (docs/ACCESS.md), by hand. The account's id is in its holder's profile.
//   node scripts/access.mjs grant <account> [--plan invite] [--per-minute 600] [--per-day 20000]
//   node scripts/access.mjs revoke <account>       everywhere within five minutes: applications, keys, /mcp
//   node scripts/access.mjs list                   with today's requests and the linked applications
// Where the store is: scripts/private-store.mjs.
import { die, isAccount, names, number, option, read, today, write } from "./private-store.mjs";

const [cmd, id, ...args] = process.argv.slice(2);
const file = `accounts/${id}.json`;

if (cmd === "grant" || cmd === "revoke") {
  if (!isAccount(id)) die(`${cmd} needs an account id, U- and ten letters`);
  const { data: a, sha } = await read(file);
  if (!a) die(`There is no account ${id}.`);
  const now = new Date().toISOString();
  if (cmd === "grant") {
    const limits = { perMinute: number(args, "per-minute"), perDay: number(args, "per-day") };
    a.access = { on: true, plan: option(args, "plan") || "invite", ...(limits.perMinute || limits.perDay ? { limits: JSON.parse(JSON.stringify(limits)) } : {}), granted_at: now, source: "script" };
  } else {
    if (!a.access?.on) die(`${id} has no access.`);
    // plan and source stay: the invite code it came from must not bring it back
    a.access = { ...a.access, on: false, revoked_at: now };
  }
  await write(file, a, sha, `access: ${cmd}`);
  console.error(cmd === "grant" ? `${id} has access.` : `${id} has no access any more; it stops within five minutes.`);
} else if (cmd === "list") {
  const used = (await read(`usage/${today()}.json`)).data?.counts ?? {};
  for (const name of await names("accounts")) {
    const a = (await read(`accounts/${name}.json`)).data;
    if (!a?.access) continue;
    const { on, plan, granted_at, source, revoked_at } = a.access;
    console.log([name, on ? "yes" : `no, since ${revoked_at?.slice(0, 10)}`, plan, granted_at.slice(0, 10), source, `${used[name] ?? 0} today`, (a.devices ?? []).filter((d) => !d.revoked).map((d) => d.client).join(",") || "–"].join("\t"));
  }
} else die("usage: access.mjs grant|revoke|list");
