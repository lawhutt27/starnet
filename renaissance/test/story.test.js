'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { makeStore } = require('../core/store.js');
const { makeStoryRunner } = require('../core/story.js');

// A stand-in for the model: each agent calls its tools the way a good model would.
async function fakeRunAgent(o) {
  const t = Object.fromEntries(o.tools.map(x => [x.name, x]));
  if (o.agentId === 'head') await t['plan.write'].run({ title: 'Bessie Coleman', beats: [{ title: 'Texas' }, { title: 'France' }] });
  if (o.agentId === 'historian') await t['doc.write'].run({ name: 'dossier', text: '# Dossier\n1892: born in Atlanta, Texas.' });
  if (o.agentId === 'photo') { await t['archive.search'].run({ q: 'Bessie Coleman' }); await t['candidate.keep'].run({ id: 'commons:1', beat: 'b2', reason: 'portrait' }); }
  if (o.agentId === 'writer') { await t['doc.write'].run({ name: 'beat', beat: 'b1', text: 'She was born in 1892.' }); await t['doc.write'].run({ name: 'beat', beat: 'b2', text: 'She flew.' }); }
  return { text: 'done', usd: 0.01, tokens: 100 };
}
const commonsFetch = async (url) => ({ ok: true, json: async () => (/commons/.test(url)
  ? { query: { pages: { 1: { pageid: 1, title: 'File:Coleman.jpg', imageinfo: [{ url: 'https://u/c.jpg', descriptionurl: 'd', extmetadata: { DateTimeOriginal: { value: '1921' } } }] } } } } : {}) });

test('a story runs through every agent and produces a kit', async () => {
  const store = makeStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ren-')));
  store.saveSettings({ brains: { cloud: { provider: 'openrouter', model: 'x' }, local: null } });
  const events = [];
  const runner = makeStoryRunner({ store, runAgent: fakeRunAgent, providerFor: () => ({}), fetch: commonsFetch, emit: (t) => events.push(t),
    download: async (u, p) => fs.writeFileSync(p, 'img') });
  const s = runner.create({ brief: 'Bessie Coleman, first Black woman pilot' });
  await runner.run(s.id);
  const done = store.story(s.id);
  assert.strictEqual(done.status, 'ready', done.error);
  assert.strictEqual(done.beats.length, 2); assert.match(done.dossier, /1892/);
  const photos = done.items.filter(i => i.archive === 'Wikimedia Commons');
  assert.ok(photos.length >= 1); assert.strictEqual(photos[0].rights.label, 'green');
  assert.ok(fs.existsSync(path.join(done.kitDir, 'kit.json')));
  assert.ok(events.includes('story.done'));
  assert.ok(store.ledger().length >= 5);
});

test('a story stops with a plain message when no brain is connected', async () => {
  const store = makeStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ren-')));
  const runner = makeStoryRunner({ store, runAgent: fakeRunAgent, providerFor: () => ({}) });
  const s = runner.create({ brief: 'x' }); await runner.run(s.id);
  assert.match(store.story(s.id).error, /No brain is connected/);
});

test('a model error is shown in plain words, not as a missing plan', async () => {
  const store = makeStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ren-')));
  store.saveSettings({ brains: { cloud: { provider: 'openrouter', model: 'openrouter/auto' }, local: null } });
  const runner = makeStoryRunner({ store, providerFor: () => ({}), runAgent: async () => ({ text: '', usd: 0, tokens: 0, error: 'Your key was refused (401).' }) });
  const s = runner.create({ brief: 'x' }); await runner.run(s.id);
  assert.match(store.story(s.id).error, /Team Head could not reach its model \(openrouter, openrouter\/auto\): Your key was refused/);
});

test('a plan written as text instead of a tool call is still used', async () => {
  const store = makeStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ren-')));
  store.saveSettings({ brains: { cloud: null, local: { provider: 'ollama', model: 'qwen3:1.7b' } } });
  const runner = makeStoryRunner({ store, providerFor: () => ({}), fetch: async () => ({ ok: true, json: async () => ({}) }),
    runAgent: async o => ({ text: o.agentId === 'head' ? '1. Early life - Texas\n2. Flight school - France' : 'ok', usd: 0, tokens: 1 }) });
  const s = runner.create({ brief: 'x' }); await runner.run(s.id);
  const done = store.story(s.id);
  assert.deepStrictEqual(done.beats.map(b => b.title), ['Early life', 'Flight school']);
  assert.strictEqual(done.status, 'ready', done.error);
});

test('when no plan comes back at all, the message says what to do', async () => {
  const store = makeStore(fs.mkdtempSync(path.join(os.tmpdir(), 'ren-')));
  store.saveSettings({ brains: { cloud: null, local: { provider: 'ollama', model: 'qwen3:0.6b' } } });
  let calls = 0;
  const runner = makeStoryRunner({ store, providerFor: () => ({}), runAgent: async () => { calls++; return { text: 'Sure! Let me think.', usd: 0, tokens: 1 }; } });
  const s = runner.create({ brief: 'x' }); await runner.run(s.id);
  assert.strictEqual(calls, 2);
  assert.match(store.story(s.id).error, /qwen3:0\.6b\) did not make a plan.*connect a cloud brain/);
});
