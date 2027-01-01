// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MISSING, NOT_LISTED, REDIRECTS, ROUTES } from "../routes.ts";
import type { SiteData } from "../site-data.ts";
import { SURFACES } from "../surfaces.ts";

/**
 * docs/SITE-MAP.md: every address of the site, what it is for, its states and what tests it. The pages and
 * the states come from routes.ts and surfaces.ts; what a page is for is said here. `--check` fails when the
 * file is out of date or an address of app/** has no line (tests/site-map.test.ts asks the same).
 */
const WEB = path.join(import.meta.dirname, "../..");
export const FILE = path.join(WEB, "../../docs/SITE-MAP.md");

/** Page file under app/[locale] → what it is for, and the spec files that test it by name. */
const PAGES: Record<string, [purpose: string, specs: string[]]> = {
  "": ["Home: search, the three questions, one real problem shown whole, the map of the curated acts", ["home", "data", "search", "keyboard"]],
  vlizane: ["Sign-in with an e-mail and a password or a passkey; a new profile; a new password (docs/ACCOUNTS.md)", ["accounts", "access"]],
  dostup: ["An invite code gives the account access (docs/ACCESS.md)", ["access"]],
  svurzhi: ["Links the Word or Outlook pane, the extension or the Google Docs add-on to the account, by the code it shows", ["access"]],
  tarsene: ["Search results over acts, provisions, problems and issues of ДВ", ["search", "data", "nojs", "states"]],
  aktove: ["Every act, with filters and sorting", ["nojs", "states", "ui"]],
  "akt/[slug]": ["An act: its problems and its whole text, on any day, in parts", ["act", "data"]],
  "akt/[slug]/[...path]": ["A provision: its text on any day, every citation in it, what cites it, its versions", ["provision", "data"]],
  "akt/[slug]/izmenenia": ["The issues of ДВ that changed an act", ["nojs"]],
  "akt/[slug]/izmenenia/[issue]": ["What one issue changed in the act, word by word", ["search"]],
  "akt/[slug]/izmenenia/mezhdu": ["What changed in the act between two days", ["nojs"]],
  problemi: ["Every problem, with filters", ["states", "nojs"]],
  "nahodka/[id]": ["One problem: both texts, how sure we are and what is not proved, how to cite it", ["data", "states"]],
  proveri: ["Is a cited provision in force on a day", ["check", "states", "data", "ui"]],
  "proveri/doklad": ["The report of a check that is not of a decree, for paper; the add-ins open it", ["check"]],
  "proveri/np": ["Checks every citation of a penal decree; the words of the decree never leave the browser", ["check"]],
  "proveri/np/doklad": ["The report of such a check, for paper", ["check"]],
  dobavki: ["The checker in Word, Google Docs and the browser, and how to start", []],
  komisii: ["Problems by the parliamentary committee they fall to", ["nojs"]],
  pokritie: ["What is checked, what is not and why", ["states", "nojs"]],
  metodologia: ["How the problems are found, what is not proved, corrections", ["reading"]],
  danni: ["The data, the API, the machine-readable files, use with an AI", ["reading"]],
  rechnik: ["The words the site uses, explained", ["reading"]],
  "za-proekta": ["Who makes it, contact, how to help, press kit", []],
  usloviya: ["Terms of use: what is free for everyone, profiles and access by invitation, what needs our consent", ["reading"]],
  poveritelnost: ["Privacy: what is kept about a person, where and for how long", ["reading"]],
  "za-yuristi": ["Lawyers: sign in with КЕП, the queue of problems to judge", ["lawyers"]],
  "za-yuristi/proverka/[id]": ["One problem judged by a lawyer: with a КЕП, or in one press when signed in", ["lawyers", "states"]],
  "za-yuristi/vhod": ["What came of a sign-in with a card", []],
  "za-yuristi/odobri": ["The maintainer approves or declines a lawyer, from a mailed link", []],
  forum: ["The forum's list (off until switched on: NEXT_PUBLIC_FORUM)", ["accounts"]],
  "forum/novo": ["A new thread", ["accounts"]],
  "forum/t/[id]": ["A thread and its answers", ["accounts"]],
  "forum/problem/[...id]": ["The thread of one problem", ["states"]],
  podkrepa: ["Donations by card (shown when Stripe's keys are set)", ["states"]],
  "podkrepa/blagodarim": ["What came of a donation", []],
  "podkrepa/sprete": ["Stops a monthly donation, by a mailed link", ["states"]],
  sledeni: ["The acts and provisions an account follows, and what each issue of ДВ changed in them", ["watch"]],
  dizain: ["The design system, live; not linked, not indexed", ["ui"]],
  "[...rest]": ["The designed 404 of every unknown address", ["routes"]],
};

