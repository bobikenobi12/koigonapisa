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
 * Sends a letter once for its key, however often it is asked for: a double click, a retry after a
 * lost reply, another server instance. The key is claimed in the store before sending and given
 * back when the sending fails, so only a failed letter goes out again. Never throws.
 */
export async function sendOnce(key: string, to: string | string[] | undefined, letter: () => Letter, opts: { replyTo?: string } = {}): Promise<Mailed> {
  if (!to?.length) return "none";
  if (!mailConfigured()) return "failed";
  try {
    return await inHand.run(key, "", async () => {
      let claimed = false;
      await changeLive((live) => {
        claimed = !live.mails[key];
        return claimed ? { ...live, mails: { ...live.mails, [key]: Date.now() } } : undefined;
      }, "mail");
      if (!claimed) return "sent" as const;
      try {
        const id = await sendMail({ to: [to].flat(), ...letter(), replyTo: opts.replyTo ?? REPLY_TO });
        // SES took it. The id finds the letter in SES and in the mailbox; never the address
        console.info(JSON.stringify({ event: "mail-sent", at: new Date().toISOString(), letter: key.split(":")[0], id }));
      } catch (e) {
        await changeLive(({ mails: { [key]: _gone, ...mails }, ...live }) => (void _gone, { ...live, mails }), "mail: not sent").catch(() => undefined);
        throw e;
      }
      return "sent" as const;
    });
  } catch (e) {
    // the reason only: an SES error can quote the address
    console.error(JSON.stringify({ event: "mail-failed", at: new Date().toISOString(), letter: key.split(":")[0], error: (e as Error).name }));
    return "failed";
  }
}
