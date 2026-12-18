const ALLOWED_ORIGINS = new Set([
  'https://t3hj.github.io',
  'https://fpl-scout-t3hj.vercel.app',
]);

const ALLOWED_PATH = /^entry\/(\d{1,10})\/(?:event\/(\d{1,2})\/picks\/|history\/)?$/;

async function fetchUpstream(url) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { accept: 'application/json', 'user-agent': 'FPL-Scout/1.0' },
      });
      clearTimeout(timer);
      if (response.status >= 500 && attempt === 0) continue;
      return response;
    } catch (error) {
      clearTimeout(timer);
      lastError = error;
      if (attempt === 1) throw lastError;
    }
  }
  throw lastError;
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return res.status(403).json({ error: 'Origin not allowed' });
  }
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  const path = typeof req.query.path === 'string' ? req.query.path : '';
  if (!ALLOWED_PATH.test(path)) {
    return res.status(400).json({ error: 'Path not allowed' });
  }

  try {
    const upstream = await fetchUpstream(`https://fantasy.premierleague.com/api/${path}`);
    const body = await upstream.text();
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    if (upstream.ok) {
      res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=30');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    return res.status(upstream.status).send(body);
  } catch (error) {
    return res.status(502).json({ error: 'Upstream request failed' });
  }
}
