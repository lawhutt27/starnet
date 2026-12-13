'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { createServer } = require('../server.js');
const { makeStore } = require('../core/store.js');

async function boot() {
  const store = makeStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ren-srv-')));
  const srv = createServer({ store, fetchFn: async () => { throw new Error('offline'); }, runAgentFn: async () => ({ text: '', usd: 0, tokens: 0 }) });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  return { srv, store, base, get: p => fetch(base + p).then(r => r.json().then(j => ({ code: r.status, j }))), post: (p, b, h = {}) => fetch(base + p, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify(b) }).then(r => r.json().then(j => ({ code: r.status, j }))) };
}

test('serves the interface and status', async () => {
  const s = await boot();
  const html = await fetch(s.base + '/').then(r => r.text());
  assert.match(html, /2nd Renaissance/);
  const st = await s.get('/api/status');
  assert.strictEqual(st.j.crew.length, 7);
  const local = await s.get('/api/brains/local');
  assert.strictEqual(local.j.ollama, false); assert.ok(local.j.advice);
  s.srv.close();
});

test('saves a brain without echoing the key, refuses an empty brief and other websites', async () => {
  const s = await boot();
  await s.post('/api/brains', { slot: 'cloud', provider: 'openrouter', model: 'm', key: 'sk-secret' });
  const st = await s.get('/api/status');
  assert.strictEqual(st.j.hasKey.openrouter, true); assert.doesNotMatch(JSON.stringify(st.j), /sk-secret/);
  assert.strictEqual((await s.post('/api/stories', { brief: '  ' })).code, 400);
  assert.strictEqual((await s.post('/api/stories', { brief: 'x' }, { Origin: 'https://evil.example' })).code, 403);
  s.srv.close();
});

test('income and dashboard', async () => {
  const s = await boot();
  await s.post('/api/income', { amount: 12.5, label: 'YouTube' });
  await s.post('/api/income', { amount: 3, label: 'Photo licence', kind: 'fee' });
  s.store.spend({ storyId: 'a', agentId: 'photo', usd: 0.2 });
  const d = (await s.get('/api/dashboard')).j;
  assert.strictEqual(d.income30, 12.5); assert.strictEqual(d.fees, 3); assert.strictEqual(d.spend30, 0.2);
  s.srv.close();
});

test('loads a module: its routes mount under /api/<id> and its panel is served', async () => {
  const dir = path.join(__dirname, '..', 'modules', '_testmod');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.js'), "module.exports={id:'_testmod',name:'Test',panel:'panel.js',routes:[{method:'GET',path:'/ping',handler:async(req,res,ctx)=>({pong:true,hasSecrets:typeof ctx.secrets.get==='function'})}]};");
  fs.writeFileSync(path.join(dir, 'panel.js'), 'export default { title: "T", mount(el){ el.textContent = "hi"; } };');
  try {
    const s = await boot();
    assert.deepStrictEqual((await s.get('/api/_testmod/ping')).j, { pong: true, hasSecrets: true });
    assert.match(await fetch(s.base + '/modules/_testmod/panel.js').then(r => r.text()), /mount/);
    assert.strictEqual((await s.get('/api/modules')).j[0].panel, '/modules/_testmod/panel.js');
    s.srv.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
