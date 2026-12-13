// Profiles panel for 2nd Renaissance: see every account, post one video to several.
// Plain DOM, no framework. All text from the network goes in via textContent.

const STYLE = `
.pf{--pf-card:#fff;--pf-line:var(--line,#e6e1dc);--pf-ink:var(--ink,#1d1b22);--pf-dim:var(--mute,#5f5a66);--pf-acc:var(--acc,#9b2242);
--pf-bad:var(--r,#9b2242);--pf-ok:var(--g,#1f6f5c);color:var(--pf-ink);max-width:1100px;display:grid;gap:22px}
.pf h2{margin:0}.pf h3{margin:0 0 6px}.pf p{margin:0}
.pf .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.pf .sp{flex:1}
.pf .card{background:var(--pf-card);border:1px solid var(--pf-line);border-radius:12px;padding:18px 20px;margin:0}
.pf .grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(310px,1fr))}
.pf input[type=text],.pf input[type=url],.pf input[type=password],.pf textarea,.pf select{width:100%}
.pf textarea{font:16px/1.4 inherit;min-height:90px;resize:vertical;border:2px solid var(--pf-line);border-radius:8px;padding:10px 12px}
.pf label.f{display:flex;flex-direction:column;gap:4px;font-size:14px;color:var(--pf-dim)}
.pf label.c{display:flex;gap:8px;align-items:center;cursor:pointer}.pf label.c input{min-height:auto;width:18px;height:18px}
.pf .hint{color:var(--pf-dim);font-size:13.5px}
.pf .stat{display:grid}.pf .stat b{font-size:22px}.pf .stat span{color:var(--pf-dim);font-size:13px}
.pf .avatar{width:44px;height:44px;border-radius:50%;object-fit:cover;background:var(--pf-line)}
.pf .post{display:grid;grid-template-columns:72px 1fr;gap:10px;padding:8px 0;border-top:1px solid var(--pf-line)}
.pf .post img{width:72px;height:44px;object-fit:cover;border-radius:6px;background:var(--pf-line)}
.pf .post a{color:var(--pf-ink)}.pf .muted{color:var(--pf-dim)}.pf .bad{color:var(--pf-bad)}.pf .ok{color:var(--pf-ok)}
.pf .meter{height:8px;background:var(--pf-line);border-radius:4px;overflow:hidden}.pf .meter i{display:block;height:100%;background:var(--pf-acc);transition:width .3s}
.pf ol{margin:8px 0 0;padding-left:22px}.pf li{margin:5px 0}.pf details summary{cursor:pointer;color:var(--pf-acc);font-weight:600}
.pf .pill{font-size:13px;padding:2px 10px;border-radius:99px;border:1px solid var(--pf-line)}
.pf .pill.ok{background:var(--gSoft,#dcefe8);border-color:transparent}
.pf .earn{background:var(--ySoft,#fbefcf);border-radius:10px;padding:12px 14px;margin-bottom:10px}
`;

