# ai-readiness-audit-actor

> Zero-dependency (`0` npm packages) **Website AI-Readiness, `llms.txt`, AI-Crawler `robots.txt` & Schema.org JSON-LD Auditor** — runs standalone as a Node 18+ CLI or deploys in 1 click from GitHub onto **Apify Store** (API + MCP Pay-Per-Event Actor).

## What It Audits (0–100 AI Search / GEO Score)

For each public URL, the auditor performs fast, polite public HTTP checks (no browser, no proxy fees, zero authentication bypass):

- **`/llms.txt` & `/llms-full.txt`** presence & size (rejecting HTML 404 soft-fallback pages)
- **RFC 9309 `robots.txt` AI Crawler Matrix**: `GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`, `Applebot-Extended`
- **Schema.org JSON-LD Validation**: counts valid vs. malformed `<script type="application/ld+json">` blocks and extracts all `@type` declarations
- **Canonical, `<title>`, Meta Description, `<h1>`, OpenGraph** completeness & **TTFB** latency

## Quick Start (Standalone CLI)

```bash
node src/cli.mjs https://wei1212wei.github.io/
```

## Deploy to Apify Store (1-Click GitHub Import)

This repository includes `.actor/actor.json`, `.actor/input_schema.json`, and a slim `node:22-alpine` `Dockerfile`.

1. Open [Apify Console](https://console.apify.com/) → **Actors → Create new → Link Git repository**.
2. Paste `https://github.com/wei1212wei/ai-readiness-audit-actor`.
3. Build & set **Pay-Per-Event** monetization (`url-audited` event) so users and AI agents (via Apify MCP) can run audits on demand.

## Run Tests

```bash
node --test test/auditor.test.mjs
```
