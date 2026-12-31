import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditWebsite,
  normalizeTargetUrl,
  parseHtmlMetadata,
  parseRobotsForAiCrawlers,
  scoreAiReadiness,
} from '../src/auditor.mjs';

test('normalizeTargetUrl prepends https and rejects non-http schemes', () => {
  const res = normalizeTargetUrl('example.com/docs');
  assert.equal(res.origin, 'https://example.com');
  assert.equal(res.pathname, '/docs');
  assert.throws(() => normalizeTargetUrl('javascript:alert(1)'));
});

test('parseRobotsForAiCrawlers gives specific user-agent precedence over wildcard', () => {
  const robots = `
User-agent: *
Allow: /

User-agent: GPTBot
Disallow: /

User-agent: ClaudeBot
Disallow: /private/
Allow: /
`;
  const access = parseRobotsForAiCrawlers(robots, '/');
  assert.equal(access.GPTBot, false);
  assert.equal(access.ClaudeBot, true);
  assert.equal(access.PerplexityBot, true);
});

test('parseHtmlMetadata extracts canonical, OG, and counts valid vs invalid JSON-LD', () => {
  const html = `<!doctype html><html><head>
    <title>Demo Site</title>
    <meta name="description" content="Fast local tools" />
    <link rel="canonical" href="https://demo.example/" />
    <meta property="og:title" content="Demo Site" />
    <meta property="og:description" content="Fast local tools" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebApplication","name":"Demo"}</script>
    <script type="application/ld+json">{ invalid json }</script>
  </head><body><h1>Hello</h1></body></html>`;
  const meta = parseHtmlMetadata(html);
  assert.equal(meta.title, 'Demo Site');
  assert.equal(meta.canonical, 'https://demo.example/');
  assert.equal(meta.jsonLdValidCount, 1);
  assert.equal(meta.jsonLdInvalidCount, 1);
  assert.deepEqual(meta.schemaTypes, ['WebApplication']);
});

test('auditWebsite produces Grade A (100/100) for fully AI-ready mock site', async () => {
  const mockFetch = async (url) => {
    if (url.endsWith('/robots.txt')) {
      return { ok: true, status: 200, url, headers: new Headers(), text: async () => 'User-agent: *\nAllow: /\n' };
    }
    if (url.endsWith('/llms.txt') || url.endsWith('/llms-full.txt')) {
      return { ok: true, status: 200, url, headers: new Headers(), text: async () => '# Demo Site\n> Machine-readable guide for LLMs and agents.\n' };
    }
    return {
      ok: true,
      status: 200,
      url,
      headers: new Headers({ 'content-type': 'text/html' }),
      text: async () => `<!doctype html><html><head><title>Demo</title><meta name="description" content="Desc" /><link rel="canonical" href="https://demo.test/" /><meta property="og:title" content="Demo" /><meta property="og:description" content="Desc" /><script type="application/ld+json">{"@type":"WebSite","name":"Demo"}</script></head><body><h1>Demo</h1></body></html>`,
    };
  };

  const report = await auditWebsite('https://demo.test/', { fetchImpl: mockFetch });
  assert.equal(report.score, 100);
  assert.equal(report.grade, 'A');
  assert.equal(report.hasLlmsTxt, true);
  assert.equal(report.hasLlmsFullTxt, true);
  assert.equal(report.aiCrawlersAllowed, 6);
  assert.equal(report.issuesCount, 0);
});

test('scoreAiReadiness penalizes missing llms.txt and blocked AI crawlers', () => {
  const res = scoreAiReadiness({
    httpStatus: 200,
    hasLlmsTxt: false,
    hasLlmsFullTxt: false,
    aiCrawlers: { GPTBot: false, 'OAI-SearchBot': false, ClaudeBot: false, PerplexityBot: true, 'Google-Extended': true, 'Applebot-Extended': true },
    jsonLdValidCount: 0,
    jsonLdInvalidCount: 0,
    title: 'Site',
    description: '',
    canonical: '',
    hasOgTitle: false,
    hasOgDesc: false,
    ttfbMs: 400,
  });
  assert.equal(res.grade, 'F');
  assert.ok(res.issues.length >= 4);
});
