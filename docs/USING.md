<!--
SPDX-FileCopyrightText: 2026 Borislav Borisov
SPDX-License-Identifier: CC0-1.0
-->

# Using the data, API and MCP server

Reading and single checks are open to everyone and need no key. Data published up to 28.12.2026
is CC0. Later data is open to read, quote and link; downloading, mirroring or commercially reusing
the collection needs our consent ([terms](https://koigonapisa.bg/usloviya), in Bulgarian;
inquiry@koigonapisa.bg). Every answer carries its **tier** and a
**trust-boundary sentence**: what the Lean kernel proved and what rests on our reading of the
text. Keep both when you show an answer to people.

## MCP server (for AI assistants and agents)

`https://koigonapisa.bg/mcp` (Streamable HTTP, read-only). Add it to Claude, Cursor or any
MCP client:

```json
{ "mcpServers": { "koigonapisa": { "url": "https://koigonapisa.bg/mcp" } } }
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

Base `https://koigonapisa.bg/api/v1`. OpenAPI: `/api/openapi.json`.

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

# The list of acts, and one act with its versions, references and findings
curl https://koigonapisa.bg/api/v1/index.json
curl https://koigonapisa.bg/api/v1/acts/zdvp.json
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
| `/mcp` | 60 | – |
| `index.json` | 10 | 200 |
| one act as a file: `acts/{slug}.json` | 10 | 200 |
| `graph.json` | 2 | 10 |

Past a limit the answer is HTTP 429; `Retry-After` says in how many seconds to try again. For one
provision or one reference use `check`, `search` or the MCP tools, not the act's file.

A key gives 600 requests a minute to each endpoint and no limit per day. Write to
inquiry@koigonapisa.bg what it is for, and send it as `Authorization: Bearer kn_…` or
`X-Api-Key: kn_…`. A wrong, expired or revoked key is answered with 401.

## Data releases up to 28.12.2026

They are CC0 and stay so. Each `data-vYYYY.MM.DD` under
[Releases](https://github.com/bobikenobi12/koigonapisa/releases) contains:
- the JSON export
- a SQLite file
- the source manifests, which carry the URL and sha256 of every fetched document
- `SHA256SUMS`

A release is published only if the Lean kernel re-certifies its export byte for byte. The
dataset card ([`DATASET.md`](DATASET.md)) has the files, the schema and example queries.
The schema is [`packages/schema/murtvi.schema.json`](../packages/schema/murtvi.schema.json).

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
