'use strict';
// TikTok Login Kit (desktop, PKCE) + Display API + Content Posting API.

const { call, deps, PlatformError } = require('../http');
const { readChunk, fileSize, mimeFor } = require('../chunks');

const API = 'https://open.tiktokapis.com/v2';
const MB = 1024 * 1024;
const CHUNK = 10 * MB;
const SCOPES = ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list', 'video.upload', 'video.publish'];

/**
 * TikTok's media-transfer rules: chunks are 5-64 MB, count = floor(size / chunk),
 * the last chunk absorbs the remainder (up to 128 MB). Files under 2 chunks go whole.
 * Returns the byte ranges to send.
 */
function planChunks(size, chunk = CHUNK) {
  if (size <= 0) throw new Error('empty file');
  // Small files (under two chunks) go in one piece sized to the file.
  if (size < 2 * chunk) return { chunkSize: size, count: 1, ranges: [[0, size]] };
  const count = Math.floor(size / chunk);
  const ranges = [];
  for (let i = 0; i < count; i++) {
    const start = i * chunk;
    const end = i === count - 1 ? size : start + chunk;
    ranges.push([start, end]);
  }
  return { chunkSize: chunk, count, ranges };
}

const tokenOut = (t) => ({
  access_token: t.access_token, refresh_token: t.refresh_token, open_id: t.open_id, scope: t.scope,
  expires_at: Date.now() + (t.expires_in || 86400) * 1000,
});