// Short in-app steps. The full click-by-click guide is README.md in this module.
const GUIDE = {
  youtube: [
    'Go to console.cloud.google.com and sign in with the Google account that owns your channel.',
    'Top bar: project menu > New project. Name it "2nd Renaissance" and click Create.',
    'Menu > APIs & Services > Library. Enable "YouTube Data API v3" and "YouTube Analytics API".',
    'APIs & Services > OAuth consent screen (Google Auth Platform). Choose External, fill in the app name and your email, and save. Under Audience, add your own Google address as a Test user.',
    'APIs & Services > Credentials > Create credentials > OAuth client ID. Application type: Desktop app. Click Create.',
    'Copy the Client ID and Client secret into the boxes here, click Save, then Connect.',
  ],
  tiktok: [
    'Go to developers.tiktok.com, log in, and click Manage apps > Connect an app (create a developer account if asked).',
    'Add the products "Login Kit" and "Content Posting API". In Content Posting API, turn on Direct Post.',
    'In Login Kit, choose platform Desktop and add this redirect URI exactly: http://127.0.0.1:*/callback/',
    'Under Scopes, make sure user.info.basic, user.info.profile, user.info.stats, video.list, video.upload and video.publish are added.',
    'Under Sandbox, add your own TikTok account as a target user so you can sign in before review.',
    'Copy the Client key and Client secret into the boxes here, click Save, then Connect.',
  ],
  instagram: [
    'Your Instagram must be a Professional account: in the Instagram app go to Settings > Account type and tools > Switch to professional account (Creator is fine).',
    'Go to developers.facebook.com > My Apps > Create app. Pick the "Instagram" use case (Manage messaging & content on Instagram).',
    'In the app, open Instagram > API setup with Instagram login. Under "Generate access tokens", click Add account and log in to your Instagram.',
    'Click Generate token next to your account, accept, and copy the token.',
    'Paste it in the box here and click Connect. The app renews it automatically before it expires (about 60 days).',
  ],
  facebook: [
    'Go to developers.facebook.com > My Apps > Create app. Pick the use case "Manage everything on your Page".',
    'Copy the App ID (top of the dashboard) and the App secret (App settings > Basic > Show) into the boxes here.',
    'Open Tools > Graph API Explorer. Pick your app, then User Token, and add the permissions pages_show_list, pages_read_engagement and pages_manage_posts.',
    'Click Generate Access Token, log in, and tick the Page you post to. Copy the token.',
    'Paste it here and click Connect. The app swaps it for a permanent Page key; the pasted token is not stored.',
    'If you manage several Pages, put the Page ID or exact Page name in the last box.',
  ],
  x: [
    'Go to developer.x.com and sign in with your X account. Open the Developer Console and create a Project and an App.',
    'X charges per request. Add a small amount of credit under Billing (a video post costs about 1.5 cents; refreshing your stats about 3 cents).',
    'In the app, open User authentication settings > Set up. Permissions: Read and write. Type of App: Native App.',
    'Callback URI: http://127.0.0.1:47321/callback/ and Website URL: any link of yours. Save.',
    'Open Keys and tokens. Copy the OAuth 2.0 Client ID (and the Client Secret if one is shown) into the boxes here.',
    'Click Save, then Connect, and approve on the X page that opens.',
  ],
};

const fmt = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : Number(n).toLocaleString());
const money = (n, c = 'USD') => (n == null ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency: c }).format(n));

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const safeHref = (u) => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
const link = (href, text) => (safeHref(href) ? el('a', { href: safeHref(href), target: '_blank', rel: 'noopener', text }) : el('span', { text }));
const img = (src, cls) => el('img', { class: cls, src: safeHref(src), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });

let active = null;
let hooked = false;

