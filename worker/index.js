// Art from Heart admin API (Cloudflare Worker).
// Logs the artist in, then saves pictures and data.json straight into the GitHub repo,
// which updates the live GitHub Pages site. Secrets live in Cloudflare, never in the repo.
//
// Secrets (wrangler secret put ...): GITHUB_TOKEN, ADMIN_HASH, SESSION_SECRET, RESEND_API_KEY, CONTACT_TO
// Vars (wrangler.toml):               GH_REPO, GH_BRANCH, ADMIN_USER, ALLOWED_ORIGIN

const enc = new TextEncoder();
const ACCENTS = ['lagoon', 'reef', 'tide', 'deep', 'abyss', 'coral', 'terracotta', 'gold'];
const RESERVED = ['top', 'hall', 'message', 'gallery', 'about', 'contact', 'room', 'modal', 'scene', 'nav', 'dots', 'admin', 'img', 'c', 'worker'];
const KEY_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const FILE_RE = /^[A-Za-z0-9._-]{1,120}\.(jpg|jpeg|png|webp)$/;
const ID_RE = /^[A-Za-z0-9._-]{1,120}$/;
const SESSION_SECONDS = 12 * 3600;
const MAX_UPLOAD = 4 * 1024 * 1024;
const MAILS = new Map(); // contact form: per-IP brake
const TOPICS = ['I would like to buy an original', 'I would like to commission a painting', 'Exhibition or collaboration', 'Just saying hello'];
const FAILS = new Map(); // per-isolate brake on guessing; the slow password hash is the real defence

// ---------- small helpers ----------
const b64u = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromHex = (h) => Uint8Array.from(h.match(/../g).map((x) => parseInt(x, 16)));
function toB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
function same(a, b) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}
async function checkPassword(password, stored) {
  const [kind, it, salt, hash] = (stored || '').split('$');
  if (kind !== 'pbkdf2' || !it || !salt || !hash) return false;
  const got = await pbkdf2(password, fromHex(salt), parseInt(it, 10));
  return same([...got].map((b) => b.toString(16).padStart(2, '0')).join(''), hash);
}
async function hmac(secret, text) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(text)));
}
async function makeToken(env, user) {
  const payload = b64u(enc.encode(JSON.stringify({ u: user, e: Math.floor(Date.now() / 1000) + SESSION_SECONDS })));
  return payload + '.' + (await hmac(env.SESSION_SECRET, payload));
}
async function readToken(env, req) {
  const m = /^Bearer (.+)$/.exec(req.headers.get('Authorization') || '');
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig || !same(sig, await hmac(env.SESSION_SECRET, payload))) return null;
  try {
    const p = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return p.e > Date.now() / 1000 && p.u === env.ADMIN_USER ? p : null;
  } catch (e) { return null; }
}

// ---------- GitHub ----------
async function gh(env, path, opts = {}) {
  const r = await fetch('https://api.github.com/repos/' + env.GH_REPO + path, {
    ...opts,
    headers: {
      Authorization: 'Bearer ' + env.GITHUB_TOKEN, 'User-Agent': 'art-from-heart-admin',
      Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}),
    },
  });
  if (!r.ok) {
    const t = await r.text();
    throw new HttpError(r.status === 409 || r.status === 422 ? 409 : 502, 'GitHub said ' + r.status + (t ? ': ' + t.slice(0, 160) : ''));
  }
  return r;
}
async function headState(env) {
  const ref = await (await gh(env, '/git/ref/heads/' + env.GH_BRANCH)).json();
  const commit = await (await gh(env, '/git/commits/' + ref.object.sha)).json();
  return { commit: ref.object.sha, tree: commit.tree.sha };
}

