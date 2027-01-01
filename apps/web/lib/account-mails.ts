// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createTranslator } from "next-intl";
import bg from "@/messages/bg.json";
import { relyingParty } from "./account-id";
import { letter, type Letter } from "./letter";

/** The letters of a profile (lib/email-login.ts). The code is never in the subject: that is shown on a locked phone. */
const t = createTranslator({ locale: "bg", messages: { signInMail: bg.signInMail }, namespace: "signInMail" });

export const codeLetter = (why: "signUp" | "reset", code: string): Letter => letter(t(`${why}.subject`), [t(`${why}.text`)], { code }, t("ignore"));

/** To an address that has a profile already, when somebody asks for a new one with it. */
export const haveProfileLetter = (): Letter => letter(t("have.subject"), [t("have.text")], { label: t("have.action"), url: `${relyingParty().origin}/vlizane` }, t("ignore"));
