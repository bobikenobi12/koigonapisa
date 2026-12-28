// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DECLINE_REASONS } from "@/lib/lawyer";
import { initialForm, reduceForm, type FormState, type Who } from "@/lib/lawyer-form-state";
import type { LawyerState, RefusedReason } from "@/lib/lawyer-outcome";
import { outcomeView, registerView, type OutcomeHeading, type OutcomeView } from "@/lib/lawyer-outcome-view";
import bg from "@/messages/bg.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactElement }) => createElement("a", { href }, children) }));

const ref = "KN-ABCDEF";
const reasons = Object.keys(bg.lawyers.kep.refused) as RefusedReason[];

/** Every outcome there is: a new one must be added here too (the type checks it). */
const EVERY: { [K in LawyerState["status"]]: Extract<LawyerState, { status: K }>[] } = {
  idle: [{ status: "idle" }],
  filed: [{ status: "filed", id: "L-1", verified: true }, { status: "filed", id: "L-1", number: 1, url: "u", standing: "none" }],
  card: [{ status: "card", url: "https://kep.example.invalid/" }],
  kep: [{ status: "kep", token: "t", statement: "s", pdf: "cA==", code: "AB", expires: 1 }],
  invalid: [{ status: "invalid", errors: { note: "too_big" } }],
  "session-expired": [{ status: "session-expired", was: "lawyer" }, { status: "session-expired", was: "proven" }],
  "other-lawyer": [{ status: "other-lawyer" }],
  pending: (["sent", "failed", "none"] as const).map((mail) => ({ status: "pending", mail, ref })),
  waiting: [{ status: "waiting", ref }],
  refused: [...reasons.map((reason) => ({ status: "refused" as const, reason })), { status: "refused", reason: "name-mismatch", kepName: "Anna Ivanova", typedName: "Анна Ивнова" }],
  unknown: [{ status: "unknown" }, { status: "unknown", kepName: "Anna" }, ...DECLINE_REASONS.map((declined) => ({ status: "unknown" as const, kepName: "Anna", declined }))],
  "no-team": [{ status: "no-team" }, { status: "no-team", kepName: "Anna" }],
  expired: [{ status: "expired" }],
  forbidden: [{ status: "forbidden" }],
  "rate-limited": [{ status: "rate-limited", retryAfter: 61 }, { status: "rate-limited" }],
  "not-configured": [{ status: "not-configured" }],
  "upstream-error": [{ status: "upstream-error" }, { status: "upstream-error", kepName: "Anna" }, { status: "upstream-error", signedIn: "L-1" }],
};
const ALL = Object.values(EVERY).flat() as LawyerState[];

/** The one heading each sentence may stand under. A sentence missing here fails the tests below. */
const UNDER: Record<string, OutcomeHeading> = {
  "kep.signedIn": "in",
  "kep.done": "in",
  "notice.signedInNotFiled": "in",
  "kep.pending": "pending",
  "kep.waiting": "pending",
  registerPending: "pending",
  "notice.unknown": "register",
  ...Object.fromEntries(DECLINE_REASONS.map((r) => [`notice.declined.${r}`, "register" as const])),
  ...Object.fromEntries(reasons.map((r) => [`kep.refused.${r}`, r === "name-mismatch" ? ("name" as const) : ("refused" as const)])),
  "notice.nameMismatch": "name",
  "notice.kepExpired": "expired",
  "notice.provenExpired": "expired",
  "kep.over": "over",
  "notice.rate": "limited",
  "notice.noTeam": "later",
  "notice.noTeamProven": "later",
  "notice.notConfigured": "later",
  "notice.forbidden": "failed",
  "notice.provenNotFiled": "failed",
  "kep.resumeText": "failed",
};
const words = (key: string) => key.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], bg.lawyers);
function agree(v: OutcomeView, what: unknown) {
  expect(UNDER[v.text], `${v.text}: ${JSON.stringify(what)}`).toBe(v.heading);
  expect(typeof words(v.text), v.text).toBe("string");
  expect(typeof words(`kep.outcome.${v.heading}`), v.heading).toBe("string");
}