// ---------- validation (same rules as the local admin server) ----------
const clean = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');
function validate(d, files) {
  if (!d || !Array.isArray(d.categories) || d.categories.length > 200) throw new HttpError(400, 'bad structure');
  const seen = new Set(), out = [];
  for (const c of d.categories) {
    const key = c.key || '';
    if (!KEY_RE.test(key) || RESERVED.includes(key) || seen.has(key)) throw new HttpError(400, 'bad or duplicate category key: ' + key);
    seen.add(key);
    const banner = c.banner || '';
    if (banner && !(FILE_RE.test(banner) && files.has(banner))) throw new HttpError(400, 'banner image missing: ' + banner);
    const accent = c.accent || 'lagoon';
    if (!ACCENTS.includes(accent)) throw new HttpError(400, 'bad accent');
    const items = [], ids = new Set();
    for (const it of c.items || []) {
      if (!ID_RE.test(it.id || '') || ids.has(it.id) || !FILE_RE.test(it.f || '') || !files.has(it.f)) throw new HttpError(400, 'bad artwork ' + it.id);
      ids.add(it.id);
      items.push({ id: it.id, f: it.f, t: clean(it.t, 120), d: clean(it.d, 2000), m: clean(it.m, 120), y: clean(it.y, 40), s: clean(it.s, 60), w: parseInt(it.w, 10) || 0, h: parseInt(it.h, 10) || 0 });
    }
    out.push({ key, title: clean(c.title, 100) || key, tag: clean(c.tag, 160), desc: clean(c.desc, 4000), type: clean(c.type, 160), date: clean(c.date, 80), place: clean(c.place, 120), form: clean(c.form, 20), accent, banner, visible: !!c.visible, items });
  }
  return { version: 1, categories: out };
}

// ---------- routes ----------
async function login(env, req, ip) {
  const f = FAILS.get(ip) || { n: 0, until: 0 };
  if (f.until > Date.now()) throw new HttpError(429, 'Too many tries. Wait a minute and try again.');
  const b = await req.json().catch(() => ({}));
  const okUser = same(String(b.username || ''), env.ADMIN_USER);
  const okPass = await checkPassword(String(b.password || ''), env.ADMIN_HASH);
  if (okUser && okPass) { FAILS.delete(ip); return { ok: true, token: await makeToken(env, env.ADMIN_USER) }; }
  f.n += 1; if (f.n >= 5) { f.until = Date.now() + 60000; f.n = 0; } FAILS.set(ip, f);
  await sleep(800);
  throw new HttpError(401, 'Wrong username or password.');
}

async function getData(env) {
  const r = await gh(env, '/contents/data.json?ref=' + encodeURIComponent(env.GH_BRANCH), { headers: { Accept: 'application/vnd.github.raw+json' } });
  return JSON.parse(await r.text());
}

async function upload(env, req, url) {
  const kind = url.searchParams.get('kind') || 'art';
  if (kind !== 'art' && kind !== 'banner') throw new HttpError(400, 'bad kind');
  const w = parseInt(url.searchParams.get('w'), 10), h = parseInt(url.searchParams.get('h'), 10);
  if (!(w > 0 && w <= 8000 && h > 0 && h <= 8000)) throw new HttpError(400, 'bad size');
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length > MAX_UPLOAD) throw new HttpError(413, 'Picture too large after resizing.');
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) throw new HttpError(400, 'Expected a JPEG picture.');
  const rnd = [...crypto.getRandomValues(new Uint8Array(2))].map((x) => x.toString(16).padStart(2, '0')).join('');
  const stem = (kind === 'banner' ? 'b-' : 'u-') + Math.floor(Date.now() / 1000) + '-' + rnd;
  await gh(env, '/contents/img/' + stem + '.jpg', { method: 'PUT', body: JSON.stringify({ message: 'Add picture ' + stem, content: toB64(bytes), branch: env.GH_BRANCH }) });
  return { id: stem, f: stem + '.jpg', w, h };
}

