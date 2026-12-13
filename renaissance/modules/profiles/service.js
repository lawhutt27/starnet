'use strict';
// The Profiles service: platform settings, sign-in, overview cache and upload jobs.
// Everything secret (app keys, tokens) goes through ctx.secrets, never plain files.

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const oauth = require('./oauth');

const DEFAULT_PROVIDERS = ['youtube', 'tiktok', 'instagram', 'facebook', 'x'].map((id) => require(`./providers/${id}`));
const OVERVIEW_TTL = 5 * 60 * 1000;
const MAX_FILE = 4 * 1024 * 1024 * 1024; // 4 GB, the TikTok/Instagram ceiling

function createService(ctx, opts = {}) {
  const providers = new Map((opts.providers || DEFAULT_PROVIDERS).map((p) => [p.id, p]));
  const tmpDir = opts.tmpDir || path.join(os.tmpdir(), 'renaissance-profiles');
  const listen = opts.listen || oauth.listenForCallback;
  const openBrowser = opts.openBrowser || oauth.openBrowser;
  const emit = (type, data) => { try { ctx.emit && ctx.emit(type, data); } catch { /* UI stream is best effort */ } };

  const pending = new Map(); // platform -> { state, close }
  const jobs = new Map();
  const files = new Map(); // fileId -> { path, name, size }
  let overviewCache = { at: 0, data: null };
  const perPlatform = new Map(); // platform -> { at, data } for platforms with their own cacheMs

  const sget = async (k) => { const v = await ctx.secrets.get(k); if (v == null || v === '') return null; try { return typeof v === 'string' ? JSON.parse(v) : v; } catch { return null; } };
  const sset = (k, v) => ctx.secrets.set(k, JSON.stringify(v));
  const sdel = (k) => ctx.secrets.delete(k);
  const cfgKey = (id) => `profiles.${id}.config`;
  const tokKey = (id) => `profiles.${id}.tokens`;

  function need(id) {
    const p = providers.get(id);
    if (!p) { const e = new Error(`Unknown platform "${id}"`); e.status = 404; throw e; }
    return p;
  }

  async function listPlatforms() {
    const out = [];
    for (const p of providers.values()) {
      const cfg = (await sget(cfgKey(p.id))) || {};
      const tokens = await sget(tokKey(p.id));
      out.push({
        id: p.id, name: p.name, mode: p.mode,
        fields: p.fields.map((f) => ({ ...f, filled: !!cfg[f.key] })),
        configured: p.fields.every((f) => f.optional || f.key === 'accessToken' || !!cfg[f.key]),
        callbackUrl: p.callbackUrl || null,
        connected: !!tokens, needsPublicUrl: !!p.needsPublicUrl, privacyOptions: p.privacyOptions,
        signingIn: pending.has(p.id),
      });
    }
    return out;
  }

  async function saveConfig(id, values = {}) {
    const p = need(id);
    const cur = (await sget(cfgKey(id))) || {};
    for (const f of p.fields) {
      if (f.key === 'accessToken') continue; // pasted tokens are exchanged, never stored raw
      const v = values[f.key];
      if (typeof v === 'string' && v.trim()) cur[f.key] = v.trim();
    }
    await sset(cfgKey(id), cur);
  }

  async function connect(id, body = {}) {
    const p = need(id);
    if (p.mode === 'token') {
      const token = body.token || body.values?.accessToken;
      if (!token || !token.trim()) throw Object.assign(new Error('Paste the access token first.'), { status: 400 });
      if (body.values) await saveConfig(id, body.values);
      const tokens = await p.tokenFromPaste(token, (await sget(cfgKey(id))) || {});
      const prof = await p.profile(tokens.access_token); // proves the token works before saving it
      await sset(tokKey(id), tokens);
      overviewCache.at = 0;
      emit('profiles.connected', { platform: id, handle: prof.handle });
      return { connected: true, handle: prof.handle };
    }

    const cfg = (await sget(cfgKey(id))) || {};
    const missing = p.fields.filter((f) => !f.optional && !cfg[f.key]).map((f) => f.label);
    if (missing.length) throw Object.assign(new Error(`Fill in ${missing.join(' and ')} first (see the setup steps).`), { status: 400 });

    if (pending.has(id)) pending.get(id).close();
    const verifier = oauth.makeVerifier();
    const state = oauth.makeState();
    const port = opts.callbackPort ? opts.callbackPort(id) : (p.fixedPort || 0);
    const listener = await listen({ path: p.callbackPath, port });
    const redirectUri = `http://127.0.0.1:${listener.port}${p.callbackPath}`;
    const authUrl = p.authUrl(cfg, { redirectUri, state, challenge: oauth.makeChallenge(verifier, p.pkce) });
    pending.set(id, { state, close: listener.close });

    listener.result.then(async (q) => {
      if (q.error) throw new Error(q.error_description || q.error);
      if (q.state !== state) throw new Error('Sign-in reply did not match (state check failed). Please try again.');
      const tokens = await p.exchange(cfg, { code: q.code, redirectUri, verifier });
      await sset(tokKey(id), tokens);
      overviewCache.at = 0;
      emit('profiles.connected', { platform: id });
    }).catch((err) => {
      emit('profiles.error', { platform: id, message: err.message });
    }).finally(() => { if (pending.get(id)?.state === state) pending.delete(id); });

    openBrowser(authUrl);
    return { authUrl, redirectUri };
  }

  async function disconnect(id) {
    need(id);
    await sdel(tokKey(id));
    overviewCache.at = 0;
    perPlatform.delete(id);
    return { connected: false };
  }

  async function forget(id) {
    need(id);
    await sdel(tokKey(id));
    await sdel(cfgKey(id));
    overviewCache.at = 0;
  }

  // Returns a working access token, refreshing it first when it's close to expiry.
  async function accessToken(id) { return (await freshTokens(id)).access_token; }

  async function freshTokens(id) {
    const p = need(id);
    let tokens = await sget(tokKey(id));
    if (!tokens) throw Object.assign(new Error(`${p.name} is not connected.`), { status: 400 });
    const due = p.needsRefresh ? p.needsRefresh(tokens) : tokens.expires_at && tokens.expires_at - Date.now() < 2 * 60 * 1000;
    if (due && (tokens.refresh_token || p.mode === 'token')) {
      try {
        tokens = await p.refresh((await sget(cfgKey(id))) || {}, tokens);
        await sset(tokKey(id), tokens);
      } catch (err) {
        if (tokens.expires_at && tokens.expires_at < Date.now()) {
          throw Object.assign(new Error(`${p.name} sign-in expired. Click Connect to sign in again. (${err.message})`), { status: 401 });
        }
      }
    }
    return tokens;
  }

  async function overview({ force = false } = {}) {
    if (!force && overviewCache.data && Date.now() - overviewCache.at < OVERVIEW_TTL) return overviewCache.data;
    const results = [];
    for (const p of providers.values()) {
      if (!(await sget(tokKey(p.id)))) continue;
      const cached = perPlatform.get(p.id);
      if (p.cacheMs && !force && cached && Date.now() - cached.at < p.cacheMs) { results.push(cached.data); continue; }
      try {
        const r = { platform: p.id, name: p.name, ok: true, ...(await p.profile(await accessToken(p.id))) };
        if (p.cacheMs) perPlatform.set(p.id, { at: Date.now(), data: r });
        results.push(r);
      } catch (err) {
        results.push({ platform: p.id, name: p.name, ok: false, error: err.message });
      }
    }
    const totals = { followers: 0, posts: 0 };
    for (const r of results) if (r.ok) { totals.followers += r.stats.followers || 0; totals.posts += r.stats.posts || 0; }
    overviewCache = { at: Date.now(), data: { fetchedAt: new Date().toISOString(), totals, profiles: results } };
    return overviewCache.data;
  }

  // Streams the request body to a temp file without holding it in memory.
  async function receiveFile(req, name = 'video.mp4') {
    await fsp.mkdir(tmpDir, { recursive: true });
    const ext = (path.extname(String(name)).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || ['.mp4'])[0];
    const id = crypto.randomBytes(8).toString('hex');
    const dest = path.join(tmpDir, id + ext);
    let size = 0;
    const counter = new (require('stream').Transform)({
      transform(chunk, _e, cb) { size += chunk.length; if (size > MAX_FILE) cb(new Error('File is larger than 4 GB.')); else cb(null, chunk); },
    });
    try {
      await pipeline(req, counter, fs.createWriteStream(dest));
    } catch (err) {
      await fsp.rm(dest, { force: true });
      throw Object.assign(err, { status: 400 });
    }
    files.set(id, { path: dest, name: path.basename(String(name)), size });
    return { fileId: id, name: path.basename(String(name)), size };
  }

  function publicJob(j) {
    const { filePath, ...rest } = j; // never send local paths to the UI
    return rest;
  }

  async function startUpload(body = {}) {
    const targets = Object.entries(body.posts || {}).filter(([, v]) => v && v.enabled !== false);
    if (!targets.length) throw Object.assign(new Error('Tick at least one platform to post to.'), { status: 400 });
    const file = body.fileId ? files.get(body.fileId) : null;
    if (body.fileId && !file) throw Object.assign(new Error('That video file is no longer available. Choose it again.'), { status: 400 });

    const created = [];
    for (const [id, opt] of targets) {
      const p = need(id);
      if (!p.needsPublicUrl && !file) throw Object.assign(new Error(`${p.name} needs a video file.`), { status: 400 });
      const job = {
        id: crypto.randomBytes(6).toString('hex'), platform: id, name: p.name, title: body.title || '',
        state: 'queued', progress: 0, startedAt: new Date().toISOString(), result: null, error: null,
        filePath: file && file.path,
      };
      jobs.set(job.id, job);
      created.push(job);
      const post = {
        filePath: file && file.path, videoUrl: body.videoUrl, title: body.title, description: body.description,
        tags: body.tags, privacy: opt.privacy, madeForKids: !!body.madeForKids, aiGenerated: !!body.aiGenerated,
        disableComments: !!opt.disableComments,
      };
      run(p, job, post);
    }
    return { jobs: created.map(publicJob) };
  }

  async function run(p, job, post) {
    const update = (patch) => { Object.assign(job, patch); emit('profiles.upload', publicJob(job)); };
    let lastEmit = 0;
    try {
      update({ state: 'uploading' });
      const tokens = await freshTokens(p.id);
      const result = await p.upload(tokens.access_token, post, (f) => {
        job.progress = Math.max(0, Math.min(1, f));
        if (Date.now() - lastEmit > 500 || f >= 1) { lastEmit = Date.now(); emit('profiles.upload', publicJob(job)); }
      }, { tokens });
      overviewCache.at = 0;
      perPlatform.delete(p.id);
      update({ state: 'done', progress: 1, result });
    } catch (err) {
      update({ state: 'failed', error: err.message });
    } finally {
      cleanupFiles();
    }
  }

  // Deletes temp videos once no running job still needs them.
  async function cleanupFiles() {
    const busy = new Set([...jobs.values()].filter((j) => j.state === 'queued' || j.state === 'uploading').map((j) => j.filePath));
    for (const [id, f] of files) {
      const used = [...jobs.values()].some((j) => j.filePath === f.path);
      if (used && !busy.has(f.path)) { files.delete(id); await fsp.rm(f.path, { force: true }).catch(() => {}); }
    }
  }

  function listJobs() {
    return [...jobs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 50).map(publicJob);
  }

  return { listPlatforms, saveConfig, connect, disconnect, forget, overview, receiveFile, startUpload, listJobs, accessToken, _jobs: jobs, _files: files };
}

module.exports = { createService, DEFAULT_PROVIDERS };
