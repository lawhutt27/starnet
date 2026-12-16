'use strict';
// Facebook Page via the Graph API. Sign-in: generate a user token in Meta's Graph API
// Explorer, paste it with your app ID and secret; the app swaps it for a long-lived Page
// token (which doesn't expire) and throws the short one away.
// Upload: Meta's resumable upload API streams the file, then the video is published.

const fs = require('fs');
const { call, deps, PlatformError } = require('../http');
const { fileSize, mimeFor } = require('../chunks');

const V = 'v26.0';
const GRAPH = `https://graph.facebook.com/${V}`;
const GRAPH_VIDEO = `https://graph-video.facebook.com/${V}`;

const q = (o) => new URLSearchParams(o).toString();

module.exports = {
  id: 'facebook',
  name: 'Facebook Page',
  mode: 'token',
  fields: [
    { key: 'appId', label: 'App ID', hint: 'Top of your app dashboard on developers.facebook.com' },
    { key: 'appSecret', label: 'App secret', secret: true, hint: 'App settings > Basic > App secret (click Show)' },
    { key: 'accessToken', label: 'User token from Graph API Explorer', secret: true, hint: 'Needs pages_show_list, pages_read_engagement, pages_manage_posts' },
    { key: 'pageId', label: 'Page ID (only if you manage several Pages)', optional: true },
  ],
  privacyOptions: [{ value: 'published', label: 'Publish now' }, { value: 'draft', label: 'Upload as unpublished (finish in Meta Business Suite)' }],

  // Turns a pasted short-lived user token into a long-lived Page token.
  async tokenFromPaste(token, values = {}) {
    const { appId, appSecret, pageId } = values;
    if (!appId || !appSecret) throw new PlatformError('Facebook', 'Fill in App ID and App secret too.');
    const ll = await call('Facebook', `${GRAPH}/oauth/access_token?${q({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: token.trim() })}`);
    const pages = (await call('Facebook', `${GRAPH}/me/accounts?${q({ fields: 'id,name,access_token,tasks', access_token: ll.access_token })}`)).data || [];
    if (!pages.length) throw new PlatformError('Facebook', 'No Pages found. Make sure you ticked your Page when Facebook asked which Pages to allow.');
    const page = pageId ? pages.find((p) => p.id === String(pageId).trim() || p.name === String(pageId).trim()) : pages[0];
    if (!page) throw new PlatformError('Facebook', `Page "${pageId}" not found. Your Pages: ${pages.map((p) => `${p.name} (${p.id})`).join(', ')}`);
    // user_access_token is kept only to open upload sessions (they need a user token + app ID).
    return { access_token: page.access_token, page_id: page.id, page_name: page.name, app_id: appId, user_access_token: ll.access_token,
      expires_at: ll.expires_in ? Date.now() + ll.expires_in * 1000 : null };
  },
  needsRefresh: () => false, // Page tokens from a long-lived user token don't expire

  async profile(token) {
    const p = await call('Facebook', `${GRAPH}/me?${q({ fields: 'id,name,link,username,followers_count,fan_count,picture{url}', access_token: token })}`);
    const out = {
      handle: p.username ? `@${p.username}` : p.name, name: p.name, avatar: p.picture?.data?.url || null, url: p.link || `https://www.facebook.com/${p.id}`,
      stats: { followers: p.followers_count ?? p.fan_count ?? null, posts: null, views: null }, recent: [], earnings: null,
    };
    try {
      const v = await call('Facebook', `${GRAPH}/${p.id}/videos?${q({ fields: 'id,title,description,permalink_url,picture,created_time,likes.summary(true),comments.summary(true)', limit: '10', access_token: token })}`);
      out.recent = (v.data || []).map((x) => ({
        id: x.id, title: x.title || (x.description || '(no title)').split('\n')[0].slice(0, 120),
        url: x.permalink_url ? new URL(x.permalink_url, 'https://www.facebook.com').href : null, thumb: x.picture || null, date: x.created_time,
        likes: x.likes?.summary?.total_count ?? null, comments: x.comments?.summary?.total_count ?? null, views: null,
      }));
    } catch { /* video list needs pages_read_engagement */ }
    return out;
  },

  async upload(token, post, onProgress = () => {}, extra = {}) {
    const t = extra.tokens || {};
    if (!post.filePath) throw new PlatformError('Facebook', 'Choose a video file to upload.');
    if (!t.app_id || !t.user_access_token || !t.page_id) throw new PlatformError('Facebook', 'Reconnect Facebook (the saved sign-in is missing upload details).');
    const size = await fileSize(post.filePath);
    const name = require('path').basename(post.filePath);
    const session = await call('Facebook', `${GRAPH}/${t.app_id}/uploads?${q({ file_name: name, file_length: String(size), file_type: mimeFor(post.filePath), access_token: t.user_access_token })}`, { method: 'POST' });
    const sid = session.id; // "upload:<id>"
    const auth = { Authorization: `OAuth ${t.user_access_token}` };

    let handle = null;
    for (let attempt = 0; attempt < 4 && !handle; attempt++) {
      let offset = 0;
      if (attempt) offset = Number((await call('Facebook', `${GRAPH}/${sid}`, { headers: auth })).file_offset || 0);
      onProgress(offset / size * 0.9);
      try {
        // Streams from disk; the whole video is never loaded into memory.
        const stream = fs.createReadStream(post.filePath, { start: offset });
        let sent = offset;
        const body = (async function* () { for await (const c of stream) { sent += c.length; onProgress(0.9 * sent / size); yield c; } })();
        const res = await deps.fetch(`${GRAPH}/${sid}`, { method: 'POST', headers: { ...auth, file_offset: String(offset) }, body, duplex: 'half' });
        const b = await res.json().catch(() => ({}));
        if (res.ok && b.h) handle = b.h;
        else if (res.status < 500) throw new PlatformError('Facebook', b.error?.message || `upload failed (${res.status})`, res.status);
      } catch (err) {
        if (err instanceof PlatformError || attempt === 3) throw err;
      }
    }
    if (!handle) throw new PlatformError('Facebook', 'upload did not finish');

    const pub = await call('Facebook', `${GRAPH_VIDEO}/${t.page_id}/videos`, { method: 'POST', form: {
      access_token: token, title: (post.title || '').slice(0, 255), description: post.description || '',
      fbuploader_video_file_chunk: handle, published: post.privacy === 'draft' ? 'false' : 'true',
    } });
    onProgress(1);
    return { id: pub.id, url: pub.id ? `https://www.facebook.com/${t.page_id}/videos/${pub.id}` : null, status: post.privacy === 'draft' ? 'uploaded as unpublished' : 'published' };
  },
};
