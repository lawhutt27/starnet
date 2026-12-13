// 2nd Renaissance interface. Plain ES module, no build step. Talks only to the local server.
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + (Number(n) || 0).toFixed(2);
const api = {
  async get(p) { const r = await fetch('/api' + p); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Request failed'); return j; },
  async post(p, body) { const r = await fetch('/api' + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'Request failed'); return j; },
  on(type, fn) { (listeners[type] ||= []).push(fn); }
};
const listeners = {};
const main = $('#main');
let status = null, current = { tab: 'home', story: null };

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('on'), 3500); }
async function guard(fn) { try { await fn(); } catch (e) { toast(e.message); } }

const ev = new EventSource('/api/events');
ev.onmessage = e => {
  const { type, data } = JSON.parse(e.data);
  (listeners[type] || []).forEach(f => f(data)); (listeners['*'] || []).forEach(f => f(type, data));
  if (type.startsWith('story.')) { refreshSide(); if (current.tab === 'story' && current.story === data.storyId) renderStory(current.story, true); if (current.tab === 'stories') renderStories(); }
  if (type === 'story.ask') toast('A question is waiting for you.');
  if (type === 'story.done') toast('Story Kit ready.');
  if (type === 'story.error') toast(data.message);
  if (/\.error$/.test(type) && !type.startsWith('story.') && data && data.message) toast(data.message);   // modules report failures the same way
};

// ---------- navigation ----------
function show(tab, arg) {
  current = { tab, story: arg || null };
  document.querySelectorAll('#side button').forEach(b => b.toggleAttribute('aria-current', b.dataset.tab === (tab === 'story' ? 'stories' : tab)));
  document.querySelectorAll('#side button[aria-current]').forEach(b => b.setAttribute('aria-current', 'page'));
  ({ home: renderHome, stories: renderStories, story: () => renderStory(arg), dashboard: renderDashboard, settings: renderSettings, help: renderHelp, welcome: renderWelcome }[tab] || (() => renderModule(tab)))();
  main.focus();
}
document.addEventListener('click', e => { const b = e.target.closest('#side button[data-tab]'); if (b) show(b.dataset.tab); });
document.addEventListener('keydown', e => { if (e.key === 'F1') { e.preventDefault(); show('help'); } });

async function refreshSide() {
  const [stories, dash] = await Promise.all([api.get('/stories'), api.get('/dashboard')]);
  const waiting = stories.reduce((t, s) => t + s.open, 0);
  const b = $('#waitBadge'); b.hidden = !waiting; b.textContent = waiting;
  $('#sideSpend').innerHTML = 'Spent in 30 days<b>' + money(dash.spend30) + '</b>';
}

// ---------- first run ----------
function renderWelcome() {
  main.innerHTML = `<h1>Welcome to 2nd Renaissance</h1>
  <p>Give the crew a story, a theme or a historical figure. Seven research agents find real archive photos, recordings and film, check the rights on each one, and write the research and a narration draft. You get a Story Kit folder to edit in Cinematic Lab.</p>
  <h2>How should the crew think?</h2>
  <div class="choice">
    <button data-c="cloud"><span class="rec">Recommended on this PC</span><b>Cloud brain</b><small>Paste an OpenRouter key (or another provider's). Fast and capable. A typical story costs well under $1.</small></button>
    <button data-c="local"><b>Free, on this PC</b><small>Uses Ollama with a small model. No bill, no account. Slower, and rougher on long stories.</small></button>
    <button data-c="both"><b>Both</b><small>Cloud for planning and writing, local for small jobs like sorting search results. Saves money.</small></button>
  </div>
  <p class="mute">You can change this any time in Settings.</p>`;
  main.querySelectorAll('.choice button').forEach(b => b.onclick = () => renderSettings(b.dataset.c));
}

