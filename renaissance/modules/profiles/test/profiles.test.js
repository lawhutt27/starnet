'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');

const httpMod = require('../http');
const oauth = require('../oauth');
const tiktok = require('../providers/tiktok');
const youtube = require('../providers/youtube');
const instagram = require('../providers/instagram');
const { createService } = require('../service');
const mod = require('../index');

const MB = 1024 * 1024;
const realFetch = httpMod.deps.fetch;
test.afterEach(() => { httpMod.deps.fetch = realFetch; });

function memSecrets() {
  const m = new Map();
  return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } };
}
function fakeCtx() {
  const events = [];
  return { events, secrets: memSecrets(), emit: (type, data) => events.push({ type, data }),
    json: (res, code, obj) => { res.code = code; res.body = obj; }, readBody: async (req) => req.body };
}
function tmpFile(size) {
  const p = path.join(os.tmpdir(), `pf-test-${crypto.randomBytes(4).toString('hex')}.mp4`);
  fs.writeFileSync(p, Buffer.alloc(size, 7));
  return p;
}
const waitFor = async (fn, ms = 3000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 10)); } };
const resp = (status, body, headers = {}) => new Response(body == null ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers });

test('PKCE challenges match each platform\'s encoding', () => {
  const v = oauth.makeVerifier();
  assert.ok(v.length >= 43 && v.length <= 128 && /^[A-Za-z0-9\-._~]+$/.test(v));
  const raw = crypto.createHash('sha256').update(v).digest();
  assert.equal(oauth.makeChallenge(v, 'hex'), raw.toString('hex'));
  assert.equal(oauth.makeChallenge(v), raw.toString('base64url'));
});

test('loopback listener returns the code and closes', async () => {
  const l = await oauth.listenForCallback({ path: '/callback/' });
  const r = await fetch(`http://127.0.0.1:${l.port}/callback/?code=abc&state=s1`);
  assert.match(await r.text(), /Connected/);
  assert.deepEqual(await l.result, { code: 'abc', state: 's1' });
});

test('TikTok chunk plan follows the media-transfer rules', () => {
  assert.deepEqual(tiktok.planChunks(3 * MB).ranges, [[0, 3 * MB]]);
  assert.equal(tiktok.planChunks(15 * MB).count, 1);
  const p = tiktok.planChunks(50000123);
  assert.equal(p.chunkSize, 10 * MB);
  assert.equal(p.count, Math.floor(50000123 / (10 * MB)));
  const last = p.ranges[p.ranges.length - 1];
  assert.equal(last[1], 50000123);
  assert.ok(last[1] - last[0] < 20 * MB);
  for (let i = 1; i < p.ranges.length; i++) assert.equal(p.ranges[i][0], p.ranges[i - 1][1]);
});

test('YouTube upload sends resumable chunks and returns the video link', async () => {
  const file = tmpFile(20 * MB);
  const puts = [];
  httpMod.deps.fetch = async (url, init) => {
    if (url.includes('uploadType=resumable')) {
      assert.equal(init.headers['X-Upload-Content-Length'], String(20 * MB));
      assert.equal(JSON.parse(init.body).status.privacyStatus, 'unlisted');
      return resp(200, '', { location: 'https://upload.example/session1' });
    }
    puts.push(init.headers['Content-Range']);
    const [, a, b] = /bytes (\d+)-(\d+)\//.exec(init.headers['Content-Range']);
    assert.equal(init.body.length, Number(b) - Number(a) + 1);
    if (Number(b) + 1 < 20 * MB) return resp(308, null, { range: `bytes=0-${b}` });
    return resp(200, { id: 'vid123', status: { uploadStatus: 'uploaded' } });
  };
  const prog = [];
  const r = await youtube.upload('tok', { filePath: file, title: 'T', privacy: 'unlisted' }, (f) => prog.push(f));
  fs.rmSync(file);
  assert.equal(r.url, 'https://www.youtube.com/watch?v=vid123');
  assert.equal(puts.length, 3);
  assert.equal(prog.at(-1), 1);
});

