'use strict';
// YouTube Data API v3 + YouTube Analytics API, signed in with Google's desktop-app OAuth.

const { call, deps, PlatformError } = require('../http');
const { readChunk, fileSize, mimeFor } = require('../chunks');

const API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos';
const ANALYTICS = 'https://youtubeanalytics.googleapis.com/v2/reports';
const CHUNK = 8 * 1024 * 1024; // must be a multiple of 256 KB

const SCOPES = [
  'https://www.googleapis.com/auth/youtube.upload',
  'https://www.googleapis.com/auth/youtube.readonly',
  'https://www.googleapis.com/auth/yt-analytics.readonly',
  'https://www.googleapis.com/auth/yt-analytics-monetary.readonly',
];

const n = (v) => (v === undefined || v === null || v === '' ? null : Number(v));
const isoDay = (d) => d.toISOString().slice(0, 10);

module.exports = {
  id: 'youtube',
  name: 'YouTube',
  mode: 'oauth',
  pkce: 'base64url',
  callbackPath: '/callback/',
  fields: [
    { key: 'clientId', label: 'OAuth client ID', hint: 'Ends in .apps.googleusercontent.com' },
    { key: 'clientSecret', label: 'OAuth client secret', secret: true, hint: 'Shown next to the client ID (starts with GOCSPX-)' },
  ],
  privacyOptions: [
    { value: 'private', label: 'Private' },
    { value: 'unlisted', label: 'Unlisted' },
    { value: 'public', label: 'Public' },
  ],

  authUrl(cfg, { redirectUri, state, challenge }) {
    const q = new URLSearchParams({
      client_id: cfg.clientId, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
      code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
  },

  async exchange(cfg, { code, redirectUri, verifier }) {
    const form = { client_id: cfg.clientId, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri };
    if (cfg.clientSecret) form.client_secret = cfg.clientSecret;
    const t = await call('YouTube', 'https://oauth2.googleapis.com/token', { method: 'POST', form });
    return { access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + (t.expires_in || 3600) * 1000 };
  },

  async refresh(cfg, tokens) {
    const form = { client_id: cfg.clientId, refresh_token: tokens.refresh_token, grant_type: 'refresh_token' };
    if (cfg.clientSecret) form.client_secret = cfg.clientSecret;
    const t = await call('YouTube', 'https://oauth2.googleapis.com/token', { method: 'POST', form });
    return { ...tokens, access_token: t.access_token, expires_at: Date.now() + (t.expires_in || 3600) * 1000 };
  },

  async profile(token) {
    const ch = await call('YouTube', `${API}/channels?part=snippet,statistics,contentDetails&mine=true`, { token });
    const c = ch.items && ch.items[0];
    if (!c) throw new PlatformError('YouTube', 'This Google account has no YouTube channel yet.');
    const out = {
      handle: c.snippet.customUrl || c.snippet.title,
      name: c.snippet.title,
      avatar: c.snippet.thumbnails?.default?.url || null,
      url: `https://www.youtube.com/channel/${c.id}`,
      stats: {
        followers: c.statistics.hiddenSubscriberCount ? null : n(c.statistics.subscriberCount),
        views: n(c.statistics.viewCount),
        posts: n(c.statistics.videoCount),
      },
      recent: [],
      earnings: null,
    };

    const uploads = c.contentDetails?.relatedPlaylists?.uploads;
    if (uploads) {
      const pl = await call('YouTube', `${API}/playlistItems?part=contentDetails&maxResults=10&playlistId=${uploads}`, { token });
      const ids = (pl.items || []).map((i) => i.contentDetails.videoId).join(',');
      if (ids) {
        const v = await call('YouTube', `${API}/videos?part=snippet,statistics,status&id=${ids}`, { token });
        out.recent = (v.items || []).map((x) => ({
          id: x.id, title: x.snippet.title, url: `https://www.youtube.com/watch?v=${x.id}`,
          thumb: x.snippet.thumbnails?.medium?.url || x.snippet.thumbnails?.default?.url || null,
          date: x.snippet.publishedAt, privacy: x.status?.privacyStatus,
          views: n(x.statistics.viewCount), likes: n(x.statistics.likeCount), comments: n(x.statistics.commentCount),
        }));
      }
    }

    // Last 28 days. Revenue only exists for channels in the YouTube Partner Program,
    // so fall back to views/watch time when the revenue metric is refused.
    const end = new Date(Date.now() - 2 * 86400000); // analytics lag ~2 days
    const start = new Date(end.getTime() - 27 * 86400000);
    const base = `${ANALYTICS}?ids=channel==MINE&startDate=${isoDay(start)}&endDate=${isoDay(end)}`;
    const pick = (r) => {
      const row = r.rows && r.rows[0]; if (!row) return {};
      return Object.fromEntries(r.columnHeaders.map((h, i) => [h.name, row[i]]));
    };
    try {
      const r = pick(await call('YouTube', `${base}&metrics=views,estimatedMinutesWatched,estimatedRevenue`, { token }));
      out.earnings = { period: '28 days', views: n(r.views), watchMinutes: n(r.estimatedMinutesWatched), revenue: n(r.estimatedRevenue), currency: 'USD' };
    } catch {
      try {
        const r = pick(await call('YouTube', `${base}&metrics=views,estimatedMinutesWatched`, { token }));
        out.earnings = { period: '28 days', views: n(r.views), watchMinutes: n(r.estimatedMinutesWatched), revenue: null, note: 'Revenue appears once the channel is in the YouTube Partner Program.' };
      } catch { /* analytics not enabled in the Cloud project: leave earnings empty */ }
    }
    return out;
  },

  // Resumable upload in 8 MB pieces; only one piece is in memory at a time.
  async upload(token, post, onProgress = () => {}) {
    if (!post.filePath) throw new PlatformError('YouTube', 'Choose a video file to upload.');
    const size = await fileSize(post.filePath);
    const meta = {
      snippet: { title: (post.title || 'Untitled').slice(0, 100), description: (post.description || '').slice(0, 5000), tags: post.tags || [], categoryId: post.categoryId || '27' },
      status: { privacyStatus: post.privacy || 'private', selfDeclaredMadeForKids: !!post.madeForKids },
    };
    const init = await call('YouTube', `${UPLOAD}?uploadType=resumable&part=snippet,status`, {
      method: 'POST', token, json: meta, raw: true,
      headers: { 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': mimeFor(post.filePath) },
    });
    if (!init.ok) { const b = await init.text(); throw new PlatformError('YouTube', `could not start upload (${init.status}) ${b.slice(0, 300)}`, init.status); }
    const session = init.headers.get('location');
    if (!session) throw new PlatformError('YouTube', 'upload session URL missing from response');

    let offset = 0;
    let tries = 0;
    while (offset < size) {
      const len = Math.min(CHUNK, size - offset);
      const buf = await readChunk(post.filePath, offset, len);
      let res;
      try {
        res = await deps.fetch(session, { method: 'PUT', headers: { 'Content-Length': String(len), 'Content-Range': `bytes ${offset}-${offset + len - 1}/${size}` }, body: buf });
      } catch (err) {
        if (++tries > 4) throw err;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** tries));
        continue;
      }
      if (res.status === 308) {
        const range = res.headers.get('range');
        offset = range ? Number(range.split('-')[1]) + 1 : offset;
        tries = 0;
        onProgress(offset / size);
        continue;
      }
      if (res.status >= 500 && ++tries <= 4) { await new Promise((r) => setTimeout(r, 1000 * 2 ** tries)); continue; }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new PlatformError('YouTube', body.error?.message || `upload failed (${res.status})`, res.status, body);
      onProgress(1);
      return { id: body.id, url: `https://www.youtube.com/watch?v=${body.id}`, status: body.status?.uploadStatus || 'uploaded' };
    }
    throw new PlatformError('YouTube', 'upload ended without a video id');
  },
};
