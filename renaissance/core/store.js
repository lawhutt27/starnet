// Everything 2nd Renaissance keeps lives in one folder on this PC: settings, stories, kits and the spend ledger.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

function defaultRoot() {
  if (process.env.RENAISSANCE_HOME) return process.env.RENAISSANCE_HOME;
  const base = process.platform === 'win32' ? (process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')) : path.join(os.homedir(), '.local', 'share');
  return path.join(base, '2nd Renaissance');
}

function makeStore(root = defaultRoot()) {
  for (const d of ['stories', 'kits']) fs.mkdirSync(path.join(root, d), { recursive: true });
  const p = (...a) => path.join(root, ...a);
  const readJson = (f, dflt) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return dflt; } };
  // write to a temp file then rename, so a crash never leaves half a file
  const writeJson = (f, v, mode) => { const t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2), mode ? { mode } : undefined); fs.renameSync(t, f); };
  const readLines = f => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch (_) { return null; } }).filter(Boolean); } catch (_) { return []; } };

  const DEFAULT_SETTINGS = {
    brains: { cloud: null, local: null },          // { provider, model, baseUrl } ; keys are kept separately
    storyBudgetUsd: 1, monthBudgetUsd: 10,
    linkFirst: true,                                 // download media only for kept green items, never on search
    mediaCapGb: 10, lowMemory: true, mode: 'simple',
    archiveKeys: {}                                  // { nara, smithsonian, dpla }
  };
  return {
    root, kitsDir: p('kits'),
    settings: () => Object.assign({}, DEFAULT_SETTINGS, readJson(p('settings.json'), {})),
    saveSettings: s => writeJson(p('settings.json'), Object.assign({}, readJson(p('settings.json'), {}), s)),
    // API keys: own file, owner-only permissions. Phase 5 moves them to Windows Credential Manager through the Tauri shell.
    keys: () => readJson(p('keys.json'), {}),
    saveKey: (provider, key) => { const k = readJson(p('keys.json'), {}); if (key) k[provider] = key; else delete k[provider]; writeJson(p('keys.json'), k, 0o600); },
    story: id => readJson(p('stories', id + '.json'), null),
    saveStory: s => { s.updated = Date.now(); writeJson(p('stories', s.id + '.json'), s); return s; },
    stories: () => fs.readdirSync(p('stories')).filter(f => f.endsWith('.json')).map(f => readJson(p('stories', f), null)).filter(Boolean).sort((a, b) => b.updated - a.updated),
    spend: row => fs.appendFileSync(p('ledger.jsonl'), JSON.stringify(Object.assign({ at: Date.now() }, row)) + '\n'),
    ledger: () => readLines(p('ledger.jsonl')),
    addIncome: row => fs.appendFileSync(p('income.jsonl'), JSON.stringify(Object.assign({ at: Date.now(), source: 'manual' }, row)) + '\n'),
    income: () => readLines(p('income.jsonl'))
  };
}

module.exports = { makeStore, defaultRoot };
