// Cloudflare Worker for ezzini.me
// - Serves the static site from ./dist (Workers static assets).
// - /api/* is the dashboard backend: it verifies the Cloudflare Access login,
//   then commits edited files to GitHub. Workers Builds rebuilds the site on each push.
//
// Settings (wrangler.jsonc "vars"): GITHUB_REPO, GITHUB_BRANCH, OWNER_EMAIL, ACCESS_TEAM_DOMAIN, ACCESS_AUD
// Secret (npx wrangler secret put GITHUB_TOKEN): fine-grained token with "Contents: read and write" on the repo only.

const ALLOWED = [/^data\/[a-z-]+\.json$/, /^public\/img\/[\w.-]+\.(jpe?g|png|webp)$/, /^public\/cv\.pdf$/];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    const user = await verifyAccess(req, env);
    if (!user) return json({ error: 'Not signed in through Cloudflare Access' }, 401);
    if (user.toLowerCase() !== env.OWNER_EMAIL.toLowerCase()) return json({ error: 'Not allowed' }, 403);

    if (url.pathname === '/api/status' && req.method === 'GET')
      return json({ ok: true, user, repo: env.GITHUB_REPO, branch: env.GITHUB_BRANCH });

    if (url.pathname === '/api/content' && req.method === 'PUT') {
      const { path, content, base64, message } = await req.json();
      if (!ALLOWED.some(r => r.test(path || ''))) return json({ error: 'Path not allowed' }, 400);
      if (path.endsWith('.json')) { try { JSON.parse(content); } catch { return json({ error: 'Invalid JSON' }, 400); } }
      const b64 = base64 ?? toB64(content);
      if (b64.length > 8_000_000) return json({ error: 'File too large' }, 413);
      const res = await commit(env, path, b64, message || `Update ${path} from dashboard`, user);
      return json(res, res.ok ? 200 : 502);
    }
    return json({ error: 'Not found' }, 404);
  }
};

async function commit(env, path, b64, message, user) {
  const api = `https://api.github.com/repos/${env.GITHUB_REPO}/contents/${path}`;
  const headers = { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'ezzini-dashboard' };
  const cur = await fetch(`${api}?ref=${env.GITHUB_BRANCH}`, { headers });
  const sha = cur.ok ? (await cur.json()).sha : undefined;
  const r = await fetch(api, { method: 'PUT', headers, body: JSON.stringify({ message, content: b64, sha, branch: env.GITHUB_BRANCH, committer: { name: 'ezzini.me dashboard', email: user } }) });
  return r.ok ? { ok: true } : { ok: false, status: r.status, detail: (await r.text()).slice(0, 300) };
}

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const toB64 = s => { const b = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(bin); };
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));

// Verify the Cf-Access-Jwt-Assertion header against your Access team's public keys.
let certs = null, certsAt = 0;
async function verifyAccess(req, env) {
  const token = req.headers.get('cf-access-jwt-assertion');
  if (!token) return null;
  const [h, p, s] = token.split('.');
  const header = JSON.parse(new TextDecoder().decode(b64url(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64url(p)));
  if (Date.now() - certsAt > 3600_000 || !certs) {
    certs = (await (await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`)).json()).keys;
    certsAt = Date.now();
  }
  const jwk = certs.find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  const aud = [].concat(payload.aud);
  if (!ok || payload.exp * 1000 < Date.now() || !aud.includes(env.ACCESS_AUD)) return null;
  return payload.email || null;
}
