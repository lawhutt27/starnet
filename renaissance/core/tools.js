// The tools agents may call. Each agent only receives the ones crew.js lists for it.
'use strict';
const archives = require('./archives.js');

const UA = '2ndRenaissance/0.1 (desktop research app)';
const textOf = html => String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

// ctx: { story, fetch, keys, ask(question, options) -> Promise<answer>, emit }
function makeTools(ctx) {
  const f = ctx.fetch || globalThis.fetch;
  const seen = new Map();   // search results this run, so candidate.keep can only keep real records
  const T = {
    'plan.write': {
      description: 'Save the story plan: 5 to 9 beats in time order.',
      parameters: { type: 'object', required: ['beats'], properties: { title: { type: 'string' }, beats: { type: 'array', items: { type: 'object', required: ['title'], properties: {
        title: { type: 'string' }, summary: { type: 'string' }, photoQuery: { type: 'string' }, audioQuery: { type: 'string' }, filmQuery: { type: 'string' } } } } } },
      run: async a => {
        const beats = (a.beats || []).slice(0, 12).map((b, i) => Object.assign({ id: 'b' + (i + 1) }, b));
        if (!beats.length) throw new Error('A plan needs at least one beat.');
        ctx.story.beats = beats; if (a.title) ctx.story.title = a.title;
        return 'Saved ' + beats.length + ' beats.';
      }
    },
    'ask.user': {
      description: 'Ask the user one short question with 2 to 3 answer buttons. Use only when you cannot continue without it.',
      parameters: { type: 'object', required: ['question', 'options'], properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } } },
      run: async a => 'The user answered: ' + await ctx.ask(String(a.question), (a.options || []).slice(0, 3).map(String))
    },
    'wiki.search': {
      description: 'Search English Wikipedia. Returns page titles with a snippet.',
      parameters: { type: 'object', required: ['q'], properties: { q: { type: 'string' } } },
      run: async a => {
        const r = await f('https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=6&srsearch=' + encodeURIComponent(a.q), { headers: { 'User-Agent': UA } });
        const j = await r.json(); return (j.query.search || []).map(s => s.title + ': ' + textOf(s.snippet)).join('\n') || 'No results.';
      }
    },
    'wiki.read': {
      description: 'Read a Wikipedia article as plain text, with its references section.',
      parameters: { type: 'object', required: ['title'], properties: { title: { type: 'string' } } },
      run: async a => {
        const r = await f('https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&format=json&titles=' + encodeURIComponent(a.title), { headers: { 'User-Agent': UA } });
        const j = await r.json(); const pg = Object.values(j.query.pages)[0];
        return pg && pg.extract ? 'Source: https://en.wikipedia.org/wiki/' + encodeURIComponent(a.title.replace(/ /g, '_')) + '\n\n' + pg.extract.slice(0, 18000) : 'No such article.';
      }
    },
    'web.read': {
      description: 'Read a web page as plain text. Use for sources cited by Wikipedia, museum and archive pages.',
      parameters: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } },
      run: async a => {
        if (!/^https?:\/\//i.test(a.url)) throw new Error('Only web addresses can be read.');
        const r = await f(a.url, { headers: { 'User-Agent': UA } });
        return 'Source: ' + a.url + '\n\n' + textOf(await r.text()).slice(0, 18000);
      }
    },
    'doc.write': {
      description: 'Save a document. name "dossier" is the research dossier in Markdown with a dated timeline and citations. name "beat" with beat id saves narration for that beat.',
      parameters: { type: 'object', required: ['name', 'text'], properties: { name: { type: 'string', enum: ['dossier', 'beat'] }, beat: { type: 'string' }, text: { type: 'string' } } },
      run: async a => {
        if (a.name === 'dossier') { ctx.story.dossier = a.text; return 'Dossier saved.'; }
        const b = (ctx.story.beats || []).find(x => x.id === a.beat);
        if (!b) throw new Error('No beat ' + a.beat + '. Beats are ' + (ctx.story.beats || []).map(x => x.id).join(', '));
        b.narration = a.text; return 'Narration saved for ' + a.beat + '.';
      }
    },
    'archive.search': {
      description: 'Search public archives (Library of Congress, Wikimedia Commons, Internet Archive, National Archives). Returns numbered records.',
      parameters: { type: 'object', required: ['q'], properties: { q: { type: 'string' } } },
      run: async a => {
        const { items, errors } = await archives.searchAll({ q: a.q, kind: ctx.media || 'image', limit: 6 }, { fetch: f, keys: ctx.keys || {} });
        items.forEach(it => seen.set(it.id, it));
        const lines = items.map(it => it.id + ' | ' + it.title + ' | ' + (it.date || 'undated') + ' | ' + it.archive + (it.rightsText || it.license ? ' | ' + (it.license || it.rightsText).slice(0, 80) : ''));
        return (lines.join('\n') || 'No results.') + (errors.length ? '\n(Unavailable: ' + errors.join('; ') + ')' : '');
      }
    },
    'candidate.keep': {
      description: 'Keep a record from your searches for a beat, by its id, with a one-line reason.',
      parameters: { type: 'object', required: ['id', 'beat', 'reason'], properties: { id: { type: 'string' }, beat: { type: 'string' }, reason: { type: 'string' } } },
      run: async a => {
        const it = seen.get(a.id);
        if (!it) throw new Error('Unknown id. Keep only ids returned by archive.search.');
        ctx.keep(Object.assign({}, it, { beat: a.beat, why: a.reason, by: ctx.agentId }));
        return 'Kept ' + a.id + ' for ' + a.beat + '.';
      }
    },
    'rights.review': {
      description: 'Record your recommendation for an unclear item: use, link, or skip, with one sentence why.',
      parameters: { type: 'object', required: ['id', 'recommend', 'why'], properties: { id: { type: 'string' }, recommend: { type: 'string', enum: ['use', 'link', 'skip'] }, why: { type: 'string' } } },
      run: async a => { const it = (ctx.story.items || []).find(x => x.id === a.id); if (!it) throw new Error('Unknown item.'); it.rightsAdvice = { recommend: a.recommend, why: a.why }; return 'Noted.'; }
    }
  };
  return names => names.filter(n => T[n]).map(n => Object.assign({ name: n }, T[n]));
}

module.exports = { makeTools, textOf };