test('TikTok refuses a privacy level the account does not allow, with a plain explanation', async () => {
  const file = tmpFile(1 * MB);
  httpMod.deps.fetch = async (url) => {
    if (url.includes('creator_info')) return resp(200, { data: { privacy_level_options: ['SELF_ONLY'] }, error: { code: 'ok' } });
    throw new Error('should not init');
  };
  await assert.rejects(tiktok.upload('tok', { filePath: file, privacy: 'PUBLIC_TO_EVERYONE' }), /only me/);
  fs.rmSync(file);
});

test('TikTok inbox upload inits then PUTs the file', async () => {
  const file = tmpFile(1 * MB);
  const calls = [];
  httpMod.deps.fetch = async (url, init) => {
    calls.push(url);
    if (url.includes('/inbox/video/init/')) {
      const b = JSON.parse(init.body);
      assert.equal(b.source_info.video_size, MB);
      assert.equal(b.source_info.total_chunk_count, 1);
      return resp(200, { data: { upload_url: 'https://up.tiktok.example/x', publish_id: 'p1' }, error: { code: 'ok' } });
    }
    assert.equal(init.headers['Content-Range'], `bytes 0-${MB - 1}/${MB}`);
    return resp(201, '');
  };
  const r = await tiktok.upload('tok', { filePath: file, privacy: 'INBOX' });
  fs.rmSync(file);
  assert.equal(r.id, 'p1');
  assert.match(r.status, /inbox/);
  assert.equal(calls.length, 2);
});

test('Instagram needs a public https link and publishes after processing', async () => {
  await assert.rejects(instagram.upload('tok', { videoUrl: 'file:///C:/x.mp4' }), /public https link/);
  let polls = 0;
  httpMod.deps.fetch = async (url, init) => {
    if (url.includes('/me?')) return resp(200, { user_id: '17' });
    if (url.endsWith('/17/media')) { assert.match(init.body, /media_type=REELS/); return resp(200, { id: 'c1' }); }
    if (url.includes('/c1?')) return resp(200, { status_code: ++polls < 2 ? 'IN_PROGRESS' : 'FINISHED' });
    if (url.endsWith('/17/media_publish')) return resp(200, { id: 'm1' });
    if (url.includes('/m1?')) return resp(200, { permalink: 'https://www.instagram.com/reel/abc/' });
    throw new Error(`unexpected ${url}`);
  };
  const r = await instagram.upload('tok', { videoUrl: 'https://dl.example/v.mp4', description: 'hi' }, () => {}, { sleep: async () => {} });
  assert.equal(r.url, 'https://www.instagram.com/reel/abc/');
});

test('platform errors surface the platform\'s own message', async () => {
  httpMod.deps.fetch = async () => resp(403, { error: { message: 'quotaExceeded', code: 403 } });
  await assert.rejects(httpMod.call('YouTube', 'https://x.example'), /YouTube: quotaExceeded/);
  httpMod.deps.fetch = async () => resp(200, { error: { code: 'access_token_invalid', log_id: 'L' } });
  await assert.rejects(httpMod.call('TikTok', 'https://x.example'), /access_token_invalid/);
});

// A fake platform so the service can be tested without the network.
function fakeProvider(over = {}) {
  return {
    id: 'fake', name: 'Fake', mode: 'oauth', pkce: 'hex', callbackPath: '/callback/',
    fields: [{ key: 'clientId', label: 'Client ID' }], privacyOptions: [{ value: 'public', label: 'Public' }],
    authUrl: (cfg, o) => `https://auth.example/?client=${cfg.clientId}&redirect=${encodeURIComponent(o.redirectUri)}&state=${o.state}`,
    exchange: async (cfg, o) => ({ access_token: `at-${o.code}`, refresh_token: 'rt', expires_at: Date.now() + 3600e3 }),
    refresh: async (cfg, t) => ({ ...t, access_token: 'refreshed', expires_at: Date.now() + 3600e3 }),
    profile: async (tok) => ({ handle: '@me', name: 'Me', stats: { followers: 10, posts: 2, views: 5 }, recent: [], token: tok }),
    upload: async (tok, post, onProgress) => { onProgress(0.5); onProgress(1); return { id: 'v1', url: 'https://fake.example/v1', status: 'ok', tok, size: fs.statSync(post.filePath).size }; },
    ...over,
  };
}

