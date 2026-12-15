// Runs one story through the crew: plan, research, gather, rights, script, kit.
// Cloud brain: archivists run side by side. Local-only brain: one agent at a time, so a 4 GB PC never holds two runs.
'use strict';
const crypto = require('crypto');
const { CREW, byId, modelFor } = require('./crew.js');
const { judge } = require('./rights.js');
const { makeTools } = require('./tools.js');
const { writeKit } = require('./kit.js');

function makeStoryRunner({ store, runAgent, providerFor, emit = () => {}, fetch = globalThis.fetch, download }) {
  const live = new Map();   // storyId -> { abort, waiting: Map(askId -> resolve) }

  function create({ brief, minutes = 8, tone = 'documentary' }) {
    const s = { id: crypto.randomBytes(6).toString('hex'), title: brief.slice(0, 80), brief, minutes, tone, created: Date.now(),
      status: 'planning', beats: [], items: [], dossier: '', asks: [], spend: 0, activity: [] };
    store.saveStory(s); return s;
  }

  function note(s, agentId, text) {
    s.activity.push({ at: Date.now(), agentId, text }); s.activity = s.activity.slice(-200);
    emit('story.activity', { storyId: s.id, agentId, text });
  }

  async function runOne(s, agentId, task, extra = {}) {
    const agent = byId[agentId];
    const settings = store.settings();
    const brain = modelFor(agent, settings.brains);
    if (!brain) throw new Error('No brain is connected. Open Settings and connect a cloud key or a local model.');
    const left = settings.storyBudgetUsd - s.spend;
    if (left <= 0) throw Object.assign(new Error('This story reached its budget of $' + settings.storyBudgetUsd + '.'), { budget: true });
    const tools = makeTools({
      story: s, fetch, keys: settings.archiveKeys, media: agent.media, agentId,
      keep: it => { it.rights = judge(it); s.items.push(it); emit('story.item', { storyId: s.id, item: it }); },
      ask: (question, options) => ask(s, agentId, question, options)
    })(agent.tools);
    note(s, agentId, extra.label || 'Working');
    const r = await runAgent({
      provider: providerFor(brain), model: brain.model, route: brain.provider, agentId, runId: s.id + '-' + agentId + '-' + Date.now(),
      system: agent.brief + '\n\nStory: ' + s.brief + '\nTarget length: ' + s.minutes + ' minutes. Tone: ' + s.tone + '.',
      task, tools, maxIters: extra.maxIters || 14, maxCostUsd: Math.min(left, 0.5), signal: live.get(s.id) && live.get(s.id).abort.signal,
      emit: (type, d) => { if (type === 'agent.tool_call') note(s, agentId, describe(d.name, d.argsSummary)); }
    });
    if (r.error) {
      store.spend({ storyId: s.id, agentId, model: brain.model, provider: brain.provider, usd: r.usd, tokens: r.tokens, local: brain.provider === 'ollama' || brain.provider === 'custom' });
      s.spend += r.usd; store.saveStory(s);
      throw new Error(agent.name + ' could not reach its model (' + brain.provider + ', ' + (brain.model || 'no model set') + '): ' + r.error);
    }
    s.spend += r.usd;
    store.spend({ storyId: s.id, agentId, model: brain.model, provider: brain.provider, usd: r.usd, tokens: r.tokens, local: brain.provider === 'ollama' || brain.provider === 'custom' });
    store.saveStory(s); emit('story.update', { storyId: s.id });
    return r;
  }

  function ask(s, agentId, question, options) {
    const id = crypto.randomBytes(4).toString('hex');
    s.asks.push({ id, agentId, question, options, at: Date.now() }); store.saveStory(s);
    emit('story.ask', { storyId: s.id, id, agentId, question, options });
    return new Promise(res => live.get(s.id).waiting.set(id, res));
  }

  function answer(storyId, askId, choice) {
    const s = store.story(storyId); if (!s) return false;
    const a = s.asks.find(x => x.id === askId); if (!a || a.answer) return false;
    a.answer = choice; store.saveStory(s);
    const l = live.get(storyId); const res = l && l.waiting.get(askId);
    if (res) { l.waiting.delete(askId); res(choice); }
    return true;
  }

  // Yellow items wait for the user; nothing downloads until they choose.
  function decideItem(storyId, itemId, choice) {
    const s = store.story(storyId); if (!s) return null;
    const it = s.items.find(x => x.id === itemId); if (!it) return null;
    if (choice === 'skip') s.items = s.items.filter(x => x !== it);
    else { it.approved = choice === 'use'; it.linkOnly = choice === 'link'; }
    return store.saveStory(s);
  }

  async function run(storyId) {
    const s = store.story(storyId);
    const settings = store.settings();
    const serial = !settings.brains.cloud;   // local-only: one at a time
    live.set(s.id, { abort: new AbortController(), waiting: new Map() });
    try {
      s.status = 'planning'; store.saveStory(s);
      const first = await runOne(s, 'head', 'Plan the story now by calling the plan_write tool.', { label: 'Planning the story' });
      // Small models often write the plan as text instead of calling the tool: use their list if there is one,
      // otherwise ask once more, firmly.
      if (!s.beats.length) s.beats = beatsFromText(first.text);
      if (!s.beats.length) {
        const again = await runOne(s, 'head', 'You must call the plan_write tool now with 5 to 9 beats. Do not reply with text.', { label: 'Planning the story (second try)', maxIters: 4 });
        if (!s.beats.length) s.beats = beatsFromText(again.text);
      }
      if (!s.beats.length) throw new Error('The Team Head\'s model (' + (modelFor(byId.head, store.settings().brains) || {}).model + ') did not make a plan. Small local models sometimes cannot use tools: connect a cloud brain in Settings, or pick a larger local model, then press Continue.');
      store.saveStory(s);
      const beatList = s.beats.map(b => b.id + ': ' + b.title + ' - ' + (b.summary || '')).join('\n');

      s.status = 'researching'; store.saveStory(s);
      const research = runOne(s, 'historian', 'Beats:\n' + beatList + '\n\nResearch them and save the dossier with doc.write name "dossier".', { label: 'Building the timeline', maxIters: 20 });
      const gather = ['photo', 'sound', 'film'].map(id => () => runOne(s, id,
        'For each beat, search and keep the best items.\n' + s.beats.map(b => b.id + ': ' + b.title + ' | search: ' + (b[{ photo: 'photoQuery', sound: 'audioQuery', film: 'filmQuery' }[id]] || b.title)).join('\n'),
        { label: 'Searching archives', maxIters: 24 }));
      if (serial) { await research; for (const g of gather) await g(); }
      else await Promise.all([research, ...gather.map(g => g())]);

      s.status = 'checking rights'; store.saveStory(s);
      const unclear = s.items.filter(it => it.rights && it.rights.status === 'unclear');
      if (unclear.length) await runOne(s, 'rights', 'Review these items:\n' + unclear.map(it => it.id + ' | ' + it.title + ' | ' + it.date + ' | ' + it.archive + ' | ' + (it.rightsText || 'no rights text')).join('\n'), { label: 'Checking rights' });

      s.status = 'writing'; store.saveStory(s);
      await runOne(s, 'writer', 'Dossier:\n' + (s.dossier || '(none)').slice(0, 20000) + '\n\nMedia by beat:\n' +
        s.beats.map(b => b.id + ': ' + s.items.filter(i => i.beat === b.id).map(i => i.kind + ' "' + i.title + '"').join('; ')).join('\n') +
        '\n\nWrite narration for every beat with doc.write name "beat".', { label: 'Writing narration' });

      s.status = 'ready'; store.saveStory(s);
      await buildKit(s.id);
      note(s, 'head', 'Story Kit ready'); emit('story.done', { storyId: s.id });
    } catch (e) {
      s.status = e.budget ? 'paused: budget' : 'stopped'; s.error = e.message; store.saveStory(s);
      emit('story.error', { storyId: s.id, message: e.message });
    } finally { live.delete(s.id); }
  }

  async function buildKit(storyId) {
    const s = store.story(storyId);
    const out = await writeKit(s, store.kitsDir, { download });
    s.kitDir = out.dir; store.saveStory(s); emit('story.kit', { storyId, dir: out.dir });
    return out;
  }

  function stop(storyId) { const l = live.get(storyId); if (l) l.abort.abort(); return !!l; }

  return { create, run, answer, decideItem, buildKit, stop, isRunning: id => live.has(id) };
}

// "1. Early life - born in Texas" / "- Flight school" lines -> beats
function beatsFromText(text) {
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(l => /^(\d+[.)]|[-*•])\s+\S/.test(l));
  return lines.slice(0, 12).map((l, i) => {
    const body = l.replace(/^(\d+[.)]|[-*•])\s+/, '').replace(/\*\*/g, '');
    const [title, ...rest] = body.split(/\s+[-–—:]\s+|:\s+/);
    return { id: 'b' + (i + 1), title: title.slice(0, 100), summary: rest.join(' ').slice(0, 300) };
  }).filter(b => b.title);
}

function describe(tool, args) {
  const a = String(args || '').slice(0, 70);
  return ({ archive_search: 'Searching archives: ', candidate_keep: 'Kept an item ', wiki_search: 'Searching Wikipedia: ', wiki_read: 'Reading ', web_read: 'Reading ', doc_write: 'Writing ', plan_write: 'Writing the plan', ask_user: 'Asking you a question', rights_review: 'Reviewing rights ' }[tool] || tool + ' ') + (tool === 'plan_write' || tool === 'ask_user' ? '' : a);
}

module.exports = { makeStoryRunner, beatsFromText };
