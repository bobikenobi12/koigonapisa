// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextIntlClientProvider } from "next-intl";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Who } from "@/lib/lawyer-form-state";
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
        messages: { lawyers: bg.lawyers, account: bg.account },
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
  const { LawyerVerifyForm } = await import("@/components/lawyer/verify-form");
  const { RegisterForm } = await import("@/components/lawyer/register-form");
  const verify = (who: Who) => html(createElement(LawyerVerifyForm, { action, finding: "f-1", who, card: true }));

  it("a newcomer: the answer, how to sign, who they are; no email before a register that needs it", () => {
    const s = verify(WHO.new!);
    for (const k of ["verdict", "note", "conflict", "proof", "name", "route", "number", "consent"]) expect(names(s).has(k), k).toBe(true);
    expect(names(s).has("email")).toBe(false);
    // no field a password manager fills and the lawyer never sees
    expect(names(s).has("website")).toBe(false);
  });

  it("an accepted КЕП: named, and not asked for again", () => {
    const s = verify(WHO.proven!);
    expect(s).toContain("Anna Ivanova");
    expect(names(s).has("proof")).toBe(false);
    expect(names(s).has("number")).toBe(true);
    expect(s).toContain(bg.lawyers.submit);
  });

  it("a signed-in lawyer: only the answer", () => {
    expect([...names(verify(WHO.lawyer!))].sort()).toEqual(["classification", "conflict", "finding", "note", "verdict"]);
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