test('sign-in: saves keys, runs the browser round trip, stores tokens in secrets only', async () => {
  const ctx = fakeCtx();
  let opened = null;
  const s = createService(ctx, { providers: [fakeProvider()], openBrowser: (u) => { opened = u; } });
  await assert.rejects(s.connect('fake'), /Fill in Client ID/);
  await s.saveConfig('fake', { clientId: ' cid ' });
  const { authUrl, redirectUri } = await s.connect('fake');
  assert.equal(opened, authUrl);
  const state = new URL(authUrl).searchParams.get('state');
  await fetch(`${redirectUri}?code=XYZ&state=${state}`);
  await waitFor(() => ctx.events.some((e) => e.type === 'profiles.connected'));
  assert.equal(JSON.parse(ctx.secrets.m.get('profiles.fake.tokens')).access_token, 'at-XYZ');
  assert.equal(JSON.parse(ctx.secrets.m.get('profiles.fake.config')).clientId, 'cid');
  const plats = await s.listPlatforms();
  assert.equal(plats[0].connected, true);
  assert.equal(JSON.stringify(plats).includes('cid'), false, 'keys never go back to the UI');
});

test('sign-in rejects a reply with the wrong state', async () => {
  const ctx = fakeCtx();
  const s = createService(ctx, { providers: [fakeProvider()], openBrowser: () => {} });
  await s.saveConfig('fake', { clientId: 'c' });
  const { redirectUri } = await s.connect('fake');
  await fetch(`${redirectUri}?code=XYZ&state=forged`);
  await waitFor(() => ctx.events.some((e) => e.type === 'profiles.error'));
  assert.equal(ctx.secrets.m.has('profiles.fake.tokens'), false);
});

test('expired tokens are refreshed before use', async () => {
  const ctx = fakeCtx();
  const s = createService(ctx, { providers: [fakeProvider()] });
  await ctx.secrets.set('profiles.fake.tokens', JSON.stringify({ access_token: 'old', refresh_token: 'rt', expires_at: Date.now() - 1 }));
  assert.equal(await s.accessToken('fake'), 'refreshed');
  const o = await s.overview({ force: true });
  assert.equal(o.totals.followers, 10);
  assert.equal(o.profiles[0].token, 'refreshed');
});

