const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

process.env.NODE_ENV = 'test';
const { createApp } = require('../server');
const { runBackup } = require('../scripts/backup');

function tmpDir() { return fs.mkdtempSync(path.join(os.tmpdir(), 'rts-test-')); }

test('server starts on a fresh data dir, reports health, serves the page', async () => {
  const dataDir = tmpDir();
  const app = createApp({ dataDir });
  await new Promise(r => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    const health = await (await fetch(`${base}/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.schemaVersion, 1);
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Reclaim/);
    const mod = await fetch(`${base}/game/sim.mjs`);
    assert.equal(mod.status, 200);
    assert.match(mod.headers.get("content-type"), /javascript/);
    const ver = await (await fetch(`${base}/version`)).json();
    assert.match(ver.version, /^[0-9a-f]{12}$/);
    assert.equal((await fetch(`${base}/nope.png`)).status, 404);
    assert.notEqual((await fetch(`${base}/..%2fserver.js`)).status, 200);
  } finally { app.close(); }
});

test('visitors from the public link need an invite code; own devices do not', async () => {
  const app = createApp({ dataDir: tmpDir() });
  await new Promise(r => app.server.listen(0, r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const pub = { 'tailscale-funnel-request': '?1', 'x-forwarded-for': '203.0.113.9' };
  const post = body => fetch(`${base}/api/invites`, { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
  try {
    assert.equal((await fetch(`${base}/`)).status, 200);                       // direct: open
    const shut = await fetch(`${base}/`, { headers: pub });
    assert.equal(shut.status, 401);
    assert.match(await shut.text(), /invite only/);
    assert.equal((await fetch(`${base}/game/sim.mjs`, { headers: pub })).status, 401);
    assert.equal((await fetch(`${base}/health`, { headers: pub })).status, 401);
    const { invites } = await post({ add: 'Tom' });
    const code = invites[0].code;
    assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const land = await fetch(`${base}/?invite=${code.toLowerCase()}`, { headers: pub });     // the link: landing page first
    assert.equal(land.status, 401);
    const html = await land.text();
    assert.match(html, /Welcome, Tom/); assert.match(html, /Add to Home Screen/); assert.match(html, /Provan Made Inc/);
    const inn = await fetch(`${base}/?invite=${code.toLowerCase()}&go=1`, { headers: pub });
    assert.equal(inn.status, 200);
    const cookie = inn.headers.get('set-cookie').split(';')[0];
    assert.equal((await fetch(`${base}/game/sim.mjs`, { headers: { ...pub, cookie } })).status, 200);
    // a guest can never reach the invite list, even with a good code
    assert.equal((await fetch(`${base}/api/invites`, { headers: { ...pub, cookie } })).status, 403);
    assert.equal((await fetch(`${base}/invites.html`, { headers: { ...pub, cookie } })).status, 403);
    // feedback is filed under the guest's invite; own devices are filed as Ben's
    const say = (headers, body) => fetch(`${base}/api/feedback`, { method: 'POST', headers, body: JSON.stringify(body) });
    assert.equal((await say({ ...pub, cookie }, { kind: 'bug', text: 'The lab ring froze', build: 'x' })).status, 200);
    assert.equal((await say({ ...pub, cookie }, { kind: 'bug', text: '  ' })).status, 400);
    assert.equal((await say(pub, { kind: 'bug', text: 'no code' })).status, 401);
    assert.equal((await say({}, { kind: 'nonsense', text: 'mine' })).status, 200);
    const fb = (await (await fetch(`${base}/api/invites`)).json()).feedback;
    assert.deepEqual(fb.map(f => [f.name, f.kind, f.code]), [['Ben (own device)', 'other', null], ['Tom', 'bug', code]]);
    assert.equal((await fetch(`${base}/invite-preview`, { headers: { ...pub, cookie } })).status, 403);
    assert.match(await (await fetch(`${base}/invite-preview`)).text(), /Welcome, Tom/);
    assert.equal((await fetch(`${base}/?invite=WRONGONE`, { headers: pub })).status, 401);
    await post({ code, revoked: true });
    assert.equal((await fetch(`${base}/`, { headers: { ...pub, cookie } })).status, 401);
    const list = (await (await fetch(`${base}/api/invites`)).json()).invites;
    assert.equal(list[0].visits, 1);
    // ten wrong guesses lock that address out for a while
    for (let i = 0; i < 10; i++) await fetch(`${base}/?invite=GUESS${i}`, { headers: pub });
    assert.equal((await fetch(`${base}/`, { headers: pub })).status, 429);
  } finally { app.close(); }
});

test('backup produces a restorable gzip and keeps only 7', () => {
  const dataDir = tmpDir();
  const app = createApp({ dataDir });
  app.close();
  const dbPath = path.join(dataDir, 'rts.db');
  const backupDir = path.join(dataDir, 'backups');
  let last;
  for (let i = 0; i < 9; i++) last = runBackup({ dbPath, backupDir, now: new Date(2026, 0, 1 + i) });
  assert.equal(fs.readdirSync(backupDir).length, 7);
  const raw = zlib.gunzipSync(fs.readFileSync(last.file));
  assert.equal(raw.subarray(0, 15).toString(), 'SQLite format 3');
});

test('every file name in the repo is lowercase (drive is case-sensitive, others are not)', () => {
  const allowed = new Set(['README.md', 'CLAUDE.md', 'SETUP.md']);
  const bad = [];
  (function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', '.git', 'data'].includes(e.name)) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name));
      if (e.name !== e.name.toLowerCase() && !allowed.has(e.name)) bad.push(path.join(dir, e.name));
    }
  })(path.join(__dirname, '..'));
  assert.deepEqual(bad, []);
});
