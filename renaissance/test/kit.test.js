'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { writeKit, srtTime } = require('../core/kit.js');

test('srt times', () => { assert.strictEqual(srtTime(3723.5), '01:02:03,500'); });

test('writes a kit: green items downloaded, others linked, files in beat order', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-'));
  const got = [];
  const { dir, kit } = await writeKit({
    title: 'Bessie Coleman: First to Fly',
    beats: [{ id: 'b1', title: 'Texas', narration: 'She was born in 1892. She picked cotton.' }, { id: 'b2', title: 'France', narration: 'She learned to fly.' }],
    items: [
      { beat: 'b2', kind: 'image', title: 'Licence', date: '1921', archive: 'Smithsonian', url: 'rec2', mediaUrl: 'https://x/a.jpg', rights: { label: 'green', credit: 'Smithsonian' } },
      { beat: 'b1', kind: 'audio', title: 'Song', date: '1927', archive: 'IA', url: 'rec1', mediaUrl: 'https://x/s.mp3', rights: { label: 'yellow', reason: 'after cut-off' } }
    ]
  }, root, { download: async (u, p) => { got.push(u); fs.writeFileSync(p, 'x'); } });
  assert.deepStrictEqual(got, ['https://x/a.jpg']);
  assert.strictEqual(kit.items[0].beat, 'b1'); assert.strictEqual(kit.items[0].file, null); assert.strictEqual(kit.items[0].link, 'rec1');
  assert.match(kit.items[1].file, /^media\/020_image_licence\.jpg$/);
  assert.ok(fs.existsSync(path.join(dir, kit.items[1].file)));
  for (const f of ['kit.json', 'narration.srt', 'script.md', 'dossier.md', 'links.csv', 'rights.csv', 'credits.txt']) assert.ok(fs.existsSync(path.join(dir, f)), f);
  assert.match(fs.readFileSync(path.join(dir, 'credits.txt'), 'utf8'), /Smithsonian/);
  assert.ok(kit.beats[1].at > 0);
  assert.match(path.basename(dir), /^bessie-coleman-first-to-fly-kit$/);
});