test('upload: streams the file in, runs a job per platform, reports progress, deletes the temp copy', async () => {
  const ctx = fakeCtx();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-svc-'));
  const s = createService(ctx, { providers: [fakeProvider()], tmpDir });
  await ctx.secrets.set('profiles.fake.tokens', JSON.stringify({ access_token: 'a', expires_at: Date.now() + 3600e3 }));
  const f = await s.receiveFile(Readable.from([Buffer.alloc(3 * MB, 1)]), '..\\..\\evil name.MP4');
  assert.equal(f.size, 3 * MB);
  assert.equal(fs.readdirSync(tmpDir).length, 1);
  assert.ok(fs.readdirSync(tmpDir)[0].endsWith('.mp4'));
  await assert.rejects(s.startUpload({ fileId: f.fileId, posts: {} }), /Tick at least one/);
  const { jobs } = await s.startUpload({ fileId: f.fileId, title: 'Hello', posts: { fake: { privacy: 'public' } } });
  assert.equal(jobs[0].filePath, undefined, 'local paths stay on the server');
  await waitFor(() => s.listJobs()[0].state === 'done');
  const done = s.listJobs()[0];
  assert.equal(done.result.size, 3 * MB);
  assert.ok(ctx.events.filter((e) => e.type === 'profiles.upload').length >= 2);
  await waitFor(() => fs.readdirSync(tmpDir).length === 0);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('a failed platform does not stop the others', async () => {
  const ctx = fakeCtx();
  const bad = fakeProvider({ id: 'bad', name: 'Bad', upload: async () => { throw new Error('Bad: nope'); } });
  const s = createService(ctx, { providers: [fakeProvider(), bad], tmpDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pf-svc-')) });
  for (const id of ['fake', 'bad']) await ctx.secrets.set(`profiles.${id}.tokens`, JSON.stringify({ access_token: 'a', expires_at: Date.now() + 3600e3 }));
  const f = await s.receiveFile(Readable.from([Buffer.alloc(10)]), 'v.mp4');
  await s.startUpload({ fileId: f.fileId, posts: { fake: {}, bad: {} } });
  await waitFor(() => s.listJobs().every((j) => j.state === 'done' || j.state === 'failed'));
  const byP = Object.fromEntries(s.listJobs().map((j) => [j.platform, j]));
  assert.equal(byP.fake.state, 'done');
  assert.equal(byP.bad.state, 'failed');
  assert.match(byP.bad.error, /nope/);
});

test('module contract: id, panel and routes under /api/profiles', async () => {
  assert.equal(mod.id, 'profiles');
  assert.equal(mod.panel, 'panel.js');
  assert.ok(fs.existsSync(path.join(__dirname, '..', mod.panel)));
  const paths = mod.routes.map((r) => `${r.method} ${r.path}`);
  for (const p of ['GET /platforms', 'POST /connect', 'GET /overview', 'POST /file', 'POST /upload', 'GET /jobs']) assert.ok(paths.includes(p), p);
  mod._reset();
  const ctx = fakeCtx();
  const res = {};
  await mod.routes.find((r) => r.path === '/platforms').handler({ url: '/api/profiles/platforms' }, res, ctx);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.map((p) => p.id), ['youtube', 'tiktok', 'instagram', 'facebook', 'x']);
  const res2 = {};
  await mod.routes.find((r) => r.path === '/connect').handler({ url: '/', body: { platform: 'nope' } }, res2, ctx);
  assert.equal(res2.code, 404);
  mod._reset();
});

test('X: chunked upload, waits for processing, then posts with the media id', async () => {
  const x = require('../providers/x');
  const file = tmpFile(9 * MB);
  const seen = [];
  let polled = 0;
  httpMod.deps.fetch = async (url, init = {}) => {
    seen.push(`${init.method || 'GET'} ${url.replace('https://api.x.com/2', '')}`);
    if (url.endsWith('/media/upload/initialize')) { assert.equal(JSON.parse(init.body).total_bytes, 9 * MB); return resp(200, { data: { id: 'm9' } }); }
    if (url.endsWith('/append')) { assert.ok(init.body instanceof FormData); return resp(204, null); }
    if (url.endsWith('/finalize')) return resp(200, { data: { processing_info: { state: 'pending', check_after_secs: 1 } } });
    if (url.includes('command=STATUS')) return resp(200, { data: { processing_info: { state: ++polled < 2 ? 'in_progress' : 'succeeded' } } });
    if (url.endsWith('/tweets')) { const b = JSON.parse(init.body); assert.deepEqual(b.media.media_ids, ['m9']); assert.ok(b.text.length <= 280); return resp(201, { data: { id: 't1' } }); }
    throw new Error(`unexpected ${url}`);
  };
  const r = await x.upload('tok', { filePath: file, title: 'T', description: 'd'.repeat(400) }, () => {}, { sleep: async () => {} });
  fs.rmSync(file);
  assert.equal(r.url, 'https://x.com/i/status/t1');
  assert.equal(seen.filter((s) => s.includes('/append')).length, 3); // 4 MB segments
});

test('Facebook: pasted token becomes a Page token for the chosen Page', async () => {
  const fb = require('../providers/facebook');
  httpMod.deps.fetch = async (url) => {
    if (url.includes('fb_exchange_token')) return resp(200, { access_token: 'LL', expires_in: 5e6 });
    if (url.includes('/me/accounts')) return resp(200, { data: [{ id: '1', name: 'Other', access_token: 'P1' }, { id: '2', name: 'Law History', access_token: 'P2' }] });
    throw new Error(url);
  };
  await assert.rejects(fb.tokenFromPaste('short', {}), /App ID/);
  const t = await fb.tokenFromPaste('short', { appId: 'A', appSecret: 'S', pageId: 'Law History' });
  assert.equal(t.access_token, 'P2');
  assert.equal(t.page_id, '2');
  await assert.rejects(fb.tokenFromPaste('short', { appId: 'A', appSecret: 'S', pageId: 'nope' }), /Law History \(2\)/);
});
