// 2nd Renaissance local server: serves the interface and the API on 127.0.0.1 only. Zero npm dependencies.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { makeStore } = require('./core/store.js');
const { makeProvider, runAgent } = require('./core/engine.js');
const { makeStoryRunner } = require('./core/story.js');
const { CREW } = require('./core/crew.js');

const PORT = Number(process.env.RENAISSANCE_PORT || 8790);
const UI = path.join(__dirname, 'ui');
const MODULES = path.join(__dirname, 'modules');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json' };

function createServer({ store = makeStore(), fetchFn = globalThis.fetch, runAgentFn = runAgent } = {}) {
  const clients = new Set();
  const emit = (type, data) => { const line = 'data: ' + JSON.stringify({ type, data, at: Date.now() }) + '\n\n'; for (const c of clients) c.write(line); };
  const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
  const readBody = req => new Promise((ok, bad) => { let b = ''; req.on('data', c => { b += c; if (b.length > 4e6) { bad(new Error('Too large')); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(new Error('Bad JSON')); } }); });
  const secrets = { get: n => store.keys()[n] || null, set: (n, v) => store.saveKey(n, v), delete: n => store.saveKey(n, null) };

  async function download(url, dest) {
    const r = await fetchFn(url, { headers: { 'User-Agent': '2ndRenaissance/0.1' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const { Readable } = require('stream'); const { pipeline } = require('stream/promises');
    await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(dest));   // straight to disk, never held in memory
  }
  const providerFor = brain => makeProvider({ provider: brain.provider, key: store.keys()[brain.provider], baseUrl: brain.baseUrl });
  const runner = makeStoryRunner({ store, runAgent: runAgentFn, providerFor, emit, fetch: fetchFn, download });

  async function localBrain() {
    const memGb = os.totalmem() / 2 ** 30, freeGb = os.freemem() / 2 ** 30;
    const advice = memGb < 6 ? 'qwen3:1.7b (or qwen3:0.6b if things feel slow)' : memGb < 12 ? 'qwen3:4b' : 'qwen3:8b';
    try {
      const r = await fetchFn('http://127.0.0.1:11434/api/tags', { signal: AbortSignal.timeout(1500) });
      const j = await r.json();
      return { ollama: true, models: (j.models || []).map(m => ({ name: m.name, gb: Math.round(m.size / 2 ** 30 * 10) / 10 })), memGb, freeGb, advice };
    } catch (_) { return { ollama: false, models: [], memGb, freeGb, advice }; }
  }

  const routes = [
    ['GET', '/api/status', async () => {
      const s = store.settings(); const keys = store.keys();
      return { app: '2nd Renaissance', brains: s.brains, hasKey: Object.fromEntries(Object.keys(keys).map(k => [k, true])), settings: s, crew: CREW.map(({ id, name, tier }) => ({ id, name, tier })) };
    }],
    ['GET', '/api/brains/local', localBrain],
    ['POST', '/api/brains', async (req) => {
      const b = await readBody(req);
      if (b.key) store.saveKey(b.provider, String(b.key).trim());
      const brains = store.settings().brains;
      brains[b.slot === 'local' ? 'local' : 'cloud'] = b.provider ? { provider: b.provider, model: b.model, baseUrl: b.baseUrl || undefined } : null;
      store.saveSettings({ brains }); return { ok: true, brains };
    }],
    ['POST', '/api/brains/test', async (req) => {
      const b = await readBody(req);
      try { const p = makeProvider({ provider: b.provider, key: (b.key && String(b.key).trim()) || store.keys()[b.provider], baseUrl: b.baseUrl }); const v = await p.verifyCredential({ signal: AbortSignal.timeout(15000) }); return { ok: !!v.ok, detail: v }; }
      catch (e) { return { ok: false, error: e.message }; }
    }],
    ['POST', '/api/settings', async (req) => { const b = await readBody(req); delete b.brains; store.saveSettings(b); return store.settings(); }],
    ['GET', '/api/stories', async () => store.stories().map(s => ({ id: s.id, title: s.title, status: s.status, updated: s.updated, spend: s.spend, items: s.items.length, open: s.asks.filter(a => !a.answer).length + s.items.filter(i => i.rights && i.rights.label === 'yellow' && !i.approved && !i.linkOnly).length }))],
    ['POST', '/api/stories', async (req) => {
      const b = await readBody(req);
      if (!b.brief || !String(b.brief).trim()) throw Object.assign(new Error('Tell the crew what story to research.'), { code: 400 });
      const s = runner.create({ brief: String(b.brief).trim(), minutes: Number(b.minutes) || 8, tone: b.tone || 'documentary' });
      runner.run(s.id); return s;
    }],
    ['GET', /^\/api\/stories\/(\w+)$/, async (req, m) => store.story(m[1]) || Promise.reject(Object.assign(new Error('Not found'), { code: 404 }))],
    ['POST', /^\/api\/stories\/(\w+)\/answer$/, async (req, m) => { const b = await readBody(req); return { ok: runner.answer(m[1], b.askId, b.choice) }; }],
    ['POST', /^\/api\/stories\/(\w+)\/item$/, async (req, m) => { const b = await readBody(req); return runner.decideItem(m[1], b.itemId, b.choice); }],
    ['POST', /^\/api\/stories\/(\w+)\/kit$/, async (req, m) => { const out = await runner.buildKit(m[1]); return { dir: out.dir }; }],
    ['POST', /^\/api\/stories\/(\w+)\/stop$/, async (req, m) => ({ stopped: runner.stop(m[1]) })],
    ['POST', /^\/api\/stories\/(\w+)\/resume$/, async (req, m) => { if (!runner.isRunning(m[1])) runner.run(m[1]); return { ok: true }; }],
    ['POST', /^\/api\/stories\/(\w+)\/open$/, async (req, m) => {
      const s = store.story(m[1]); if (!s || !s.kitDir) throw Object.assign(new Error('No kit yet.'), { code: 404 });
      const cmd = process.platform === 'win32' ? ['explorer', [s.kitDir]] : process.platform === 'darwin' ? ['open', [s.kitDir]] : ['xdg-open', [s.kitDir]];
      require('child_process').spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore' }).unref(); return { ok: true };
    }],
    ['GET', '/api/dashboard', async () => {
      const now = Date.now(), d30 = now - 30 * 864e5;
      const L = store.ledger(), I = store.income();
      const sum = (a, f) => Math.round(a.reduce((t, x) => t + (Number(f(x)) || 0), 0) * 100) / 100;
      const byStory = {}; for (const r of L) { const k = r.storyId || 'other'; byStory[k] = (byStory[k] || 0) + (r.usd || 0); }
      const titles = Object.fromEntries(store.stories().map(s => [s.id, s.title]));
      return {
        spend30: sum(L.filter(r => r.at >= d30), r => r.usd), spendAll: sum(L, r => r.usd),
        localRuns: L.filter(r => r.local).length, cloudRuns: L.filter(r => !r.local).length,
        income30: sum(I.filter(r => r.at >= d30 && r.kind !== 'fee'), r => r.amount), fees: sum(I.filter(r => r.kind === 'fee'), r => r.amount), fees30: sum(I.filter(r => r.kind === 'fee' && r.at >= d30), r => r.amount),
        byStory: Object.entries(byStory).map(([id, usd]) => ({ id, title: titles[id] || id, usd: Math.round(usd * 1000) / 1000 })),
        byAgent: CREW.map(a => ({ id: a.id, name: a.name, usd: sum(L.filter(r => r.agentId === a.id), r => r.usd) })),
        income: I.slice(-50).reverse()
      };
    }],
    ['POST', '/api/income', async (req) => { const b = await readBody(req); store.addIncome({ amount: Number(b.amount) || 0, label: String(b.label || ''), kind: b.kind === 'fee' ? 'fee' : 'income', storyId: b.storyId || null, platform: b.platform || '' }); return { ok: true }; }],
    ['GET', '/api/modules', async () => modules.map(m => ({ id: m.id, name: m.name, icon: m.icon || '', panel: m.panel ? '/modules/' + m.id + '/' + m.panel : null }))]
  ];

  // Modules: renaissance/modules/<id>/index.js exports { id, name, icon, routes:[{method,path,handler}], panel }
  const modules = [];
  if (fs.existsSync(MODULES)) for (const d of fs.readdirSync(MODULES)) {
    const f = path.join(MODULES, d, 'index.js'); if (!fs.existsSync(f)) continue;
    try {
      const m = require(f); m._dir = path.join(MODULES, d); modules.push(m);
      for (const r of m.routes || []) routes.push([r.method.toUpperCase(), '/api/' + m.id + r.path, (req, mm, res) => r.handler(req, res, { store, secrets, json, readBody, emit, params: mm })]);
    } catch (e) { console.warn('[modules] ' + d + ' failed to load: ' + e.message); }
  }

  function serveFile(res, base, rel) {
    const f = path.normalize(path.join(base, rel)); if (!f.startsWith(base)) return json(res, 403, { error: 'no' });
    fs.readFile(f, (err, buf) => { if (err) return json(res, 404, { error: 'Not found' }); res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(buf); });
  }

  return http.createServer(async (req, res) => {
    // Only this PC's own pages may call the API (blocks other websites open in your browser from reaching it).
    const origin = req.headers.origin;
    if (origin && !/^(http:\/\/(127\.0\.0\.1|localhost)(:\d+)?|tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/.test(origin)) return json(res, 403, { error: 'Blocked origin' });
    const url = new URL(req.url, 'http://x'); const p = url.pathname;
    if (p === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' }); res.write(': hi\n\n');
      clients.add(res); req.on('close', () => clients.delete(res)); return;
    }
    if (p.startsWith('/api/')) {
      for (const [m, pat, h] of routes) {
        if (m !== req.method) continue;
        const mm = typeof pat === 'string' ? (pat === p ? [p] : null) : p.match(pat);
        if (!mm) continue;
        try { const out = await h(req, mm, res); if (!res.headersSent) json(res, 200, out == null ? {} : out); }
        catch (e) { if (!res.headersSent) json(res, e.code || 500, { error: e.message }); }
        return;
      }
      return json(res, 404, { error: 'No such route' });
    }
    const mod = p.match(/^\/modules\/([\w-]+)\/(.+)$/);
    if (mod) { const m = modules.find(x => x.id === mod[1]); return m ? serveFile(res, m._dir, mod[2]) : json(res, 404, { error: 'Not found' }); }
    serveFile(res, UI, p === '/' ? 'index.html' : p.slice(1));
  });
}

// --window: open the interface in its own app window (Edge or Chrome app mode, no browser bars) and quit when it closes.
function openWindow(url) {
  const { spawn } = require('child_process');
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = process.platform === 'win32'
    ? pf.flatMap(d => [path.join(d, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')])
    : ['/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  const exe = candidates.find(f => { try { return fs.statSync(f).isFile(); } catch (_) { return false; } });
  if (!exe) return null;
  // its own profile folder makes it a separate window with its own taskbar entry, and lets us see when it closes
  const profile = path.join(makeStore().root, 'window');
  return spawn(exe, ['--app=' + url, '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check', '--window-size=1280,860'], { stdio: 'ignore' });
}

if (require.main === module) {
  const server = createServer();
  const url = 'http://127.0.0.1:' + PORT + '/';
  server.on('error', e => {
    if (e.code === 'EADDRINUSE' && process.argv.includes('--window')) { openWindow(url); return setTimeout(() => process.exit(0), 1000); }   // already running: just open a window
    console.error(e.message); process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log('2nd Renaissance is running at ' + url);
    if (process.argv.includes('--window')) {
      const win = openWindow(url);
      if (!win) { console.log('No Edge or Chrome found. Open ' + url + ' in your browser.'); return; }
      win.on('exit', () => process.exit(0));
    }
  });
}

module.exports = { createServer };
