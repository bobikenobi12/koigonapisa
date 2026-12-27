// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import bg from "@/messages/bg.json";
import { CLIENT_NAMESPACES } from "@/lib/client-messages";

/**
 * A client component whose namespace is not sent prints the raw key („decree.versionFrom“, on
 * /proveri until December 2026). For every page that sends extra namespaces, walk the client
 * components it imports and compare what they use with what it sends.
 */
const ROOT = path.resolve(import.meta.dirname, "..");

function resolveImport(from: string, spec: string): string | undefined {
  const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : undefined;
  return base && [".tsx", ".ts", "/index.tsx", "/index.ts"].map((x) => base + x).find((f) => existsSync(f));
}

function imports(file: string): string[] {
  const src = readFileSync(file, "utf8");
  return [...src.matchAll(/^import (?!type )[^;]*? from "([^"]+)";/gm)].map((m) => resolveImport(file, m[1]!)).filter((f): f is string => Boolean(f?.endsWith(".tsx")));
}

/** Every namespace the client components under `file` read with useTranslations. */
function used(file: string, seen = new Set<string>()): Set<string> {
  const out = new Set<string>();
  if (seen.has(file)) return out;
  seen.add(file);
  for (const m of readFileSync(file, "utf8").matchAll(/useTranslations\("([\w.]+)"\)/g)) out.add(m[1]!.split(".")[0]!);
  for (const f of imports(file)) for (const n of used(f, seen)) out.add(n);
  return out;
}

const pages = readdirSync(path.join(ROOT, "app"), { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith("page.tsx"))
  .map((f) => path.join(ROOT, "app", f))
  .filter((f) => readFileSync(f, "utf8").includes("<ScopedMessages"));

describe("client messages", () => {
  it("finds the pages that send extra namespaces", () => {
    expect(pages.some((p) => p.endsWith("proveri/page.tsx"))).toBe(true);
  });

  for (const page of pages) {
    it(`${path.relative(ROOT, page)} sends every namespace its client components use`, () => {
      const sent = new Set([...CLIENT_NAMESPACES, ...[...readFileSync(page, "utf8").matchAll(/namespaces=\{\[([^\]]*)\]\}/g)].flatMap((m) => [...m[1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!))]);
      const missing = [...used(page)].filter((n) => !sent.has(n));
      expect(missing).toEqual([]);
      for (const n of sent) expect(bg, n).toHaveProperty(n);
    });
  }
});
