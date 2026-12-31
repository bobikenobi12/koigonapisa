#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: Apache-2.0
//
// Smoke test of the public data contract (docs/DATA-CONTRACT.md) on a running site: the JSON API,
// its error shape, CORS, paging, rate-limit headers, the Markdown twins, llms.txt and the MCP
// server (a real Streamable HTTP handshake and tool calls). Counts are checked against each other
// (index totals = its acts' sums; the site's figures = the counted acts' sums = filtered lists = MCP), never against fixed numbers.
//   node scripts/smoke-api.mjs <base-url>
// SMOKE_API_KEY: a key of that site (scripts/api-key.mjs). With it the whole files and the acts' Markdown
// are read too; without it they must not be there, and the figures come from the lists.
// No dependencies (Node ≥ 20). When ajv is installed (apps/web's devDependencies: PR CI), the
// act, index, graph and finding files are also validated against packages/schema/murtvi.schema.json.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const base = (process.argv[2] ?? "").replace(/\/$/, "");
if (!base) {
  console.error("usage: smoke-api.mjs <base-url>");
  process.exit(2);
}
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const ok = (cond, what, detail = "") => {
  console.log(`${cond ? "ok  " : "FAIL"} ${what}${!cond && detail ? ` — ${String(detail).slice(0, 300)}` : ""}`);
  if (!cond) failures++;
  return cond;
};
const UA = { "User-Agent": "koigonapisa-smoke" };
async function get(p, init = {}) {
  const res = await fetch(base + p, { redirect: "manual", ...init, headers: { ...UA, ...(init.headers ?? {}) } });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, text, json };
}
const q = (s) => encodeURIComponent(s);

