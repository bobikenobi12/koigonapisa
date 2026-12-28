// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import type { Letter } from "./letter";
import { changeLive } from "./lawyer-live";
import { mailConfigured, sendMail } from "./lawyer-transport";
import { Once } from "./once";

/** What came of a letter: `none` when there is no address to write to. The page says no more than this. */
export type Mailed = "sent" | "failed" | "none";

/** The team reads what is answered to noreply@ (docs/ACCOUNTS.md „Mail“); this is the address to answer to. */
const REPLY_TO = "inquiry@koigonapisa.bg";

const inHand = new Once();

/**
 * How long one sending may take, from the claim to SES's answer: longer than sendMail waits
 * (lawyer-transport.ts SEND_MS). A claim older than this is of a server that stopped half-way.
 */
export const CLAIM_MS = 30_000;
/** Another server is sending the same letter: how often, and how many times, to look whether it is done. */
const LOOK_MS = 1000;
const LOOKS = 5;

type Claim = "ours" | "sent" | "busy";

/** Claims the letter for this server, unless it is sent already or another one is sending it now. */
async function claim(key: string, at: number): Promise<Claim> {
  let got: Claim = "busy";
  await changeLive((live) => {
    const since = live.sending[key];
    got = live.mails[key] ? "sent" : since !== undefined && at - since < CLAIM_MS ? "busy" : "ours";
    return got === "ours" ? { ...live, sending: { ...live.sending, [key]: at } } : undefined;
  }, "mail: sending");
  return got;
}

/** Gives the claim back; `sent`: SES took the letter. Another server's later claim stays. */
async function settle(key: string, at: number, sent: boolean): Promise<void> {
  await changeLive((live) => {
    const { [key]: since, ...others } = live.sending;
    return { ...live, sending: since === undefined || since === at ? others : live.sending, ...(sent ? { mails: { ...live.mails, [key]: Date.now() } } : {}) };
  }, sent ? "mail: sent" : "mail: not sent");
}

/**
 * Sends a letter once for its key, however often it is asked for: a double click, a retry after a
 * lost reply, another server instance. The key is claimed in the store before sending, and only
 * SES's answer makes it a sent letter: when the sending fails the claim is given back, and when the
 * server stops half-way it runs out (CLAIM_MS), so the retry sends. If SES had taken the letter just
 * before that, it goes out twice: better than a letter the page promised and nobody sent. Never throws.
 */
export async function sendOnce(key: string, to: string | string[] | undefined, letter: () => Letter, opts: { replyTo?: string } = {}): Promise<Mailed> {
  if (!to?.length) return "none";
  if (!mailConfigured()) return "failed";
  const kind = key.split(":")[0];
  try {
    return await inHand.run(key, "", async () => {
      let at = Date.now();
      let got = await claim(key, at);
      for (let i = 0; got === "busy" && i < LOOKS; i++) {
        await new Promise((done) => setTimeout(done, LOOK_MS));
        got = await claim(key, (at = Date.now()));
      }
      if (got === "sent") return "sent" as const;
      if (got === "busy") throw Object.assign(new Error("another server is sending it"), { name: "MailBusy" });
      let id: string | undefined;
      try {
        id = await sendMail({ to: [to].flat(), ...letter(), replyTo: opts.replyTo ?? REPLY_TO });
      } catch (e) {
        await settle(key, at, false).catch(() => undefined);
        throw e;
      }
      // SES took it. The id finds the letter in SES and in the mailbox; never the address
      console.info(JSON.stringify({ event: "mail-sent", at: new Date().toISOString(), letter: kind, id }));
      // it is sent even if that can't be written down
      await settle(key, at, true).catch((e: unknown) => console.error(JSON.stringify({ event: "mail-unrecorded", at: new Date().toISOString(), letter: kind, error: (e as Error).name })));
      return "sent" as const;
    });
  } catch (e) {
    // the reason only: an SES error can quote the address
    console.error(JSON.stringify({ event: "mail-failed", at: new Date().toISOString(), letter: kind, error: (e as Error).name }));
    return "failed";
  }
}
