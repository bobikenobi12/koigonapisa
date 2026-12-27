// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createTranslator } from "next-intl";
import bg from "@/messages/bg.json";
import { ROUTE_REGISTER_BG, ROUTE_REGISTER_URL, type DeclineReason, type IdentityInput } from "./lawyer";

/**
 * Every letter of the lawyer channel (docs/REVIEW-LAWYERS.md §3 „Letters“): plain text, and the same
 * words as simple HTML, with one link to press. Pure: lawyer-mailer.ts sends them, each once.
 */
export interface Letter {
  subject: string;
  text: string;
  html: string;
}

const t = createTranslator({ locale: "bg", messages: { lawyerMail: bg.lawyerMail }, namespace: "lawyerMail" });

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The light theme of app/globals.css; a letter cannot read its variables. */
const PAPER = "#fafaf8", INK = "#14171c", INK_2 = "#474d56", RULE = "#d3d6cf", RED = "#c0141b";

function letter(subject: string, paragraphs: (string | undefined)[], action: { label: string; url: string }, footer?: string): Letter {
  const body = paragraphs.filter((p): p is string => Boolean(p));
  const p = (s: string, style = "") => `<p style="margin:0 0 16px;${style}">${escape(s).replace(/\n/g, "<br>")}</p>`;
  return {
    subject,
    text: [...body, `${action.label}:\n${action.url}`, ...(footer ? [`-- \n${footer}`] : [])].join("\n\n"),
    // the site's own look in what every mail program draws: colours inline, no pictures, no web fonts
    html: [
      `<!doctype html><html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"><title>${escape(subject)}</title></head>`,
      `<body style="margin:0;padding:0;background:${PAPER}">`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER}"><tr><td align="center" style="padding:28px 16px">`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;text-align:left;font:16px/1.55 'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${INK}"><tr><td>`,
      `<p style="margin:0 0 24px;padding:0 0 12px;border-bottom:1px solid ${INK};font:700 22px/1.2 Georgia,'Times New Roman',serif">Кой го написа<span style="color:${RED}">?</span></p>`,
      ...body.map((s) => p(s)),
      `<p style="margin:24px 0"><a href="${escape(action.url)}" style="display:inline-block;padding:12px 20px;border-radius:3px;background:${INK};color:#ffffff;font-weight:600;text-decoration:none">${escape(action.label)}</a></p>`,
      footer ? p(footer, `padding:16px 0 0;border-top:1px solid ${RULE};font-size:14px;color:${INK_2}`) : "",
      "</td></tr></table></td></tr></table></body></html>",
    ].join("\n"),
  };
}

/** To a lawyer whose number a maintainer must check. `lookup`: the register was asked, and did not confirm it. */
export function receivedLetter(a: { ref: string; lookup: boolean; answer?: string; url: string }): Letter {
  return letter(
    t("received.subject", { ref: a.ref }),
    [t("hello"), t(a.lookup ? "received.lookup" : "received.manual"), a.answer && t("received.answer", { label: a.answer }), t("ref", { ref: a.ref })],
    { label: t("toProblems"), url: a.url },
    t("footer"),
  );
}

/** To a lawyer a maintainer found in the register. `now`: the approval is already in force on the site. */
export function approvedLetter(a: { now: boolean; answer?: string; url: string }): Letter {
  return letter(
    t("approved.subject"),
    [t("hello"), t(a.now ? "approved.now" : "approved.later"), a.answer && t("approved.answer", { label: a.answer }), t("approved.signIn")],
    { label: t("toProblems"), url: a.url },
    t("footer"),
  );
}

/** To a lawyer whose number was not confirmed: why, and what to do. */
export function declinedLetter(a: { ref: string; reason: DeclineReason; note?: string; answer?: string; url: string }): Letter {
  return letter(
    t("declined.subject", { ref: a.ref }),
    [
      t("hello"),
      t(`declined.reasons.${a.reason}`),
      a.note && t("declined.note", { note: a.note }),
      t(`declined.fixes.${a.reason}`),
      a.answer && t("declined.answer", { label: a.answer }),
    ],
    { label: t("declined.action"), url: a.url },
    t("footer"),
  );
}

/** The list of a day's answers, when the lawyer asked for it. */
export function receiptLetter(a: { date: string; answers: { label: string; answer: string; url?: string }[]; url: string }): Letter {
  return letter(
    t("receipt.subject", { date: a.date }),
    [t("hello"), t("receipt.text", { count: a.answers.length }), a.answers.map((x) => `${x.label}: ${x.answer}`).join("\n")],
    { label: t("toProblems"), url: a.url },
    t("receipt.footer"),
  );
}

/** To the team: a lawyer waits. Personal data: only ever to the team's own mailbox. */
export function teamLetter(a: { ref: string; id: string; identity: IdentityInput; certName: string; tsp: string; register: string; taken: boolean; url: string }): Letter {
  const { identity } = a;
  return letter(
    `${a.taken ? "[ЗАЕТ НОМЕР] " : ""}Проверка на вписване: ${a.id} (${a.ref})`,
    [
      "Лични данни, само за екипа. Не ги публикувайте.",
      [
        `Име (въведено): ${identity.name}`,
        `Име в КЕП: ${a.certName} (${a.tsp})`,
        `Регистър: ${ROUTE_REGISTER_BG[identity.route]}`,
        `Номер: ${identity.number}`,
        `Автоматична справка: ${a.register}`,
        `Имейл: ${identity.email ?? "не е посочен"}`,
        `Съгласие за публикуване на името: ${identity.publicName ? "да" : "не"}`,
        `Псевдоним: ${a.id}`,
        `Номер на заявката: ${a.ref}`,
      ].join("\n"),
      a.taken ? "ВНИМАНИЕ: този номер вече е одобрен за друг човек. Одобрете само ако сте сигурни, че е същият: достъпът преминава към този КЕП." : undefined,
      `Самоличността е потвърдена с КЕП. Проверете дали под този номер в регистъра е вписано същото пълно име${ROUTE_REGISTER_URL[identity.route] ? `:\n${ROUTE_REGISTER_URL[identity.route]}` : "."}`,
      `На страницата одобрете или откажете. Решението важи веднага${identity.email ? " и юристът получава имейл" : ""}. Връзката е валидна 30 дни.`,
    ],
    { label: "Одобрете или откажете", url: a.url },
  );
}