/** Everything else app/ answers: file under app/ → address, what it is, what tests it. */
const HANDLERS: Record<string, [address: string, purpose: string, test: string]> = {
  "[locale]/opengraph-image.tsx": ["/opengraph-image", "Share card of the site", "seo"],
  "[locale]/akt/[slug]/opengraph-image.tsx": ["/akt/…/opengraph-image", "Share card of an act", "seo"],
  "[locale]/nahodka/[id]/opengraph-image.tsx": ["/nahodka/…/opengraph-image", "Share card of a problem", "seo"],
  "[locale]/error.tsx": ["–", "A page that broke, inside the site's shell", "search"],
  "[locale]/tarsene/error.tsx": ["–", "A search that broke: the words stay", "search"],
  "[locale]/not-found.tsx": ["–", "The designed 404", "routes"],
  "not-found.tsx": ["/nyama.txt", "404 of an address outside the shell; a plain page in the site's look", "design"],
  "global-error.tsx": ["–", "The layout itself broke; the same plain page. Not reachable in a test", "–"],
  "manifest.ts": ["/manifest.webmanifest", "Name, colours and icons for a phone's home screen", "seo"],
  "robots.ts": ["/robots.txt", "What crawlers may read", "seo"],
  "sitemap.xml/route.ts": ["/sitemap.xml", "Index of the sitemaps", "seo"],
  "sitemap/[file]/route.ts": ["/sitemap/….xml", "One part of the sitemap", "seo"],
  "sitemap/pages.xml/route.ts": ["/sitemap/pages.xml", "The sitemap of the site's own pages", "seo"],
  "md/[locale]/[...path]/route.ts": ["any page + .md", "Markdown twin of a page, rewritten here by proxy.ts", "seo"],
  "llms.txt/route.ts": ["/llms.txt", "The site for language models", "seo"],
  "llms-full.txt/route.ts": ["/llms-full.txt", "The same, longer", "seo"],
  "feed.xml/route.ts": ["/feed.xml", "Atom feed of what changed", "seo"],
  "feed-en.xml/route.ts": ["/feed-en.xml", "The feed in English", "seo"],
  "join.txt/route.ts": ["/join.txt", "How to contribute, for a terminal", "seo"],
  ".well-known/security.txt/route.ts": ["/.well-known/security.txt", "Where to report a hole", "seo"],
  "mcp/route.ts": ["/mcp", "Read-only MCP server", "scripts/smoke-api.mjs"],
  "api/v1/acts/route.ts": ["/api/v1/acts", "The acts, with the filters of /aktove", "scripts/smoke-api.mjs"],
  "api/v1/acts/[file]/route.ts": ["/api/v1/acts/….json", "One act", "scripts/smoke-api.mjs"],
  "api/v1/findings/route.ts": ["/api/v1/findings", "The problems, filtered", "scripts/smoke-api.mjs"],
  "api/v1/findings/[file]/route.ts": ["/api/v1/findings/….json", "One problem", "scripts/smoke-api.mjs"],
  "api/v1/search/route.ts": ["/api/v1/search", "The search", "search, states"],
  "api/v1/check/route.ts": ["/api/v1/check", "Is a citation in force", "check, states"],
  "api/v1/check-decree/route.ts": ["/api/v1/check-decree", "Every citation of a decree", "check, states"],
  "api/v1/me/route.ts": ["/api/v1/me", "Whose token this is and what it may do", "access"],
  "api/v1/device/start/route.ts": ["/api/v1/device/start", "An application asks for a code to show", "access"],
  "api/v1/device/token/route.ts": ["/api/v1/device/token", "The application takes its token, or ends it", "access"],
  "api/proveri/route.ts": ["/api/proveri", "The pass of the check pages (the site's own)", "access, check"],
  "api/test/[op]/route.ts": ["/api/test/…", "What a person does with a passkey, for tests; 404 on production", "access"],
  "api/v1/digest/route.ts": ["/api/v1/digest", "What changed since a day, for a newsletter", "scripts/smoke-api.mjs"],
  "api/v1/index.json/route.ts": ["/api/v1/index.json", "The figures of the export", "data"],
  "api/v1/graph.json/route.ts": ["/api/v1/graph.json", "Which act refers to which", "scripts/smoke-api.mjs"],
  "api/v1/schema.json/route.ts": ["/api/v1/schema.json", "JSON Schema of the export", "scripts/smoke-api.mjs"],
  "api/v1/[...rest]/route.ts": ["/api/v1/…", "404 as JSON", "scripts/smoke-api.mjs"],
  "api/openapi.json/route.ts": ["/api/openapi.json", "OpenAPI description", "scripts/smoke-api.mjs"],
  "api/inspect/route.ts": ["/api/inspect", "What a citation's panel shows (the site's own)", "provision, act, states"],
  "api/versii/route.ts": ["/api/versii", "Two texts of a provision compared (the site's own)", "provision, states"],
  "api/version/route.ts": ["/api/version", "The commit the server runs, for deploys", "scripts/smoke-pages.mjs"],
  "api/account/route.ts": ["/api/account", "Who is signed in; sign out, name, delete", "accounts, states"],
  "api/sledeni/route.ts": ["/api/sledeni", "What the signed-in account follows; follow, stop", "watch, states"],
  "api/account/email/route.ts": ["/api/account/email", "Signs in with an e-mail and a password, makes a profile, replaces a password", "accounts, access"],
  "api/account/google/route.ts": ["/api/account/google", "Where „Вход с Google“ sends the browser", "accounts"],
  "api/account/google/callback/route.ts": ["/api/account/google/callback", "Google sends the browser back here", "accounts"],
  "api/account/passkey/route.ts": ["/api/account/passkey", "Passkey ceremonies", "accounts"],
  "api/lawyer/answer/route.ts": ["/api/lawyer/answer", "A signed-in lawyer's answer", "lawyers"],
  "api/lawyer/kep/route.ts": ["/api/lawyer/kep", "A statement signed with a КЕП", "states"],
  "api/lawyer/kep-tls/route.ts": ["/api/lawyer/kep-tls", "The card gateway's answer", "unit tests"],
  "api/donate/intent/route.ts": ["/api/donate/intent", "Starts a payment", "states"],
  "api/donate/webhook/route.ts": ["/api/donate/webhook", "Stripe's messages", "unit tests"],
  "api/stripe/webhook/route.ts": ["/api/stripe/webhook", "Stripe's messages", "unit tests, billing-sandbox"],
  "api/billing/route.ts": ["/api/billing", "The account's subscription (docs/BILLING.md)", "unit tests, billing-sandbox"],
  "api/donate/cancel/route.ts": ["/api/donate/cancel", "Mails the link that stops a donation", "states"],
  "api/donate/cancel/confirm/route.ts": ["/api/donate/cancel/confirm", "Stops it", "states"],
  "api/donate/font/[file]/route.ts": ["/api/donate/font/…", "Our typeface for Stripe's card fields", "seo"],
};

