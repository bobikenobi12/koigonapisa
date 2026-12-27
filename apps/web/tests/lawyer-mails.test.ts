// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { DECLINE_REASONS } from "@/lib/lawyer";
import { approvedLetter, declinedLetter, receiptLetter, receivedLetter, teamLetter } from "@/lib/lawyer-mails";
import type { Letter } from "@/lib/letter";

const url = "https://koigonapisa.bg/za-yuristi?a=1&b=2";
const identity = { name: "Анна <b>Иванова</b>", route: "advocate" as const, number: "1100012345", publicName: false, consent: true as const, email: "a@example.invalid" };
const ALL: Record<string, Letter> = {
  received: receivedLetter({ ref: "KN-ABCDEF", lookup: true, answer: "чл. 5 от ЗЗП", url }),
  manual: receivedLetter({ ref: "KN-ABCDEF", lookup: false, url }),
  approved: approvedLetter({ now: true, answer: "чл. 5 от ЗЗП", url }),
  later: approvedLetter({ now: false, url }),
  ...Object.fromEntries(DECLINE_REASONS.map((reason) => [`declined-${reason}`, declinedLetter({ ref: "KN-ABCDEF", reason, note: "Вижте „А“", url })])),
  receipt: receiptLetter({ date: "10.01.2027", answers: [{ label: "чл. 5 от ЗЗП → чл. 6", answer: "препратката не работи" }, { label: "чл. 7", answer: "препратката работи" }], url }),
  team: teamLetter({ ref: "KN-ABCDEF", id: "L-0123456789", identity, certName: "Anna Ivanova", tsp: "B-Trust", register: "не е намерено", taken: true, url }),
};

describe("the lawyer channel's letters", () => {
  it.each(Object.entries(ALL))("%s: a subject, plain text and the same words in HTML, one link to press", (_, l) => {
    expect(l.subject.length).toBeGreaterThan(8);
    expect(l.subject).not.toMatch(/\n/);
    expect(l.text).toContain(url);
    expect(l.html.match(/<a /g)).toHaveLength(1);
    expect(l.html).toContain(`href="${url.replace("&", "&amp;")}"`);
    for (const s of [l.subject, l.text]) expect(s).not.toMatch(/lawyerMail\.|undefined|\{|—|"/);
    // every paragraph of the text is in the HTML, escaped
    const plain = l.html.replace(/<br>/g, "\n").replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    for (const p of l.text.replace(/^-- \n/m, "").split("\n\n")) if (!p.includes(url)) expect(plain).toContain(p);
    expect(l.html).not.toMatch(/<img|<script|(?:src|href)="(?!https:\/\/koigonapisa\.bg)/);
  });

  it("the lawyer's letters hold no name, register number or address", () => {
    for (const [k, l] of Object.entries(ALL)) if (k !== "team") expect(l.text + l.html).not.toMatch(/Иванова|1100012345|a@example/);
  });

  it("the team's letter warns about a taken number, and typed text can't become HTML", () => {
    expect(ALL.team!.subject).toBe("[ЗАЕТ НОМЕР] Проверка на вписване: L-0123456789 (KN-ABCDEF)");
    expect(ALL.team!.text).toContain("ВНИМАНИЕ");
    expect(ALL.team!.html).toContain("Анна &lt;b&gt;Иванова&lt;/b&gt;");
  });
});
