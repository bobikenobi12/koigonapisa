#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Who may use the paid features (docs/ACCESS.md), by hand. The account's id is in its holder's profile.
//   node scripts/access.mjs grant <account> [--plan invite] [--per-minute 600] [--per-day 20000]
//   node scripts/access.mjs revoke <account>       everywhere within five minutes: applications, keys, /mcp; no code and no subscription gives any after that
//   node scripts/access.mjs revoke <account> --given   only what a code or „grant“ gave: whoever pays goes on
//   node scripts/access.mjs unblock <account>      codes and a subscription give access again
//   node scripts/access.mjs list                   with today's requests and the linked applications
// Where the store is: scripts/private-store.mjs.
import { die, isAccount, names, number, option, read, today, write } from "./private-store.mjs";

const [cmd, id, ...args] = process.argv.slice(2);
const file = `accounts/${id}.json`;

if (cmd === "grant" || cmd === "revoke" || cmd === "unblock") {
  if (!isAccount(id)) die(`${cmd} needs an account id, U- and ten letters`);
  const { data: a, sha } = await read(file);
  if (!a) die(`There is no account ${id}.`);
  const now = new Date().toISOString();
  if (cmd === "grant") {
    const limits = { perMinute: number(args, "per-minute"), perDay: number(args, "per-day") };
    a.access = { on: true, plan: option(args, "plan") || "invite", ...(limits.perMinute || limits.perDay ? { limits: JSON.parse(JSON.stringify(limits)) } : {}), granted_at: now, source: "script" };
  } else if (cmd === "unblock") {
    if (!a.access?.blocked) die(`${id} is not blocked.`);
    delete a.access.blocked;
  } else {
    const given = args.includes("--given");
    if (given ? !a.access?.on : a.access?.blocked) die(given ? `${id} has no access from a code or a grant.` : `${id} is blocked already.`);
    a.access = { ...(a.access ?? { plan: "invite", granted_at: now, source: "script" }), on: false, revoked_at: now, ...(given ? {} : { blocked: true }) };
    if (!given && a.billing?.subscription) console.error(`It still pays: end ${a.billing.subscription} in Stripe.`);
  }
  await write(file, a, sha, `access: ${cmd}`);
  if (cmd === "revoke" && args.includes("--given") && a.billing?.on) console.error(`${id} pays for itself and goes on.`);
  else console.error(cmd === "grant" ? `${id} has access.` : cmd === "unblock" ? `${id} is not blocked any more.` : `${id} has no access any more; it stops within five minutes.`);
} else if (cmd === "list") {
  const used = (await read(`usage/${today()}.json`)).data?.counts ?? {};
  for (const name of await names("accounts")) {
    const a = (await read(`accounts/${name}.json`)).data;
    if (!a?.access && !a?.billing?.subscription) continue;
    const { on, plan = "pro", granted_at = "–", source = "–", revoked_at, blocked } = a.access ?? {};
    const pays = a.billing?.on ? `pays until ${a.billing.until?.slice(0, 10)}` : "";
    console.log([name, on ? "yes" : blocked ? `blocked, since ${revoked_at?.slice(0, 10)}` : pays || `no, since ${revoked_at?.slice(0, 10)}`, plan, granted_at.slice(0, 10), source, `${used[name] ?? 0} today`, (a.devices ?? []).filter((d) => !d.revoked).map((d) => d.client).join(",") || "–"].join("\t"));
  }
} else die("usage: access.mjs grant|revoke|unblock|list");
