// Story Kit: the folder handed to Cinematic Lab. Plain files that work by drag and drop today, plus kit.json for the
// "Import Story Kit" button. Media files are numbered so a name sort keeps beat order.
'use strict';
const fs = require('fs');
const path = require('path');

const slug = s => String(s || 'story').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 60) || 'story';
const extOf = (url, kind) => (String(url || '').match(/\.(jpe?g|png|gif|webp|tiff?|mp3|wav|ogg|flac|mp4|webm|mov|ogv)(?:$|\?)/i) || [, { image: 'jpg', audio: 'mp3', video: 'mp4' }[kind] || 'bin'])[1].toLowerCase();
const csvCell = v => /[",\n]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? '');
const csv = rows => rows.map(r => r.map(csvCell).join(',')).join('\n') + '\n';

function srtTime(sec) {
  const ms = Math.max(0, Math.round(sec * 1000));
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return p(Math.floor(ms / 3600000)) + ':' + p(Math.floor(ms / 60000) % 60) + ':' + p(Math.floor(ms / 1000) % 60) + ',' + p(ms % 1000, 3);
}

// Narration timed at a speaking pace, one cue per sentence, beats laid end to end.
function buildSrt(beats, wpm = 130) {
  let t = 0, n = 0; const out = [];
  for (const b of beats) {
    b.at = t;
    for (const s of String(b.narration || '').split(/(?<=[.!?])\s+/).filter(Boolean)) {
      const d = Math.max(1.5, s.split(/\s+/).length / wpm * 60);
      out.push(++n + '\n' + srtTime(t) + ' --> ' + srtTime(t + d) + '\n' + s.trim() + '\n');
      t += d;
    }
    if (!b.narration) t += 6;
  }
  return out.join('\n');
}

// story: { title, brief, beats:[{id,title,summary,narration}], items:[{beat, kind, title, date, creator, archive, url, mediaUrl, rights:{label,status,reason,credit}, hold, note}], dossier, script }
// download: async (url, destPath) => void   (injected so tests and the 4 GB "link first" setting can skip it)
async function writeKit(story, rootDir, { download, settings = { width: 1920, height: 1080, fps: 24 } } = {}) {
  const dir = path.join(rootDir, slug(story.title) + '-kit');
  fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
  const srt = buildSrt(story.beats || []);
  const beatNo = Object.fromEntries((story.beats || []).map((b, i) => [b.id, i + 1]));
  const items = []; const links = [['number', 'beat', 'title', 'date', 'archive', 'rights', 'reason', 'record']];
  let n = 0;
  const ordered = (story.items || []).slice().sort((a, b) => (beatNo[a.beat] || 99) - (beatNo[b.beat] || 99));
  for (const it of ordered) {
    const num = String(++n * 10).padStart(3, '0');
    const label = it.rights && it.rights.label;
    let file = null;
    if (label === 'green' || (label === 'yellow' && it.approved)) {
      if (it.mediaUrl && download) {
        file = 'media/' + num + '_' + it.kind + '_' + slug(it.title).slice(0, 40) + '.' + extOf(it.mediaUrl, it.kind);
        try { await download(it.mediaUrl, path.join(dir, file)); } catch (e) { file = null; it.note = 'Download failed: ' + e.message; }
      }
    }
    if (!file) links.push([num, beatNo[it.beat] || '', it.title, it.date, it.archive, label, it.rights && it.rights.reason, it.url]);
    items.push({ id: num, beat: it.beat, kind: it.kind, file, link: file ? null : it.url, title: it.title, date: it.date || '', creator: it.creator || '',
      source: { archive: it.archive, url: it.url }, rights: it.rights, hold: it.kind === 'image' ? (it.hold || 6) : undefined, tags: it.tags || [], note: it.note || '' });
  }
  const kit = { kit: '1.0', app: '2nd Renaissance', title: story.title, brief: story.brief || '', made: new Date().toISOString().slice(0, 10), settings,
    beats: (story.beats || []).map(b => ({ id: b.id, title: b.title, at: Math.round((b.at || 0) * 10) / 10, summary: b.summary || '' })),
    items, captions: 'narration.srt', credits: 'credits.txt' };
  const w = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  w('kit.json', JSON.stringify(kit, null, 2));
  w('narration.srt', srt);
  w('script.md', '# ' + story.title + '\n\n' + (story.beats || []).map((b, i) => '## ' + (i + 1) + '. ' + b.title + '\n\n' + (b.narration || '_No narration yet._') + '\n').join('\n'));
  w('dossier.md', story.dossier || '# Research dossier\n\n_Not written yet._\n');
  w('links.csv', csv(links));
  w('rights.csv', csv([['number', 'title', 'archive', 'label', 'status', 'reason', 'credit', 'record']].concat(items.map(i => [i.id, i.title, i.source.archive, i.rights && i.rights.label, i.rights && i.rights.status, i.rights && i.rights.reason, i.rights && i.rights.credit, i.source.url]))));
  w('credits.txt', 'Archival material\n\n' + [...new Set(items.filter(i => i.file).map(i => i.rights && i.rights.credit).filter(Boolean))].join('\n') + '\n');
  return { dir, kit };
}

module.exports = { writeKit, buildSrt, srtTime, slug };
