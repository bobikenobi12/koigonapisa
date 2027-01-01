// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { MAX_DECREE_CHARS } from "./legal/decree";
import { LIMITS, inForce } from "./rate-limit";

/** What is said about a cited EU act (lib/legal/eu-status.ts EuAnswer, docs/EU.md). */
const EU_ANSWER = {
  type: "object",
  required: ["label", "kind", "state", "asOf", "source"],
  description:
    "With 'uncovered', when the act is an EU regulation, directive, decision or framework decision: what the snapshot of CELLAR (Publications Office of the European Union) states about the act on the day. The act, never its article. Absent when there is no snapshot.",
  properties: {
    label: { type: "string", description: "The act as written" },
    kind: { enum: ["R", "L", "D", "F"], description: "Regulation, directive, decision, framework decision" },
    state: { enum: ["in-force", "not-in-force", "not-yet", "no-data", "unknown"], description: "no-data: CELLAR does not state it (see reason), never read as in force. unknown: the act is not in the snapshot, or its numbers read two ways (see why)" },
    reason: { enum: ["no-flag", "two-flags", "two-ends", "no-end", "no-start", "disagree"] },
    why: { enum: ["not-in-table", "two-readings"] },
    celex: { type: "string" },
    title: { type: "string", description: "The Bulgarian title" },
    starts: { type: "array", items: { type: "string", format: "date" }, description: "Every entry-into-force day CELLAR gives (entry into force and, for some acts, application; it does not say which is which)" },
    until: { type: "string", format: "date", description: "The last day in force" },
    ends: { type: "array", items: { type: "string", format: "date" }, description: "With reason two-ends: every last day CELLAR states (9999-12-31: no end). None is chosen" },
    since: { type: "string", format: "date", description: "The first day not in force" },
    by: { type: "array", description: "The acts that repealed or replaced it, as CELLAR links them; the repeal may be partial", items: { type: "object", required: ["celex", "href"], properties: { celex: { type: "string" }, title: { type: "string" }, href: { type: "string" } } } },
    measures: { type: "array", description: "A directive: the measures Bulgaria notified to the European Commission, as notified. Not an assessment of transposition", items: { type: "object", required: ["id"], properties: { id: { type: "string" }, title: { type: "string" }, type: { type: "string" }, journal: { type: "string" }, number: { type: "string", description: "The ДВ issue" }, date: { type: "string", format: "date" }, notified: { type: "string", format: "date" }, url: { type: "string" } } } },
    href: { type: "string", description: "The act on EUR-Lex" },
    asOf: { type: "string", format: "date", description: "The day of the snapshot" },
    source: { type: "string", description: "The credit to show with the answer" },
  },
} as const;

/** `report` of the two checks (lib/legal/report-json.ts). */
const REPORT = {
  type: "object",
  required: ["version", "url", "title", "date", "asOf", "summary", "provisions", "notChecked", "unread", "truncated", "disclaimer"],
  description: "What the printed report says, in words. `url` opens it, to print or to save as PDF. Fields are added, never renamed",
  properties: {
    version: { const: 1 },
    url: { type: "string" },
    title: { type: "string" },
    date: { type: "string", format: "date" },
    asOf: { type: "string", format: "date" },
    summary: { type: "string" },
    provisions: { type: "array", items: { type: "object", properties: { label: { type: "string" }, act: { type: "object" }, times: { type: "integer" }, inForce: { type: "boolean" }, verdict: { type: "string" }, state: { type: "string" }, text: { type: "object" }, dv: { type: "object" }, url: { type: "string" }, changedSince: { type: "object" }, problems: { type: "array", items: { type: "object" } } } } },
    notChecked: { type: "array", items: { type: "object", properties: { label: { type: "string" }, times: { type: "integer" }, why: { type: "string" } } } },
    euActs: { type: "array", description: "The EU acts cited, in words, from the snapshot of CELLAR (Publications Office of the European Union): about each act, never its article. `source` is the credit to show", items: { type: "object", required: ["label", "times", "state", "line", "details", "asOf", "source"], properties: { label: { type: "string" }, celex: { type: "string" }, times: { type: "integer" }, state: { enum: ["in-force", "not-in-force", "not-yet", "no-data", "unknown"] }, line: { type: "string" }, details: { type: "array", items: { type: "string" } }, measures: { type: "array", items: { type: "string" } }, url: { type: "string" }, asOf: { type: "string", format: "date" }, source: { type: "string" } } } },
    unread: { type: "integer", description: "Places that begin as a citation and could not be read" },
    truncated: { type: "boolean" },
    disclaimer: { type: "string" },
  },
};

