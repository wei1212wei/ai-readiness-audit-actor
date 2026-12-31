import fs from 'node:fs';
import path from 'node:path';
import { auditWebsite } from './auditor.mjs';

async function loadInput() {
  const kvId = process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID;
  const token = process.env.APIFY_TOKEN;
  if (kvId && token) {
    const r = await fetch(`https://api.apify.com/v2/key-value-stores/${encodeURIComponent(kvId)}/records/INPUT?token=${encodeURIComponent(token)}`);
    if (r.ok) return r.json();
  }
  const localPaths = [
    process.env.APIFY_INPUT_FILE,
    path.resolve('storage/key_value_stores/default/INPUT.json'),
    path.resolve('INPUT.json'),
  ].filter(Boolean);
  for (const p of localPaths) {
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  return { urls: ['https://wei1212wei.github.io/'], timeoutMs: 10000, checkLlmsFull: true };
}

async function pushDatasetItem(item) {
  const dsId = process.env.APIFY_DEFAULT_DATASET_ID;
  const token = process.env.APIFY_TOKEN;
  if (dsId && token) {
    const r = await fetch(`https://api.apify.com/v2/datasets/${encodeURIComponent(dsId)}/items?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    });
    if (!r.ok) console.warn(`Dataset push warning: HTTP ${r.status}`);
  }
}

async function tryChargeEvent(eventName = 'url-audited', count = 1) {
  const runId = process.env.APIFY_ACTOR_RUN_ID;
  const token = process.env.APIFY_TOKEN;
  if (!runId || !token || process.env.APIFY_IS_AT_HOME !== '1') return;
  try {
    await fetch(`https://api.apify.com/v2/actor-runs/${encodeURIComponent(runId)}/charge?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventName, count }),
    });
  } catch {
    // Non-fatal when Actor is run on rental/free pricing rather than pay-per-event
  }
}

async function main() {
  const input = await loadInput();
  const urls = Array.isArray(input.urls) ? input.urls.slice(0, 100) : [];
  if (urls.length === 0) {
    console.error('No URLs provided in INPUT.urls');
    process.exitCode = 1;
    return;
  }

  const results = [];
  for (const rawUrl of urls) {
    try {
      const report = await auditWebsite(rawUrl, {
        timeoutMs: input.timeoutMs || 10000,
        checkLlmsFull: input.checkLlmsFull !== false,
      });
      results.push(report);
      await pushDatasetItem(report);
      await tryChargeEvent('url-audited', 1);
      console.log(`[${report.grade} ${report.score}/100] ${report.url} (llms.txt=${report.hasLlmsTxt}, jsonLd=${report.jsonLdValidCount}, bots=${report.aiCrawlersAllowed}/6)`);
    } catch (err) {
      const errRow = { url: String(rawUrl), error: err.message, score: 0, grade: 'F', issuesCount: 1, issues: [err.message] };
      results.push(errRow);
      await pushDatasetItem(errRow);
    }
  }

  if (process.env.APIFY_IS_AT_HOME !== '1') {
    console.log(JSON.stringify(results, null, 2));
  }
}

main().catch((err) => {
  console.error('Fatal:', err.message);
  process.exitCode = 1;
});