// ---------- home ----------
function renderHome() {
  main.innerHTML = `<h1>What story should the crew research?</h1>
  <p class="mute">A person, an event, a place or a theme. The more specific, the better the media.</p>
  <form id="newStory" class="big">
    <textarea id="brief" required placeholder="Bessie Coleman, the first Black woman to earn a pilot's licence"></textarea>
    <div class="examples" id="ex"></div>
    <div class="row">
      <label class="f">Length<select id="minutes"><option value="3">3 minutes</option><option value="8" selected>8 minutes</option><option value="15">15 minutes</option><option value="30">30 minutes</option></select></label>
      <label class="f">Tone<select id="tone"><option>documentary</option><option>dramatic</option><option>light and curious</option><option>for kids</option></select></label>
      <button class="b" style="margin-top:20px">Start research</button>
    </div>
  </form>`;
  $('#ex').innerHTML = ['The 1927 Mississippi flood', 'Harlem Hellfighters in World War I', 'Early radio in the 1920s', 'Nellie Bly\'s trip around the world'].map(x => `<button type="button">${esc(x)}</button>`).join('');
  $('#ex').onclick = e => { if (e.target.tagName === 'BUTTON') $('#brief').value = e.target.textContent; };
  $('#newStory').onsubmit = e => { e.preventDefault(); guard(async () => {
    if (!status.brains.cloud && !status.brains.local) { toast('Connect a brain first.'); return renderWelcome(); }
    const s = await api.post('/stories', { brief: $('#brief').value, minutes: $('#minutes').value, tone: $('#tone').value });
    show('story', s.id);
  }); };
}

// ---------- stories ----------
async function renderStories() {
  const list = await api.get('/stories');
  main.innerHTML = `<h1>Your stories</h1>` + (list.length ? `<div class="list">${list.map(s => `<div class="item" data-id="${esc(s.id)}" tabindex="0"><div><h3>${esc(s.title)}</h3><span class="mute">${s.items} items · ${money(s.spend)}${s.open ? ' · <b style="color:var(--acc)">' + s.open + ' waiting on you</b>' : ''}</span></div><span class="status ${esc(s.status)}" data-s="${esc(s.status)}">${esc(s.status)}</span></div>`).join('')}</div>`
    : `<div class="card"><h3>No stories yet</h3><p>Start one from New story. It will show up here while the crew works.</p></div>`);
  main.querySelectorAll('.item').forEach(el => { el.onclick = () => show('story', el.dataset.id); el.onkeydown = e => e.key === 'Enter' && el.click(); });
}

