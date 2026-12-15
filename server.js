// RTS App server: static files + a small JSON API. No dependencies.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('./lib/paths');
const { openDb } = require('./lib/db');
const { createInvites, outside, gatePage } = require('./lib/invites');

const PUBLIC_DIR = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

// Fingerprint of everything in public/ (names, sizes, modified times). The page
// polls this and reloads itself when it changes, so a home-screen app updates
// without a refresh button.
let versionCache = { at: 0, value: '' };
function publicVersion() {
  if (Date.now() - versionCache.at < 2000) return versionCache.value;
  const h = crypto.createHash('sha1');
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else { const st = fs.statSync(full); h.update(`${full}|${st.size}|${st.mtimeMs}\n`); }
    }
  })(PUBLIC_DIR);
  versionCache = { at: Date.now(), value: h.digest('hex').slice(0, 12) };
  return versionCache.value;
}

function createApp({ dataDir = paths.DATA_DIR, dbPath = path.join(dataDir, 'rts.db') } = {}) {
  const logDir = path.join(dataDir, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const db = openDb(dbPath);
  const started = Date.now();
  const invites = createInvites(db);

  function log(msg) {
    const line = `${new Date().toISOString()} ${msg}\n`;
    try { fs.appendFileSync(path.join(logDir, 'server.log'), line); } catch {}
    if (process.env.NODE_ENV !== 'test') process.stdout.write(line);
  }

  function json(res, code, body) {
    res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');

    // Visitors from the public link need an invite code; nothing else is served to them.
    const out = outside(req);
    let guest = null;
    if (out) {
      const pass = invites.check(req, url);
      if (!pass.ok || url.pathname.startsWith('/api/invites') || url.pathname === '/invites.html' || url.pathname === '/invite-preview') {
        const page = pass.ok ? null : gatePage(pass);
        const wantsPage = req.method === 'GET' && (url.pathname === '/' || url.pathname.endsWith('.html'));
        if (page && wantsPage) { res.writeHead(pass.blocked ? 429 : 401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(page); }
        return json(res, pass.ok ? 403 : 401, { error: pass.ok ? 'forbidden' : 'invite needed' });
      }
      if (pass.fresh) res.setHeader('set-cookie', invites.cookie(pass.code));
      guest = { code: pass.code, name: pass.name };
    }
    const readBody = done => { let body = ''; req.on('data', c => { body += c; if (body.length > 6000) req.destroy(); });
      req.on('end', () => { let b; try { b = JSON.parse(body); } catch { return json(res, 400, { error: 'bad request' }); } done(b); }); };
    const everything = () => ({ invites: invites.list(), feedback: invites.feedback() });

    // Feedback from the game: stored against the guest's invite (or as Ben's own).
    if (url.pathname === '/api/feedback') {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      return readBody(b => { const why = invites.addFeedback(guest, b); if (why) return json(res, 400, { error: why }); log(`feedback from ${guest ? guest.name : 'own device'}`); json(res, 200, { ok: true }); });
    }
    // The landing page as a guest sees it, for Ben to look at (?state=blank|wrong; default a good link).
    if (url.pathname === '/invite-preview') {
      const st = url.searchParams.get('state');
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(gatePage({ preview: true, wrong: st === 'wrong', welcome: st ? null : { name: url.searchParams.get('name') || 'Tom', code: 'ABCD-2345' } }));
    }

    // Managing invites: only from Ben's own devices, never from the public link.
    if (url.pathname === '/api/invites') {
      if (req.method === 'GET') return json(res, 200, everything());
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      return readBody(b => {
        if (b.add) { const made = invites.add(b.add); if (!made) return json(res, 400, { error: 'name needed' }); log(`invite made for ${made.name}`); }
        else if (b.remove) { if (!invites.remove(b.remove)) return json(res, 404, { error: 'switch it off first' }); log('invite deleted'); }
        else if (b.forget) { if (!invites.removeFeedback(b.forget)) return json(res, 404, { error: 'no such note' }); }
        else if (b.code) { if (!invites.setRevoked(b.code, !!b.revoked)) return json(res, 404, { error: 'no such code' }); log(`invite ${b.revoked ? 'switched off' : 'switched on'}`); }
        else return json(res, 400, { error: 'bad request' });
        json(res, 200, everything());
      });
    }
    if (url.pathname === '/health') {
      try {
        const v = db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get();
        return json(res, 200, {
          ok: true, schemaVersion: Number(v.value),
          uptimeSeconds: Math.round((Date.now() - started) / 1000),
          memoryMB: Math.round(process.memoryUsage().rss / 1048576),
        });
      } catch (e) {
        log(`health check failed: ${e.message}`);
        return json(res, 500, { ok: false, error: e.message });
      }
    }
    if (url.pathname === '/version') return json(res, 200, { version: publicVersion() });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method not allowed' });

    // Static files. Names are matched exactly (case-sensitive) on every platform.
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.join(PUBLIC_DIR, rel);
    if (!file.startsWith(PUBLIC_DIR + path.sep)) return json(res, 403, { error: 'forbidden' });
    fs.readFile(file, (err, buf) => {
      if (err) return json(res, 404, { error: 'not found' });
      // iPhones only play a film if the server can hand over a slice of it ("bytes=a-b").
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m && (m[1] || m[2])) {
        const end = m[1] ? Math.min(m[2] ? Number(m[2]) : buf.length - 1, buf.length - 1) : buf.length - 1;
        const start = m[1] ? Number(m[1]) : Math.max(0, buf.length - Number(m[2]));
        if (start > end) { res.writeHead(416, { 'content-range': `bytes */${buf.length}` }); return res.end(); }
        res.writeHead(206, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache',
          'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${buf.length}`, 'content-length': end - start + 1 });
        return res.end(buf.subarray(start, end + 1));
      }
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      res.end(req.method === 'HEAD' ? undefined : buf);
    });
  });

  return { server, db, log, close() { server.close(); db.close(); } };
}

if (require.main === module) {
  const app = createApp();
  app.server.listen(paths.PORT, () => app.log(`listening on :${paths.PORT}, data in ${paths.DATA_DIR}`));
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { app.log(`stopping (${sig})`); app.close(); process.exit(0); });
}

module.exports = { createApp };