const files = (readdirSync(path.join(WEB, "app"), { recursive: true, encoding: "utf8" }) as string[]).map((f) => f.split(path.sep).join("/"));
const pagesOnDisk = files.filter((f) => f.startsWith("[locale]/") && path.basename(f) === "page.tsx").map((f) => path.dirname(f).replace(/^\[locale\]\/?/, ""));
const handlersOnDisk = files.filter((f) => /(^|\/)(route\.tsx?|opengraph-image\.tsx|(global-)?error\.tsx|not-found\.tsx|robots\.ts|manifest\.ts)$/.test(f));

/** What app/ has and the manifests do not, or the other way round. Empty when all is in its place. */
export function missing(): string[] {
  const listed = new Set([...ROUTES.map((r) => r.page), ...Object.keys(NOT_LISTED)]);
  return [
    ...pagesOnDisk.filter((p) => !listed.has(p)).map((p) => `app/[locale]/${p}/page.tsx: not in e2e/routes.ts`),
    ...[...listed].filter((p) => !pagesOnDisk.includes(p)).map((p) => `e2e/routes.ts: „${p}“ has no page.tsx`),
    ...pagesOnDisk.filter((p) => !PAGES[p] && !NOT_LISTED[p]?.startsWith("internal")).map((p) => `„${p}“: say what it is for in e2e/scripts/site-map.ts`),
    ...Object.keys(PAGES).filter((p) => !pagesOnDisk.includes(p)).map((p) => `e2e/scripts/site-map.ts: „${p}“ has no page.tsx`),
    ...SURFACES.filter((s) => !PAGES[s.page]).map((s) => `e2e/surfaces.ts: ${s.id} is of an unknown page „${s.page}“`),
    ...handlersOnDisk.filter((h) => !HANDLERS[h]).map((h) => `app/${h}: say what it is in e2e/scripts/site-map.ts`),
    ...Object.keys(HANDLERS).filter((h) => !handlersOnDisk.includes(h)).map((h) => `e2e/scripts/site-map.ts: app/${h} is gone`),
    ...Object.values(PAGES).flatMap(([, s]) => s).filter((s) => !existsSync(path.join(WEB, `e2e/tests/${s}.spec.ts`))).map((s) => `e2e/tests/${s}.spec.ts is gone`),
  ];
}

/** Example data, for the addresses. */
const D = {
  asOf: "2026-12-01",
  act: { slug: "zdvp", short: "ЗДвП" },
  actDay: "2015-01-01",
  automatic: "naredba",
  largest: "nk",
  issue: "2025-64",
  provision: { act: "zzd", slug: "chl-45", label: "чл. 45", short: "ЗЗД", then: { day: "2010-01-01" } },
  citing: { act: "zdvp", slug: "chl-189" },
  probable: [{ id: "zdvp-chl-189--r1" }],
  signal: [{ id: "zdvp-chl-190--r1" }],
  proven: [{ id: "zdvp-chl-191--r1" }],
  former: ["star", "nov"],
} as unknown as SiteData;

