// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LawyerValues } from "@/lib/lawyer-draft";
import { initialForm, reduceForm, type Who } from "@/lib/lawyer-form-state";
import bg from "@/messages/bg.json";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
vi.mock("@/i18n/navigation", () => ({ Link: ({ href, children }: { href: string; children: ReactElement }) => createElement("a", { href }, children) }));

const html = (el: ReactElement) =>
  renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      {
        locale: "bg",
        timeZone: "Europe/Sofia",
        messages: { lawyers: bg.lawyers, account: bg.account, ui: bg.ui },
        onError: (e: Error) => {
          throw e;
        },
      } as unknown as Parameters<typeof NextIntlClientProvider>[0],
      el,
    ),
  );
const names = (s: string) => new Set([...s.matchAll(/ name="([^"]+)"/g)].map((m) => m[1]));
const action = async () => ({ status: "idle" }) as const;
const WHO: Record<string, Who> = { new: { as: "new" }, proven: { as: "proven", name: "Anna Ivanova" }, lawyer: { as: "lawyer", id: "L-1", verified: true } };

describe("the lawyer's forms as the server draws them", async () => {
  const { LawyerVerifyForm, VerdictFields } = await import("@/components/lawyer/verify-form");
  const { RegisterForm } = await import("@/components/lawyer/register-form");
  const quick = { finding: "f-1", label: "чл. 1", href: "/za-yuristi/proverka/f-1", upcoming: [{ id: "f-2", href: "/za-yuristi/proverka/f-2" }], endHref: "/za-yuristi", seen: false };
  const verify = (who: Who) => html(createElement(LawyerVerifyForm, { action, finding: "f-1", who, card: true, quick }));
  const form = { submit() {}, edit() {}, upload() {}, newFile() {}, back() {} };
  /** The form after an answer is chosen, without a browser. */
  const chosen = (who: Who, values: LawyerValues) => {
    const state = reduceForm(initialForm(who, ""), { type: "edited", values });
    return html(createElement(VerdictFields, { state, form: { ...form, state }, finding: "f-1", card: true }));
  };

  it("a newcomer: first only the question", () => {
    expect([...names(verify(WHO.new!))].sort()).toEqual(["finding", "verdict"]);
  });

  it("then how to sign and who they are; the email with the register, needed only where nobody can be asked", () => {
    const s = chosen(WHO.new!, { verdict: "confirm" });
    expect(names(s).has("reason")).toBe(false);
    expect(chosen(WHO.new!, { verdict: "confirm", route: "advocate" })).toContain(bg.lawyers.emailOptional);
    expect(chosen(WHO.new!, { verdict: "confirm", route: "magistrate" })).not.toContain(bg.lawyers.emailOptional);
    for (const k of ["verdict", "note", "conflict", "proof", "name", "route", "number", "consent"]) expect(names(s).has(k), k).toBe(true);
    expect(names(s).has("email")).toBe(false);
    // no field a password manager fills and the lawyer never sees
    expect(names(s).has("website")).toBe(false);
  });

  it("an accepted КЕП: named, and not asked for again", () => {
    const s = chosen(WHO.proven!, { verdict: "dispute" });
    expect(names(s).has("reason")).toBe(true);
    expect(s).toContain("Anna Ivanova");
    expect(names(s).has("proof")).toBe(false);
    expect(names(s).has("number")).toBe(true);
    expect(s).toContain(bg.lawyers.submit);
  });

  it("a signed-in lawyer: three buttons, and nothing to fill in", () => {
    const s = verify(WHO.lawyer!);
    for (const v of ["confirm", "dispute", "unclear"] as const) {
      expect(s).toContain(`id="verdict-${v}"`);
      expect(s).toContain(bg.lawyers.verdict[v]);
    }
    // folded: a note and a conflict of interest, for the few who have one
    expect([...names(s)].sort()).toEqual(["conflict", "note"]);
    expect(s).toContain("/za-yuristi/proverka/f-2");
  });

  it("the registration: the fields with a КЕП, the way to sign in without one", () => {
    const reg = (who: Who) => html(createElement(RegisterForm, { action, who, card: true }));
    expect(names(reg(WHO.proven!)).has("number")).toBe(true);
    expect(names(reg(WHO.new!)).size).toBe(0);
    expect(reg(WHO.new!)).toContain(bg.lawyers.signIn);
    expect(reg(WHO.lawyer!)).toContain("L-1");
  });
});

describe("the texts of these pages", () => {
  const root = path.join(import.meta.dirname, "..");
  const files = (dir: string) => (readdirSync(path.join(root, dir), { recursive: true }) as string[]).filter((f) => f.endsWith(".tsx")).map((f) => path.join(root, dir, f));
  const has = (ns: string, key: string) => `${ns}.${key}`.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], bg) !== undefined;

  it("every key a component names is in bg.json", () => {
    const missing: string[] = [];
    for (const f of [...files("components/lawyer"), ...files("components/account"), ...files("app/[locale]/za-yuristi")]) {
      const src = readFileSync(f, "utf8");
      const spaces = [...src.matchAll(/const (\w+) = (?:await )?(?:use|get)Translations\("([\w.]+)"\)/g)].map((m) => ({ fn: m[1]!, ns: m[2]! }));
      for (const m of src.matchAll(/\b(\w+)\("([a-zA-Z][\w.-]*)"/g)) {
        // several functions of one file may use `t` for different namespaces
        const mine = spaces.filter((x) => x.fn === m[1]);
        if (mine.length && !mine.some((x) => has(x.ns, m[2]!))) missing.push(`${path.basename(f)}: ${m[2]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
