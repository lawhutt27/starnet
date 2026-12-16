'use strict';
// Instagram API with Instagram Login (professional accounts, no Facebook Page needed).
// Sign-in: paste the long-lived token generated in your Meta app's dashboard; the app
// refreshes it before its 60 days run out. Posting: Instagram fetches the video from a
// public https link, so a file on your PC must be put online first (see the guide).

const { call, PlatformError } = require('../http');

const API = 'https://graph.instagram.com';
const DAY = 86400000;

module.exports = {
  id: 'instagram',
  name: 'Instagram',
  mode: 'token',
  fields: [
    { key: 'accessToken', label: 'Instagram access token', secret: true, hint: 'From Meta app dashboard: Instagram > API setup with Instagram login > Generate token' },
  ],
  privacyOptions: [
    { value: 'REELS', label: 'Reel (shown on feed and Reels tab)' },
    { value: 'REELS_ONLY', label: 'Reel (Reels tab only)' },
  ],
  needsPublicUrl: true,

  async tokenFromPaste(token) {
    // Pasted dashboard tokens are already long-lived (about 60 days).
    return { access_token: token.trim(), expires_at: Date.now() + 59 * DAY, refreshed_at: Date.now() };
  },

  // Long-lived tokens can be refreshed once they're 24 h old, for another 60 days.
  needsRefresh(tokens) {
    return tokens.expires_at - Date.now() < 30 * DAY && Date.now() - (tokens.refreshed_at || 0) > DAY;
  },

  async refresh(_cfg, tokens) {
    const t = await call('Instagram', `${API}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(tokens.access_token)}`);
    return { ...tokens, access_token: t.access_token, expires_at: Date.now() + (t.expires_in || 60 * 86400) * 1000, refreshed_at: Date.now() };
  },

  async profile(token) {
    const q = (path, params) => `${API}${path}?${new URLSearchParams({ ...params, access_token: token })}`;
    const me = await call('Instagram', q('/me', { fields: 'user_id,username,name,profile_picture_url,followers_count,media_count' }));
    const media = await call('Instagram', q('/me/media', { fields: 'id,caption,media_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count', limit: '10' })).catch(() => ({ data: [] }));
    return {
      id: me.user_id, handle: `@${me.username}`, name: me.name || me.username, avatar: me.profile_picture_url || null,
      url: `https://www.instagram.com/${me.username}/`,
      stats: { followers: me.followers_count ?? null, posts: me.media_count ?? null, views: null },
      recent: (media.data || []).map((m) => ({
        id: m.id, title: (m.caption || '(no caption)').split('\n')[0].slice(0, 120), url: m.permalink,
        thumb: m.thumbnail_url || (m.media_type === 'IMAGE' ? m.media_url : null), date: m.timestamp,
        likes: m.like_count ?? null, comments: m.comments_count ?? null, views: null,
      })),
      earnings: null,
    };
  },

  async upload(token, post, onProgress = () => {}, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
    if (!post.videoUrl || !/^https:\/\//.test(post.videoUrl)) {
      throw new PlatformError('Instagram', 'Instagram needs a public https link to the video (for example a Dropbox or Google Drive direct-download link). Paste it in "Public video link".');
    }
    const q = (params) => new URLSearchParams({ ...params, access_token: token }).toString();
    const igId = (await call('Instagram', `${API}/me?${q({ fields: 'user_id' })}`)).user_id;
    const create = await call('Instagram', `${API}/${igId}/media`, { method: 'POST', body: q({
      media_type: 'REELS', video_url: post.videoUrl, caption: (post.description || post.title || '').slice(0, 2200),
      share_to_feed: post.privacy === 'REELS_ONLY' ? 'false' : 'true',
    }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    const containerId = create.id;
    onProgress(0.2);
    // Instagram downloads and processes the video; poll for up to ~10 minutes.
    for (let i = 0; i < 60; i++) {
      const s = await call('Instagram', `${API}/${containerId}?${q({ fields: 'status_code,status' })}`);
      if (s.status_code === 'FINISHED') break;
      if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new PlatformError('Instagram', `Instagram couldn't process the video: ${s.status || s.status_code}. Check the link opens the video file directly.`);
      if (i === 59) throw new PlatformError('Instagram', 'Instagram is still processing after 10 minutes. Try again later.');
      onProgress(0.2 + 0.7 * (i / 60));
      await sleep(10000);
    }
    const pub = await call('Instagram', `${API}/${igId}/media_publish`, { method: 'POST', body: q({ creation_id: containerId }), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    let url = null;
    try { url = (await call('Instagram', `${API}/${pub.id}?${q({ fields: 'permalink' })}`)).permalink; } catch { /* link is optional */ }
    onProgress(1);
    return { id: pub.id, url, status: 'published' };
  },
};
