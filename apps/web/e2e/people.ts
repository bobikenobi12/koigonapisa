// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext } from "@playwright/test";
import { seal, type Purpose } from "../lib/seal.ts";
import { BASE_URL } from "./env.ts";

/**
 * Who is signed in, and what the forum holds, on the runner's own site: the accounts are files there
 * (ACCOUNTS_DIR) and the cookies are sealed with its own secret (scripts/serve.sh). No КЕП, no mail.
 */
const SECRET = "e2e-only-not-a-secret-0000000000000000";
const STORE = path.join(path.dirname(fileURLToPath(import.meta.url)), ".out/accounts");
/** FORUM_MAINTAINERS of scripts/serve.sh. */
export const MAINTAINER = "00000000ff";

export const sealed = (payload: object, purpose: Purpose) => seal(payload, purpose, SECRET, 3_600_000);

function put(key: string, data: unknown) {
  const file = path.join(STORE, key);
  mkdirSync(path.dirname(file), { recursive: true });
  // several workers may write the same file: whole or not at all
  const part = `${file}.${process.pid}`;
  writeFileSync(part, JSON.stringify(data));
  renameSync(part, file);
}

const cookie = (context: BrowserContext, name: string, value: string) => context.addCookies([{ name, value, url: BASE_URL, httpOnly: true }]);

/** Signs in a lawyer (or, with `lawyer: false`, a reader) by ten hex digits of an id. */
export async function signIn(context: BrowserContext, id: string, opts: { lawyer?: boolean; name?: string } = {}): Promise<void> {
  const lawyer = opts.lawyer !== false;
  put(`accounts/U-${id}.json`, {
    v: 1,
    id: `U-${id}`,
    created: "2026-12-24",
    passkeys: [],
    ...(opts.name ? { name: opts.name } : {}),
    ...(lawyer ? { lawyer: { id: `L-${id}`, route: "advocate", holder: `H-${id}abcdef`, since: "2026-12-24" } } : {}),
  });
  await cookie(context, "kn_session", sealed({ a: `U-${id}`, ...(lawyer ? { l: `L-${id}`, r: "advocate" } : {}), g: 0 }, "account-v1"));
}

/** A КЕП accepted a moment ago, whose sign-in is not finished (lib/kep-grant.ts). */
export const provenKep = (context: BrowserContext) => cookie(context, "kn_kep_ok", sealed({ v: 1, nonce: "e2e", name: "АННА ИВАНОВА ПЕТРОВА", tsp: "e2e" }, "kep-proven"));

export const THREAD = "t-0000000000e2";
const day = 86_400_000;

/** A thread with everything a thread can hold: a quote, a link, a lawyer's answer, nesting, a hidden and a deleted answer. */
export function forumThread(problem?: string): void {
  const now = Date.now();
  const post = (n: number, more: object) => ({ id: `c-00000000000${n}`, author: { id: "U-00000000a1" }, created: now - day + n * 3_600_000, points: n, body: "", ...more });
  put(`forum/${THREAD}.json`, {
    v: 1,
    id: THREAD,
    title: "Къде води чл. 189, ал. 13 от Закона за движението по пътищата след решението на Конституционния съд?",
    body: "> За съставените актове се прилагат разпоредбите на чл. 189, ал. 1 – 3 и ал. 13 – 16.\n\nАлинея 13 е обявена за противоконституционна. Как се чете препратката днес? Вижте https://koigonapisa.bg/akt/zdvp/chl-189.",
    author: { id: "U-00000000a0", name: "Мария" },
    created: now - day,
    points: 7,
    posts: [
      post(1, { body: "Препратката остава само към действащите алинеи.", author: { id: "U-00000000a1", lawyer: true } }),
      post(2, { parent: "c-000000000001", body: "Благодаря. А за глоби до 50 лв.?" }),
      post(3, { parent: "c-000000000002", body: "Подлежат на обжалване, от 13.03.2012 г." }),
      post(4, { body: "Скрит отговор.", hidden: true, reports: ["U-00000000b1"] }),
      post(5, { body: "", deleted: true, hidden: true }),
    ],
    voters: { t: [] },
  });
  const author = { id: "U-00000000a0", name: "Мария" };
  put("forum/index.json", {
    v: 1,
    threads: [
      { id: THREAD, title: "Къде води чл. 189, ал. 13 от Закона за движението по пътищата след решението на Конституционния съд?", author, created: now - day, points: 7, comments: 3 },
      { id: "t-0000000000e3", title: "Проектът за изменение на НПК", url: "https://www.parliament.bg/bg/bills", author: { id: "U-00000000a1", lawyer: true }, created: now - 3 * day, points: 3, comments: 0 },
      ...(problem ? [{ id: "p-0000000000000001", title: "Проблем: препратка към отменена разпоредба", problem, author: { id: "koigonapisa" }, created: now - 9 * day, points: 1, comments: 1 }] : []),
    ],
  });
}
