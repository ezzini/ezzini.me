// Gym · ezzini.me backend (Cloudflare Worker)
//   /api/me            who is signed in
//   /api/sync          two-way sync of records with D1
//   /api/photo/:id     private progress photos in R2 (PUT / GET)
//   /api/ai            AI coach: Workers AI by default, Claude if ANTHROPIC_API_KEY is set
// Everything else is the static app in ./public.
// The whole hostname sits behind Cloudflare Access; this Worker verifies the Access token too.

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);

    const user = await identify(req, env, url);
    if (!user) return json({ error: 'Sign in through Cloudflare Access' }, 401);
    if (user.toLowerCase() !== String(env.OWNER_EMAIL).toLowerCase()) return json({ error: 'Not allowed' }, 403);

    try {
      if (url.pathname === '/api/me') return json({ user });
      if (url.pathname === '/api/sync' && req.method === 'POST') return json(await sync(env, await req.json()));
      const ph = url.pathname.match(/^\/api\/photo\/([\w-]{3,64})$/);
      if (ph) return photo(env, req, ph[1]);
      if (url.pathname === '/api/ai' && req.method === 'POST') return json(await coach(env, await req.json()));
      return json({ error: 'Not found' }, 404);
    } catch (e) {
      return json({ error: String(e.message || e).slice(0, 200) }, 500);
    }
  }
};

// ---------- sync ----------
async function sync(env, { since = 0, changes = [] }) {
  const now = Date.now();
  const stmt = env.DB.prepare(`INSERT INTO records (id, kind, u, del, d, server_u) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
    ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, u = excluded.u, del = excluded.del, d = excluded.d, server_u = excluded.server_u
    WHERE excluded.u > records.u`);
  const ok = changes.filter(c => c && typeof c.id === 'string' && c.id.length <= 80 && typeof c.kind === 'string' && Number.isFinite(c.u));
  for (let i = 0; i < ok.length; i += 50)
    await env.DB.batch(ok.slice(i, i + 50).map(c => stmt.bind(c.id, c.kind, c.u, c.del ? 1 : 0, JSON.stringify(c.d ?? {}), now)));
  // remove photo files for deleted photo records
  for (const c of ok) if (c.kind === 'photo' && c.del) await env.PHOTOS.delete(`photos/${c.id}`);
  const { results } = await env.DB.prepare('SELECT id, kind, u, del, d FROM records WHERE server_u > ?1').bind(since).all();
  return { now, changes: results.map(r => ({ id: r.id, kind: r.kind, u: r.u, del: !!r.del, d: JSON.parse(r.d) })) };
}

// ---------- photos ----------
async function photo(env, req, id) {
  const key = `photos/${id}`;
  if (req.method === 'PUT') {
    const len = Number(req.headers.get('content-length') || 0);
    if (len > 15_000_000) return json({ error: 'Photo too large' }, 413);
    await env.PHOTOS.put(key, req.body, { httpMetadata: { contentType: req.headers.get('content-type') || 'image/jpeg' } });
    return json({ ok: true });
  }
  if (req.method === 'GET') {
    const obj = await env.PHOTOS.get(key);
    if (!obj) return json({ error: 'Not found' }, 404);
    return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType || 'image/jpeg', 'cache-control': 'private, max-age=31536000' } });
  }
  return json({ error: 'Method not allowed' }, 405);
}

// ---------- AI coach ----------
const SYSTEM = `You are an experienced, evidence-based strength coach inside a personal workout app.
Be specific and practical. Use the user's own numbers. Keep answers short: plain sentences and short lists, no markdown headings.
Never give medical diagnoses; if the user mentions pain or injury, advise seeing a professional and suggest safe alternatives.
Always reply with ONE JSON object and nothing else:
{"text": "<your message to the user>", "plan": null}
When asked to create or change a plan, fill "plan" with:
{"name": "...", "notes": "progression rule and how to run the plan", "days": [{"name": "Push", "items": [{"exercise": "Bench press", "sets": 4, "reps": "6-8", "weight": "70", "rest": 150}]}]}
Use exercise names from the provided list where possible. "weight" is a suggested starting load in the user's unit based on their history, or "" if unknown. "rest" is in seconds.
For a changed plan, return the complete updated plan, not only the changes, and say in "text" what you changed and why.`;

async function coach(env, { task = 'ask', prompt = '', context = '', exercises = [] }) {
  const wantsPlan = task === 'plan' || task === 'adjust';
  const user = `Task: ${task}${wantsPlan ? ' (return a full plan in "plan")' : ' (set "plan" to null)'}
Request: ${String(prompt).slice(0, 2000)}

My training data:
${String(context).slice(0, 7000)}

Exercise names available: ${exercises.slice(0, 120).join(', ')}`;

  let raw;
  if (env.ANTHROPIC_API_KEY) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: env.CLAUDE_MODEL || 'claude-sonnet-5-5', max_tokens: 3000, system: SYSTEM, messages: [{ role: 'user', content: user }] })
    });
    if (!r.ok) throw new Error(`Claude API ${r.status}`);
    raw = (await r.json()).content?.map(c => c.text || '').join('') || '';
  } else {
    const out = await env.AI.run(env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
      messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
      response_format: { type: 'json_object' }, max_tokens: 3000, temperature: 0.4
    });
    raw = typeof out.response === 'string' ? out.response : JSON.stringify(out.response ?? out);
  }
  const j = parseJson(raw);
  if (!j) return { text: raw.slice(0, 4000), plan: null };
  return { text: String(j.text || ''), plan: wantsPlan && j.plan && Array.isArray(j.plan.days) ? j.plan : null };
}
function parseJson(s) {
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch {} }
  return null;
}

// ---------- auth ----------
async function identify(req, env, url) {
  // local development only: `wrangler dev` on localhost with DEV_USER in .dev.vars
  if (env.DEV_USER && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) return env.DEV_USER;
  return verifyAccess(req, env);
}
const b64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
let certs = null, certsAt = 0;
async function verifyAccess(req, env) {
  const token = req.headers.get('cf-access-jwt-assertion');
  if (!token) return null;
  try {
    const [h, p, s] = token.split('.');
    const header = JSON.parse(new TextDecoder().decode(b64url(h)));
    const payload = JSON.parse(new TextDecoder().decode(b64url(p)));
    if (!certs || Date.now() - certsAt > 3600_000) {
      certs = (await (await fetch(`https://${env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`)).json()).keys; certsAt = Date.now();
    }
    const jwk = certs.find(k => k.kid === header.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
    if (!ok || payload.exp * 1000 < Date.now() || ![].concat(payload.aud).includes(env.ACCESS_AUD)) return null;
    return payload.email || null;
  } catch { return null; }
}
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