const at = (p: string) => decodeURIComponent(p).replace(/\|/g, "\\|");
/** The page file an address is drawn by: the most exact pattern that matches. */
const pageOf = (address: string) => {
  const parts = address.split(/[?#]/)[0]!.split("/").filter(Boolean);
  const fits = (p: string) => {
    const pat = p.split("/").filter(Boolean);
    return pat.every((s, i) => (s.startsWith("[...") ? parts.length > i : s.startsWith("[") ? parts[i] !== undefined : s === parts[i])) && (pat.at(-1)?.startsWith("[...") || pat.length === parts.length);
  };
  return Object.keys(PAGES).filter(fits).sort((a, b) => a.split("[").length - b.split("[").length || b.length - a.length)[0] ?? "[...rest]";
};

export function siteMap(): string {
  const out = [
    `<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Site map

Generated from \`apps/web/e2e/routes.ts\`, \`surfaces.ts\` and \`scripts/site-map.ts\` by \`pnpm --filter web e2e:map\`;
do not edit by hand. \`tests/site-map.test.ts\` fails when a page or a handler of \`app/\` is missing here.

${pagesOnDisk.length} pages, ${ROUTES.length} addresses and ${SURFACES.length} states. Every address is opened by \`smoke\`, \`a11y\`, \`design\`,
\`responsive\` and \`visual\`, every state by \`a11y\`, \`design\` and the pictures of \`preview.yml\`: the test ids are
\`<spec>/<id>\` and \`<spec>/state-<id>\`. „Also in“ names the specs that test what the page does. The addresses are
examples; the tests take theirs from the data.

## Pages
`,
  ];
  const internal = Object.entries(NOT_LISTED).filter(([, why]) => why.startsWith("internal"));
  for (const [page, [purpose, specs]] of Object.entries(PAGES)) {
    const addresses = ROUTES.filter((r) => r.page === page);
    const states = SURFACES.filter((s) => s.page === page);
    const gone = MISSING.filter((m) => pageOf(m.path(D)) === page);
    out.push(`### ${page ? `/${page}` : "/ and the shell"}\n`);
    out.push(`${purpose}.${specs.length ? ` Also in: ${specs.map((s) => `\`${s}\``).join(", ")}.` : ""}\n`);
    out.push("| Id | Address or state | |\n| --- | --- | --- |");
    for (const r of addresses) out.push(`| \`${r.id}\` | \`${at(r.path(D))}\` | ${[r.status === 404 ? "404" : "", r.canonical === "noindex" ? "not indexed" : "", r.when ? "when there is one" : ""].filter(Boolean).join(", ")} |`);
    for (const m of gone) out.push(`| \`missing/${m.id}\` | \`${at(m.path(D))}\` | 404 |`);
    for (const s of states) out.push(`| \`state-${s.id}\` | ${s.what} | ${[s.nojs ? "no JavaScript" : "", s.print ? "paper" : "", s.phone ? "phone" : "", s.local ? "runner only" : ""].filter(Boolean).join(", ")} |`);
    out.push("");
  }
  out.push("## Internal pages\n\nDrawn under another address; asked for directly they redirect.\n");
  for (const [page, why] of internal) out.push(`- \`/${page}\`: ${why.replace(/^internal(: |, )/, "")}`);
  out.push("\n## Everything else the site answers\n\n| Address | What it is | Tested by |\n| --- | --- | --- |");
  for (const [address, purpose, test] of Object.values(HANDLERS)) out.push(`| ${address === "–" ? "–" : `\`${address}\``} | ${purpose} | ${test} |`);
  out.push("\n## Old addresses\n\nEach leads to the page that took over (`redirect/<id>`).\n\n| Id | From | To |\n| --- | --- | --- |");
  for (const r of REDIRECTS) out.push(`| \`${r.id}\` | \`${at(r.from(D))}\` | \`${at(r.to(D))}\` |`);
  return `${out.join("\n")}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const wrong = missing();
  if (process.argv.includes("--check") && (!existsSync(FILE) || readFileSync(FILE, "utf8") !== siteMap())) wrong.push("docs/SITE-MAP.md is out of date: run `pnpm --filter web e2e:map`");
  if (wrong.length) {
    console.error(wrong.join("\n"));
    process.exit(1);
  }
  if (!process.argv.includes("--check")) {
    writeFileSync(FILE, siteMap());
    console.log(`docs/SITE-MAP.md: ${pagesOnDisk.length} pages, ${SURFACES.length} states`);
  }
}
