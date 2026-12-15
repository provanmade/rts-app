// Invite codes. Anyone arriving through the public link (Tailscale Funnel) needs
// one; Ben's own devices on his tailnet, and the mini itself, do not.
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
const COOKIE = 'rts_invite';
const KINDS = ['bug', 'confusing', 'balance', 'idea', 'other'];
const clean = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
const pretty = c => c.slice(0, 4) + '-' + c.slice(4);

// True for a request that came in from the open internet. Tailscale marks Funnel
// traffic, and marks tailnet traffic with who it is (it strips both headers from
// what a visitor sends). Anything else that was proxied counts as outside.
function outside(req) {
  const h = req.headers;
  if (h['tailscale-funnel-request']) return true;
  if (h['tailscale-user-login']) return false;
  return !!(h['x-forwarded-for'] || h['x-forwarded-host']);
}

function createInvites(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS invites (
    code TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL,
    last_seen TEXT, visits INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0)`);
  db.exec(`CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY, code TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL,
    build TEXT, device TEXT, created_at TEXT NOT NULL)`);
  const get = db.prepare('SELECT * FROM invites WHERE code = ?');
  const seen = db.prepare('UPDATE invites SET last_seen = ?, visits = visits + 1 WHERE code = ?');
  const touched = new Map();    // code -> last time written, so a page load is one visit
  const misses = new Map();     // address -> [times of wrong codes]

  return {
    list: () => db.prepare('SELECT * FROM invites ORDER BY created_at').all().map(r => ({ ...r, code: pretty(r.code) })),
    add(name) {
      name = String(name || '').trim().slice(0, 40);
      if (!name) return null;
      let code;
      do { code = Array.from(crypto.randomBytes(8), b => ALPHABET[b % ALPHABET.length]).join(''); } while (get.get(code));
      db.prepare('INSERT INTO invites (code, name, created_at) VALUES (?, ?, ?)').run(code, name, new Date().toISOString());
      return { code: pretty(code), name };
    },
    setRevoked: (code, on) => db.prepare('UPDATE invites SET revoked = ? WHERE code = ?').run(on ? 1 : 0, clean(code)).changes > 0,
    feedback: () => db.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT 500').all().map(r => ({ ...r, code: r.code ? pretty(r.code) : null })),
    // who: { code, name } of the guest, or null for one of Ben's own devices
    addFeedback(who, b) {
      const kind = KINDS.includes(b.kind) ? b.kind : 'other';
      const text = String(b.text || '').trim().slice(0, 2000);
      if (!text) return 'Write a few words first.';
      const day = new Date(Date.now() - 86400000).toISOString();
      if (who && db.prepare('SELECT COUNT(*) n FROM feedback WHERE code = ? AND created_at > ?').get(who.code, day).n >= 40) return 'That is a lot for one day. Try again tomorrow.';
      db.prepare('INSERT INTO feedback (code, name, kind, text, build, device, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(who ? who.code : null, who ? who.name : 'Ben (own device)', kind, text, String(b.build || '').slice(0, 40), String(b.device || '').slice(0, 80), new Date().toISOString());
      return null;
    },
    removeFeedback: id => db.prepare('DELETE FROM feedback WHERE id = ?').run(Number(id)).changes > 0,
    remove: code => db.prepare('DELETE FROM invites WHERE code = ? AND revoked = 1').run(clean(code)).changes > 0,
    // Returns { ok, code?, fresh?, blocked? } for a request from outside.
    check(req, url) {
      const who = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const now = Date.now();
      const bad = (misses.get(who) || []).filter(t => now - t < 600000);
      if (bad.length >= 10) return { ok: false, blocked: true };
      const typed = clean(url.searchParams.get('invite'));
      const kept = clean((/(?:^|;\s*)rts_invite=([^;]+)/.exec(req.headers.cookie || '') || [])[1]);
      const go = url.searchParams.has('go') || url.pathname !== '/';
      for (const code of [kept, typed]) {
        const row = code && get.get(code);
        if (row && !row.revoked) {
          if (code !== kept && !go) return { ok: false, welcome: { name: row.name, code: pretty(code) } };
          if (now - (touched.get(code) || 0) > 600000) { touched.set(code, now); seen.run(new Date().toISOString(), code); }
          return { ok: true, code, name: row.name, fresh: code !== kept };
        }
      }
      if (typed && !get.get(typed)) { bad.push(now); misses.set(who, bad); if (misses.size > 5000) misses.clear(); }
      return { ok: false, wrong: !!typed };
    },
    cookie: code => `${COOKIE}=${code}; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax`,
  };
}

const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// What a guest sees before they are let in. state: { welcome: { name, code } } for a good
// link, { wrong }, { blocked }, or nothing; preview: true makes the button do nothing.
function gatePage(state) {
  const w = state.welcome;
  const warn = state.blocked ? 'Too many wrong codes. Try again in ten minutes.' : state.wrong ? 'That code was not recognised. Check it and try again.' : '';
  const lead = w ? `Welcome, ${esc(w.name)}. Your invite code is in.` : 'This game is invite only. Enter your invite code to play.';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#11151c">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Reclaim">
<title>Reclaim</title><style>
html{background:#0d1016}
body{margin:0;min-height:100vh;min-height:100dvh;background:#0d1016;color:#e8ecf1;font:16px/1.45 "Avenir Next",system-ui,sans-serif;display:flex;flex-direction:column;align-items:center}
main{width:min(380px,88vw);padding:38px 0 10px;flex:1}
h1{font:700 60px/1 "DIN Condensed","Avenir Next Condensed","Arial Narrow",sans-serif;letter-spacing:7px;margin:0;text-align:center}
.tag{text-align:center;color:#b3552e;font:600 13px "Avenir Next Condensed","Arial Narrow",sans-serif;letter-spacing:3px;text-transform:uppercase;margin:2px 0 22px}
.lead{text-align:center;margin:0 0 14px;color:#c9d1dc}
.warn{text-align:center;margin:0 0 14px;color:#f0a35c}
input,button{width:100%;box-sizing:border-box;font:inherit;font-size:21px;padding:14px;border-radius:5px}
input{background:#161c26;color:#e8ecf1;border:1px solid #33415a;text-align:center;letter-spacing:4px;text-transform:uppercase;font-family:ui-monospace,Menlo,monospace}
button{margin-top:10px;background:#b3552e;color:#fff;border:1px solid #ff9a6b;font:700 28px/1 "DIN Condensed","Avenir Next Condensed","Arial Narrow",sans-serif;letter-spacing:3px;text-transform:uppercase;padding:15px 14px 10px}
section{margin-top:22px;padding-top:16px;border-top:1px solid #263042}
h2{font:600 13px "Avenir Next Condensed","Arial Narrow",sans-serif;letter-spacing:2.5px;text-transform:uppercase;color:#e2b54a;margin:0 0 6px}
p{margin:0;color:#9aa7b8;font-size:14.5px}
dl{margin:0;font-size:14.5px;color:#9aa7b8}
dt{color:#e8ecf1;font-weight:600;margin-top:8px}
dd{margin:0}
footer{padding:22px 0 max(18px,env(safe-area-inset-bottom));color:#566173;font-size:12px;letter-spacing:1px}
</style></head><body><main>
<h1>RECLAIM</h1><div class="tag">Alpha test</div>
<form method="get" action="/"${state.preview ? ' onsubmit="return false"' : ''}>
<p class="lead">${lead}</p>${warn ? `<p class="warn">${warn}</p>` : ''}
<input name="invite" value="${w ? esc(w.code) : ''}" placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="12" required>
<input type="hidden" name="go" value="1">
<button>Play</button></form>
<section><h2>An early prototype</h2>
<p>This is a work in progress and rough around the edges. Expect bugs, placeholder art and things that change between visits. There is a feedback button on the home screen, and I would love to hear what you think.</p></section>
<section><h2>Built for phones</h2>
<p>Designed for an iPhone held upright. It also works on an iPad and in a browser on a computer.</p></section>
<section><h2>Make it an app</h2>
<dl><dt>iPhone and iPad</dt><dd>Open this page in Safari, tap the Share button, then Add to Home Screen. Open Reclaim from your home screen and tap Play.</dd>
<dt>Android</dt><dd>In Chrome, open the menu (three dots) and choose Add to Home screen or Install app.</dd>
<dt>Computer</dt><dd>Nothing to install. Play right here in your browser.</dd></dl></section>
</main><footer>&copy; 2026 Provan Made Inc.</footer></body></html>`;
}

module.exports = { createInvites, outside, gatePage };
