// The one seam between 2nd Renaissance and StarNet's vendored engine (engine/).
// Everything else in the app talks to runAgent() and makeProvider(), never to engine files directly.
'use strict';
const { runAgentLoop } = require('../engine/sidecar/loop.js');
const factory = require('../engine/sidecar/providers/factory.js');
const { makeCostEngine } = require('../engine/sidecar/cost.js');

// provider: 'openrouter' | 'anthropic' | 'openai' | 'gemini' | 'ollama' | 'custom' (llama.cpp, LM Studio)
function makeProvider({ provider, key, baseUrl }) {
  return factory.selectProvider({ provider, key, baseUrl, fetch: globalThis.fetch, clock: { now: () => Date.now() } });
}

const wireName = n => String(n).replace(/\./g, '_');

// tools: [{ name, description, parameters (JSON schema), run: async (args, ctx) => string | object }]
async function runAgent(o) {
  const tools = o.tools || [];
  const byWire = new Map(tools.map(t => [wireName(t.name), t]));
  const wire = tools.map(t => ({ type: 'function', function: { name: wireName(t.name), description: t.description, parameters: t.parameters || { type: 'object', properties: {} } } }));
  let lastError = null;
  const emit = (type, data) => {
    if (type === 'agent.run.error' && data && data.message) lastError = data;
    try { o.emit && o.emit(type, data || {}); } catch (_) {}
  };
  const dispatch = async (c) => {
    const t = byWire.get(wireName(c.name));
    if (!t) return { ok: false, isError: true, content: 'Unknown tool ' + c.name, summary: 'error' };
    if (c.parseError) return { ok: false, isError: true, content: c.parseError, summary: 'error' };
    try {
      const r = await t.run(c.args || {}, { agentId: o.agentId, signal: o.signal });
      const content = typeof r === 'string' ? r : JSON.stringify(r);
      return { ok: true, content: content.slice(0, 24000), summary: 'ok' };
    } catch (e) {
      return { ok: false, isError: true, content: 'Tool failed: ' + (e && e.message || e), summary: 'error' };
    }
  };
  const provider = o.provider;
  const cost = makeCostEngine({ priceOf: id => (provider.priceOf ? provider.priceOf(id) : null), route: o.route || '' });
  const result = await runAgentLoop({
    messages: [{ role: 'system', content: o.system }, { role: 'user', content: o.task }],
    provider, emit, cost, tools: wire, dispatch, capCtx: { agentId: o.agentId },
    limits: { maxIters: o.maxIters || 12, maxCostUsd: o.maxCostUsd || 0.5, grace: false },
    signal: o.signal, clock: { now: () => Date.now() },
    agentId: o.agentId, runId: o.runId || (o.agentId + '-' + Date.now()), model: o.model, trigger: 'user'
  });
  return {
    text: result.text || '',
    usd: result.usd || 0, tokens: result.tokens || 0, turns: result.turns || 0,
    stopReason: result.reason || null, raw: result,
    // The provider's own explanation when the run failed, worded for this app's Settings screen.
    error: result.reason === 'error' ? plainError(lastError, result) : null
  };
}

function plainError(e, result) {
  const msg = String((e && e.message) || 'The model did not answer (' + (result.failureCode || 'unknown error') + ').');
  return msg.replace(/SETTINGS\s*→\s*[A-Z &]+/g, 'Settings').replace(/\bStarNet\b/g, '2nd Renaissance').replace(/\bCommander\b/g, 'you');
}

module.exports = { makeProvider, runAgent };
