// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** Any other path under /api/v1: a JSON 404 in the API's error shape, never the site's HTML page. */

function notFound() {
  return Response.json({ error: "No such endpoint. See /api/openapi.json." }, { status: 404 });
}

export { notFound as GET, notFound as POST };
