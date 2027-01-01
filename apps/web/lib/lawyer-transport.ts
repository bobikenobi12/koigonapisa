// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { IssueDraft } from "./lawyer";
import { dryRunDir } from "./lawyer-config";
import { createGithubIssue } from "./review-transport";

/**
 * Email for the lawyer channel, through Amazon SES (the SDK the review form already uses).
 * Configured by SES_REGION and LAWYER_MAIL_FROM (or REVIEW_NOTIFY_FROM), plus the usual AWS
 * credentials in the environment; the team's private copy goes to REVIEW_NOTIFY_TO
 * (docs/REVIEW-LAWYERS.md §5, owner setup).
 *
 * LAWYER_DRY_RUN=<dir> (previews and local runs only; never set in production) writes every
 * mail and issue as a JSON file in that folder instead of sending it, so the whole flow can be
 * walked and screenshotted without SES or GitHub.
 */

export { dryRunDir, issuesConfigured, mailConfigured, teamAddresses, teamReachable } from "./lawyer-config";

function dryWrite(kind: "mail" | "issue", payload: object): number {
  const dir = dryRunDir()!;
  mkdirSync(dir, { recursive: true });
  const n = readdirSync(dir).length + 1;
  writeFileSync(path.join(dir, `${String(n).padStart(3, "0")}-${kind}.json`), JSON.stringify(payload, null, 2));
  return n;
}

/** The last letter a dry run wrote to this address; nothing outside a dry run. */
export function lastLetter(to: string): Mail | undefined {
  const dir = dryRunDir();
  if (!dir || !existsSync(dir)) return undefined;
  const files = readdirSync(dir).filter((f) => f.endsWith("-mail.json")).sort((a, b) => parseInt(b) - parseInt(a));
  for (const f of files) {
    const mail = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Mail;
    if (mail.to.includes(to.trim().toLowerCase())) return mail;
  }
  return undefined;
}

/** Files a public issue (or, in a dry run, writes it down). */
export async function fileIssue(draft: IssueDraft, token: string | undefined): Promise<{ number: number; url: string }> {
  if (dryRunDir()) {
    const n = dryWrite("issue", draft);
    return { number: n, url: `https://github.com/bobikenobi12/koigonapisa/issues?dry-run=${n}` };
  }
  if (!token) throw new Error("no GitHub token");
  return createGithubIssue(draft, token);
}

export interface Mail {
  to: string[];
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
}

/** How long SES may take to answer, retries included. */
const SEND_MS = 20_000;

/**
 * Sends one mail; returns SES's id for it (the start of its Message-ID header), undefined in a dry
 * run. Throws when SES refuses it or is not configured. SES adds Date, Message-ID and the DKIM signature.
 */
export async function sendMail(mail: Mail): Promise<string | undefined> {
  if (dryRunDir()) {
    dryWrite("mail", mail);
    return undefined;
  }
  const region = process.env.SES_REGION;
  const from = process.env.LAWYER_MAIL_FROM || process.env.REVIEW_NOTIFY_FROM;
  if (!region || !from) throw new Error("mail not configured");
  const { SESv2Client, SendEmailCommand } = await import("@aws-sdk/client-sesv2");
  const { MessageId } = await new SESv2Client({ region }).send(
    new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: mail.to },
      ...(mail.replyTo ? { ReplyToAddresses: [mail.replyTo] } : {}),
      Content: {
        Simple: {
          Subject: { Data: mail.subject, Charset: "UTF-8" },
          Body: { Text: { Data: mail.text, Charset: "UTF-8" }, ...(mail.html ? { Html: { Data: mail.html, Charset: "UTF-8" } } : {}) },
        },
      },
    }),
    { abortSignal: AbortSignal.timeout(SEND_MS) },
  );
  return MessageId;
}
