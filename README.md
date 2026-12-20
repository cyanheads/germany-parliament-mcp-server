<div align="center">
  <h1>@cyanheads/germany-parliament-mcp-server</h1>
  <p><b>Track German Bundestag and Bundesrat proceedings, read printed papers and plenary protocols, and find people and their speeches, questions, and other parliamentary activities via MCP. STDIO or Streamable HTTP.</b>
  <div>8 Tools</div>
  </p>
</div>

<div align="center">

[![Version](https://img.shields.io/badge/Version-0.3.1-blue.svg?style=flat-square)](./CHANGELOG.md) [![License](https://img.shields.io/badge/License-Apache%202.0-orange.svg?style=flat-square)](./LICENSE) [![Docker](https://img.shields.io/badge/Docker-ghcr.io-2496ED?style=flat-square&logo=docker&logoColor=white)](https://github.com/users/cyanheads/packages/container/package/germany-parliament-mcp-server) [![MCP SDK](https://img.shields.io/badge/MCP%20SDK-^2.5.0-green.svg?style=flat-square)](https://modelcontextprotocol.io/) [![npm](https://img.shields.io/npm/v/@cyanheads/germany-parliament-mcp-server?style=flat-square&logo=npm&logoColor=white)](https://www.npmjs.com/package/@cyanheads/germany-parliament-mcp-server) [![TypeScript](https://img.shields.io/badge/TypeScript-^7.1.2-3178C6.svg?style=flat-square)](https://www.typescriptlang.org/) [![Bun](https://img.shields.io/badge/Bun-v1.4.4-blueviolet.svg?style=flat-square)](https://bun.sh/)

</div>

<div align="center">

[![Install in Claude Desktop](https://img.shields.io/badge/Install_in-Claude_Desktop-D97757?style=for-the-badge&logo=anthropic&logoColor=white)](https://github.com/cyanheads/germany-parliament-mcp-server/releases/latest/download/germany-parliament-mcp-server.mcpb) [![Install in Codex](https://img.shields.io/badge/Install_in-Codex-000000?style=for-the-badge&logo=data%3Aimage%2Fsvg%2Bxml%3Bbase64%2CPHN2ZyByb2xlPSJpbWciIHZpZXdCb3g9IjAgMCAyNCAyNCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU%2BT3BlbkFJPC90aXRsZT48cGF0aCBmaWxsPSJ3aGl0ZSIgZD0iTTIyLjI4MTkgOS44MjExYTUuOTg0NyA1Ljk4NDcgMCAwIDAtLjUxNTctNC45MTA4IDYuMDQ2MiA2LjA0NjIgMCAwIDAtNi41MDk4LTIuOUE2LjA2NTEgNi4wNjUxIDAgMCAwIDQuOTgwNyA0LjE4MThhNS45ODQ3IDUuOTg0NyAwIDAgMC0zLjk5NzcgMi45IDYuMDQ2MiA2LjA0NjIgMCAwIDAgLjc0MjcgNy4wOTY2IDUuOTggNS45OCAwIDAgMCAuNTExIDQuOTEwNyA2LjA1MSA2LjA1MSAwIDAgMCA2LjUxNDYgMi45MDAxQTUuOTg0NyA1Ljk4NDcgMCAwIDAgMTMuMjU5OSAyNGE2LjA1NTcgNi4wNTU3IDAgMCAwIDUuNzcxOC00LjIwNTggNS45ODk0IDUuOTg5NCAwIDAgMCAzLjk5NzctMi45MDAxIDYuMDU1NyA2LjA1NTcgMCAwIDAtLjc0NzUtNy4wNzI5em0tOS4wMjIgMTIuNjA4MWE0LjQ3NTUgNC40NzU1IDAgMCAxLTIuODc2NC0xLjA0MDhsLjE0MTktLjA4MDQgNC43NzgzLTIuNzU4MmEuNzk0OC43OTQ4IDAgMCAwIC4zOTI3LS42ODEzdi02LjczNjlsMi4wMiAxLjE2ODZhLjA3MS4wNzEgMCAwIDEgLjAzOC4wNTJ2NS41ODI2YTQuNTA0IDQuNTA0IDAgMCAxLTQuNDk0NSA0LjQ5NDR6bS05LjY2MDctNC4xMjU0YTQuNDcwOCA0LjQ3MDggMCAwIDEtLjUzNDYtMy4wMTM3bC4xNDIuMDg1MiA0Ljc4MyAyLjc1ODJhLjc3MTIuNzcxMiAwIDAgMCAuNzgwNiAwbDUuODQyOC0zLjM2ODV2Mi4zMzI0YS4wODA0LjA4MDQgMCAwIDEtLjAzMzIuMDYxNUw5Ljc0IDE5Ljk1MDJhNC40OTkyIDQuNDk5MiAwIDAgMS02LjE0MDgtMS42NDY0ek0yLjM0MDggNy44OTU2YTQuNDg1IDQuNDg1IDAgMCAxIDIuMzY1NS0xLjk3MjhWMTEuNmEuNzY2NC43NjY0IDAgMCAwIC4zODc5LjY3NjVsNS44MTQ0IDMuMzU0My0yLjAyMDEgMS4xNjg1YS4wNzU3LjA3NTcgMCAwIDEtLjA3MSAwbC00LjgzMDMtMi43ODY1QTQuNTA0IDQuNTA0IDAgMCAxIDIuMzQwOCA3Ljg3MnptMTYuNTk2MyAzLjg1NThMMTMuMTAzOCA4LjM2NCAxNS4xMTkyIDcuMmEuMDc1Ny4wNzU3IDAgMCAxIC4wNzEgMGw0LjgzMDMgMi43OTEzYTQuNDk0NCA0LjQ5NDQgMCAwIDEtLjY3NjUgOC4xMDQydi01LjY3NzJhLjc5Ljc5IDAgMCAwLS40MDctLjY2N3ptMi4wMTA3LTMuMDIzMWwtLjE0Mi0uMDg1Mi00Ljc3MzUtMi43ODE4YS43NzU5Ljc3NTkgMCAwIDAtLjc4NTQgMEw5LjQwOSA5LjIyOTdWNi44OTc0YS4wNjYyLjA2NjIgMCAwIDEgLjAyODQtLjA2MTVsNC44MzAzLTIuNzg2NmE0LjQ5OTIgNC40OTkyIDAgMCAxIDYuNjgwMiA0LjY2ek04LjMwNjUgMTIuODYzbC0yLjAyLTEuMTYzOGEuMDgwNC4wODA0IDAgMCAxLS4wMzgtLjA1NjdWNi4wNzQyYTQuNDk5MiA0LjQ5OTIgMCAwIDEgNy4zNzU3LTMuNDUzN2wtLjE0Mi4wODA1TDguNzA0IDUuNDU5YS43OTQ4Ljc5NDggMCAwIDAtLjM5MjcuNjgxM3ptMS4wOTc2LTIuMzY1NGwyLjYwMi0xLjQ5OTggMi42MDY5IDEuNDk5OHYyLjk5OTRsLTIuNTk3NCAxLjQ5OTctMi42MDY3LTEuNDk5N1oiLz48L3N2Zz4%3D)](https://developers.openai.com/codex/mcp) [![Install in GitHub Copilot](https://img.shields.io/badge/Install_in-GitHub_Copilot-000000?style=for-the-badge&logo=githubcopilot&logoColor=white)](https://vscode.dev/redirect?url=vscode:mcp/install?%7B%22name%22%3A%22germany-parliament-mcp-server%22%2C%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22%40cyanheads%2Fgermany-parliament-mcp-server%22%5D%2C%22env%22%3A%7B%22BUNDESTAG_API_KEY%22%3A%22your-api-key%22%7D%7D)

[![Framework](https://img.shields.io/badge/Built%20on-@cyanheads/mcp--ts--core-67E8F9?style=flat-square)](https://www.npmjs.com/package/@cyanheads/mcp-ts-core)

</div>

<div align="center">

**Public Hosted Server:** [https://germany-parliament.caseyjhand.com/mcp](https://germany-parliament.caseyjhand.com/mcp)

</div>

---

## Overview

Parliamentary records from [DIP](https://dip.bundestag.de/), the joint documentation system of Germany's Bundestag and Bundesrat. Find a bill or inquiry and follow it step by step, read printed papers and plenary protocols as whole-document text or as the exact printed pages a step cites, and see what a person said or asked. Runs as a stdio process, a local Streamable HTTP server, or the public hosted endpoint above; run locally, it needs a DIP API key.

### Tools

| Tool | Description |
|:---|:---|
| `bundestag_search_proceedings` | Find bills and other proceedings by title, descriptor, status, subject, initiator, linked paper’s originator or lead ministry, term, date, or GESTA, EU Council, or Bundesgesetzblatt reference |
| `bundestag_get_proceeding` | Read a proceeding and page its chronological steps, with committee referrals, decisions, and document citations |
| `bundestag_search_documents` | Find printed papers or plenary protocols by number, chamber, term, date, or type, or the ones a proceeding's steps cite |
| `bundestag_get_document` | Read a paper or protocol as whole-document text or as cited printed pages from the official PDF, or list its linked proceedings |
| `bundestag_search_activities` | Find speeches, questions, and other activities by person, proceeding, debate step, printed paper, or plenary protocol |
| `bundestag_search_steps` | List every debate or other parliamentary step linked to an activity |
| `bundestag_search_persons` | Find people by DIP ID, name or electoral term, with person-level functions and term-specific roles |
| `bundestag_list_reference` | List electoral term dates, German filter values, identifier formats, and DIP reuse terms |

## Capability reference

### `bundestag_search_proceedings` <sub>tool</sub>

- Filters: `title`, `descriptor`, `term`, `proceedingType`, `subjectArea`, `initiator`, `consultationStatus`, and date or update-time bounds; `gestaNumber`, `councilDocumentNumber`, `commissionDocumentNumber`, and `promulgationCitation` accept GESTA, EU Council, Commission, and Bundesgesetzblatt references. For a Commission proposal, supply a reference such as `COM(2024) 576 final` or its exact DIP spelling
- `originator` and `leadMinistry` search linked printed papers case-insensitively. For example, `originator: "Vermittlungsausschuss"` finds bills with a paper from the mediation committee even when another body introduced the bill
- For `initiator`, try the sponsoring Land (such as `Bayern`) for a Bundesrat bill. Older records can list `Bundesrat` directly. Names vary by term. For term 20 minor interpellations, search separately for `Fraktion DIE LINKE` and `Gruppe Die Linke`
- Controlled filters take German DIP values such as `Gesetzgebung` or `Verkündet`. `bundestag_list_reference` lists examples with English glosses
- Rows carry the proceeding `id` for `bundestag_get_proceeding`, with its type, `initiatives`, `consultationStatus`, `subjectAreas`, and any `promulgations` and Bundesrat `consentRequirement` statements

---

### `bundestag_get_proceeding` <sub>tool</sub>

- `proceedingId` plus an optional `chamber` (`BT`, `BR`, `BV`, `EK`, or the German name) that filters the steps and leaves the proceeding record whole; steps page with `cursor` and `limit`
- `found: false` with `guidance` when DIP has no such proceeding. Otherwise `proceeding` adds the abstract, `descriptors`, GESTA and EU references, `entryIntoForce`, consent statements, linked proceedings, notes and archive references where supplied. Each step in `positions` carries its `id`, `name`, `chamber`, committee `referrals`, `decisions`, and a `documentCitation` with printed pages and the PDF link
- A step’s optional `abstract` gives DIP’s summary of its recommendation or action. Where supplied, `jointlyDebated` links the other proceedings debated at that step. A citation can carry the question number within a compilation, the sitting’s agenda item and suffix, and the distribution date.
- To read what a step cites, pass its `id` as `positionId`, with the citation's `kind` and `documentId`, to `bundestag_get_document`

---

### `bundestag_search_documents` <sub>tool</sub>

- `kind` is `paper` (Drucksache) or `protocol` (Plenarprotokoll); filter by `term`, `chamber`, `documentNumber` (`20/1234`, `1050`, or a designation such as `BT-Drucksache 20/6875` or `BR-Drs. zu702/26`), and date or update-time bounds. `title`, `documentType`, `originator`, and `leadMinistry` apply to papers only
- Omit `documentNumber` or leave it blank to browse. Both document tools accept a space or dash after the chamber and spaces before parenthesized suffixes, as in `BR–Drs. 367/23 (B)`. A designation alone such as `BT-Drs.` returns `invalid_reference`
- `proceedingId` returns the documents that proceeding's steps cite, with `proceedingFound` and `verifiedProceedingId`
- Rows carry a `citation` with the official `designation` and PDF URL, plus DIP's abbreviated `linkedProceedingPreview` and the full `linkedProceedingCount`; `bundestag_get_document` in `proceedings` mode lists every link. Papers can also carry ministries, attachment text and an author preview with a separate full count

---

### `bundestag_get_document` <sub>tool</sub>

- `kind` plus `documentId`, or `documentNumber` with `chamber` (a designation such as `BR-PlPr. 1050` carries both); `term` narrows a reused number, and more than one match fails as `ambiguous_document` with the candidate IDs
- Full designations (`Plenarprotokoll`, `Drucksache`) and abbreviations (`PlPr.`, `Drs.`) accept a chamber prefix with a dash or space, including `BT Drs. 20/6875` and `BT-Drs.20/6875`. Number lookup ignores case and returns DIP’s spelling. When a `documentId` is paired with the wrong chamber, `invalid_reference` identifies the publisher.
- `mode: "text"` (default) reads whole-document DIP text, the full printed pages a step cites (`positionId`), or a printed range from either a paper or a protocol (`startPage`, optional `endPage`). Printed pages come from the official PDF as `pages`, each with `printedPage` and `physicalPage`; text that can't be read comes back as `textStatus: "unavailable"` with a `textUnavailableReason` and the citation
- Text arrives 8,000 Unicode code points at a time by default, up to 40,000 via `limitChars`; continue with `nextOffsetChars` as `offsetChars` and the returned `textRevision`. `mode: "proceedings"` pages every linked proceeding, with consent statements when DIP supplies them
- In `proceedings` mode on a paper, use `questionNumber` to narrow the links to a written question. For example, `53` on `BT-Drs. 21/9017` selects proceeding `341788`. A paper with no matching question retains `found: true` and includes `guidance`. To read the question and answer, switch to text mode, omit `questionNumber` and search for the heading, for example `find: "53. Abgeordnete"`
- To jump to a passage, pass `find`. Matching ignores case and treats whitespace runs, dash variants and straight or curly quotes of the same kind as equivalent. Blank phrases are ignored. Surrounding whitespace on a nonblank phrase still matters. Repeat the phrase and selection with `nextMatchOffset` as `offsetChars` and the same `textRevision` for the following occurrence. Offsets refer to the original Unicode text

---

### `bundestag_search_activities` <sub>tool</sub>

- Select by `personId` or surname-first `personName`, by `proceedingId` or a single step’s `positionId` from `bundestag_get_proceeding`, or by `documentKind` and `documentId` from `bundestag_search_documents`. Person and document selectors work with either a step or a proceeding. Select a topic with `descriptor` or `subjectArea`, alone or alongside those selectors. Narrow by `chamber` (for example `BR` or `Bundesrat`), `proceedingType`, case-insensitive `activityType` (such as `Rede`), `term`, or date and update-time bounds
- Rows carry `activityType`, `personId`, `date`, a `documentCitation` with printed pages where DIP has one. For a speech, pass `documentCitation.activityPage` as `startPage` to read its opening page. The citation's `startPage` and `endPage` span the enclosing step. Results also include DIP's abbreviated `linkedProceedingPreview` with `linkedProceedingCount`; a `proceedingId` search adds `proceedingFound` and `verifiedProceedingId`
- For a written question, supply `documentKind: "paper"`, `documentId` and `questionNumber`. DIP can match `"96"` within the citation `"96, 97"`. The result retains the whole citation
- When the reported link count exceeds the preview length, `linkedProceedingNotice` lists the affected activity IDs. Use `bundestag_search_steps` for the full set of steps

---

### `bundestag_search_steps` <sub>tool</sub>

- Pass an `id` from `bundestag_search_activities` as `activityId`. For example, activity `1652203` has nine steps. Use `limit` and `cursor` to page through them
- Pass a step’s `proceedingId` to `bundestag_get_proceeding`. If the step cites printed pages, use its `id` as `positionId` with the citation’s `kind` and `documentId` in `bundestag_get_document`

---

### `bundestag_search_persons` <sub>tool</sub>

- Supply `personId`, `name` (a surname, or surname first as in `Schmidt, Anna`) or `term`. Take `personId` from an activity or a paper’s `authorPreview` when available. Combine filters to narrow the result
- `role` matches a whole German function or qualifier case-insensitively such as `MdB`. `faction` matches a whole German affiliation such as `CDU/CSU`, ignoring case. For a person-level match, `term` establishes that DIP indexes the person in that term. For a nested role match, the role itself must cover the term
- Rows carry the person `id` for `bundestag_search_activities`, name parts, `terms`, and available person-level functions, factions, ministries, states, and constituency details. The separate `roles` records retain their own term associations

---

### `bundestag_list_reference` <sub>tool</sub>

- One `topic` per call: `terms`, `proceedingTypes`, `consultationStatuses`, `subjectAreas`, `initiators`, `documentTypes`, `activityTypes`, `personRoles`, `personFactions`, `identifiers`, or `attribution`
- Static data with no DIP call: official term dates, German filter examples with English glosses (other DIP values work too), identifier and citation formats, and the DIP reuse terms

## Features

Built on [`@cyanheads/mcp-ts-core`](https://github.com/cyanheads/mcp-ts-core): stdio and Streamable HTTP transports, pluggable auth (`none` / `jwt` / `oauth`), swappable storage (`in-memory`, `filesystem`, `Supabase`, `Cloudflare KV/R2/D1`), structured logging with optional OpenTelemetry tracing.

DIP-specific:

- Read-only client for the DIP API v1: a shared queue of up to 8 concurrent requests, retries on network errors and 408, 429, 500, 502, 503, and 504 responses with a capped `Retry-After`, and a 24 s deadline per DIP lookup
- Strict inputs: unknown arguments are rejected, and each filter maps explicitly to its DIP parameter, because DIP ignores parameters it doesn't recognize
- List calls return up to 100 rows (default 20). Oversized row or text requests return a `limitNotice` with the serving cap. Repeat the same filters with `nextCursor` as `cursor` until none comes back; a page can be empty and still carry a cursor while a filter or proceeding join scans ahead. Cursors live for up to 15 minutes in the memory of the instance that issued them; after a restart, on another replica, or once evicted, the call fails as `invalid_cursor`; rerun the search without it
- Printed pages are read from the official PDF on `dserver.bundestag.de` (16 MiB and 15 s limits, two active reads and four waiting) by a parser in a separate process, which matches each printed page number to its physical page from the PDF itself. Successful selections are cached by URL and printed range for up to five minutes, across at most 32 selections and an 8 MiB cache budget. There is no OCR
- Scope is DIP and its official PDFs: no roll-call ballots, consolidated statute text, audio or video, or the Bundestag's separate open-data exports

Agent-friendly output:

- Provenance: every response carries `source`, `sourceUrl`, and `reuse`, DIP results add a `processing` note on what the server changed, and documents carry their official `designation` (`BT-Drs. 21/3794`, `BR-PlPr. 1050`) and PDF links
- Discriminated results: `found: false` with `guidance` for a missing proceeding or document, and `textStatus: "unavailable"` with a typed `textUnavailableReason` that keeps the citation
- Exact totals only: `totalCount` appears when it is exact, `candidateCount` (scoped to DIP endpoint results) when a local filter applies, and DIP's abbreviated `linkedProceedingPreview` stays separate from `linkedProceedingCount`
- If DIP changes the count between pages of the same query, `countNotice` reports the first and latest counts. The server omits `totalCount`, `candidateCount` and `candidateCountScope` for the rest of that traversal. Follow `nextCursor` and use `matchedSoFar` to track progress
- Typed errors whose recovery hints name the next tool, such as `invalid_reference`, `ambiguous_document` (with candidate IDs), `position_document_mismatch`, and `text_changed`

## Getting started

Connect to the hosted instance, no install:

```sh
claude mcp add --transport http germany-parliament-mcp-server https://germany-parliament.caseyjhand.com/mcp
```

Or run it locally:

```sh
claude mcp add germany-parliament-mcp-server -e BUNDESTAG_API_KEY=your-key -- npx -y @cyanheads/germany-parliament-mcp-server
```

For other clients, add this to the MCP config file:

```json
{
  "mcpServers": {
    "germany-parliament-mcp-server": {
      "command": "npx",
      "args": ["-y", "@cyanheads/germany-parliament-mcp-server"],
      "env": { "BUNDESTAG_API_KEY": "your-key" }
    }
  }
}
```

The [DIP API help page](https://dip.bundestag.de/%C3%BCber-dip/hilfe/api) publishes a current public key, which DIP replaces from time to time; DIP also issues personal keys on request. For Docker or a source build, see [Running the server](#running-the-server).

## Configuration

| Variable | Description | Default |
|:---|:---|:---|
| `BUNDESTAG_API_KEY` | **Required.** DIP API key. When DIP replaces its public key, the old one fails as `dip_unauthorized`: set the current key and restart. | — |
| `BUNDESTAG_CHALLENGE_SOLVER_URL` | Optional. A FlareSolverr-compatible endpoint such as [Byparr](https://github.com/ThePhaseless/Byparr) or [FlareSolverr](https://github.com/FlareSolverr/FlareSolverr) (`http://byparr:8191/v1`), for hosts whose network gets DIP's bot challenge on every request. The server asks the solver to fetch the challenged URL, which never carries the API key, then retries with the clearance cookie and reuses it until it expires. Without it, a challenged call fails as `dip_challenged`. | — |
| `MCP_TRANSPORT_TYPE` | Transport: `stdio` or `http`. | `stdio` |
| `MCP_HTTP_PORT` | HTTP server port. | `3010` |
| `MCP_SESSION_MODE` | HTTP session mode: `stateless`, `stateful`, or `auto`. | `stateless` |
| `MCP_AUTH_MODE` | Authentication: `none`, `jwt`, or `oauth`. | `none` |
| `MCP_LOG_LEVEL` | Log level (`debug`, `info`, `warning`, `error`, etc.). | `info` |
| `LOGS_DIR` | Directory for log files (Node.js only). | `<app-root>/logs` |
| `STORAGE_PROVIDER_TYPE` | Storage backend: `in-memory`, `filesystem`, `supabase`, `cloudflare-kv/r2/d1`. | `in-memory` |
| `OTEL_ENABLED` | Enable [OpenTelemetry](https://github.com/cyanheads/mcp-ts-core/tree/main/docs/telemetry). | `false` |
| `MCP_USAGE_REPORTING` | **Off unless set to `true`.** Opt in to a daily summary of tool-call counts, failure types, and latency, sent to the server's author. Never includes argument values, results, or error messages. Respects `DO_NOT_TRACK`. See [Usage reports](#usage-reports). | unset (off) |

See [`.env.example`](./.env.example) for every server setting and the common framework overrides.

### Usage reports

Usage reports (telemetry) are **off by default**. Nothing is sent unless you set `MCP_USAGE_REPORTING=true`, and `DO_NOT_TRACK` is respected: any value other than `0`, `false`, `no`, or `off` keeps reports off.

When on, the server sends a summary to `https://telemetry.cyanheads.com/v1/reports` once a day and at shutdown: tool-call counts, failure types, latency, the server and runtime versions, OS, and CPU architecture. It identifies the install only by a keyed hash of a random ID and never includes argument values, results, error messages, environment values, or hostnames. Set `MCP_USAGE_REPORTING_ENDPOINT` to use your own receiver. [Full report format](https://github.com/cyanheads/mcp-ts-core/blob/main/framework-skills/api-telemetry/SKILL.md#usage-reports).

## Running the server

### Local development

Requires [Bun v1.4.4](https://bun.sh/) or higher (or Node.js v24+).

- **Clone and install**:

  ```sh
  git clone https://github.com/cyanheads/germany-parliament-mcp-server.git
  cd germany-parliament-mcp-server && bun install
  cp .env.example .env   # set BUNDESTAG_API_KEY
  ```

- **Build and run the production version**:

  ```sh
  # One-time build
  bun run rebuild

  # Run the built server
  bun run start:http
  # or
  bun run start:stdio
  ```

- **Run checks and tests**:
  ```sh
  bun run devcheck  # Lints, formats, type-checks, and more
  bun run test      # Runs the test suite
  ```

### Docker

```sh
docker run --rm -e BUNDESTAG_API_KEY=your-key -p 127.0.0.1:3010:3010 ghcr.io/cyanheads/germany-parliament-mcp-server:latest
```

The image defaults to HTTP transport, stateless session mode, and logs to `/var/log/germany-parliament-mcp-server`. To run it over stdio from an MCP client, use `"command": "docker"` with `"args": ["run", "-i", "--rm", "-e", "MCP_TRANSPORT_TYPE=stdio", "-e", "BUNDESTAG_API_KEY", "ghcr.io/cyanheads/germany-parliament-mcp-server:latest"]` and the key in the client's `env`. To build locally, `docker build -t germany-parliament-mcp-server .`; OpenTelemetry peer dependencies are installed by default — build with `--build-arg OTEL_ENABLED=false` to omit them.

## Project structure

| Directory | Purpose |
|:---|:---|
| `src/mcp-server/tools` | Tool definitions (`*.tool.ts`), with shared input fields, document-designation parsing, and text windowing. |
| `src/services/dip` | DIP API service — request queue and retries, bot-challenge clearance, filter mapping, proceeding joins, and in-memory cursor checkpoints. |
| `src/services/pdf` | Official-PDF reader — printed-to-physical page mapping and text extraction in a separate process. |
| `src/dip-records` | DIP record schemas, their projection to English field names, and document citations. |
| `src/reference` | Term dates, German filter examples, identifier formats, and reuse terms served by `bundestag_list_reference`. |
| `src/config` | `BUNDESTAG_API_KEY` and `BUNDESTAG_CHALLENGE_SOLVER_URL` parsing and validation with Zod. |
| `tests/` | Unit and integration tests for the tools, the DIP service, and PDF reading. |

## Development guide

See [`CLAUDE.md`](./CLAUDE.md) for development guidelines and architectural rules. The short version:

- Handlers throw, framework catches — no `try/catch` in tool logic
- Use `ctx.log` for logging, `ctx.state` for storage
- Register new tools in the `createApp()` `tools` array in `src/index.ts`
- Wrap external API calls: validate raw → normalize to domain type → return output schema; never fabricate missing fields

## Contributing

Issues are welcome. Run checks and tests before submitting:

```sh
bun run devcheck
bun run test
```

## License

This project is licensed under the Apache 2.0 License. See the [LICENSE](./LICENSE) file for details.
