'use strict';
// 2nd Renaissance module: Profiles. See README.md for the setup steps.
// Routes mount under /api/profiles; the panel is served at /modules/profiles/panel.js.

const { createService } = require('./service');

let service = null;
const svc = (ctx) => (service ||= createService(ctx));

// Wraps a handler so errors come back as { error } with a sensible status.
const h = (fn) => async (req, res, ctx) => {
  try {
    ctx.json(res, 200, (await fn(req, ctx, svc(ctx))) ?? { ok: true });
  } catch (err) {
    ctx.json(res, err.status || 500, { error: err.message });
  }
};

const query = (req) => new URL(req.url, 'http://127.0.0.1').searchParams;

module.exports = {
  id: 'profiles',
  name: 'Profiles',
  icon: 'people',
  panel: 'panel.js',
  routes: [
    { method: 'GET', path: '/platforms', handler: h((req, ctx, s) => s.listPlatforms()) },
    { method: 'POST', path: '/config', handler: h(async (req, ctx, s) => { const b = await ctx.readBody(req); await s.saveConfig(b.platform, b.values); return s.listPlatforms(); }) },
    { method: 'POST', path: '/connect', handler: h(async (req, ctx, s) => { const b = await ctx.readBody(req); return s.connect(b.platform, b); }) },
    { method: 'POST', path: '/disconnect', handler: h(async (req, ctx, s) => { const b = await ctx.readBody(req); return s.disconnect(b.platform); }) },
    { method: 'POST', path: '/forget', handler: h(async (req, ctx, s) => { const b = await ctx.readBody(req); await s.forget(b.platform); return s.listPlatforms(); }) },
    { method: 'GET', path: '/overview', handler: h((req, ctx, s) => s.overview({ force: query(req).get('refresh') === '1' })) },
    // Raw video bytes, streamed to a temp file. Do not call ctx.readBody here.
    { method: 'POST', path: '/file', handler: h((req, ctx, s) => s.receiveFile(req, query(req).get('name') || 'video.mp4')) },
    { method: 'POST', path: '/upload', handler: h(async (req, ctx, s) => s.startUpload(await ctx.readBody(req))) },
    { method: 'GET', path: '/jobs', handler: h((req, ctx, s) => s.listJobs()) },
  ],
  _reset() { service = null; },
};
