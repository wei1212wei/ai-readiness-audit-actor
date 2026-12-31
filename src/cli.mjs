#!/usr/bin/env node
import { auditWebsite } from './auditor.mjs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('-'));
if (args.length === 0) {
  console.log('Usage: node src/cli.mjs <url1> [url2 ...]');
  process.exit(0);
}

const results = [];
for (const u of args) {
  results.push(await auditWebsite(u));
}
console.log(JSON.stringify(results.length === 1 ? results[0] : results, null, 2));