export default {
  title: 'Profiles',
  icon: 'people',

  mount(root, api) {
    const state = { platforms: [], overview: null, jobs: new Map(), file: null, error: null, busy: false };
    const style = el('style', { text: STYLE });
    const wrap = el('div', { class: 'pf' });
    root.replaceChildren(style, wrap);

    const call = async (fn) => {
      try { state.error = null; return await fn(); } catch (err) { state.error = err.message || String(err); render(); return null; }
    };

    async function loadPlatforms() { const r = await call(() => api.get('/platforms')); if (r) state.platforms = r; }
    async function loadOverview(force) {
      state.busy = true; render();
      const r = await call(() => api.get(`/overview${force ? '?refresh=1' : ''}`));
      if (r) state.overview = r;
      state.busy = false; render();
    }
    async function loadJobs() { const r = await call(() => api.get('/jobs')); if (r) for (const j of r) state.jobs.set(j.id, j); }

    // ---- Overview -------------------------------------------------------
    function overviewView() {
      const o = state.overview;
      const connected = state.platforms.filter((p) => p.connected);
      const head = el('div', { class: 'row' },
        el('h2', { text: 'Your profiles' }), el('span', { class: 'sp' }),
        o && el('span', { class: 'muted', text: `Updated ${new Date(o.fetchedAt).toLocaleTimeString()}` }),
        el('button', { class: 'b ghost small', disabled: state.busy, onclick: () => loadOverview(true), text: state.busy ? 'Refreshing…' : 'Refresh' }));
      if (!connected.length) {
        return el('section', {}, head, el('div', { class: 'card' },
          el('p', { text: 'No accounts connected yet. Scroll down to "Accounts" and follow the steps for each platform. It takes about 10 minutes per platform, once.' })));
      }
      const totals = o && el('div', { class: 'card row' },
        el('div', { class: 'stat' }, el('b', { text: fmt(o.totals.followers) }), el('span', { text: 'followers, all platforms' })),
        el('div', { class: 'stat' }, el('b', { text: fmt(o.totals.posts) }), el('span', { text: 'posts, all platforms' })));
      const cards = (o ? o.profiles : []).map((p) => {
        if (!p.ok) return el('div', { class: 'card' }, el('h3', { text: p.name }), el('p', { class: 'bad', text: p.error }));
        const stats = el('div', { class: 'row', style: 'gap:22px;margin:10px 0' },
          el('div', { class: 'stat' }, el('b', { text: fmt(p.stats.followers) }), el('span', { text: p.platform === 'youtube' ? 'subscribers' : 'followers' })),
          el('div', { class: 'stat' }, el('b', { text: fmt(p.stats.posts) }), el('span', { text: 'posts' })),
          p.stats.views != null && el('div', { class: 'stat' }, el('b', { text: fmt(p.stats.views) }), el('span', { text: p.stats.viewsNote ? `views (${p.stats.viewsNote})` : 'views' })),
          p.stats.likes != null && el('div', { class: 'stat' }, el('b', { text: fmt(p.stats.likes) }), el('span', { text: 'likes' })));
        const earn = p.earnings && el('div', { class: 'earn' },
          el('div', { class: 'row', style: 'gap:22px' },
            el('div', { class: 'stat' }, el('b', { text: money(p.earnings.revenue, p.earnings.currency) }), el('span', { text: `est. earnings, ${p.earnings.period}` })),
            el('div', { class: 'stat' }, el('b', { text: fmt(p.earnings.views) }), el('span', { text: `views, ${p.earnings.period}` })),
            el('div', { class: 'stat' }, el('b', { text: fmt(p.earnings.watchMinutes) }), el('span', { text: 'minutes watched' }))),
          p.earnings.note && el('p', { class: 'hint', style: 'margin-top:6px', text: p.earnings.note }));
        const posts = (p.recent || []).slice(0, 5).map((v) => el('div', { class: 'post' }, img(v.thumb),
          el('div', {}, link(v.url, v.title),
            el('div', { class: 'hint', text: [v.date && new Date(v.date).toLocaleDateString(), v.views != null && `${fmt(v.views)} views`, v.likes != null && `${fmt(v.likes)} likes`, v.comments != null && `${fmt(v.comments)} comments`, v.privacy && v.privacy !== 'public' && v.privacy].filter(Boolean).join(' · ') }))));
        return el('div', { class: 'card' },
          el('div', { class: 'row' }, img(p.avatar, 'avatar'), el('div', {}, el('h3', { style: 'margin:0', text: p.name }), link(p.url, p.handle))),
          stats, earn, posts.length ? el('div', {}, el('div', { class: 'hint', text: 'Latest posts' }), posts) : el('p', { class: 'muted', text: 'No posts yet.' }));
      });
      return el('section', { style: 'display:grid;gap:12px' }, head, totals, el('div', { class: 'grid' }, cards.length ? cards : el('p', { class: 'muted', text: 'Loading…' })));
    }

    // ---- Post a video ---------------------------------------------------
    const form = { title: '', description: '', videoUrl: '', ai: false, posts: {} };
    function composerView() {
      const connected = state.platforms.filter((p) => p.connected);
      if (!connected.length) return null;
      const needsUrl = connected.some((p) => p.needsPublicUrl && form.posts[p.id]?.enabled);
      const needsFile = connected.some((p) => !p.needsPublicUrl && form.posts[p.id]?.enabled);
      const fileInput = el('input', { type: 'file', accept: 'video/*', onchange: (e) => pickFile(e.target.files[0]) });
      const fileLine = state.file
        ? el('div', {}, el('div', { class: 'row' }, el('span', { text: state.file.name }), el('span', { class: 'muted', text: state.file.size ? `${(state.file.size / 1048576).toFixed(1)} MB` : '' }),
            state.file.error && el('span', { class: 'bad', text: state.file.error }), state.file.fileId && el('span', { class: 'ok', text: 'ready' })),
          !state.file.fileId && !state.file.error && el('div', { class: 'meter' }, el('i', { style: `width:${Math.round((state.file.progress || 0) * 100)}%` })))
        : el('p', { class: 'hint', text: 'Pick the finished video you exported from Cinematic Lab (MP4 works everywhere).' });

      const rows = connected.map((p) => {
        const opt = (form.posts[p.id] ||= { enabled: false, privacy: p.privacyOptions[0].value });
        return el('div', { class: 'row', style: 'padding:6px 0;border-top:1px solid var(--pf-line)' },
          el('label', { class: 'c', style: 'min-width:150px' },
            el('input', { type: 'checkbox', checked: opt.enabled, onchange: (e) => { opt.enabled = e.target.checked; render(); } }), el('span', { text: p.name })),
          el('select', { style: 'max-width:340px', disabled: !opt.enabled, onchange: (e) => { opt.privacy = e.target.value; } },
            p.privacyOptions.map((o) => el('option', { value: o.value, selected: o.value === opt.privacy, text: o.label }))));
      });
      const anyOn = connected.some((p) => form.posts[p.id]?.enabled);
      const ready = anyOn && (!needsFile || state.file?.fileId) && (!needsUrl || /^https:\/\//.test(form.videoUrl));
      return el('section', { class: 'card', style: 'display:grid;gap:12px' },
        el('h2', { text: 'Post a video' }),
        el('label', { class: 'f' }, el('span', { text: 'Video file' }), fileInput, fileLine),
        el('label', { class: 'f' }, el('span', { text: 'Title' }), el('input', { type: 'text', maxlength: 100, value: form.title, oninput: (e) => { form.title = e.target.value; } }),
          el('span', { class: 'hint', text: 'YouTube uses this as the title. TikTok and Instagram use the description as the caption.' })),
        el('label', { class: 'f' }, el('span', { text: 'Description / caption' }), el('textarea', { maxlength: 2200, oninput: (e) => { form.description = e.target.value; } }, form.description)),
        el('div', {}, el('h3', { text: 'Where to post' }), rows),
        needsUrl && el('label', { class: 'f' }, el('span', { text: 'Public video link (for Instagram)' }),
          el('input', { type: 'url', placeholder: 'https://…', value: form.videoUrl, oninput: (e) => { form.videoUrl = e.target.value.trim(); } }),
          el('span', { class: 'hint', text: 'Instagram downloads the video from a link instead of taking the file. Upload it to Dropbox, copy the share link, and change the ending ?dl=0 to ?dl=1.' })),
        el('label', { class: 'c' }, el('input', { type: 'checkbox', checked: form.ai, onchange: (e) => { form.ai = e.target.checked; } }),
          el('span', { text: 'Label as AI-generated content (where the platform supports it)' })),
        el('div', { class: 'row' }, el('button', { class: 'b', disabled: !ready, onclick: submit, text: 'Post' }),
          !ready && el('span', { class: 'hint', text: !anyOn ? 'Tick at least one platform.' : needsFile && !state.file?.fileId ? 'Choose a video file and wait for it to load.' : 'Paste a public https link for Instagram.' })),
        jobsView());
    }

    function pickFile(f) {
      if (!f) return;
      state.file = { name: f.name, size: f.size, progress: 0 };
      render();
      // XHR rather than fetch so we can show the progress bar while the file copies in.
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/profiles/file?name=${encodeURIComponent(f.name)}`);
      xhr.upload.onprogress = (e) => { if (e.lengthComputable) { state.file.progress = e.loaded / e.total; render(); } };
      xhr.onload = () => {
        let r = {}; try { r = JSON.parse(xhr.responseText); } catch { /* keep empty */ }
        if (xhr.status === 200 && r.fileId) state.file.fileId = r.fileId; else state.file.error = r.error || `Could not load the file (${xhr.status})`;
        render();
      };
      xhr.onerror = () => { state.file.error = 'Could not load the file.'; render(); };
      xhr.send(f);
    }

    async function submit() {
      const posts = Object.fromEntries(Object.entries(form.posts).filter(([, v]) => v.enabled).map(([k, v]) => [k, { privacy: v.privacy }]));
      const r = await call(() => api.post('/upload', {
        fileId: state.file?.fileId, videoUrl: form.videoUrl || undefined, title: form.title, description: form.description, aiGenerated: form.ai, posts,
      }));
      if (r) { for (const j of r.jobs) state.jobs.set(j.id, j); render(); }
    }

    function jobsView() {
      const list = [...state.jobs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, 10);
      if (!list.length) return null;
      return el('div', {}, el('h3', { text: 'Uploads' }), list.map((j) => el('div', { style: 'padding:6px 0;border-top:1px solid var(--pf-line)' },
        el('div', { class: 'row' }, el('b', { text: j.name }), el('span', { class: 'muted', text: j.title }), el('span', { class: 'sp' }),
          el('span', { class: j.state === 'failed' ? 'bad' : j.state === 'done' ? 'ok' : 'muted', text: j.state === 'uploading' ? `${Math.round(j.progress * 100)}%` : j.state })),
        j.state === 'uploading' && el('div', { class: 'meter' }, el('i', { style: `width:${Math.round(j.progress * 100)}%` })),
        j.error && el('p', { class: 'bad', text: j.error }),
        j.result && el('p', { class: 'hint' }, j.result.url ? link(j.result.url, 'Open the post') : null, j.result.url ? ' · ' : '', j.result.status || ''))));
    }

    // ---- Accounts / setup -----------------------------------------------
    const drafts = {};
    function accountsView() {
      return el('section', { style: 'display:grid;gap:12px' }, el('h2', { text: 'Accounts' }),
        el('p', { class: 'muted', text: 'Each platform signs you in on its own website. The app never sees your password, and keys are kept in this PC\'s secure store.' }),
        el('div', { class: 'grid' }, state.platforms.map((p) => {
          const d = (drafts[p.id] ||= {});
          const status = p.connected ? el('span', { class: 'pill ok', text: 'Connected' }) : p.signingIn ? el('span', { class: 'pill', text: 'Waiting for browser sign-in…' }) : el('span', { class: 'pill muted', text: 'Not connected' });
          const fields = p.fields.map((f) => el('label', { class: 'f' }, el('span', { text: f.label }),
            el('input', { type: f.secret ? 'password' : 'text', autocomplete: 'off', placeholder: f.filled ? 'Saved (type to replace)' : '', oninput: (e) => { d[f.key] = e.target.value; } }),
            f.hint && el('span', { class: 'hint', text: f.hint })));
          const actions = el('div', { class: 'row' },
            p.mode === 'oauth' && el('button', { class: 'b ghost small', onclick: async () => { if (await call(() => api.post('/config', { platform: p.id, values: d }))) { await loadPlatforms(); render(); } }, text: 'Save' }),
            el('button', { class: 'b', onclick: () => connect(p, d), text: p.connected ? 'Reconnect' : 'Connect' }),
            p.connected && el('button', { class: 'b ghost small', onclick: async () => { await call(() => api.post('/disconnect', { platform: p.id })); await loadPlatforms(); state.overview = null; loadOverview(true); }, text: 'Disconnect' }));
          return el('div', { class: 'card', style: 'display:grid;gap:10px' },
            el('div', { class: 'row' }, el('h3', { style: 'margin:0', text: p.name }), el('span', { class: 'sp' }), status),
            el('details', { open: !p.connected && !p.configured }, el('summary', { text: 'How to set this up' }), el('ol', {}, (GUIDE[p.id] || []).map((s) => el('li', { text: s })))),
            fields, actions, state.signIn?.platform === p.id && el('p', { class: 'hint' }, 'A browser tab should have opened. If not, ', link(state.signIn.authUrl, 'open the sign-in page'), '.'));
        })));
    }

    async function connect(p, d) {
      if (p.mode === 'token') {
        const r = await call(() => api.post('/connect', { platform: p.id, token: d.accessToken, values: d }));
        if (r) { await loadPlatforms(); loadOverview(true); }
        return;
      }
      if (Object.values(d).some((v) => v && v.trim())) await call(() => api.post('/config', { platform: p.id, values: d }));
      const r = await call(() => api.post('/connect', { platform: p.id }));
      if (r) { state.signIn = { platform: p.id, authUrl: r.authUrl }; await loadPlatforms(); render(); }
    }

    function render() {
      const err = state.error && el('div', { class: 'card bad', role: 'alert' }, state.error, ' ', el('button', { class: 'b ghost small', onclick: () => { state.error = null; render(); }, text: 'Dismiss' }));
      // Keep typed text: only re-render when focus isn't inside a text field.
      if (!wrap.isConnected) return;
      const a = document.activeElement;
      if (a && wrap.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'file') { pendingRender = true; return; }
      wrap.replaceChildren(...[err, overviewView(), composerView(), accountsView()].filter(Boolean));
    }
    let pendingRender = false;
    wrap.addEventListener('focusout', () => setTimeout(() => { if (pendingRender) { pendingRender = false; render(); } }, 0));

    // The host's api.on has no "off", so hook the events once and route them to whichever
    // copy of the panel is on screen now.
    active = {
      'profiles.upload': (j) => { state.jobs.set(j.id, j); render(); },
      'profiles.connected': async () => { state.signIn = null; await loadPlatforms(); loadOverview(true); },
      'profiles.error': async (e) => { state.signIn = null; state.error = `${e.platform}: ${e.message}`; await loadPlatforms(); render(); },
    };
    if (!hooked) {
      hooked = true;
      for (const t of ['profiles.upload', 'profiles.connected', 'profiles.error']) api.on(t, (d) => active && active[t] && active[t](d));
    }

    (async () => { await loadPlatforms(); await loadJobs(); render(); if (state.platforms.some((p) => p.connected)) loadOverview(false); })();
  },
};
