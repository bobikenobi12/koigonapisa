// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import path from "node:path";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { formerSlugRedirects, readFormerSlugs } from "./lib/former-slugs";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  // The container image (Dockerfile) sets NEXT_OUTPUT=standalone; local builds keep the default.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // This repo is edited by several agents and people; do not let `next dev` write AGENTS.md.
  agentRules: false,
  // The page cache (docs/RENDERING.md „The page cache“): act and unit pages are rendered on their
  // first request and then served from memory until the next deploy. Memory only, bounded: the
  // LRU holds MURTVI_PAGE_CACHE_MB (default 160) of HTML and RSC, and nothing is written to disk,
  // where every day of every act and every unit would pile up. Build-time pages are still read
  // from the image.
  cacheMaxMemorySize: (Number(process.env.MURTVI_PAGE_CACHE_MB) || 160) * 2 ** 20,
  experimental: { agentUpgrade: false, isrFlushToDisk: false },
  // The static export lives in <repo>/data; trace from the repo root so the MCP and API route
  // handlers (which read it at request time) ship with it.
  outputFileTracingRoot: path.join(import.meta.dirname, "../../"),
  outputFileTracingIncludes: {
    // Plus the faces of the share cards (lib/og-card.tsx) and of Stripe's form (api/donate/font). Route keys are globs, so
    // a key like "/[locale]/…" is a character class and matches nothing: use the catch-all.
    "/**/*": ["../../data/export/**/*.json", "../../data/demo/export/**/*.json", "../../data/review/withheld.jsonl", "./assets/fonts/card/*.ttf", "./assets/fonts/sofia-sans.woff2"],
  },
  transpilePackages: ["@murtvi/schema"],
  // An act renamed since it was published keeps its old URLs: 308 to the slug it has now
  // (the export index's formerSlugs; lib/former-slugs.ts).
  async redirects() {
    const root = path.join(import.meta.dirname, "../../");
    const dir = process.env.MURTVI_DATA_DIR
      ? path.resolve(root, process.env.MURTVI_DATA_DIR)
      : path.join(root, "data", "export");
    return formerSlugRedirects(readFormerSlugs(dir));
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
      // The card form (/podkrepa): Stripe.js from js.stripe.com draws the Payment Element, 3-D
      // Secure and its fraud signals in frames of its own (docs.stripe.com/security/guide#content-
      // security-policy; Link on link.com). The site sets no script-src or connect-src, so js.stripe.com and
      // api.stripe.com need no entry; frames here are limited to Stripe's. Last match wins.
      ...["/podkrepa", "/podkrepa/:path*"].map((source) => ({
        source,
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; frame-src 'self' https://js.stripe.com https://*.js.stripe.com https://hooks.stripe.com https://m.stripe.network https://link.com https://*.link.com",
          },
        ],
      })),
      // The public API and MCP server answer any origin (no cookies are read or set there; who may use them
      // is decided by the credential, docs/ACCESS.md):
      // a preflight for a JSON POST must name the headers, and a browser may read the paging and
      // rate-limit headers only when they are exposed.
      {
        source: "/api/v1/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, HEAD, POST, DELETE, OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "Content-Type, Accept, Authorization, X-Api-Key" },
          { key: "Access-Control-Expose-Headers", value: "Link, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After, Server-Timing" },
          { key: "Access-Control-Max-Age", value: "86400" },
        ],
      },
      {
        source: "/api/openapi.json",
        headers: [{ key: "Access-Control-Allow-Origin", value: "*" }],
      },
      {
        source: "/mcp",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, POST, DELETE, OPTIONS" },
          { key: "Access-Control-Allow-Headers", value: "Content-Type, Accept, Authorization, X-Api-Key, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID" },
          { key: "Access-Control-Expose-Headers", value: "Mcp-Session-Id, Mcp-Protocol-Version, RateLimit-Limit, RateLimit-Remaining, RateLimit-Reset, Retry-After" },
          { key: "Access-Control-Max-Age", value: "86400" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
