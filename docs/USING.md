<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Using the data, API and MCP server

Single checks, search and lists need no key. Whole files and the MCP server need one
([Limits and keys](#limits-and-keys)). Every answer carries its **tier** and a
**trust-boundary sentence**: what the Lean kernel proved and what rests on our reading of the
text. Keep both when you show an answer to people.

## MCP server (for AI assistants and agents)

`https://koigonapisa.bg/mcp` (Streamable HTTP, read-only). It needs a key. Add it to Claude,
Cursor or any MCP client that can send a header:

```json
{ "mcpServers": { "koigonapisa": { "url": "https://koigonapisa.bg/mcp", "headers": { "X-Api-Key": "kn_…" } } } }
```

| Tool | What it answers |
|---|---|
| `resolve_citation` | Where a citation („чл. 45, ал. 2 от ЗЗД“) leads on a date: in force, repealed, voided, or nowhere |
| `validate_citations` | The same for every citation in a text: use it on a model's draft before showing it |
| `check_decree` | Every provision a penalty decree cites, on the day of the violation |
| `get_provision` | The text in force on a date, with its references and findings |
| `get_act` | An act's timeline, provisions and findings on a date |
| `search` | Full text over titles, provisions and findings |
| `list_findings`, `get_finding` | Broken references with their Lean proof and ДВ sources |

Why it matters: with these tools Claude Opus 5.5 went from 36% to 100% on our citation
benchmark ([`apps/web/bench/results.md`](../apps/web/bench/results.md)).

## REST API

Base `https://koigonapisa.bg/api/v1`. OpenAPI: `/api/openapi.json`. Every endpoint has a
[limit per IP](#limits-and-keys).

```sh
# Is a citation good on a date?
curl -G https://koigonapisa.bg/api/v1/check \
  --data-urlencode 'q=чл. 189з от ЗДвП' --data-urlencode 'date=2025-06-01'

# Every provision a penalty decree cites (the text is not logged or stored)
curl https://koigonapisa.bg/api/v1/check-decree -H 'Content-Type: application/json' \
  -d '{"text": "… в нарушение на чл. 21, ал. 1 от ЗДвП …", "date": "2025-03-12"}'

# Full-text search over every version of every provision
curl -G https://koigonapisa.bg/api/v1/search --data-urlencode 'q=фиш' -d limit=5

# What changed since a day, for one parliamentary committee (Markdown or JSON)
curl 'https://koigonapisa.bg/api/v1/digest?committees'
curl 'https://koigonapisa.bg/api/v1/digest?since=2026-01-01&committee=3816&format=json'

# Whole files, with a key
curl -H 'X-Api-Key: kn_…' https://koigonapisa.bg/api/v1/index.json
curl -H 'X-Api-Key: kn_…' https://koigonapisa.bg/api/v1/acts/zdvp.json
curl -H 'X-Api-Key: kn_…' https://koigonapisa.bg/api/v1/graph.json
```

## Limits and keys

Per IP address and server:

| Endpoint | A minute | A day |
|---|---|---|
| `check` | 60 | – |
| `check-decree` | 20 | – |
| `search`, `digest` | 120 | – |
| lists: `acts`, `findings`, and `schema.json` | 120 | – |
| one finding: `findings/{id}.json` | 60 | – |
| the site's page of an act | 60 | 500 |
| the site's pages of provisions and changes | 120 | 2,000 |
| `/mcp`, `index.json`, `acts/{slug}.json`, `graph.json`, `llms-full.txt`, an act's or a provision's `.md` | with a key only | |

Past a limit the answer is HTTP 429; `Retry-After` says in how many seconds to try again. The counters
are in each server's memory, so they are approximate.

A key gives 600 requests a minute to each endpoint and no limit per day. Write to
inquiry@koigonapisa.bg what it is for, and send it as `Authorization: Bearer kn_…` or
`X-Api-Key: kn_…`. A wrong, expired or revoked key is answered with 401.

## Bulk data

Data published up to 28.12.2026 was released under CC0. New exports are no longer published for
download; for access, write to inquiry@koigonapisa.bg. What the data holds: [`DATASET.md`](DATASET.md);
its schema: [`packages/schema/murtvi.schema.json`](../packages/schema/murtvi.schema.json).

## Command line

```sh
cd pipeline && uv sync
uv run murtvi blast <parliament.bg bill id> --slug zdvp   # what a draft bill would break
uv run murtvi watch --md report.md                        # what the latest ДВ issues amend
uv run murtvi --help
```

## What it does not do

- It covers only the acts in the corpus. A citation of another act comes back as "outside
  the corpus" and is not judged.
- It checks that a provision exists and is in force on a date. It does not check whether a
  fine was deserved or correctly sized.
- It is information, not legal advice.