const STAGES = ['planning', 'researching', 'checking rights', 'writing', 'ready'];
async function renderStory(id, keepScroll) {
  const top = main.scrollTop;
  const s = await api.get('/stories/' + id);
  const at = STAGES.indexOf(s.status);
  const asks = s.asks.filter(a => !a.answer);
  const yellow = s.items.filter(i => i.rights?.label === 'yellow' && !i.approved && !i.linkOnly);
  const running = !['ready', 'stopped'].includes(s.status) && !s.status.startsWith('paused');
  main.innerHTML = `<h1>${esc(s.title)}</h1>
  <div class="row mute">${money(s.spend)} spent · ${s.items.length} items found ${running ? '<button class="b ghost small" id="stop">Stop</button>' : s.status !== 'ready' ? '<button class="b small" id="resume">Continue</button>' : ''}</div>
  <div class="steps">${STAGES.map((st, i) => `<span class="${i < at || s.status === 'ready' ? 'done' : i === at ? 'on' : ''}">${esc(st[0].toUpperCase() + st.slice(1))}</span>`).join('')}</div>
  ${s.error ? `<div class="card ask"><h3>The crew stopped</h3><p>${esc(s.error)}</p></div>` : ''}
  ${asks.map(a => `<div class="card ask"><h3>${esc(a.question)}</h3><div class="row">${a.options.map(o => `<button class="b small" data-ask="${esc(a.id)}" data-v="${esc(o)}">${esc(o)}</button>`).join('')}</div></div>`).join('')}
  ${yellow.length ? `<h2>Waiting on you: ${yellow.length} item${yellow.length > 1 ? 's' : ''} ${yellow.length > 1 ? 'need' : 'needs'} a rights decision</h2><div class="media">${yellow.map(card).join('')}</div>` : ''}
  ${s.status === 'ready' ? `<div class="card"><h3>Your Story Kit is ready</h3><p>Open the folder, then in Cinematic Lab press Import Story Kit (or drag the media folder and narration.srt into the library).</p><div class="row"><button class="b" id="open">Open folder</button><button class="b ghost" id="rebuild">Rebuild kit after changes</button></div></div>` : ''}
  <h2>What the crew is doing</h2><div class="card feed">${s.activity.slice().reverse().map(a => `<div><b>${esc(agentName(a.agentId))}</b>: ${esc(a.text)}</div>`).join('') || '<div class="mute">Starting…</div>'}</div>
  ${s.beats.map((b, i) => { const its = s.items.filter(x => x.beat === b.id && !(x.rights?.label === 'yellow' && !x.approved && !x.linkOnly));
    return `<h2>${i + 1}. ${esc(b.title)}</h2>${b.summary ? `<p class="mute">${esc(b.summary)}</p>` : ''}${b.narration ? `<div class="card"><p>${esc(b.narration)}</p></div>` : ''}<div class="media">${its.map(card).join('') || '<p class="mute">No media yet.</p>'}</div>`; }).join('')}`;
  if (keepScroll) main.scrollTop = top;
  main.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => guard(async () => { await api.post('/stories/' + id + '/answer', { askId: b.dataset.ask, choice: b.dataset.v }); renderStory(id, true); }));
  main.querySelectorAll('[data-item]').forEach(b => b.onclick = () => guard(async () => { await api.post('/stories/' + id + '/item', { itemId: b.dataset.item, choice: b.dataset.v }); renderStory(id, true); refreshSide(); }));
  $('#stop') && ($('#stop').onclick = () => guard(() => api.post('/stories/' + id + '/stop')));
  $('#resume') && ($('#resume').onclick = () => guard(() => api.post('/stories/' + id + '/resume')));
  $('#open') && ($('#open').onclick = () => guard(() => api.post('/stories/' + id + '/open')));
  $('#rebuild') && ($('#rebuild').onclick = () => guard(async () => { await api.post('/stories/' + id + '/kit'); toast('Kit rebuilt.'); }));
}
const LABEL = { green: 'Use it', yellow: 'You decide', red: 'Link only' };
function card(it) {
  const l = it.rights?.label || 'yellow';
  const undecided = l === 'yellow' && !it.approved && !it.linkOnly;
  return `<div class="m"><div class="thumb" style="${it.thumb ? `background-image:url('${esc(it.thumb)}')` : ''}">${it.thumb ? '' : esc(it.kind)}</div>
  <div class="meta"><b>${esc(it.title || 'Untitled')}</b><small>${esc(it.date || 'undated')} · ${esc(it.archive)}</small>
  <span><span class="pill ${l}">${LABEL[l]}</span></span><small>${esc(it.rights?.reason || '')}</small>${it.rightsAdvice ? `<small>Rights Desk suggests: ${esc(it.rightsAdvice.recommend)}. ${esc(it.rightsAdvice.why)}</small>` : ''}
  ${it.url ? `<small><a href="${esc(it.url)}" target="_blank" rel="noopener">Archive record</a></small>` : ''}</div>
  ${undecided ? `<div class="acts"><button class="b small" data-item="${esc(it.id)}" data-v="use">Use it</button><button class="b ghost small" data-item="${esc(it.id)}" data-v="link">Link only</button><button class="b ghost small" data-item="${esc(it.id)}" data-v="skip">Skip</button></div>` : ''}</div>`;
}
const agentName = id => (status.crew.find(c => c.id === id) || { name: id }).name;

