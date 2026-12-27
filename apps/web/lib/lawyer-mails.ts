// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createTranslator } from "next-intl";
import bg from "@/messages/bg.json";
import { letter, type Letter } from "./letter";
import { ROUTE_REGISTER_BG, ROUTE_REGISTER_URL, type DeclineReason, type IdentityInput } from "./lawyer";

/**
 * Every letter of the lawyer channel (docs/REVIEW-LAWYERS.md §3 „Letters“): plain text, and the same
 * words as simple HTML, with one link to press. Pure: lawyer-mailer.ts sends them, each once.
 */
const t = createTranslator({ locale: "bg", messages: { lawyerMail: bg.lawyerMail }, namespace: "lawyerMail" });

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
