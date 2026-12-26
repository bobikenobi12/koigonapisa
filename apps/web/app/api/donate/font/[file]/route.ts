// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { findRepoRoot } from "@/lib/data";

/**
 * Geist with Cyrillic for the Payment Element: Stripe draws the card fields in its own frame, which
 * cannot see the site's fonts, so it loads these by URL (components/donate-form.tsx). The same
 * files as the share cards (assets/og, OFL); Stripe's frame is another origin, hence CORS.
 */
const FILES: Record<string, string> = { "geist-400.ttf": "Geist-Regular.ttf", "geist-600.ttf": "Geist-SemiBold.ttf" };

function fontDir(): string {
  const local = path.join(/* turbopackIgnore: true */ process.cwd(), "assets", "og");
  if (existsSync(path.join(local, "Geist-Regular.ttf"))) return local;
  return path.join(/* turbopackIgnore: true */ findRepoRoot(), "apps", "web", "assets", "og");
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  const name = FILES[(await params).file];
  if (!name) return new Response("not found", { status: 404 });
  const data = await readFile(path.join(/* turbopackIgnore: true */ fontDir(), name));
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "font/ttf",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
