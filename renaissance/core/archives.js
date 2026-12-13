// Archive search tools. Plain HTTP calls the app makes itself: the model picks the search words, these return
// normalized records the Rights Desk can judge. Free, keyless APIs first; keyed ones switch on when a key is saved.
'use strict';

const UA = '2ndRenaissance/0.1 (desktop research app)';
const strip = s => String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const first = v => Array.isArray(v) ? v[0] : v;

async function getJson(fetchFn, url, signal) {
  const res = await fetchFn(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' from ' + new URL(url).hostname);
  return res.json();
}

const KIND = { image: ['photos', 'image'], audio: ['audio', 'audio'], video: ['film-and-videos', 'movies'] };

// Library of Congress JSON API (loc.gov/apis). No key.
async function loc({ q, kind = 'image', limit = 10 }, { fetch: f = globalThis.fetch, signal } = {}) {
  const seg = { image: 'photos', audio: 'audio', video: 'film-and-videos', text: 'newspapers' }[kind] || 'search';
  const url = 'https://www.loc.gov/' + seg + '/?fo=json&c=' + limit + '&q=' + encodeURIComponent(q);
  const j = await getJson(f, url, signal);
  return (j.results || []).map(r => ({
    archive: 'Library of Congress', kind,
    id: 'loc:' + (r.id || r.url), title: strip(first(r.title)), date: strip(r.date || first(r.dates)),
    creator: strip(first(r.contributor)), url: r.url || r.id,
    thumb: first(r.image_url) || null, mediaUrl: null,
    rightsText: strip(first(r.rights_advisory) || first(r.rights) || ''), license: '', licenseUrl: ''
  }));
}

// Wikimedia Commons (MediaWiki API). No key. Licence and author come from extmetadata.
async function commons({ q, kind = 'image', limit = 10 }, { fetch: f = globalThis.fetch, signal } = {}) {
  const filetype = { image: 'bitmap', audio: 'audio', video: 'video' }[kind];
  const search = q + (filetype ? ' filetype:' + filetype : '');
  const url = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6' +
    '&gsrlimit=' + limit + '&gsrsearch=' + encodeURIComponent(search) + '&prop=imageinfo&iiprop=url|extmetadata|mime&iiurlwidth=480';
  const j = await getJson(f, url, signal);
  const pages = Object.values((j.query && j.query.pages) || {});
  return pages.map(p => {
    const ii = (p.imageinfo || [])[0] || {}; const m = ii.extmetadata || {}; const v = k => strip(m[k] && m[k].value);
    return {
      archive: 'Wikimedia Commons', kind,
      id: 'commons:' + p.pageid, title: v('ObjectName') || String(p.title || '').replace(/^File:/, ''),
      date: v('DateTimeOriginal') || v('DateTime'), creator: v('Artist'),
      url: ii.descriptionurl || '', thumb: ii.thumburl || null, mediaUrl: ii.url || null,
      rightsText: [v('UsageTerms'), v('Copyrighted') === 'False' ? 'Public domain' : ''].filter(Boolean).join('. '),
      license: v('LicenseShortName'), licenseUrl: v('LicenseUrl')
    };
  });
}

// Internet Archive advanced search. No key.
async function internetArchive({ q, kind = 'video', limit = 10 }, { fetch: f = globalThis.fetch, signal } = {}) {
  const mt = { image: 'image', audio: 'audio', video: 'movies', text: 'texts' }[kind] || 'movies';
  const fl = ['identifier', 'title', 'date', 'year', 'creator', 'licenseurl', 'rights', 'collection'];
  const url = 'https://archive.org/advancedsearch.php?output=json&rows=' + limit + '&q=' + encodeURIComponent('(' + q + ') AND mediatype:' + mt) +
    fl.map(x => '&fl[]=' + x).join('');
  const j = await getJson(f, url, signal);
  return ((j.response && j.response.docs) || []).map(d => ({
    archive: 'Internet Archive', kind,
    id: 'ia:' + d.identifier, title: strip(first(d.title)), date: strip(d.date || d.year), creator: strip(first(d.creator)),
    url: 'https://archive.org/details/' + d.identifier, thumb: 'https://archive.org/services/img/' + d.identifier, mediaUrl: null,
    rightsText: strip(first(d.rights)) + ([].concat(d.collection || []).includes('prelinger') ? ' Prelinger Archives: public domain.' : ''),
    license: '', licenseUrl: d.licenseurl || ''
  }));
}

// National Archives catalog v2. Needs a free key (Settings > Archives).
async function nara({ q, kind = 'image', limit = 10 }, { fetch: f = globalThis.fetch, signal, keys = {} } = {}) {
  if (!keys.nara) return [];
  const type = { image: 'image', audio: 'sound recording', video: 'moving image' }[kind] || '';
  const url = 'https://catalog.archives.gov/api/v2/records/search?limit=' + limit + '&q=' + encodeURIComponent(q) + (type ? '&typeOfMaterials=' + encodeURIComponent(type) : '');
  const res = await f(url, { headers: { 'User-Agent': UA, 'x-api-key': keys.nara, Accept: 'application/json' }, signal });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' from catalog.archives.gov');
  const j = await res.json();
  return (((j.body || {}).hits || {}).hits || []).map(h => {
    const rec = ((h._source || {}).record) || {};
    const obj = (rec.digitalObjects || [])[0] || {};
    const restricted = /restricted/i.test(JSON.stringify(rec.useRestriction || ''));
    return {
      archive: 'National Archives', kind,
      id: 'nara:' + rec.naId, title: strip(rec.title), date: strip(((rec.productionDates || [])[0] || {}).logicalDate || ''),
      creator: strip(((rec.creators || [])[0] || {}).heading), url: 'https://catalog.archives.gov/id/' + rec.naId,
      thumb: obj.objectUrl || null, mediaUrl: obj.objectUrl || null,
      rightsText: restricted ? 'Use restricted: ' + strip(JSON.stringify(rec.useRestriction)) : 'Unrestricted',
      federal: !restricted, license: '', licenseUrl: ''
    };
  });
}

const SOURCES = { loc, commons, internetArchive, nara };

// Searches every source that suits the media kind and merges the results. One failing archive never sinks the rest.
async function searchAll({ q, kind = 'image', limit = 8, only }, ctx = {}) {
  const names = only || Object.keys(SOURCES);
  const settled = await Promise.allSettled(names.map(n => SOURCES[n]({ q, kind, limit }, ctx)));
  const items = [], errors = [];
  settled.forEach((s, i) => s.status === 'fulfilled' ? items.push(...s.value) : errors.push(names[i] + ': ' + (s.reason && s.reason.message)));
  return { items, errors };
}

module.exports = { loc, commons, internetArchive, nara, searchAll, SOURCES };
