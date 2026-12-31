export const AI_CRAWLERS = [
  'GPTBot',
  'OAI-SearchBot',
  'ClaudeBot',
  'PerplexityBot',
  'Google-Extended',
  'Applebot-Extended',
];

const DEFAULT_HEADERS = {
  'User-Agent': 'AIReadinessAuditBot/1.0 (+https://github.com/wei1212wei/ai-readiness-audit-actor)',
  Accept: 'text/html,text/plain,application/xhtml+xml;q=0.9,*/*;q=0.8',
};

/** Normalize a user-supplied URL string into an origin + target HTTPS URL. */
export function normalizeTargetUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) throw new Error('Empty URL');
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const u = new URL(withScheme);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${u.protocol}`);
  }
  return { url: u.toString(), origin: u.origin, pathname: u.pathname || '/' };
}

/**
 * Parse robots.txt per RFC 9309 group matching and determine whether each AI crawler is allowed
 * to fetch the given pathname (specific user-agent group takes precedence over '*').
 */
export function parseRobotsForAiCrawlers(robotsText, pathname = '/') {
  const lines = String(robotsText || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*$/, '').trim())
    .filter(Boolean);

  const groups = [];
  let currentAgents = [];
  let currentRules = [];
  let seenRule = false;

  for (const line of lines) {
    const m = /^([a-zA-Z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (seenRule && currentAgents.length > 0) {
        groups.push({ agents: currentAgents, rules: currentRules });
        currentAgents = [];
        currentRules = [];
        seenRule = false;
      }
      currentAgents.push(val.toLowerCase());
    } else if (key === 'allow' || key === 'disallow') {
      seenRule = true;
      currentRules.push({ type: key, pattern: val });
    }
  }
  if (currentAgents.length > 0) {
    groups.push({ agents: currentAgents, rules: currentRules });
  }

  function isPathAllowed(rules, targetPath) {
    let bestLen = -1;
    let allowed = true;
    for (const rule of rules) {
      if (rule.type === 'disallow' && rule.pattern === '') continue;
      if (targetPath.startsWith(rule.pattern)) {
        const len = rule.pattern.length;
        if (len > bestLen || (len === bestLen && rule.type === 'allow')) {
          bestLen = len;
          allowed = rule.type === 'allow';
        }
      }
    }
    return allowed;
  }

  const wildcardRules = groups.filter((g) => g.agents.includes('*')).flatMap((g) => g.rules);
  const crawlerAccess = {};
  for (const bot of AI_CRAWLERS) {
    const botLower = bot.toLowerCase();
    const specificRules = groups.filter((g) => g.agents.includes(botLower)).flatMap((g) => g.rules);
    const effective = specificRules.length > 0 ? specificRules : wildcardRules;
    crawlerAccess[bot] = isPathAllowed(effective, pathname);
  }
  return crawlerAccess;
}

/** Extract HTML SEO/GEO signals, OpenGraph tags, canonical link, and valid/invalid JSON-LD blocks. */
export function parseHtmlMetadata(html) {
  const src = String(html || '');
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(src);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  const descMatch =
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(src) ||
    /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(src);
  const description = descMatch ? descMatch[1].trim() : '';

  const canonicalMatch =
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i.exec(src) ||
    /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i.exec(src);
  const canonical = canonicalMatch ? canonicalMatch[1].trim() : '';

  const hasOgTitle = /<meta[^>]+property=["']og:title["'][^>]+content=["'][^"']+["']/i.test(src);
  const hasOgDesc = /<meta[^>]+property=["']og:description["'][^>]+content=["'][^"']+["']/i.test(src);
  const hasH1 = /<h1[\s>][\s\S]*?<\/h1>/i.test(src);

  const jsonLdBlocks = [...src.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  let jsonLdValidCount = 0;
  let jsonLdInvalidCount = 0;
  const schemaTypes = [];

  for (const m of jsonLdBlocks) {
    try {
      const parsed = JSON.parse(m[1].trim());
      jsonLdValidCount++;
      const items = Array.isArray(parsed) ? parsed : parsed['@graph'] ? parsed['@graph'] : [parsed];
      for (const item of items) {
        if (item && item['@type']) {
          const t = Array.isArray(item['@type']) ? item['@type'] : [item['@type']];
          schemaTypes.push(...t);
        }
      }
    } catch {
      jsonLdInvalidCount++;
    }
  }

  return {
    title,
    description,
    canonical,
    hasOgTitle,
    hasOgDesc,
    hasH1,
    jsonLdValidCount,
    jsonLdInvalidCount,
    schemaTypes: [...new Set(schemaTypes)],
  };
}

/** Score AI-Readiness from 0 to 100 and list concrete actionable recommendations. */
export function scoreAiReadiness(signals) {
  let score = 0;
  const issues = [];

  if (signals.httpStatus >= 200 && signals.httpStatus < 300) score += 15;
  else issues.push(`Homepage returned HTTP ${signals.httpStatus}`);

  if (signals.hasLlmsTxt) score += 25;
  else issues.push('Missing /llms.txt machine-readable site guide for AI agents');

  if (signals.hasLlmsFullTxt) score += 5;

  const allowedCount = Object.values(signals.aiCrawlers || {}).filter(Boolean).length;
  const totalBots = Object.keys(signals.aiCrawlers || {}).length || AI_CRAWLERS.length;
  score += Math.round((allowedCount / totalBots) * 20);
  if (allowedCount < totalBots) {
    const blocked = Object.entries(signals.aiCrawlers || {})
      .filter(([, ok]) => !ok)
      .map(([k]) => k);
    issues.push(`robots.txt blocks AI crawlers: ${blocked.join(', ')}`);
  }

  if (signals.jsonLdValidCount > 0 && signals.jsonLdInvalidCount === 0) score += 15;
  else if (signals.jsonLdInvalidCount > 0) issues.push(`Found ${signals.jsonLdInvalidCount} invalid JSON-LD block(s)`);
  else issues.push('Missing Schema.org JSON-LD structured data');

  if (signals.title && signals.description) score += 10;
  else issues.push('Missing <title> or meta description');

  if (signals.canonical && signals.hasOgTitle && signals.hasOgDesc) score += 5;
  else issues.push('Incomplete canonical or OpenGraph metadata');

  if (signals.ttfbMs !== null && signals.ttfbMs < 1500) score += 5;
  else if (signals.ttfbMs !== null) issues.push(`Slow TTFB (${signals.ttfbMs}ms > 1500ms)`);

  const grade = score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 40 ? 'D' : 'F';
  return { score, grade, issues };
}

async function safeFetchText(url, timeoutMs, fetchImpl = fetch) {
  const start = Date.now();
  try {
    const res = await fetchImpl(url, {
      headers: DEFAULT_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text, ms: Date.now() - start, finalUrl: res.url, contentType: res.headers.get('content-type') || '' };
  } catch (err) {
    return { ok: false, status: 0, text: '', ms: Date.now() - start, error: err.message, contentType: '' };
  }
}

/** Audit a single public URL end-to-end (HTML + robots.txt + llms.txt + optional llms-full.txt). */
export async function auditWebsite(rawUrl, options = {}) {
  const timeoutMs = Number(options.timeoutMs || 10000);
  const checkLlmsFull = options.checkLlmsFull !== false;
  const fetchImpl = options.fetchImpl || fetch;
  const { url, origin, pathname } = normalizeTargetUrl(rawUrl);

  const [page, robots, llms, llmsFull] = await Promise.all([
    safeFetchText(url, timeoutMs, fetchImpl),
    safeFetchText(`${origin}/robots.txt`, timeoutMs, fetchImpl),
    safeFetchText(`${origin}/llms.txt`, timeoutMs, fetchImpl),
    checkLlmsFull ? safeFetchText(`${origin}/llms-full.txt`, timeoutMs, fetchImpl) : Promise.resolve({ ok: false, status: 0, text: '' }),
  ]);

  const meta = parseHtmlMetadata(page.text);
  const aiCrawlers = robots.ok ? parseRobotsForAiCrawlers(robots.text, pathname) : Object.fromEntries(AI_CRAWLERS.map((b) => [b, true]));
  const isTextLike = (r) => r.ok && r.text.trim().length > 20 && !/^<!doctype html|^<html/i.test(r.text.trim());
  const hasLlmsTxt = isTextLike(llms);
  const hasLlmsFullTxt = isTextLike(llmsFull);

  const { score, grade, issues } = scoreAiReadiness({
    httpStatus: page.status,
    hasLlmsTxt,
    hasLlmsFullTxt,
    aiCrawlers,
    jsonLdValidCount: meta.jsonLdValidCount,
    jsonLdInvalidCount: meta.jsonLdInvalidCount,
    title: meta.title,
    description: meta.description,
    canonical: meta.canonical,
    hasOgTitle: meta.hasOgTitle,
    hasOgDesc: meta.hasOgDesc,
    ttfbMs: page.ms,
  });

  return {
    url,
    finalUrl: page.finalUrl || url,
    auditedAt: new Date().toISOString(),
    httpStatus: page.status,
    ttfbMs: page.ms,
    score,
    grade,
    hasRobotsTxt: robots.ok,
    hasLlmsTxt,
    llmsTxtBytes: hasLlmsTxt ? llms.text.length : 0,
    hasLlmsFullTxt,
    aiCrawlers,
    aiCrawlersAllowed: Object.values(aiCrawlers).filter(Boolean).length,
    title: meta.title,
    description: meta.description,
    canonical: meta.canonical,
    hasH1: meta.hasH1,
    hasOgTitle: meta.hasOgTitle,
    hasOgDesc: meta.hasOgDesc,
    jsonLdValidCount: meta.jsonLdValidCount,
    jsonLdInvalidCount: meta.jsonLdInvalidCount,
    schemaTypes: meta.schemaTypes,
    issuesCount: issues.length,
    issues,
  };
}
