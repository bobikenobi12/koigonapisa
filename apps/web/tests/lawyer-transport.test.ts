// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SendEmailCommandInput } from "@aws-sdk/client-sesv2";
import { receivedLetter } from "@/lib/lawyer-mails";

// what SES is handed, and what the page may say after its answer; nothing is sent
vi.mock("server-only", () => ({}));
const ses = vi.hoisted(() => ({ asked: [] as unknown[], answer: async (): Promise<{ MessageId?: string }> => ({ MessageId: "ses-1" }) }));
vi.mock("@aws-sdk/client-sesv2", () => ({
  SendEmailCommand: class { constructor(readonly input: unknown) {} },
  SESv2Client: class {
    send(c: { input: unknown }) {
      ses.asked.push(c.input);
      return ses.answer();
    }
  },
}));

const TO = "anna@example.invalid";
const letter = () => receivedLetter({ ref: "KN-ABCDEF", lookup: true, url: "https://koigonapisa.bg/za-yuristi" });
let said: string[] = [];
beforeEach(() => {
  ses.asked = [];
  ses.answer = async () => ({ MessageId: "ses-1" });
  said = [];
  for (const k of ["LAWYER_DRY_RUN", "ACCOUNTS_DIR", "ACCOUNTS_REPO"]) vi.stubEnv(k, "");
  vi.stubEnv("SES_REGION", "eu-central-1");
  vi.stubEnv("LAWYER_MAIL_FROM", "koigonapisa.bg <noreply@koigonapisa.bg>");
  for (const m of ["info", "error"] as const) vi.spyOn(console, m).mockImplementation((s: string) => void said.push(s));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a letter on its way out (lib/lawyer-mailer.ts, lib/lawyer-transport.ts)", () => {
  it("goes to the typed address only, from the site's own domain, as text and HTML, with links only to the site", async () => {
    const { sendOnce } = await import("@/lib/lawyer-mailer");
    expect(await sendOnce("received:KN-000001", TO, letter)).toBe("sent");
    expect(ses.asked).toHaveLength(1);
    const m = ses.asked[0] as SendEmailCommandInput;
    expect(m.Destination).toEqual({ ToAddresses: [TO] });
    // DMARC p=reject: the From domain is the one that signs (DKIM); replies go there too
    expect(m.FromEmailAddress).toMatch(/@koigonapisa\.bg>$/);
    expect(m.ReplyToAddresses).toEqual(["inquiry@koigonapisa.bg"]);
    const { Subject, Body } = m.Content!.Simple!;
    expect(Subject).toEqual({ Data: "Получихме заявката ви (KN-ABCDEF)", Charset: "UTF-8" });
    expect(Body!.Text!.Charset).toBe("UTF-8");
    expect(Body!.Html!.Charset).toBe("UTF-8");
    expect(Body!.Text!.Data!.length).toBeGreaterThan(200);
    const links = [...(Body!.Text!.Data! + Body!.Html!.Data!).matchAll(/https?:\/\/[^\s"<]+/g)].map((x) => new URL(x[0]).host);
    expect([...new Set(links)]).toEqual(["koigonapisa.bg"]);
    // nothing hidden, no pictures: what a filter reads is what the person reads
    expect(Body!.Html!.Data).not.toMatch(/<img|<script|display:none|font-size:0/);
  });

  it("the log has SES's id and the kind of letter, never the address or the request", async () => {
    const { sendOnce } = await import("@/lib/lawyer-mailer");
    await sendOnce("received:KN-000002", TO, letter);
    expect(said.map((s) => JSON.parse(s))).toEqual([{ event: "mail-sent", at: expect.any(String), letter: "received", id: "ses-1" }]);
    expect(said.join()).not.toMatch(/example\.invalid|KN-/);
  });

  it("„sent“ only once SES has taken it: refused is `failed`, no address is `none`", async () => {
    const { sendOnce } = await import("@/lib/lawyer-mailer");
    ses.answer = async () => { throw Object.assign(new Error(`Address is not verified: ${TO}`), { name: "MessageRejected" }); };
    expect(await sendOnce("received:KN-000003", TO, letter)).toBe("failed");
    expect(said.map((s) => JSON.parse(s))).toEqual([{ event: "mail-failed", at: expect.any(String), letter: "received", error: "MessageRejected" }]);
    expect(said.join()).not.toContain(TO);
    ses.asked = [];
    expect(await sendOnce("received:KN-000004", undefined, letter)).toBe("none");
    expect(ses.asked).toEqual([]);
  });
});
