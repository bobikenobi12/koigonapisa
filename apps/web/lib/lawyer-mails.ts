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

function letter(subject: string, paragraphs: (string | undefined)[], action: { label: string; url: string }, footer?: string): Letter {
  const body = paragraphs.filter((p): p is string => Boolean(p));
  const p = (s: string, style = "") => `<p style="margin:0 0 16px;${style}">${escape(s).replace(/\n/g, "<br>")}</p>`;
  return {
    subject,
    text: [...body, `${action.label}:\n${action.url}`, ...(footer ? [`-- \n${footer}`] : [])].join("\n\n"),
    html: [
      `<!doctype html><html lang="bg"><head><meta charset="utf-8"><title>${escape(subject)}</title></head>`,
      `<body style="margin:0 auto;padding:24px;max-width:560px;font:16px/1.5 Georgia,serif;color:#111">`,
      ...body.map((s) => p(s)),
      `<p style="margin:24px 0"><a href="${escape(action.url)}" style="display:inline-block;padding:10px 18px;background:#111;color:#fff;text-decoration:none">${escape(action.label)}</a></p>`,
      footer ? p(footer, "font-size:13px;color:#555") : "",
      "</body></html>",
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
    `${a.taken ? "[ЗАЕТ НОМЕР] " : ""}Юрист с КЕП за проверка: ${a.id} (${a.ref})`,
    [
      "Лични данни, само за екипа. Не ги публикувайте.",
      [
        `Име (въведено): ${identity.name}`,
        `Име в КЕП: ${a.certName} (${a.tsp})`,
        `Регистър: ${ROUTE_REGISTER_BG[identity.route]}`,
        `Номер: ${identity.number}`,
        `Автоматична справка: ${a.register}`,
        `Имейл: ${identity.email ?? "не е посочен"}`,
        `Да бъде посочен публично: ${identity.publicName ? "да" : "не"}`,
        `Псевдоним: ${a.id}`,
        `Номер на заявката: ${a.ref}`,
      ].join("\n"),
      a.taken ? "ВНИМАНИЕ: този номер вече е одобрен за друг човек. Одобрете само ако сте сигурни, че е същият: достъпът минава към този КЕП." : undefined,
      `Самоличността е доказана с КЕП. Проверете в регистъра, че човекът с това пълно име е вписан под номера${ROUTE_REGISTER_URL[identity.route] ? `:\n${ROUTE_REGISTER_URL[identity.route]}` : "."}`,
      `На страницата одобрете или откажете. Важи веднага${identity.email ? " и юристът получава писмо" : ""}. Връзката е валидна 30 дни.`,
    ],
    { label: "Одобрете или откажете", url: a.url },
  );
}
