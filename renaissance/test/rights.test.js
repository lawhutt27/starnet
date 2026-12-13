'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { judge, pdCutoff, soundCutoff } = require('../core/rights.js');
const dec2026 = new Date(2026, 11, 13), jan2027 = new Date(2027, 0, 2);

test('cut-offs move each January', () => {
  assert.strictEqual(pdCutoff(dec2026), 1930); assert.strictEqual(pdCutoff(jan2027), 1931);
  assert.strictEqual(soundCutoff(dec2026), 1925); assert.strictEqual(soundCutoff(jan2027), 1926);
});
test('old published photo is green, new one is yellow', () => {
  assert.strictEqual(judge({ kind: 'image', date: '1921' }, dec2026).label, 'green');
  assert.strictEqual(judge({ kind: 'image', date: '1931' }, dec2026).label, 'yellow');
  assert.strictEqual(judge({ kind: 'image', date: '1931' }, jan2027).label, 'green');
});
test('sound recordings use their own cut-off', () => {
  assert.strictEqual(judge({ kind: 'audio', date: '1927' }, dec2026).label, 'yellow');
  assert.strictEqual(judge({ kind: 'audio', date: '1924' }, dec2026).label, 'green');
});
test('licences', () => {
  assert.strictEqual(judge({ license: 'CC BY-NC 4.0' }).label, 'red');
  assert.strictEqual(judge({ license: 'CC BY-SA 4.0' }).label, 'yellow');
  assert.strictEqual(judge({ license: 'CC BY 4.0', creator: 'Jane' }).label, 'green');
  assert.strictEqual(judge({ licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/' }).status, 'cc0');
  assert.strictEqual(judge({ rightsText: 'No known restrictions on publication.' }).label, 'yellow');
  assert.strictEqual(judge({ archive: 'British Pathé' }).label, 'red');
  assert.strictEqual(judge({ federal: true, date: '1960' }).status, 'us_federal');
  assert.strictEqual(judge({ rightsText: 'Public domain' , date: '1950'}).label, 'green');
});
test('credit line joins creator, archive and licence', () => {
  assert.strictEqual(judge({ creator: 'Jane Doe', archive: 'Wikimedia Commons', license: 'CC BY 4.0' }).credit, 'Jane Doe / Wikimedia Commons (CC BY 4.0)');
});
