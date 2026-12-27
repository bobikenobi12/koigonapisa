// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { findRepoRoot } from "@/lib/data";

/**
 * The site's sans face for the Payment Element: Stripe draws the card fields in its own frame, which
 * cannot see the page's fonts, so it loads them by URL (lib/donate-elements.ts). The file of the
 * pages themselves (assets/fonts, OFL); Stripe's frame is another origin, hence CORS.
 */
const FILE = "sofia-sans.woff2";

function fontDir(): string {
  const local = path.join(/* turbopackIgnore: true */ process.cwd(), "assets", "fonts");
  if (existsSync(path.join(local, FILE))) return local;
  return path.join(/* turbopackIgnore: true */ findRepoRoot(), "apps", "web", "assets", "fonts");
}

export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }): Promise<Response> {
  if ((await params).file !== FILE) return new Response("not found", { status: 404 });
  const data = await readFile(path.join(/* turbopackIgnore: true */ fontDir(), FILE));
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "font/woff2",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