async function saveData(env, req) {
  const head = await headState(env);
  const tree = await (await gh(env, '/git/trees/' + head.commit + '?recursive=1')).json();
  const files = new Set(tree.tree.filter((e) => e.type === 'blob' && e.path.startsWith('img/')).map((e) => e.path.slice(4)));
  const data = validate(await req.json().catch(() => null), files);
  const used = new Set();
  data.categories.forEach((c) => { used.add(c.banner); c.items.forEach((i) => used.add(i.f)); });
  const entries = [{ path: 'data.json', mode: '100644', type: 'blob', content: JSON.stringify(data, null, 1) }];
  let removed = 0;
  for (const f of files) if ((f.startsWith('u-') || f.startsWith('b-')) && !used.has(f)) { entries.push({ path: 'img/' + f, mode: '100644', type: 'blob', sha: null }); removed++; }
  const nt = await (await gh(env, '/git/trees', { method: 'POST', body: JSON.stringify({ base_tree: head.tree, tree: entries }) })).json();
  const nc = await (await gh(env, '/git/commits', { method: 'POST', body: JSON.stringify({ message: 'Update gallery from admin', tree: nt.sha, parents: [head.commit] }) })).json();
  await gh(env, '/git/refs/heads/' + env.GH_BRANCH, { method: 'PATCH', body: JSON.stringify({ sha: nc.sha }) });
  return { ok: true, removed };
}

async function contact(env, req, ip) {
  const now = Date.now(), recent = (MAILS.get(ip) || []).filter((t) => now - t < 600000);
  if (recent.length >= 3) throw new HttpError(429, 'Too many messages just now. Please try again in a few minutes.');
  const b = await req.json().catch(() => ({}));
  if (b.hp) return { ok: true }; // hidden field filled in: a bot. Pretend it worked.
  const message = clean(b.message, 1500), name = clean(b.name, 80), email = clean(b.email, 120);
  const topic = TOPICS.includes(b.topic) ? b.topic : 'Hello';
  if (message.length < 5) throw new HttpError(400, 'Please write a few words.');
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(email)) throw new HttpError(400, 'Please add an email address so Murli can reply.');
  recent.push(now); MAILS.set(ip, recent);
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Art from Heart <onboarding@resend.dev>', to: [env.CONTACT_TO], reply_to: email,
      subject: 'Art from Heart: ' + topic, text: 'From: ' + (name || '(no name)') + ' <' + email + '>\nAbout: ' + topic + '\n\n' + message + '\n\n(Sent from the website postcard. Reply to answer them directly.)' }),
  });
  if (!r.ok) {
    let why = ''; try { why = (await r.json()).message || ''; } catch (e) {}
    console.log('resend failed', r.status, why);
    throw new HttpError(502, 'Could not send just now' + (why ? ' (' + why.slice(0, 140) + ')' : '') + '.');
  }
  return { ok: true };
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin');
    const cors = {
      'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN, 'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', 'Access-Control-Max-Age': '600',
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    };
    const send = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (origin && origin !== env.ALLOWED_ORIGIN) return send(403, { error: 'bad origin' });
    const url = new URL(req.url), route = req.method + ' ' + url.pathname;
    try {
      if (route === 'POST /api/login') return send(200, await login(env, req, req.headers.get('CF-Connecting-IP') || 'x'));
      if (route === 'POST /api/contact') return send(200, await contact(env, req, req.headers.get('CF-Connecting-IP') || 'x'));
      if (!(await readToken(env, req))) return send(401, { error: 'login required' });
      if (route === 'GET /api/me') return send(200, { user: env.ADMIN_USER, mode: 'online' });
      if (route === 'POST /api/logout') return send(200, { ok: true });
      if (route === 'GET /api/data') return send(200, await getData(env));
      if (route === 'PUT /api/data') return send(200, await saveData(env, req));
      if (route === 'POST /api/upload') return send(200, await upload(env, req, url));
      if (route === 'POST /api/password') return send(400, { error: 'The online password is changed in Cloudflare (see worker/SETUP.md).' });
      return send(404, { error: 'not found' });
    } catch (e) {
      if (e instanceof HttpError) return send(e.status, { error: e.message });
      return send(500, { error: 'server error' });
    }
  },
};
