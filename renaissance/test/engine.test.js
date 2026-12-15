'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { runAgent } = require('../core/engine.js');

// A scripted provider: first turn calls a tool, second turn answers using its result.
function fakeProvider() {
  let turn = 0;
  return {
    contextLimit: () => 32000, outputLimit: () => 4000, priceOf: () => ({ in: 1, out: 2 }),
    async *stream(req) {
      turn++;
      if (turn === 1) {
        yield { type: 'tool_start', index: 0, id: 'c1', name: 'archive_search' };
        yield { type: 'tool_args', index: 0, chunk: '{"q":"Bessie Coleman"}' };
        yield { type: 'tool_done', index: 0 };
        yield { type: 'usage', usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } };
        yield { type: 'done', finishReason: 'tool_calls' };
      } else {
        const last = req.messages[req.messages.length - 1];
        yield { type: 'text', delta: 'Found: ' + String(last.content) };
        yield { type: 'usage', usage: { prompt_tokens: 150, completion_tokens: 8, total_tokens: 158 } };
        yield { type: 'done', finishReason: 'stop' };
      }
    }
  };
}

test('runAgent drives the vendored loop through a tool call to an answer', async () => {
  const seen = [];
  const r = await runAgent({
    provider: fakeProvider(), model: 'fake', agentId: 'photo', system: 'You find photos.', task: 'Find a portrait.',
    tools: [{ name: 'archive.search', description: 'Search archives', parameters: { type: 'object', properties: { q: { type: 'string' } } },
      run: async (a) => { seen.push(a.q); return '1 result for ' + a.q; } }]
  });
  assert.deepStrictEqual(seen, ['Bessie Coleman']);
  assert.match(JSON.stringify(r.raw), /1 result for Bessie Coleman/);
});

test('a provider failure comes back as a plain error message', async () => {
  const { makeProvider } = require('../core/engine.js');
  const r = await runAgent({ provider: makeProvider({ provider: 'custom', baseUrl: 'http://127.0.0.1:9/v1' }), model: 'x', agentId: 'head', system: 's', task: 't', tools: [] });
  assert.strictEqual(r.stopReason, 'error');
  assert.match(r.error, /fetch failed/);
  assert.doesNotMatch(r.error, /SETTINGS →|StarNet/);
});
