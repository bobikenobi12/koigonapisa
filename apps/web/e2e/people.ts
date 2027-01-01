// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BrowserContext, Page } from "@playwright/test";
import { seal, unseal, type Purpose } from "../lib/seal.ts";
import { BASE_URL } from "./env.ts";

/**
 * Who is signed in, and what the forum holds, on the runner's own site: the accounts are files there
 * (ACCOUNTS_DIR) and the cookies are sealed with its own secret (scripts/serve.sh). No real КЕП, no mail.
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
export async function signIn(context: BrowserContext, id: string, opts: { lawyer?: boolean; name?: string; access?: boolean } = {}): Promise<void> {
  const lawyer = opts.lawyer !== false;
  put(`accounts/U-${id}.json`, {
    v: 1,
    id: `U-${id}`,
    created: "2026-12-24",
    passkeys: [],
    ...(opts.name ? { name: opts.name } : {}),
    ...(opts.access ? { access: { on: true, plan: "invite", granted_at: "2026-12-29T00:00:00.000Z", source: "e2e" } } : {}),
    ...(lawyer ? { lawyer: { id: `L-${id}`, route: "advocate", holder: `H-${id}abcdef`, since: "2026-12-24" } } : {}),
  });
  await cookie(context, "kn_session", sealed({ a: `U-${id}`, ...(lawyer ? { l: `L-${id}`, r: "advocate" } : {}), g: 0 }, "account-v1"));
}

/**
 * Signs in a reader with access (docs/ACCESS.md) and this list already kept. `slug: ""` is a whole act.
 */
export async function watching(context: BrowserContext, id: string, items: { act: string; slug: string }[]): Promise<void> {
  await signIn(context, id, { lawyer: false, access: true });
  put(`watches/U-${id}.json`, { v: 1, id: `U-${id}`, items: items.map(({ act, slug }) => ({ act, slug, since: "2026-12-28" })) });
}

/** A passkey of the browser itself, which answers at once. */
export async function passkeys(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  });
}

/** A КЕП accepted a moment ago, whose sign-in is not finished (lib/kep-grant.ts). */
export const provenKep = (context: BrowserContext) => cookie(context, "kn_kep_ok", sealed({ v: 1, nonce: "e2e", name: "АННА ИВАНОВА ПЕТРОВА", tsp: "e2e" }, "kep-proven"));

/** KEP_GATEWAY_URL and KEP_GATEWAY_SECRET of scripts/serve.sh. */
const GATEWAY = "https://kep.e2e.invalid";
const GATEWAY_SECRET = "e2e-only-gateway-not-a-secret-00000000";

/**
 * Stands in for the КЕП gateway (kep-gateway/): whoever is sent there has a good card in `name`. The
 * real one shares the site's domain, so its page can post the answer with the site's cookies; this
 * one can't, so the answer is posted from here and the browser follows where it leads.
 */
export async function fakeGateway(page: Page, name: string, serial: string): Promise<void> {
  await page.route(`${GATEWAY}/**`, async (route) => {
    const q = new URL(route.request().url()).searchParams;
    const nonce = unseal<{ nonce: string }>(q.get("r") ?? "", "kep-tls-req", GATEWAY_SECRET)!.nonce;
    const a = seal({ v: 1, nonce, ok: true, name, tsp: "e2e", serial }, "kep-tls", GATEWAY_SECRET, 120_000);
    const back = await page.request.post(`${BASE_URL}/api/lawyer/kep-tls`, { form: { s: q.get("s")!, a }, headers: { origin: GATEWAY }, maxRedirects: 0 });
    await route.fulfill({ status: 200, contentType: "text/html", body: `<script>location.replace(${JSON.stringify(new URL(back.headers().location!, BASE_URL).href)})</script>` });
  });
}

/** The letters the site „sent“ (LAWYER_DRY_RUN of scripts/serve.sh) that mention `what`. */
export function letters(what: string): { to: string[]; subject: string; text: string }[] {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), ".out/dry");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith("-mail.json")).sort().map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8"))).filter((m) => m.text.includes(what));
}

/** The code in the last letter to this address. */
export const codeFor = (to: string): string => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/m.exec(letters("").filter((m) => m.to.includes(to)).at(-1)?.text ?? "")?.[0] ?? "";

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
