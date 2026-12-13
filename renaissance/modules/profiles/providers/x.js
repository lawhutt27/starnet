'use strict';
// X (Twitter) API v2: OAuth 2.0 with PKCE, chunked video upload, then a post.
// X bills per request on its pay-per-use plan, so the overview is cached for 6 hours
// unless you press Refresh.

const { call, deps, PlatformError } = require('../http');
const { readChunk, fileSize, mimeFor } = require('../chunks');

const API = 'https://api.x.com/2';
const SEGMENT = 4 * 1024 * 1024; // X recommends 5 MB or less per segment
const SCOPES = ['tweet.read', 'tweet.write', 'users.read', 'media.write', 'offline.access'];
const PORT = 47321; // X needs the exact callback URL registered, so the port is fixed

function tokenAuth(cfg) {
  // "Web App / confidential" clients send Basic auth; "Native App / public" clients don't.
  return cfg.clientSecret ? { Authorization: `Basic ${Buffer.from(`${encodeURIComponent(cfg.clientId)}:${encodeURIComponent(cfg.clientSecret)}`).toString('base64')}` } : {};
}
const tokenOut = (t) => ({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: Date.now() + (t.expires_in || 7200) * 1000 });

module.exports = {
  id: 'x',
  name: 'X',
  mode: 'oauth',
  pkce: 'base64url',
  callbackPath: '/callback/',
  fixedPort: PORT,
  callbackUrl: `http://127.0.0.1:${PORT}/callback/`,
  cacheMs: 6 * 60 * 60 * 1000,
  fields: [
    { key: 'clientId', label: 'OAuth 2.0 Client ID', hint: 'Keys and tokens tab > OAuth 2.0 Client ID and Client Secret' },
    { key: 'clientSecret', label: 'OAuth 2.0 Client Secret (if shown)', secret: true, optional: true, hint: 'Leave empty if you chose "Native App"' },
  ],
  privacyOptions: [{ value: 'public', label: 'Post to my timeline' }],

  authUrl(cfg, { redirectUri, state, challenge }) {
    const q = new URLSearchParams({
      response_type: 'code', client_id: cfg.clientId, redirect_uri: redirectUri, scope: SCOPES.join(' '),
      state, code_challenge: challenge, code_challenge_method: 'S256',
    });
    return `https://x.com/i/oauth2/authorize?${q}`;
  },

  async exchange(cfg, { code, redirectUri, verifier }) {
    const t = await call('X', `${API}/oauth2/token`, { method: 'POST', headers: tokenAuth(cfg), form: {
      code, grant_type: 'authorization_code', client_id: cfg.clientId, redirect_uri: redirectUri, code_verifier: verifier,
    } });
    return tokenOut(t);
  },

  async refresh(cfg, tokens) {
    const t = await call('X', `${API}/oauth2/token`, { method: 'POST', headers: tokenAuth(cfg), form: {
      refresh_token: tokens.refresh_token, grant_type: 'refresh_token', client_id: cfg.clientId,
    } });
    return { ...tokens, ...tokenOut(t), refresh_token: t.refresh_token || tokens.refresh_token };
  },

  async profile(token) {
    const u = (await call('X', `${API}/users/me?user.fields=public_metrics,profile_image_url,username,name`, { token })).data;
    const m = u.public_metrics || {};
    const out = {
      handle: `@${u.username}`, name: u.name, avatar: u.profile_image_url || null, url: `https://x.com/${u.username}`,
      stats: { followers: m.followers_count ?? null, posts: m.tweet_count ?? null, views: null, likes: m.like_count ?? null },
      recent: [], earnings: null,
    };
    try {
      const t = await call('X', `${API}/users/${u.id}/tweets?max_results=5&exclude=replies,retweets&tweet.fields=public_metrics,created_at,attachments`, { token });
      out.recent = (t.data || []).map((x) => ({
        id: x.id, title: x.text.split('\n')[0].slice(0, 120), url: `https://x.com/${u.username}/status/${x.id}`, thumb: null, date: x.created_at,
        views: x.public_metrics?.impression_count ?? null, likes: x.public_metrics?.like_count ?? null, comments: x.public_metrics?.reply_count ?? null,
      }));
    } catch { /* reading posts can be refused on some plans */ }
    return out;
  },

  async upload(token, post, onProgress = () => {}, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    if (!post.filePath) throw new PlatformError('X', 'Choose a video file to upload.');
    const size = await fileSize(post.filePath);
    const type = mimeFor(post.filePath);
    const init = await call('X', `${API}/media/upload/initialize`, { method: 'POST', token, json: { media_type: type, total_bytes: size, media_category: 'tweet_video' } });
    const mediaId = init.data?.id;
    if (!mediaId) throw new PlatformError('X', 'upload could not start');

    let index = 0;
    for (let off = 0; off < size; off += SEGMENT, index++) {
      const buf = await readChunk(post.filePath, off, Math.min(SEGMENT, size - off));
      const fd = new FormData();
      fd.append('segment_index', String(index));
      fd.append('media', new Blob([buf], { type }), 'chunk');
      let res;
      for (let attempt = 0; ; attempt++) {
        res = await deps.fetch(`${API}/media/upload/${mediaId}/append`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
        if (res.status < 500 || attempt >= 3) break;
        await sleep(1000 * 2 ** (attempt + 1));
      }
      if (!res.ok) throw new PlatformError('X', `segment ${index} failed (${res.status}) ${(await res.text()).slice(0, 200)}`, res.status);
      onProgress(0.9 * Math.min(1, (off + buf.length) / size));
    }

    let info = (await call('X', `${API}/media/upload/${mediaId}/finalize`, { method: 'POST', token })).data?.processing_info;
    for (let i = 0; info && (info.state === 'pending' || info.state === 'in_progress'); i++) {
      if (i > 120) throw new PlatformError('X', 'X is still processing the video after 10 minutes.');
      await sleep((info.check_after_secs || 5) * 1000);
      info = (await call('X', `${API}/media/upload?command=STATUS&media_id=${mediaId}`, { token })).data?.processing_info;
    }
    if (info && info.state === 'failed') throw new PlatformError('X', `X couldn't process the video: ${info.error?.message || 'unknown error'}`);

    const text = [post.title, post.description].filter(Boolean).join('\n\n').slice(0, 280);
    const tw = await call('X', `${API}/tweets`, { method: 'POST', token, json: { text, media: { media_ids: [mediaId] } } });
    onProgress(1);
    return { id: tw.data?.id, url: tw.data?.id ? `https://x.com/i/status/${tw.data.id}` : null, status: 'posted' };
  },
};
