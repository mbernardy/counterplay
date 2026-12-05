// The browser uses same-origin /api routes. Credentials are supplied by the
// operator, never embedded in the static bundle or granted by this proxy.
export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && origin !== `https://${req.headers.host}` && origin !== `http://${req.headers.host}`) {
    return res.status(403).json({ error: 'Cross-origin requests are not allowed' });
  }
  if (!process.env.RUNNER_URL) return res.status(503).json({ error: 'The campaign runner is not configured yet. The manual sandbox is available.' });
  if (!req.headers.authorization?.startsWith('Bearer ')) return res.status(401).json({ error: 'Runner token required' });
  try {
    const incoming = new URL(req.url, 'https://web');
    const target = new URL(process.env.RUNNER_URL);
    if (target.protocol !== 'https:' || target.username || target.password) throw Error('RUNNER_URL must be an HTTPS origin');
    target.pathname = incoming.pathname;
    target.search = incoming.search;
    const response = await fetch(target, {
      method: req.method,
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : JSON.stringify(req.body ?? {}),
      signal: AbortSignal.timeout(55_000),
      redirect: 'error',
    });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    return res.status(response.status).send(await response.text());
  } catch {
    return res.status(502).json({ error: 'Campaign runner unavailable' });
  }
}