// ---------- dashboard ----------
async function renderDashboard() {
  const d = await api.get('/dashboard');
  const max = Math.max(0.01, ...d.byAgent.map(a => a.usd));
  main.innerHTML = `<h1>Dashboard</h1><p class="mute">Spend comes from this PC's own ledger of every model call. Income is what you entered or what a connected account reports, and says which.</p>
  <div class="kpis"><div class="kpi"><b>${money(d.spend30)}</b><span>Model spend, 30 days</span></div><div class="kpi"><b>${money(d.income30)}</b><span>Income, 30 days</span></div>
  <div class="kpi"><b>${money(d.fees)}</b><span>Licence fees paid</span></div><div class="kpi"><b>${money(d.income30 - d.spend30 - d.fees30)}</b><span>Profit, 30 days</span></div></div>
  <h2>Spend by agent</h2><div class="card">${d.byAgent.map(a => `<div class="bar"><span>${esc(a.name)}</span><span><i style="width:${(a.usd / max * 100).toFixed(1)}%"></i></span><span class="v">${money(a.usd)}</span></div>`).join('')}
  <p class="mute" style="margin:8px 0 0">${d.localRuns} ${d.localRuns === 1 ? 'run' : 'runs'} on this PC (free), ${d.cloudRuns} in the cloud.</p></div>
  <h2>Spend by story</h2><div class="card">${d.byStory.map(s => `<div class="bar"><span>${esc(s.title)}</span><span></span><span class="v">${money(s.usd)}</span></div>`).join('') || '<span class="mute">No stories yet.</span>'}</div>
  <h2>Add income or a licence fee</h2><form id="inc" class="card row">
    <label class="f">Amount ($)<input id="amt" type="number" step="0.01" min="0" required></label>
    <label class="f">What<input id="lbl" placeholder="YouTube, November"></label>
    <label class="f">Type<select id="kind"><option value="income">Income</option><option value="fee">Licence fee</option></select></label>
    <button class="b" style="margin-top:20px">Add</button></form>
  <p class="mute">Connecting YouTube Analytics to fill this in automatically comes in a later update.</p>
  ${d.income.length ? `<div class="card">${d.income.map(i => `<div class="bar"><span>${esc(i.label || i.kind)}</span><span class="mute">${new Date(i.at).toLocaleDateString()} · ${esc(i.source)}</span><span class="v">${i.kind === 'fee' ? '−' : ''}${money(i.amount)}</span></div>`).join('')}</div>` : ''}`;
  $('#inc').onsubmit = e => { e.preventDefault(); guard(async () => { await api.post('/income', { amount: $('#amt').value, label: $('#lbl').value, kind: $('#kind').value }); renderDashboard(); refreshSide(); }); };
}

