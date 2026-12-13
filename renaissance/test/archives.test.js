'use strict';
const test = require('node:test');
const assert = require('node:assert');
const A = require('../core/archives.js');

const fakeFetch = (body, seen = []) => async (url) => { seen.push(url); return { ok: true, status: 200, json: async () => body }; };

test('Library of Congress records are normalized', async () => {
  const seen = [];
  const r = await A.loc({ q: 'bessie coleman' }, { fetch: fakeFetch({ results: [{ id: 'https://www.loc.gov/item/1/', url: 'https://www.loc.gov/item/1/', title: 'Bessie Coleman', date: '1923', image_url: ['t.jpg'], contributor: ['Studio'], rights_advisory: ['No known restrictions on publication.'] }] }, seen) });
  assert.match(seen[0], /loc\.gov\/photos\/\?fo=json/);
  assert.strictEqual(r[0].title, 'Bessie Coleman'); assert.strictEqual(r[0].date, '1923'); assert.match(r[0].rightsText, /No known/);
});
test('Commons reads licence and author from extmetadata', async () => {
  const r = await A.commons({ q: 'x' }, { fetch: fakeFetch({ query: { pages: { 5: { pageid: 5, title: 'File:A.jpg', imageinfo: [{ url: 'u', thumburl: 't', descriptionurl: 'd', extmetadata: { Artist: { value: '<a>Jane</a>' }, LicenseShortName: { value: 'CC BY 4.0' }, DateTimeOriginal: { value: '1920' } } }] } } } }) });
  assert.deepStrictEqual([r[0].creator, r[0].license, r[0].date, r[0].title], ['Jane', 'CC BY 4.0', '1920', 'A.jpg']);
});
test('Internet Archive flags Prelinger as public domain', async () => {
  const r = await A.internetArchive({ q: 'air show' }, { fetch: fakeFetch({ response: { docs: [{ identifier: 'abc', title: 'Air Show', year: '1925', collection: ['prelinger'] }] } }) });
  assert.match(r[0].rightsText, /public domain/); assert.strictEqual(r[0].url, 'https://archive.org/details/abc');
});
test('NARA is skipped without a key, and one failing source does not sink the search', async () => {
  assert.deepStrictEqual(await A.nara({ q: 'x' }, {}), []);
  const failing = async (url) => { if (/loc\.gov/.test(url)) throw new Error('down'); return { ok: true, json: async () => ({}) }; };
  const out = await A.searchAll({ q: 'x' }, { fetch: failing });
  assert.strictEqual(out.errors.length, 1); assert.match(out.errors[0], /^loc: down/);
});
