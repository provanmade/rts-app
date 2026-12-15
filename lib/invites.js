// Invite codes. Anyone arriving through the public link (Tailscale Funnel) needs
// one; Ben's own devices on his tailnet, and the mini itself, do not.
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
const COOKIE = 'rts_invite';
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
    remove: code => db.prepare('DELETE FROM invites WHERE code = ? AND revoked = 1').run(clean(code)).changes > 0,
    // Returns { ok, code?, fresh?, blocked? } for a request from outside.
    check(req, url) {
      const who = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const now = Date.now();
      const bad = (misses.get(who) || []).filter(t => now - t < 600000);
      if (bad.length >= 10) return { ok: false, blocked: true };
      const typed = clean(url.searchParams.get('invite'));
      const kept = clean((/(?:^|;\s*)rts_invite=([^;]+)/.exec(req.headers.cookie || '') || [])[1]);
      for (const code of [typed, kept]) {
        const row = code && get.get(code);
        if (row && !row.revoked) {
          if (now - (touched.get(code) || 0) > 600000) { touched.set(code, now); seen.run(new Date().toISOString(), code); }
          return { ok: true, code, fresh: code !== kept };
        }
      }
      if (typed) { bad.push(now); misses.set(who, bad); if (misses.size > 5000) misses.clear(); }
      return { ok: false, wrong: !!typed };
    },
    cookie: code => `${COOKIE}=${code}; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax`,
  };
}

function gatePage(state) {
  const note = state.blocked ? 'Too many wrong codes. Try again in ten minutes.'
    : state.wrong ? 'That code was not recognised. Check it and try again.' : 'This game is invite only. Enter your invite code to play.';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#11151c">
<title>Reclaim</title><style>
html,body{height:100%;margin:0;background:#161c26;color:#e8ecf1;font-family:"Avenir Next",system-ui,sans-serif}
body{display:flex;align-items:center;justify-content:center}
form{width:min(320px,86vw);text-align:center}
h1{font-family:"DIN Condensed","Avenir Next Condensed",sans-serif;font-size:54px;letter-spacing:6px;margin:0 0 10px}
p{color:${state.wrong || state.blocked ? '#f0a35c' : '#9aa7b8'};line-height:1.4;margin:0 0 18px}
input,button{width:100%;box-sizing:border-box;font:inherit;font-size:20px;padding:14px;border-radius:5px}
input{background:#0b0e13;color:#e8ecf1;border:1px solid #33415a;text-align:center;letter-spacing:3px;text-transform:uppercase}
button{margin-top:10px;background:#e2b54a;color:#11151c;border:0;font-weight:600}
</style></head><body><form method="get" action="/">
<h1>RECLAIM</h1><p>${note}</p>
<input name="invite" placeholder="XXXX-XXXX" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="12" required>
<button>Enter</button></form></body></html>`;
}

module.exports = { createInvites, outside, gatePage };