// ---------- settings ----------
// Default model per provider. OpenRouter's auto router picks a model per request; others need the model you pay for.
const CLOUD = [['openrouter', 'OpenRouter (one key, many models)', 'openrouter/auto'], ['anthropic', 'Anthropic', 'claude-sonnet-5-5'], ['openai', 'OpenAI', ''], ['gemini', 'Google Gemini', '']];
async function renderSettings(focus) {
  status = await api.get('/status'); const s = status.settings; const local = await api.get('/brains/local');
  const c = s.brains.cloud || {}, l = s.brains.local || {};
  main.innerHTML = `<h1>Settings</h1>
  <h2 id="cloudH">Cloud brain</h2><form class="card" id="cloudF"><p class="mute">Used by the Team Head, Historian and Script Writer. Your key is stored only on this PC.</p>
   <div class="row"><label class="f">Provider<select id="cp">${CLOUD.map(([id, n]) => `<option value="${id}" ${c.provider === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
   <label class="f" style="flex:1">API key ${status.hasKey[c.provider] ? '(saved; leave blank to keep)' : ''}<input id="ck" type="password" autocomplete="off" placeholder="Paste your key"></label>
   <label class="f">Model<input id="cm" placeholder="model name" value="${esc(c.model || CLOUD[0][2])}"></label></div>
   <div class="row" style="margin-top:12px"><button class="b">Save cloud brain</button><button type="button" class="b ghost" id="ctest">Test it</button>${c.provider ? '<button type="button" class="b ghost" id="coff">Turn off</button>' : ''}</div></form>
  <h2 id="localH">Local brain</h2><div class="card"><p class="mute">This PC has ${local.memGb.toFixed(1)} GB of memory (${local.freeGb.toFixed(1)} GB free now). Suggested model: <b>${esc(local.advice)}</b>.</p>
   ${local.ollama ? (local.models.length ? `<form id="localF" class="row"><label class="f">Model<select id="lm">${local.models.map(m => `<option ${l.model === m.name ? 'selected' : ''} value="${esc(m.name)}">${esc(m.name)} (${m.gb} GB)</option>`).join('')}</select></label><button class="b" style="margin-top:20px">Use this model</button>${l.model ? '<button type="button" class="b ghost" id="loff" style="margin-top:20px">Turn off</button>' : ''}</form>`
     : `<p>Ollama is running but has no models. Open a terminal and run <code>ollama pull ${esc(local.advice.split(' ')[0])}</code>, then come back here.</p>`)
     : `<p>Ollama isn't running on this PC. <a href="https://ollama.com/download/windows" target="_blank" rel="noopener">Download Ollama for Windows</a>, install it, then run <code>ollama pull ${esc(local.advice.split(' ')[0])}</code> and reopen Settings.</p>
        <p class="mute">Using llama.cpp or LM Studio instead? Enter its address:</p><form id="customF" class="row"><label class="f" style="flex:1">Server address<input id="cu" placeholder="http://127.0.0.1:8080/v1" value="${esc(l.provider === 'custom' ? l.baseUrl : '')}"></label><label class="f">Model name<input id="cmn" value="${esc(l.provider === 'custom' ? l.model : '')}"></label><button class="b" style="margin-top:20px">Use it</button></form>`}</div>
  <h2>Budget and storage</h2><form class="card row" id="budF">
   <label class="f">Most per story ($)<input id="sb" type="number" step="0.1" min="0" value="${s.storyBudgetUsd}"></label>
   <label class="f">Most per month ($)<input id="mb" type="number" step="1" min="0" value="${s.monthBudgetUsd}"></label>
   <label class="f">Media storage limit (GB)<input id="cap" type="number" step="1" min="1" value="${s.mediaCapGb}"></label>
   <button class="b" style="margin-top:20px">Save</button></form>
  <h2>Archive keys (optional)</h2><form class="card row" id="arcF"><p class="mute" style="flex-basis:100%">Library of Congress, Wikimedia Commons and Internet Archive work without keys. A free National Archives key adds federal photos and newsreels.</p>
   <label class="f" style="flex:1">National Archives key<input id="nk" type="password" value="${esc(s.archiveKeys.nara ? '••••••••' : '')}"></label><button class="b" style="margin-top:20px">Save</button></form>`;
  $('#cp').onchange = () => { $('#cm').value = (CLOUD.find(x => x[0] === $('#cp').value) || [])[2] || ''; };
  if (focus === 'local' || focus === 'both') $('#localH').scrollIntoView();
  $('#cloudF').onsubmit = e => { e.preventDefault(); guard(async () => { await api.post('/brains', { slot: 'cloud', provider: $('#cp').value, model: $('#cm').value.trim(), key: $('#ck').value }); toast('Cloud brain saved.'); renderSettings(); }); };
  $('#ctest').onclick = () => guard(async () => { const r = await api.post('/brains/test', { provider: $('#cp').value, model: $('#cm').value, key: $('#ck').value }); toast(r.ok ? 'It works.' : 'That key didn\'t work: ' + (r.error || r.detail?.status || 'refused')); });
  $('#coff') && ($('#coff').onclick = () => guard(async () => { await api.post('/brains', { slot: 'cloud' }); renderSettings(); }));
  $('#localF') && ($('#localF').onsubmit = e => { e.preventDefault(); guard(async () => { await api.post('/brains', { slot: 'local', provider: 'ollama', model: $('#lm').value }); toast('Local brain saved.'); renderSettings(); }); });
  $('#loff') && ($('#loff').onclick = () => guard(async () => { await api.post('/brains', { slot: 'local' }); renderSettings(); }));
  $('#customF') && ($('#customF').onsubmit = e => { e.preventDefault(); guard(async () => { await api.post('/brains', { slot: 'local', provider: 'custom', baseUrl: $('#cu').value.trim(), model: $('#cmn').value.trim() }); toast('Local server saved.'); renderSettings(); }); });
  $('#budF').onsubmit = e => { e.preventDefault(); guard(async () => { await api.post('/settings', { storyBudgetUsd: +$('#sb').value, monthBudgetUsd: +$('#mb').value, mediaCapGb: +$('#cap').value }); toast('Saved.'); }); };
  $('#arcF').onsubmit = e => { e.preventDefault(); guard(async () => { const v = $('#nk').value; if (!v.startsWith('•')) await api.post('/settings', { archiveKeys: Object.assign({}, s.archiveKeys, { nara: v.trim() || undefined }) }); toast('Saved.'); }); };
}

// ---------- help ----------
function renderHelp() {
  main.innerHTML = `<h1>How to use 2nd Renaissance</h1><ol class="guide">
  <li><b>Connect a brain.</b> Settings, then Cloud brain: pick a provider, paste your key, press Test it. Or set up a free local model under Local brain. On a 4 GB PC the cloud brain is much faster; the local one is fine for small jobs.</li>
  <li><b>Start a story.</b> In New story, type a person, event, place or theme, choose a length and tone, and press Start research.</li>
  <li><b>Watch or walk away.</b> The story page shows what each agent is doing. You can switch tabs or minimise the window; the crew keeps working. It stops before going over your budget (Settings).</li>
  <li><b>Answer what is waiting on you.</b> The red badge on Your stories counts questions and rights decisions. Each one has buttons: Use it, Link only, or Skip. Nothing marked "You decide" is downloaded until you choose.</li>
  <li><b>Review the media.</b> Each beat shows its photos, recordings and clips with their date, archive and rights label. Open the archive record to see more.</li>
  <li><b>Take the kit to Cinematic Lab.</b> When the story says ready, press Open folder. In Cinematic Lab, press Import Story Kit, or drag the media folder and narration.srt into the library. Paste credits.txt into your end titles and video description.</li>
  <li><b>Track money.</b> Dashboard shows what each story cost. Add income and any licence fees there to see profit.</li></ol>
  <h2>Rights labels</h2><p><span class="pill green">Use it</span> Public domain, a US government work, or an open licence with its credit line ready.</p>
  <p><span class="pill yellow">You decide</span> The rights are unclear or need care. The reason is on the card.</p>
  <p><span class="pill red">Link only</span> In copyright or from a paid archive. Saved as a link in links.csv so you can licence it.</p>
  <p class="mute">Rights labels are a guide for sorting, not legal advice.</p>
  <h2>If something goes wrong</h2>
  <p><b>"No brain is connected"</b>: open Settings and connect a cloud key or a local model.</p>
  <p><b>"Reached its budget"</b>: raise the per-story amount in Settings, then press Continue on the story.</p>
  <p><b>An archive is unavailable</b>: the crew carries on with the others. Try the story again later for more media.</p>
  <p><b>The app feels slow</b>: use a smaller local model (qwen3:0.6b) or the cloud brain, and close other heavy apps such as Chrome.</p>`;
}

// ---------- modules ----------
const loadedPanels = {};
async function renderModule(id) {
  const m = (window.__mods || []).find(x => x.id === id); if (!m) return renderHome();
  main.innerHTML = '<div id="modRoot"></div>';
  try { const mod = loadedPanels[id] ||= (await import(m.panel)).default; await mod.mount($('#modRoot'), Object.assign({}, api, { get: p => api.get('/' + id + p), post: (p, b) => api.post('/' + id + p, b) })); }
  catch (e) { main.innerHTML = `<div class="card ask"><h3>${esc(m.name)} could not open</h3><p>${esc(e.message)}</p></div>`; }
}

// ---------- start ----------
(async () => {
  status = await api.get('/status');
  window.__mods = await api.get('/modules');
  $('#modTabs').innerHTML = window.__mods.filter(m => m.panel).map(m => `<button data-tab="${esc(m.id)}">${esc(m.name)}</button>`).join('');
  refreshSide();
  const h = location.hash.slice(1);
  if (h.startsWith('story-')) show('story', h.slice(6)); else if (h) show(h);
  else show(status.brains.cloud || status.brains.local ? 'home' : 'welcome');
})();