describe("the outcome page: the heading and the sentence under it agree", () => {
  it("for every outcome, with and without a problem and a remembered КЕП", () => {
    for (const s of ALL) for (const problem of [false, true]) for (const grant of [false, true]) agree(outcomeView(s, { problem, grant }), { s, problem, grant });
  });

  it("„Времето изтече“ only when a time did run out", () => {
    const late = ALL.filter((s) => outcomeView(s, { problem: false, grant: true }).heading === "expired");
    expect(late).toEqual([{ status: "expired" }]);
    // the КЕП is not remembered any more, used up or not: how to go on, and no claim about time
    expect(outcomeView({ status: "unknown", kepName: "Anna" }, { problem: true, grant: false })).toEqual({ heading: "over", text: "kep.over" });
  });

  it("a request that waits says so, whatever became of the letter", () => {
    for (const s of [...EVERY.pending, ...EVERY.waiting]) for (const grant of [false, true]) expect(outcomeView(s, { problem: false, grant }).heading).toBe("pending");
  });
});

describe("the registration on the same page", async () => {
  const { RegisterView } = await import("@/components/lawyer/register-form");
  const WHO: Who[] = [{ as: "proven", name: "Anna Ivanova" }, { as: "new" }, { as: "lawyer", id: "L-1", verified: true }];
  const [proven, gone, lawyer] = WHO as [Who, Who, Who];
  const after = (s: LawyerState, redrawn?: Who): FormState => {
    const done = reduceForm(reduceForm(initialForm(proven, "a-1"), { type: "sent", values: { name: "Анна" } }), { type: "answered", state: s });
    return redrawn ? reduceForm(done, { type: "who", who: redrawn }) : done;
  };
  const html = (state: FormState, asked?: string) =>
    renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "bg", timeZone: "Europe/Sofia", messages: { lawyers: bg.lawyers, account: bg.account, ui: bg.ui }, onError: (e: Error) => { throw e; } } as unknown as Parameters<typeof NextIntlClientProvider>[0],
        createElement(RegisterView, { form: { state, submit() {}, edit() {}, upload() {}, newFile() {}, back() {} }, card: true, asked }),
      ),
    );
  const h1 = (s: string) => /<h1[^>]*>([^<]*)<\/h1>/.exec(s)?.[1];

  it("agrees after every reply, and after the server draws the page again for anyone", () => {
    for (const s of ALL) for (const redrawn of [undefined, ...WHO]) for (const declined of [undefined, ...DECLINE_REASONS]) for (const asked of [undefined, ref]) agree(registerView(after(s, redrawn), { declined, asked }), { s, redrawn, declined, asked });
  });

  it("the request is sent and the КЕП used up: still „Проверяваме вписването ви“, not „Времето изтече“ (28.12.2026)", () => {
    for (const s of [...EVERY.pending, ...EVERY.waiting])
      for (const redrawn of [undefined, gone]) {
        const page = html(after(s, redrawn));
        expect(h1(page)).toBe(bg.lawyers.kep.outcome.pending);
        expect(page).toContain(ref);
        expect(page).not.toContain(bg.lawyers.kep.outcome.expired);
      }
  });

  it("the page loaded again: the request waits, with its number; not known here: the sign-in is over, and how to go on", () => {
    const waits = html(initialForm(gone, ""), ref);
    expect([h1(waits), waits.includes(ref), waits.includes(bg.lawyers.signIn)]).toEqual([bg.lawyers.kep.outcome.pending, true, false]);
    const over = html(initialForm(gone, ""));
    expect([h1(over), over.includes(bg.lawyers.kep.over), over.includes(bg.lawyers.signIn)]).toEqual([bg.lawyers.kep.outcome.over, true, true]);
    for (const page of [waits, over]) expect(page).not.toMatch(/изтече|30 минути/);
  });

  it("only a letter that was sent says where to look for it", () => {
    for (const s of EVERY.pending) expect(html(after(s)).includes(bg.lawyers.mailHint), s.mail).toBe(s.mail === "sent");
    expect(bg.lawyers.mailHint).toContain("noreply@koigonapisa.bg");
  });

  it("the page shows the pair it was given: signed in, asked for details, too late", () => {
    expect(h1(html(after(EVERY.filed[0]!, lawyer)))).toBe(bg.lawyers.kep.outcome.in);
    const asked = html(initialForm(proven, ""));
    expect([h1(asked), asked.includes(bg.lawyers.notice.unknown)]).toEqual([bg.lawyers.kep.outcome.register, true]);
    const late = html(after({ status: "session-expired", was: "proven" }));
    expect([h1(late), late.includes(bg.lawyers.notice.provenExpired)]).toEqual([bg.lawyers.kep.outcome.expired, true]);
  });
});
