// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

export const dynamic = "force-dynamic";

/**
 * GET /api/version → {rev}: the commit this server's image was built from (Dockerfile SOURCE_REV), or
 * null outside an image. For deploys and rollbacks (docs/runbook-launch.md); not in the public API.
 */
export function GET(): Response {
  const rev = process.env.SOURCE_REV ?? "";
  return Response.json({ rev: /^[0-9a-f]{40}$/.test(rev) ? rev : null }, { headers: { "Cache-Control": "no-store" } });
}