// Optional JSON Schema validation (ajv from apps/web when installed).
let validate = null;
try {
  const req = createRequire(path.join(repo, "apps/web/package.json"));
  const Ajv2020 = req("ajv/dist/2020.js").default;
  const schema = JSON.parse(readFileSync(path.join(repo, "packages/schema/murtvi.schema.json"), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  ajv.addSchema(schema);
  validate = (def, data, what) => {
    const v = ajv.getSchema(`${schema.$id}#/$defs/${def}`);
    ok(v(data), `${what} conforms to #/$defs/${def}`, JSON.stringify(v.errors?.slice(0, 3)));
  };
  console.log("schema validation: on");
} catch {
  console.log("schema validation: off (ajv not installed)");
}

// --- the data in bulk is closed ----------------------------------------------------------------------------
const KEY = process.env.SMOKE_API_KEY ? { "X-Api-Key": process.env.SMOKE_API_KEY } : null;
for (const p of ["/api/v1/index.json", "/api/v1/graph.json", "/api/v1/acts/zzd.json", "/llms-full.txt", "/akt/zzd.md", "/akt/zzd/chl-45.md", "/md/bg/akt/zzd"]) {
  const r = await get(p);
  ok(r.status === 404, `${p}: closed`, r.status);
}

// --- index and headline totals -----------------------------------------------------------------
let index;
if (KEY) {
  index = await get("/api/v1/index.json", { headers: KEY });
  ok(index.status === 200 && index.json?.asOf && Array.isArray(index.json?.acts), "GET /api/v1/index.json", index.status);
  ok(index.headers.get("access-control-allow-origin") === "*", "index.json: CORS any origin");
  validate?.("Index", index.json, "index.json");
  // the export's own totals are of the acts with a hand-written recipe
  const hand = index.json.acts.filter((a) => (a.curation ?? "curated") === "curated");
  const add = (f) => hand.reduce((n, a) => n + f(a), 0);
  const { totals: t } = index.json;
  ok(hand.length === t.acts, `index totals.acts (${t.acts}) = its hand-written acts`, hand.length);
  ok(add((a) => a.health.references) === t.references, `index totals.references (${t.references}) = their sum`, add((a) => a.health.references));
  for (const k of ["proven", "probable", "signal"]) ok(add((a) => a.health.findings[k]) === t[k], `index totals.${k} (${t[k]}) = their sum`, add((a) => a.health.findings[k]));
} else {
  const { json } = await get("/api/v1/acts?limit=500");
  index = { text: "", json: { asOf: json.asOf, acts: json.acts } };
}
// the site's figures are of the acts that pass the curation checklist
const curated = (await get("/api/v1/acts?vid=kurirani&limit=500")).json?.acts ?? [];
ok(curated.length > 0, "/api/v1/acts?vid=kurirani lists acts", curated.length);
const sum = (f) => curated.reduce((n, a) => n + f(a), 0);
const totals = { acts: curated.length, references: sum((a) => a.health.references), ...Object.fromEntries(["proven", "probable", "signal"].map((t) => [t, sum((a) => a.health.findings[t])])) };

// --- lists: filters, paging, Link, rate-limit headers -------------------------------------------
const acts = await get("/api/v1/acts?vid=kurirani&limit=2");
ok(acts.status === 200 && acts.json?.total === totals.acts, "/api/v1/acts?vid=kurirani total = totals.acts", acts.json?.total);
ok(acts.json?.acts?.length === 2 && acts.json.acts.every((a) => a.url && a.json && "committee" in a), "acts list: two items with url, json, committee");
ok(/rel="next"/.test(acts.headers.get("link") ?? ""), "acts list: Link header with rel=next", acts.headers.get("link"));
ok(acts.headers.get("ratelimit-limit") !== null, "acts list: RateLimit-* headers");
const page2 = await get("/api/v1/acts?vid=kurirani&limit=1&offset=1");
ok(page2.json?.acts?.[0]?.slug === acts.json?.acts?.[1]?.slug, "acts list: offset pages consistently");
const tiers = { veroyatno: "probable", "za-proverka": "signal", yurist: "proven" };
for (const [p, t] of Object.entries(tiers)) {
  const r = await get(`/api/v1/findings?vid=kurirani&problemi=${p}&limit=1`);
  ok(r.json?.total === totals[t], `/api/v1/findings?vid=kurirani&problemi=${p} total = totals.${t} (${totals[t]})`, r.json?.total);
}
const findings = await get("/api/v1/findings?limit=1");
const fid = findings.json?.findings?.[0]?.id;
ok(findings.status === 200 && fid && findings.json.findings[0].tier, "/api/v1/findings: items with id and tier");

// --- one act, one finding, unknowns ------------------------------------------------------------
const slug = curated[0]?.slug;
const act = KEY ? await get(`/api/v1/acts/${slug}.json`, { headers: KEY }) : { text: "" };
if (KEY) ok(act.status === 200 && ["summary", "units", "references", "findings", "timeline"].every((k) => k in (act.json ?? {})), `GET /api/v1/acts/${slug}.json`, act.status);
if (KEY) validate?.("Act", act.json, `acts/${slug}.json`);
if (fid) {
  const f = await get(`/api/v1/findings/${fid}.json`);
  ok(f.status === 200 && f.json?.finding?.id === fid && f.json?.trustBoundary?.bg && f.json?.permalink, `GET /api/v1/findings/${fid}.json`, f.status);
  validate?.("Finding", f.json?.finding, `findings/${fid}.json`);
}
for (const p of [...(KEY ? ["/api/v1/acts/no-such-act.json"] : []), "/api/v1/findings/no-such-finding.json", "/api/v1/no-such-endpoint"]) {
  const r = await get(p, { headers: KEY ?? {} });
  ok(r.status === 404 && typeof r.json?.error === "string", `${p}: 404 {"error": …}`, `${r.status} ${r.headers.get("content-type")}`);
}
if (validate && KEY) {
  const g = await get("/api/v1/graph.json", { headers: KEY });
  validate("Graph", g.json, "graph.json");
}

// --- check, decree, search ---------------------------------------------------------------------
// a credential, or what the site's own page sends (docs/ACCESS.md)
const page = { "Sec-Fetch-Site": "same-origin" };
const given = await get("/api/proveri", { headers: page });
ok(given.status === 200 && typeof given.json?.pass === "string", "/api/proveri: a pass for the site's own page", given.status);
ok((await get("/api/proveri", { headers: { "Sec-Fetch-Site": "cross-site" } })).status === 403, "/api/proveri: none for another site");
const FREE = { ...page, "X-Page": given.json?.pass ?? "" };
const MAY = KEY ?? FREE;
const JSON_BODY = { "Content-Type": "application/json" };
for (const [what, headers, status, error] of [
  ["without a credential", {}, 401, "invalid_token"],
  ["from another site, with the page's pass", { ...FREE, "Sec-Fetch-Site": "cross-site", Origin: "https://example.org" }, 401, "invalid_token"],
  ["with a made-up key", { "X-Api-Key": "bogus" }, 401, "invalid_token"],
  ["with a made-up key of our shape", { "X-Api-Key": `kn_${"0".repeat(10)}_${"A".repeat(43)}` }, 401, "invalid_token"],
  ["with a made-up token", { Authorization: "Bearer knd_x" }, 401, "invalid_token"],
  ["with a made-up key and the page's pass", { ...FREE, "X-Api-Key": "bogus" }, 401, "invalid_token"],
]) {
  for (const [p, init] of [[`/api/v1/check?q=${q("чл. 45 ЗЗД")}`, {}], ["/api/v1/check-decree", { method: "POST", body: "{}" }]]) {
    const r = await get(p, { ...init, headers: { ...JSON_BODY, ...headers } });
    ok(r.status === status && r.json?.error === error && r.headers.get("access-control-allow-origin") === "*", `${p.split("?")[0]} ${what}: ${status} ${error}`, `${r.status} ${r.text}`);
  }
}
for (const p of ["/api/v1/me", "/api/v1/device/token"]) {
  const r = await get(p, { method: p.endsWith("me") ? "GET" : "DELETE", headers: { Authorization: "Bearer knd_x" } });
  ok(r.status === 401 && r.json?.error === "invalid_token", `${p} with a made-up token: 401`, `${r.status} ${r.text}`);
}
const started = await get("/api/v1/device/start", { method: "POST", headers: JSON_BODY, body: JSON.stringify({ client: "word", label: "smoke" }) });
// 503: a site without accounts (the image tested on the runner)
if (started.status !== 503) {
  ok(started.status === 200 && /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/.test(started.json?.user_code ?? "") && started.json.interval === 5 && started.json.expires_in === 600, "device/start: a code", `${started.status}`);
  const wait = await get("/api/v1/device/token", { method: "POST", headers: JSON_BODY, body: JSON.stringify({ device_code: started.json?.device_code }) });
  ok(wait.status === 428 && wait.json?.status === "pending" && wait.headers.get("access-control-allow-origin") === "*", "device/token: 428 until confirmed", `${wait.status} ${wait.text}`);
}
const gone = await get("/api/v1/device/token", { method: "POST", headers: JSON_BODY, body: JSON.stringify({ device_code: "x" }) });
ok([410, 503].includes(gone.status), "device/token: an unknown code is 410", gone.status);
for (const op of ["approve", "revoke", "access", "invite", "key"]) {
  const r = await get(`/api/test/${op}`, { method: "POST", headers: { ...JSON_BODY, "X-Test-Secret": "0".repeat(40) }, body: "{}" });
  ok(r.status === 404, `/api/test/${op}: 404`, r.status);
}

const check = await get(`/api/v1/check?q=${q("чл. 45 ЗЗД")}&date=2024-01-01`, { headers: MAY });
ok(check.json?.result?.type === "verdict" && check.json?.result?.tier && check.json?.trustBoundary?.bg, "/api/v1/check: a verdict with tier and trust boundary", check.text);
const badDate = await get(`/api/v1/check?q=${q("чл. 45 ЗЗД")}&date=bad`, { headers: MAY });
ok(badDate.json?.result?.type === "bad-date", "/api/v1/check: bad-date", badDate.text);
const future = await get(`/api/v1/check?q=${q("чл. 45 ЗЗД")}&date=2099-01-01`, { headers: MAY });
ok(future.json?.result?.type === "after-data" && future.json.result.asOf === index.json.asOf && !future.json.trustBoundary, "/api/v1/check: a day after the data's is after-data, not a verdict", future.text);
const early = await get(`/api/v1/check?q=${q("чл. 45 ЗЗД")}&date=1960-01-01`, { headers: MAY });
ok(early.json?.result?.type === "before-seed", "/api/v1/check: a day before the act's first known text is before-seed", early.text);
// a day we cannot judge never reads as a clean one
for (const [p, gap] of [["/akt/zzd?den=1960-01-01", "before-coverage"], ["/akt/zdvp?den=2099-01-01", "after-data"], ["/akt/zdvp?den=1960-01-01", "before-act"], ["/akt/zzd/chl-45?den=1960-01-01", "before-coverage"], ["/akt/zzd/chl-45?den=2099-01-01", "after-data"], ["/akt/zzd?den=1960-01-01&chast=2", "before-coverage"], ["/akt/zzd?den=2099-01-01", "after-data"]]) {
  const r = await get(p);
  ok(r.status === 200 && r.text.includes(`data-day-gap="${gap}"`) && !/Не открихме проблем/.test(r.text.replace(/<script[\s\S]*?<\/script>/g, "")), `${p}: says the day is not known (${gap})`, r.status);
}
// the page of a past day speaks of that day's version: its reader link and its address keep the day
const past = await get("/akt/zdvp/chl-5?den=2010-01-01");
ok(past.status === 200 && past.text.includes('/akt/zdvp?den=2010-01-01') && past.text.includes("/akt/zdvp/chl-5?den=2010-01-01"), "provision on a past day: reader link and citation keep ?den=", past.status);
// a voided text says so first, and is never called free of problems
const visible = (html) => html.replace(/<script[\s\S]*?<\/script>/g, "");
const voidedPage = visible((await get("/akt/zdvp/chl-189/al-13")).text);
ok(voidedPage.includes('data-struck="voided"') && voidedPage.includes("обявен е за противоконституционен") && !/Не открихме проблем/.test(voidedPage), "чл. 189, ал. 13 ЗДвП: the page says the text is void, not that it has no problem");
const farPage = visible((await get(`/tarsene?q=${q("срок за обжалване")}&page=9999`)).text);
ok(/aria-current="page"/.test(farPage) && !/199961|9999 от/.test(farPage), "/tarsene?page=9999 shows the last page");
const kinds = visible((await get(`/proveri?q=${q("чл. 45 ЗЗД")}&den=2024-01-01`)).text);
ok(kinds.includes("в сила от") && !/(?:decree|check)\.[a-z]/i.test(kinds), "/proveri: no raw message key");
// a page that does not exist says so in the HTML itself, with its own title
for (const p of ["/no-such-page", "/no/such/page", "/akt/no-such-act", "/akt/no-such-act?den=2015-01-01", "/akt/zdvp/chl-9999", "/akt/zdvp/izmenenia/1901-1", "/nahodka/no-such-problem"]) {
  const r = await get(p);
  const html = visible(r.text);
  ok(r.status === 404 && /<h1[^>]*>Няма такава страница/.test(html) && /<title>Няма такава страница/.test(html), `${p}: 404 with its text and title in the HTML`, `${r.status} ${html.match(/<title>[^<]*/)?.[0]} h1=${/<h1/.test(html)}`);
}
const decreeText = "На 01.03.2023 г. нарушил чл. 21, ал. 1 от ЗДвП, поради което на основание чл. 182, ал. 1 от ЗДвП";
const noText = await get("/api/v1/check-decree", { method: "POST", headers: { ...JSON_BODY, ...FREE }, body: JSON.stringify({ text: decreeText }) });
ok(noText.status === 401, "check-decree: a whole text needs a credential, also from the site's page", noText.status);
if (KEY) {
  const decree = await get("/api/v1/check-decree", { method: "POST", headers: { ...JSON_BODY, ...KEY }, body: JSON.stringify({ text: decreeText }) });
  ok(decree.json?.result?.type === "decree" && decree.json.result.links?.length >= 2, "POST /api/v1/check-decree: every citation checked", decree.text);
  ok(decree.headers.get("cache-control") === "no-store", "check-decree: no-store");
  const bad = await get("/api/v1/check-decree", { method: "POST", headers: { ...JSON_BODY, ...KEY }, body: "not json" });
  ok(bad.status === 400 && typeof bad.json?.error === "string", "check-decree: malformed body is 400 {\"error\": …}", bad.status);
  const long = await get("/api/v1/check-decree", { method: "POST", headers: { ...JSON_BODY, ...KEY }, body: JSON.stringify({ text: "а".repeat(20001) }) });
  ok(long.status === 413 && typeof long.json?.error === "string", "check-decree: over 20 000 characters is 413", long.status);
}
const search = await get(`/api/v1/search?q=${q("189з здвп")}`);
ok(search.json?.jump?.act === "zdvp" && search.json.jump.slug === "chl-189z" && search.json.jump.url, "/api/v1/search: citation jump to чл. 189з ЗДвП", search.text);
const words = await get(`/api/v1/search?q=${q("данък")}&limit=2&page=2`);
ok(words.json?.offset === 2 && words.json?.hits?.length === 2 && words.json.total > 2, "/api/v1/search: page=2 is offset 2", words.text);
const last = await get(`/api/v1/search?q=${q("данък")}&limit=2&page=99999`);
ok(last.json?.page === last.json?.pages && last.json?.hits?.length > 0, "/api/v1/search: a page past the last one is the last one", last.text);
const grouped = await get(`/api/v1/search?q=${q("данък")}&group=article&status=in-force`);
ok(grouped.json?.hits?.length && grouped.json.hits.every((h) => !h.status) && new Set(grouped.json.hits.map((h) => `${h.act}/${/^(?:[a-z]+\/)?(?:chl|par)-[^/]+/.exec(h.slug)?.[0] ?? h.slug}`)).size === grouped.json.hits.length, "/api/v1/search: one hit per article, in force", grouped.text);
const onDay = await get(`/api/v1/search?q=${q("189з здвп към 2024")}`);
ok(onDay.json?.day === "2024-12-31" && onDay.json.jump?.url?.endsWith("?den=2024-12-31"), "/api/v1/search: a day in the query is in the links", onDay.text);
for (const odd of ["%00%00", "%F0%9F%98%80", "((((", "%22", "%25", "a".repeat(5000), "%D0%BD%D0%B5".repeat(300)]) {
  const r = await get(`/api/v1/search?q=${odd}`);
  ok(r.status === 200, `/api/v1/search: „${odd.slice(0, 12)}“ is not an error`, r.status);
}

// --- CORS preflights ---------------------------------------------------------------------------
const pre = async (p, headers) =>
  (await fetch(base + p, { method: "OPTIONS", headers: { ...UA, Origin: "https://example.org", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": headers } })).headers;
const preDecree = await pre("/api/v1/check-decree", "content-type");
ok(preDecree.get("access-control-allow-origin") === "*" && /content-type/i.test(preDecree.get("access-control-allow-headers") ?? ""), "CORS preflight: check-decree allows a JSON POST", preDecree.get("access-control-allow-headers"));
const preKey = await pre("/api/v1/check", "authorization,x-api-key");
ok(["authorization", "x-api-key"].every((h) => (preKey.get("access-control-allow-headers") ?? "").toLowerCase().includes(h)), "CORS preflight: a key may be sent from another origin", preKey.get("access-control-allow-headers"));
const preMcp = await pre("/mcp", "content-type,mcp-session-id,mcp-protocol-version");
ok(preMcp.get("access-control-allow-origin") === "*" && /mcp-session-id/i.test(preMcp.get("access-control-allow-headers") ?? ""), "CORS preflight: /mcp allows MCP headers", preMcp.get("access-control-allow-headers"));

// --- descriptions, twins, llms.txt, no private data --------------------------------------------
const oa = await get("/api/openapi.json");
ok(oa.json?.openapi?.startsWith("3.1") && ["/api/v1/acts", "/api/v1/findings", "/api/v1/search", "/api/v1/check", "/api/v1/check-decree", "/api/v1/digest"].every((p) => p in (oa.json.paths ?? {})), "/api/openapi.json documents every endpoint");
const schema = await get("/api/v1/schema.json");
ok(schema.json?.$defs?.Act && schema.json?.$defs?.Finding, "/api/v1/schema.json has the export contract");
if (KEY) {
  const md = await get(`/akt/${slug}.md`, { headers: KEY });
  ok(md.status === 200 && /text\/markdown/.test(md.headers.get("content-type") ?? "") && md.text.includes(curated[0].short), `/akt/${slug}.md: Markdown twin`, md.status);
  const mdDay = await get("/akt/zzd/chl-45/al-2.md?den=2010-01-01", { headers: KEY });
  ok(mdDay.status === 200 && mdDay.text.includes("Текст към 2010-01-01"), "provision twin on a day (?den=)", mdDay.text.slice(0, 200));
}
const llms = await get("/llms.txt");
ok(llms.status === 200 && llms.text.includes(`${totals.acts} acts, ${totals.references} references`) && llms.text.includes("## Machine interfaces"), "/llms.txt: totals and interfaces");
ok(!/\.md\):\s+—/.test(llms.text), "/llms.txt: no empty act descriptions");
const account = await get("/api/account");
ok(account.status === 200 && account.json?.signedIn === false && Object.keys(account.json).every((k) => ["signedIn", "configured", "forum"].includes(k)), "/api/account without a session reveals nothing", account.text);
ok(!(await get("/api/account")).headers.get("access-control-allow-origin"), "/api/account: not open to other origins");
const leaks = /"(email|password|passkey|credential|token|secret|egn|session)"\s*:/i;
ok(!leaks.test(index.text) && !leaks.test(act.text), "index and act JSON carry no account or credential fields");

// --- MCP: Streamable HTTP handshake and tool calls ---------------------------------------------
const closed = await get("/mcp", { method: "POST", headers: { ...JSON_BODY, Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
ok(closed.status === 401 && closed.headers.get("access-control-allow-origin") === "*", "/mcp without a credential: 401", closed.status);
if (KEY) await mcp();
async function mcp() {
  let session;
  let id = 0;
  async function rpc(method, params, notification = false) {
    const headers = { ...UA, ...KEY, "Content-Type": "application/json", Accept: "application/json, text/event-stream", "Mcp-Protocol-Version": "2025-06-18" };
    if (session) headers["Mcp-Session-Id"] = session;
    const body = notification ? { jsonrpc: "2.0", method, params } : { jsonrpc: "2.0", id: ++id, method, params };
    const res = await fetch(`${base}/mcp`, { method: "POST", headers, body: JSON.stringify(body) });
    session ??= res.headers.get("mcp-session-id") ?? undefined;
    const text = await res.text();
    if (notification) return { status: res.status };
    const data = (res.headers.get("content-type") ?? "").includes("event-stream") ? text.split("\n").filter((l) => l.startsWith("data:")).pop()?.slice(5) : text;
    try {
      return { status: res.status, msg: JSON.parse(data ?? "") };
    } catch {
      return { status: res.status, msg: { error: { message: text.slice(0, 200) } } };
    }
  }
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "koigonapisa-smoke", version: "1" } });
  ok(init.msg?.result?.serverInfo?.name === "koigonapisa" && init.msg.result.capabilities?.tools, "MCP initialize", JSON.stringify(init.msg));
  ok([200, 202, 204].includes((await rpc("notifications/initialized", {}, true)).status), "MCP notifications/initialized accepted");
  const tools = (await rpc("tools/list", {})).msg?.result?.tools?.map((t) => t.name) ?? [];
  const expected = ["search", "get_act", "get_provision", "resolve_citation", "check_decree", "validate_citations", "list_findings", "get_finding"];
  ok(expected.every((t) => tools.includes(t)), "MCP tools/list has every documented tool", tools.join(","));
  const call = async (name, args) => {
    const r = await rpc("tools/call", { name, arguments: args });
    return { isError: r.msg?.result?.isError === true, sc: r.msg?.result?.structuredContent, raw: r.msg };
  };
  const s = await call("search", { query: "189з здвп", limit: 3 });
  ok(s.sc?.results?.some((x) => x.id === "zdvp/chl-189z"), "MCP search finds чл. 189з ЗДвП", JSON.stringify(s.raw));
  const a = await call("get_act", { slug });
  ok(a.sc?.summary?.slug === slug && Array.isArray(a.sc?.provisions), `MCP get_act ${slug}`, JSON.stringify(a.raw).slice(0, 300));
  const unknown = await call("get_act", { slug: "no-such-act" });
  ok(unknown.isError && unknown.sc?.error, "MCP get_act on an unknown act is isError", JSON.stringify(unknown.raw).slice(0, 300));
  const p = await call("get_provision", { act: "ЗЗД", path: "чл. 45, ал. 2", date: "2024-01-01" });
  ok(p.sc?.slug === "chl-45/al-2" && p.sc?.date === "2024-01-01" && p.sc?.status === "live" && p.sc?.text, "MCP get_provision чл. 45, ал. 2 ЗЗД on 2024-01-01", JSON.stringify(p.raw).slice(0, 300));
  const r = await call("resolve_citation", { text: "чл. 45, ал. 2 от ЗЗД", date: "2024-01-01" });
  ok(r.sc?.resolved === true, "MCP resolve_citation", JSON.stringify(r.raw).slice(0, 300));
  const lf = await call("list_findings", { tier: "probable", curated: true, limit: 1 });
  ok(lf.sc?.total === totals.probable && lf.sc?.findings?.[0]?.tierLabel, `MCP list_findings curated probable = totals.probable (${totals.probable})`, lf.sc?.total);
  if (fid) {
    const gf = await call("get_finding", { id: fid });
    ok(gf.sc?.finding?.id === fid && gf.sc.finding.trustBoundary, "MCP get_finding", JSON.stringify(gf.raw).slice(0, 300));
  }
  const vc = await call("validate_citations", { text: "Съгласно чл. 999 от ЗЗД и чл. 45 от ЗЗД" });
  ok(vc.sc?.citations?.some((c) => c.flag === "invented"), "MCP validate_citations flags an invented provision", JSON.stringify(vc.raw).slice(0, 300));
  const cd = await call("check_decree", { text: decreeText });
  ok(cd.sc?.result?.type === "decree", "MCP check_decree", JSON.stringify(cd.raw).slice(0, 300));
}

console.log(failures ? `\n${failures} check(s) failed against ${base}` : `\nevery check passed against ${base}`);
process.exit(failures ? 1 : 0);