/** OpenAPI 3.1 description of the static JSON API. Schemas are $refs into the export contract. */
export function openApi(siteUrl: string, demo: boolean) {
  const schema = (def: string) => ({ $ref: `${siteUrl}/api/v1/schema.json#/$defs/${def}` });
  const json = (s: object, description: string) => ({ description, content: { "application/json": { schema: s } } });
  /** Every refusal (400, 401, 404, 413, 429) is `{"error": "…"}` with a human-readable sentence. */
  const error = (description: string) => json({ $ref: "#/components/schemas/Error" }, description);
  const budget = (k: keyof typeof LIMITS) => {
    const l = inForce(LIMITS[k]);
    return `${l.perMinute}${l.perDay ? ` (and ${l.perDay} a day)` : ""}`;
  };
  const perMinute = `search and digest ${budget("search")}, acts and findings lists ${budget("list")}, one finding ${budget("finding")}`;
  const limitedResponses = { "429": error("Rate limit; see Retry-After and RateLimit-* headers"), "401": error("`invalid_token`: a key or token is needed, or the one sent is unknown, expired or revoked"), "403": error("`no_access`: the account behind it has no access") };
  /** Only with a key, or with the token of a linked application (docs/ACCESS.md). */
  const closed = { security: [{ bearer: [] }, { apiKey: [] }] };
  const body = (properties: object, required: string[]) => ({ required: true, content: { "application/json": { schema: { type: "object", required, properties } } } });
  return {
    openapi: "3.1.0",
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema",
    info: {
      title: "koigonapisa.bg API",
      version: "1.1.0",
      summary: "Cross-references in Bulgarian legislation, checked with Lean 4 proofs.",
      description:
        (demo ? "DEMO DEPLOYMENT: every act is fictional. " : "") +
        `Read-only JSON. Every finding carries a tier (proven, probable, signal). Lean proves that, given the recorded facts, the rule returns the verdict; it does not prove that the facts were read correctly. Quote the tier and this boundary with any finding. An MCP server (Streamable HTTP) is available, with a key, at /mcp with the tools search, get_act, get_provision, resolve_citation, check_decree, validate_citations, list_findings, get_finding. Errors are JSON \`{"error": "…"}\` with a 4xx status. CORS: any origin. The data contract is described for humans in docs/DATA-CONTRACT.md of the repository. Rate limits per client and minute: ${perMinute}; responses carry RateLimit-* headers and a refusal is 429 with Retry-After. The checks, /mcp and whole files need a key or the token of a linked application, sent as \`Authorization: Bearer\` or \`X-Api-Key\`, which has the budget of its account: ask inquiry@koigonapisa.bg. The acts and findings lists page with limit and offset and carry an RFC 8288 Link header (first, prev, next, last).`,
      contact: { name: "Borislav Borisov", url: "https://github.com/bobikenobi12/koigonapisa", email: "inquiry@koigonapisa.bg" },
    },
    servers: [{ url: siteUrl }],
    // a credential is optional, but for the checks, whole files and what names it
    security: [{}, { bearer: [] }, { apiKey: [] }],
    paths: {
      "/api/v1/acts": {
        get: {
          operationId: "listActs",
          summary: "Acts, filtered and sorted as on /aktove",
          description: "The site's act filters. Each filter takes several values, comma-separated or repeated; values of one filter are ORed, filters are ANDed. The figures on the site are over the acts that pass the curation checklist (`vid=kurirani`).",
          parameters: [
            { name: "q", in: "query", schema: { type: "string", maxLength: 200 }, description: "Abbreviation or title" },
            { name: "vid", in: "query", schema: { type: "string" }, description: "kurirani (or provereni): the acts that pass the curation checklist, the ones the site's figures count; avtomatichni: all the others" },
            { name: "problemi", in: "query", schema: { type: "string" }, description: "da (any), yurist, veroyatno, za-proverka, ne" },
            { name: "defekt", in: "query", schema: { type: "string" }, description: "Kind of problem: dangling, absent, repealed, act-repealed, pending, ks-voided, ks-partial, misdirected, ambiguous, orphan-delegation, expired-deadline, cycle" },
            { name: "komisia", in: "query", schema: { type: "string" }, description: "Committee id of the National Assembly (parliament.bg)" },
            { name: "tip", in: "query", schema: { type: "string" }, description: "Kind of act: konstitutsiya, kodeks, zakon, zid, pravilnik, naredba, postanovlenie, reshenie-ks, other" },
            { name: "izvor", in: "query", schema: { type: "string" }, description: "Base text: dv, seed, unknown" },
            { name: "ot", in: "query", schema: { type: "integer" }, description: "Promulgated in or after this year" },
            { name: "do", in: "query", schema: { type: "integer" }, description: "Promulgated in or before this year" },
            { name: "podredba", in: "query", schema: { enum: ["act", "references", "proven", "probable", "signal", "lastDv", "consolidation"] } },
            { name: "red", in: "query", schema: { enum: ["asc", "desc"] } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
            { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } },
          ],
          responses: { "200": json({ type: "object", required: ["total", "acts"], properties: { asOf: { type: "string" }, total: { type: "integer" }, limit: { type: "integer" }, offset: { type: "integer" }, filter: { type: "object" }, acts: { type: "array", items: { $ref: "#/components/schemas/ActListItem" } } } }, "Acts"), ...limitedResponses },
        },
      },
      "/api/v1/findings": {
        get: {
          operationId: "listFindings",
          summary: "Findings, filtered, oldest break first",
          description: "Every finding with its tier, kind, the day it broke, the ДВ issue and the Lean theorem it rests on. Quote the tier with any finding: „probable“ is not confirmed by a lawyer.",
          parameters: [
            { name: "akt", in: "query", schema: { type: "string" }, description: "Act slugs, e.g. zzd,gpk" },
            { name: "komisia", in: "query", schema: { type: "string" }, description: "Committee ids" },
            { name: "vid", in: "query", schema: { type: "string" }, description: "As in /api/v1/acts" },
            { name: "problemi", in: "query", schema: { type: "string" }, description: "Tier: yurist, veroyatno, za-proverka" },
            { name: "defekt", in: "query", schema: { type: "string" }, description: "Kind of problem" },
            { name: "ot", in: "query", schema: { type: "integer" }, description: "Broke in or after this year" },
            { name: "do", in: "query", schema: { type: "integer" }, description: "Broke in or before this year" },
            { name: "podredba", in: "query", schema: { enum: ["stari", "novi", "akt"], default: "stari" }, description: "Order: oldest break first, newest break first, by act" },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 500, default: 100 } },
            { name: "offset", in: "query", schema: { type: "integer", minimum: 0 } },
          ],
          responses: { "200": json({ type: "object", required: ["total", "findings"], properties: { asOf: { type: "string" }, total: { type: "integer" }, findings: { type: "array", items: { type: "object", required: ["id", "act", "src", "tgt", "kind", "tier", "asOf", "url", "json"], properties: { id: { type: "string" }, act: { type: "string" }, src: { type: "string", description: "Label of the citing provision" }, tgt: { type: "string", description: "Label of the cited provision" }, kind: schema("DefectKind"), tier: schema("Tier"), asOf: schema("Date"), brokenSince: { type: ["object", "null"], properties: { date: schema("Date"), beforeHistory: { type: "boolean", description: "true: date is only the first day of the text we hold; since when the reference is broken is not known" } } }, theorem: { type: ["string", "null"] }, dv: { type: ["string", "null"], description: "URL of the ДВ issue the reference stopped working with" }, url: { type: "string", description: "Site path of the finding page" }, json: { type: "string", description: "Path of the finding's JSON" } } } } } }, "Findings"), ...limitedResponses },
        },
      },
      "/api/v1/findings/{id}.json": {
        get: {
          operationId: "getFinding",
          summary: "One finding with its trust boundary and permalink",
          parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": json(
              {
                type: "object",
                required: ["finding", "trustBoundary", "permalink", "demo"],
                properties: {
                  finding: schema("Finding"),
                  demo: { type: "boolean" },
                  permalink: { type: "string", format: "uri" },
                  trustBoundary: { type: "object", properties: { bg: { type: "string" }, en: { type: "string" } } },
                  opinions: {
                    type: "object",
                    description: "Opinions from the open review form (public GitHub issues labelled legal-review), as given. Not blind; they never change the tier (that is `finding.lawyers`).",
                    properties: {
                      counts: { type: "object", properties: { confirm: { type: "integer" }, dispute: { type: "integer" }, unclear: { type: "integer" } } },
                      opinions: { type: "array", items: { type: "object", properties: { issue: { type: "integer" }, url: { type: "string", format: "uri" }, date: schema("Date"), verdict: { enum: ["confirm", "dispute", "unclear"] }, reading: { enum: ["yes", "no", "unclear"] }, facts: { enum: ["yes", "no", "unclear"] }, role: { enum: ["attorney", "in-house-counsel", "magistrate", "academic", "law-student", "other"] }, conflict: { type: "boolean" } } } },
                    },
                  },
                },
              },
              "Finding",
            ),
            "404": error("Unknown finding"),
            ...limitedResponses,
          },
        },
      },
      "/api/v1/me": {
        get: {
          operationId: "whoAmI",
          ...closed,
          summary: "Whose credential this is and what it may do",
          responses: {
            "200": json({ type: "object", required: ["access", "plan", "limits", "account"], properties: { access: { const: true }, plan: { type: "string" }, limits: { type: "object", properties: { per_minute: { type: ["integer", "null"] }, per_day: { type: ["integer", "null"] } } }, account: { type: "object", properties: { handle: { type: "string" } } } } }, "It has access"),
            ...limitedResponses,
          },
        },
      },
      "/api/v1/device/start": {
        post: {
          operationId: "startDevice",
          summary: "An application asks for a code; its user confirms it at `verification_uri`",
          requestBody: body({ client: { enum: ["word", "extension", "gdocs", "outlook"] }, label: { type: "string", maxLength: 200 } }, ["client"]),
          responses: {
            "200": json({ type: "object", required: ["device_code", "user_code", "verification_uri", "verification_uri_complete", "interval", "expires_in"], properties: { device_code: { type: "string" }, user_code: { type: "string" }, verification_uri: { type: "string" }, verification_uri_complete: { type: "string" }, interval: { type: "integer" }, expires_in: { type: "integer" } } }, "The code"),
            "400": error("Malformed body"),
            "429": limitedResponses["429"],
          },
        },
      },
      "/api/v1/device/token": {
        post: {
          operationId: "takeDeviceToken",
          summary: "The application asks, every `interval` seconds, whether its code was confirmed",
          requestBody: body({ device_code: { type: "string" } }, ["device_code"]),
          responses: {
            "200": json({ type: "object", required: ["access_token", "token_type", "expires_in", "plan"], properties: { access_token: { type: "string" }, token_type: { const: "Bearer" }, expires_in: { type: "integer" }, plan: { type: "string" } } }, "Confirmed"),
            "403": limitedResponses["403"],
            "410": json({ type: "object", properties: { status: { const: "expired" } } }, "The code is no longer valid: start again"),
            "428": json({ type: "object", properties: { status: { const: "pending" } } }, "Not confirmed yet"),
            "429": limitedResponses["429"],
          },
        },
        delete: { operationId: "endDevice", ...closed, summary: "The application ends its own token", responses: { "204": { description: "Ended" }, "401": limitedResponses["401"] } },
      },
      "/api/v1/check": {
        get: {
          operationId: "checkCitation",
          ...closed,
          summary: "Check one citation on one day („Проверка на препратка“)",
          description:
            "Parses a Bulgarian citation and applies the certified checker's rule on the given day. An act outside the corpus returns type 'uncovered', a day before the act's first known text 'before-seed' (with `knownFrom`, the first day we hold, and `note` in words) and a day after the data's (`asOf`) 'after-data', never a verdict. When the provision is in force, `text` is its own text and `parts` the text of the parts under it; `problems` lists the published problems on that day in its article or § (`own`: in the checked text itself), each with its tier and the id of its finding: the provision is still in force. A verdict carries its tier (the backing finding's, else 'signal') and the trust boundary. When the cited unit has a certified timeline, `kernel` names the Lean theorem that fixes the unit's verdict on every day (via Murtvi.timeline_at) and whether it agrees with this answer.",
          parameters: [
            { name: "q", in: "query", required: true, schema: { type: "string", maxLength: 300 }, example: "чл. 45, ал. 2 от ЗЗД" },
            { name: "date", in: "query", required: false, schema: { type: "string", format: "date" }, description: "Default: today in Sofia, or the data's day (`asOf`) when today is after it" },
          ],
          responses: {
            "200": json(
              {
                type: "object",
                required: ["demo", "result"],
                properties: {
                  demo: { type: "boolean" },
                  result: {
                    type: "object",
                    required: ["type"],
                    properties: {
                      type: { enum: ["empty", "unparsed", "bad-date", "no-act", "uncovered", "ambiguous", "before-seed", "after-data", "verdict"] },
                      verdict: { enum: ["ok", "act-repealed", "dangling", "repealed", "ks-voided", "pending", "absent", "ambiguous"] },
                      tier: schema("Tier"),
                      version: { type: "object", description: "When the text reads as returned: for one in force, `text` with its `parts`, so `from` is the newest change in any of them, one that was struck included", properties: { from: schema("Date"), to: schema("Date"), partial: { type: "boolean", description: "A change is missing from the text or from one of its `parts`" } } },
                      source: { type: "object", description: "role 'version': the ДВ issue of that change; 'act': the act as amended up to this issue", properties: { role: { enum: ["version", "act"] }, dv: schema("DvIssue"), url: { type: "string" } } },
                      eu: EU_ANSWER,
                      euro: { type: "object", description: "The text in force has amounts in leva from before 1.01.2026, which are read in euro at the official rate: the provision that says so", properties: { label: { type: "string" }, href: { type: "string" } } },
                      basis: {
                        type: "object",
                        required: ["scope", "kind"],
                        description: "What the words of the text in force rest on. Absent: not stated, which does not mean confirmed in ДВ.",
                        properties: {
                          scope: { enum: ["act", "provision"], description: "act: known only of the act, that the words of some of its provisions are from a consolidated copy and not confirmed in ДВ" },
                          kind: { enum: ["dv", "supported", "copy"], description: "dv: equal to the ДВ issue that last wrote or changed it; supported: word for word equal to a second official text; copy: from one consolidated copy alone" },
                          part: { const: true, description: "Only some parts of the provision are from the copy" },
                          sources: { type: "array", description: "The copies or the second texts", items: { type: "object", properties: { id: { type: "string" }, publisher: { type: "string" }, url: { type: "string" }, through: { type: "string", description: "The last ДВ issue in it, „59/2007“" }, kind: { type: "string" }, date: { type: "string" } } } },
                          dv: { type: "array", items: { type: "string" }, description: "ДВ issues, oldest first, „12/1993“" },
                        },
                      },
                    },
                  },
                  note: { type: "object", description: "With 'before-seed': why nothing was checked", properties: { bg: { type: "string" }, en: { type: "string" } } },
                  trustBoundary: { type: "object", properties: { bg: { type: "string" }, en: { type: "string" } } },
                  report: { ...REPORT, description: `With a verdict. ${REPORT.description}` },
                },
              },
              "Check result",
            ),
            ...limitedResponses,
          },
        },
      },
      "/api/v1/check-decree": {
        post: {
          operationId: "checkDecree",
          ...closed,
          summary: "Check every citation in a penalty decree („Проверка на наказателно постановление“)",
          description:
            "Reads a pasted наказателно постановление (or any text), finds every provision it cites (chains such as „чл. 6, ал. 1 и ал. 2 вр. чл. 183 от …“, „от същия закон“), finds the violation and decree dates, and checks each provision on the violation date with the rule of /api/v1/check. `later` lists a different verdict on the decree date or today. Each result carries `problems` as in /api/v1/check. Acts outside the corpus are 'uncovered'; a day before our text of the act begins is 'before-seed', with `knownFrom`. The text is neither logged nor stored; send it in the body, never in a URL.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["text"],
                  properties: { text: { type: "string", maxLength: MAX_DECREE_CHARS }, date: { type: "string", format: "date", description: "Violation date; default: read from the text" } },
                },
              },
            },
          },
          responses: {
            "200": json(
              {
                type: "object",
                required: ["demo", "result"],
                properties: {
                  demo: { type: "boolean" },
                  result: {
                    type: "object",
                    required: ["type"],
                    properties: {
                      type: { enum: ["empty", "bad-date", "no-citations", "decree"] },
                      date: { type: "string", format: "date" },
                      dateSource: { enum: ["given", "found", "guessed", "today"] },
                      links: { type: "array", items: { type: "object", properties: { citation: { type: "object" }, count: { type: "integer" }, result: { type: "object" }, later: { type: "array" } } } },
                      eu: { type: "array", description: "The EU acts cited, when the server has an EU snapshot", items: { type: "object", required: ["cited", "answer"], properties: { cited: { type: "object", description: "As read: kind, celex, alt?, label, count" }, answer: { ...EU_ANSWER, description: "What the snapshot of CELLAR states about the act on the day checked. The act, never its article" } } } },
                    },
                  },
                  report: { ...REPORT, description: `With citations. ${REPORT.description}` },
                },
              },
              "Decree check",
            ),
            "400": error("Malformed body"),
            "413": error("Text too long"),
            ...limitedResponses,
          },
        },
      },
      "/api/v1/search": {
        get: {
          operationId: "search",
          summary: "The site's search engine: citation jump, acts, problems and full text",
          description:
            "One query, four groups (docs/SEARCH.md). `jump`: the provision a citation names, typed in any order or spelling („чл. 189з ЗДвП“, „189з здвп“, „ЗДвП 189з ал. 2“, „§ 5 ПЗР ЗППЦК“, „chl 45 zzd“); `exact` is false when the act lacks that provision and the jump goes to the closest one above it. `acts`: by abbreviation, title or nickname, with typos and in Latin letters. `findings`: the problems of the cited provision or act, or whose explanation has the words. `hits`: BM25 over the stemmed text of every version of every provision; `marks` are [start, end) offsets of the matched words in `snippet`; `historic` marks hits whose words occur only in a version not in force on the dataset date. `understood` is the query transliterated from Latin letters, `suggestion` a spelling that finds more, `within` the act a query was limited to when it starts or ends with its abbreviation. `day` is a day the query names („здвп към 2015“) and is in the links; `issue` the issue of Държавен вестник it names, with the acts it changed; `layout` says it was typed on another keyboard layout and `understood` is what was meant; `outside` lists acts asked for that the corpus does not have; `also` the law's words searched besides a standard or professional one („заплата“, „цесия“); a hit found only by them has the phrase in `via` and comes after every hit that says what was typed, and `alsoHits` has the best of them when the first hits all say it. Words in quotes are searched word for word, ИЛИ or OR (or |) takes either, НЕ or NOT or a minus leaves a word out. „към 1.1.2015“ beside words, or `den`, searches the texts in force on that day; `later` lists the acts among the matches whose texts here start after it. A historic hit links to the day its words were in force. Groups other than `hits` come with the first page only.",
          parameters: [
            { name: "q", in: "query", required: true, schema: { type: "string", maxLength: 200 }, example: "189з здвп", description: "Longer queries are cut at 200 characters." },
            { name: "limit", in: "query", required: false, schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } },
            { name: "offset", in: "query", required: false, schema: { type: "integer", minimum: 0 } },
            { name: "page", in: "query", required: false, schema: { type: "integer", minimum: 1 }, description: "Instead of offset: (page − 1) × limit. A page past the last one is the last one; the answer says which in `page`." },
            { name: "mode", in: "query", required: false, schema: { type: "string", enum: ["instant"] }, description: "Search as you type: complete the last word, five hits by default." },
            { name: "act", in: "query", required: false, schema: { type: "array", items: { type: "string" } }, description: "Hits only in these acts (slugs; repeat or separate with commas)." },
            { name: "kind", in: "query", required: false, schema: { type: "array", items: schema("ActKind") }, description: "Hits only in acts of these kinds." },
            { name: "status", in: "query", required: false, schema: { type: "string", enum: ["in-force", "historic"] }, description: "Hits only among provisions in force on the dataset date, or only among those that are not." },
            { name: "den", in: "query", required: false, schema: schema("Date"), description: "Search the texts in force on this day." },
            { name: "problems", in: "query", required: false, schema: { type: "string", enum: ["1"] }, description: "Hits only in articles with a problem in them or pointing at them." },
            { name: "group", in: "query", required: false, schema: { type: "string", enum: ["article"] }, description: "One hit per article, its best provision; `more` counts its other matches. `total` then counts articles." },
          ],
          responses: {
            "200": json(
              {
                type: "object",
                required: ["query", "acts", "provisions", "findings", "hits", "total"],
                properties: {
                  query: { type: "string" },
                  understood: { type: "string" },
                  layout: { type: "boolean" },
                  day: schema("Date"),
                  issue: { type: "object", required: ["year", "number", "acts"], properties: { year: { type: "integer" }, number: { type: "integer" }, date: schema("Date"), acts: { type: "array", items: { type: "object", properties: { slug: { type: "string" }, short: { type: "string" }, title: { type: "string" }, change: { type: "string" }, url: { type: "string" } } } } } },
                  outside: { type: "array", items: { type: "object", properties: { short: { type: "string" }, title: { type: "string" }, reason: { type: "string", enum: ["held-back", "not-covered"] } } } },
                  also: { type: "array", items: { type: "string" } },
                  alsoHits: { type: "array", description: "At most three hits, like those of `hits`, each with `via`.", items: { type: "object" } },
                  later: { type: "array", items: { type: "object", properties: { act: { type: "string" }, short: { type: "string" }, from: schema("Date") } } },
                  inActs: { type: "array", description: "The acts with most hits, for a filter.", items: { type: "object", properties: { act: { type: "string" }, short: { type: "string" }, count: { type: "integer" } } } },
                  findingsTotal: { type: "integer", description: "All the problems there are, when `findings` is a selection." },
                  limit: { type: "integer" },
                  offset: { type: "integer" },
                  page: { type: "integer" },
                  pages: { type: "integer" },
                  top: { type: "string", enum: ["jump", "act", "issue", "finding"] },
                  jump: { type: "object", properties: { act: { type: "string" }, slug: { type: "string" }, label: { type: "string" }, exact: { type: "boolean" }, url: { type: "string" } } },
                  within: { type: "object" },
                  acts: { type: "array", items: { type: "object" } },
                  provisions: { type: "array", items: { type: "object" } },
                  findings: { type: "array", items: { type: "object" } },
                  total: { type: "integer" },
                  partial: { type: "boolean" },
                  suggestion: { type: "string" },
                  hits: { type: "array", items: { type: "object", properties: { act: { type: "string" }, slug: { type: "string" }, label: { type: "string" }, snippet: { type: "string" }, part: { type: "string", description: "„ал. 2“: `snippet` is of this part, because the article itself has only a heading." }, marks: { type: "array", items: { type: "array", items: { type: "integer" } } }, historic: { type: "boolean" }, day: schema("Date"), status: { type: "string", description: "Its status on the dataset date, when it is not in force." }, trail: { type: "array", items: { type: "object", properties: { slug: { type: "string" }, label: { type: "string" }, heading: { type: "string" } } }, description: "What the provision is under, the act's parts first." }, more: { type: "integer" }, via: { type: "string", description: "The law's phrase that found it, when it does not say what was typed." }, problems: { type: "integer", description: "Problems in its article or pointing at it." }, url: { type: "string" } } } },
                },
              },
              "Search result",
            ),
            ...limitedResponses,
          },
        },
      },
      "/api/v1/digest": {
        get: {
          operationId: "getDigest",
          summary: "What changed since a day: ДВ issues and findings, as Markdown (newsletter body) or JSON",
          parameters: [
            { name: "since", in: "query", schema: { type: "string", format: "date" } },
            { name: "lang", in: "query", schema: { enum: ["bg", "en"], default: "bg" } },
            { name: "format", in: "query", schema: { enum: ["md", "json"], default: "md" } },
            { name: "committee", in: "query", schema: { type: "string" }, description: "Committee id (parliament.bg): only the acts it leads, with every problem in them (the cap of 500 entries cuts only old ДВ issues)" },
            { name: "committees", in: "query", schema: { type: "string" }, allowEmptyValue: true, description: "Present: answer the committee list instead ({assembly, committees: {id: {name, url, assembly, current}}, acts: {slug: id}})" },
          ],
          responses: {
            "200": {
              description: "Digest",
              content: {
                "text/markdown": { schema: { type: "string" } },
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["since", "entries"],
                    properties: {
                      since: { type: ["string", "null"], format: "date" },
                      entries: { type: "array", items: { type: "object", required: ["kind", "id", "date", "title", "url"], properties: { kind: { type: "string" }, id: { type: "string" }, date: schema("Date"), title: { type: "string" }, summary: { type: "string" }, url: { type: "string", format: "uri" } } } },
                    },
                  },
                },
              },
            },
            "404": error("Unknown committee"),
            ...limitedResponses,
          },
        },
      },
      "/api/v1/schema.json": { get: { operationId: "getSchema", summary: "JSON Schema 2020-12 of the export contract", responses: { "200": { description: "JSON Schema" }, ...limitedResponses } } },
    },
    components: {
      securitySchemes: {
        bearer: { type: "http", scheme: "bearer", description: "Optional: a key given by hand lifts the rate limits" },
        apiKey: { type: "apiKey", in: "header", name: "X-Api-Key", description: "The same key in a header of its own" },
      },
      schemas: {
        Error: { type: "object", required: ["error"], properties: { error: { type: "string" } } },
        ActListItem: {
          type: "object",
          description: `Every field of ${siteUrl}/api/v1/schema.json#/$defs/ActSummary, plus committee, source, knownFrom, url and json.`,
          required: ["slug", "kind", "title", "short", "health", "lastAmended", "consolidation", "committee", "source", "url", "json"],
          properties: {
            slug: schema("ActSlug"),
            kind: schema("ActKind"),
            title: { type: "string" },
            titleEn: { type: "string" },
            short: { type: "string" },
            promulgated: schema("DvIssue"),
            lastAmended: schema("DvIssue"),
            status: { enum: ["in-force", "repealed", "pending"] },
            consolidation: { enum: ["complete", "partial"] },
            curation: { enum: ["curated", "automatic"] },
            partial: { type: "boolean" },
            health: schema("Health"),
            kernel: schema("ActKernel"),
            coverage: schema("Coverage"),
            committee: { type: ["string", "null"], description: "Lead committee id (parliament.bg), see /api/v1/digest?committees" },
            source: { enum: ["dv", "seed", "unknown"], description: "Base text (the izvor filter): dv = rebuilt from the promulgated text in ДВ; seed = from an official consolidated text, then ДВ; unknown = from its amendments alone, the earliest text not available" },
            knownFrom: { type: ["string", "null"], description: "The first day we have the act's text, when its history here starts late (source seed or unknown); null when it is rebuilt from its promulgation" },
            url: { type: "string", description: "Site path of the act page" },
            json: { type: "string", description: "Path of the full act's JSON" },
          },
        },
      },
    },
  };
}