module.exports = {
  id: 'tiktok',
  name: 'TikTok',
  mode: 'oauth',
  pkce: 'hex',
  callbackPath: '/callback/',
  fields: [
    { key: 'clientKey', label: 'Client key', hint: 'From your app page on developers.tiktok.com' },
    { key: 'clientSecret', label: 'Client secret', secret: true },
  ],
  // Direct posts must use one of the creator's allowed levels; unaudited apps get SELF_ONLY.
  privacyOptions: [
    { value: 'INBOX', label: 'Send to my TikTok inbox to finish in the app' },
    { value: 'SELF_ONLY', label: 'Post now, only me' },
    { value: 'MUTUAL_FOLLOW_FRIENDS', label: 'Post now, friends' },
    { value: 'FOLLOWER_OF_CREATOR', label: 'Post now, followers' },
    { value: 'PUBLIC_TO_EVERYONE', label: 'Post now, everyone' },
  ],
  planChunks,

  authUrl(cfg, { redirectUri, state, challenge }) {
    const q = new URLSearchParams({
      client_key: cfg.clientKey, scope: SCOPES.join(','), redirect_uri: redirectUri, state,
      response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256',
    });
    return `https://www.tiktok.com/v2/auth/authorize/?${q}`;
  },

  async exchange(cfg, { code, redirectUri, verifier }) {
    const t = await call('TikTok', `${API}/oauth/token/`, { method: 'POST', form: {
      client_key: cfg.clientKey, client_secret: cfg.clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirectUri, code_verifier: verifier,
    } });
    return tokenOut(t);
  },

  async refresh(cfg, tokens) {
    const t = await call('TikTok', `${API}/oauth/token/`, { method: 'POST', form: {
      client_key: cfg.clientKey, client_secret: cfg.clientSecret, grant_type: 'refresh_token', refresh_token: tokens.refresh_token,
    } });
    return { ...tokens, ...tokenOut(t), refresh_token: t.refresh_token || tokens.refresh_token };
  },

  async profile(token) {
    const fields = 'open_id,avatar_url,display_name,username,profile_deep_link,follower_count,likes_count,video_count';
    const u = (await call('TikTok', `${API}/user/info/?fields=${fields}`, { token })).data?.user || {};
    const out = {
      handle: u.username ? `@${u.username}` : u.display_name, name: u.display_name, avatar: u.avatar_url || null,
      url: u.profile_deep_link || (u.username ? `https://www.tiktok.com/@${u.username}` : null),
      stats: { followers: u.follower_count ?? null, likes: u.likes_count ?? null, posts: u.video_count ?? null, views: null },
      recent: [], earnings: null,
    };
    try {
      const vf = 'id,title,video_description,cover_image_url,share_url,view_count,like_count,comment_count,share_count,create_time';
      const v = await call('TikTok', `${API}/video/list/?fields=${vf}`, { method: 'POST', token, json: { max_count: 10 } });
      out.recent = (v.data?.videos || []).map((x) => ({
        id: x.id, title: x.title || x.video_description || '(no caption)', url: x.share_url, thumb: x.cover_image_url,
        date: x.create_time ? new Date(x.create_time * 1000).toISOString() : null,
        views: x.view_count ?? null, likes: x.like_count ?? null, comments: x.comment_count ?? null,
      }));
      out.stats.views = out.recent.length ? out.recent.reduce((s, x) => s + (x.views || 0), 0) : null;
      out.stats.viewsNote = 'last 10 videos';
    } catch { /* video.list not granted yet */ }
    return out;
  },

  async creatorInfo(token) {
    return (await call('TikTok', `${API}/post/publish/creator_info/query/`, { method: 'POST', token, json: {} })).data;
  },

  async upload(token, post, onProgress = () => {}) {
    if (!post.filePath) throw new PlatformError('TikTok', 'Choose a video file to upload.');
    const size = await fileSize(post.filePath);
    const plan = planChunks(size);
    const source_info = { source: 'FILE_UPLOAD', video_size: size, chunk_size: plan.chunkSize, total_chunk_count: plan.count };
    const inbox = !post.privacy || post.privacy === 'INBOX';

    let init;
    if (inbox) {
      init = await call('TikTok', `${API}/post/publish/inbox/video/init/`, { method: 'POST', token, json: { source_info } });
    } else {
      const info = await module.exports.creatorInfo(token);
      const allowed = info?.privacy_level_options || [];
      if (!allowed.includes(post.privacy)) {
        throw new PlatformError('TikTok', `"${post.privacy}" isn't allowed for this account right now (allowed: ${allowed.join(', ') || 'none'}). Until TikTok approves your app, direct posts can only be "only me"; use "Send to my TikTok inbox" to post publicly.`);
      }
      init = await call('TikTok', `${API}/post/publish/video/init/`, { method: 'POST', token, json: {
        post_info: {
          title: (post.description || post.title || '').slice(0, 2200), privacy_level: post.privacy,
          disable_comment: !!post.disableComments, disable_duet: !!post.disableDuet, disable_stitch: !!post.disableStitch,
          is_aigc: !!post.aiGenerated,
        },
        source_info,
      } });
    }
    const { upload_url: uploadUrl, publish_id: publishId } = init.data || {};
    if (!uploadUrl) throw new PlatformError('TikTok', 'no upload URL returned');

    const type = mimeFor(post.filePath);
    for (const [start, end] of plan.ranges) {
      const buf = await readChunk(post.filePath, start, end - start);
      let res;
      for (let attempt = 0; ; attempt++) {
        res = await deps.fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': type, 'Content-Length': String(buf.length), 'Content-Range': `bytes ${start}-${end - 1}/${size}` }, body: buf });
        if (res.status < 500 || attempt >= 3) break;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt + 1)));
      }
      if (res.status !== 201 && res.status !== 206 && !res.ok) {
        throw new PlatformError('TikTok', `chunk upload failed (${res.status})${res.status === 403 ? ': the upload link expired, try again' : ''}`, res.status);
      }
      onProgress(end / size);
    }
    return { id: publishId, url: null, status: inbox ? 'sent to inbox: open TikTok and tap the notification to finish posting' : 'processing on TikTok' };
  },

  async status(token, publishId) {
    return (await call('TikTok', `${API}/post/publish/status/fetch/`, { method: 'POST', token, json: { publish_id: publishId } })).data;
  },
};
