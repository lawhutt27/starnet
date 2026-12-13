// Rights Desk rules: turns an archive record into a green / yellow / red label with a plain reason and a credit line.
// Pure and deterministic, so the label never depends on a model's mood. The model only handles records these rules
// mark "unclear". Dates are judged against today's US public-domain cut-offs, which move every 1 January.
'use strict';

// Works published in or before this year are US public domain (95-year term): 1930 in 2026, 1931 in 2027.
function pdCutoff(now = new Date()) { return now.getFullYear() - 96; }
// Sound recordings (Music Modernization Act): 100 years after publication, so 1925 in 2026, 1926 in 2027.
function soundCutoff(now = new Date()) { return now.getFullYear() - 101; }

function yearOf(d) {
  const m = String(d == null ? '' : d).match(/\b(1[5-9]\d\d|20\d\d)\b/);
  return m ? Number(m[1]) : null;
}

const has = (s, re) => re.test(String(s || ''));

// rec: { kind: 'image'|'audio'|'video'|'text', date, archive, rightsText, license, licenseUrl, creator, title, federal }
function judge(rec, now = new Date()) {
  const r = rec || {};
  const text = [r.rightsText, r.license, r.licenseUrl].filter(Boolean).join(' ');
  const year = yearOf(r.date);
  const credit = creditLine(r);
  const out = (label, status, reason) => ({ label, status, reason, credit, year });

  if (has(text, /all rights reserved|in copyright|©|copyright \d{4}|rightsstatements\.org\/vocab\/InC/i) && !has(text, /public domain|no known copyright/i))
    return out('red', 'copyrighted', 'The archive says this item is in copyright.');
  if (has(text, /\bNC\b|non-?commercial|by-nc/i))
    return out('red', 'cc_nc', 'Licence forbids commercial use, so a monetized video cannot use it.');
  if (has(text, /\bND\b|no-?deriv|by-nd/i))
    return out('red', 'cc_nd', 'Licence forbids edits, so it cannot be cut into a film.');
  if (has(r.archive, /pathé|pathe|getty|ap archive|associated press|reuters|shutterstock|alamy/i))
    return out('red', 'licensed', 'Commercial archive. Keep the link and licence it if you need it.');

  if (has(text, /cc0|publicdomain\/zero|creativecommons\.org\/publicdomain\/mark|public domain mark|\bPDM\b/i))
    return out('green', 'cc0', 'Released into the public domain by the archive.');
  if (r.federal || has(text, /work of the (u\.?s\.?|united states) (federal )?government|PD-USGov|17 U\.?S\.?C\.? ?§? ?105/i))
    return out('green', 'us_federal', 'Made by the US federal government, which has no US copyright.');

  const cut = r.kind === 'audio' ? soundCutoff(now) : pdCutoff(now);
  if (year && year <= cut && (has(text, /public domain|PD-US|PD-old|no known/i) || !text))
    return out('green', 'public_domain', (r.kind === 'audio' ? 'Recorded' : 'Published') + ' in ' + year + ', on or before the ' + cut + ' US cut-off.');
  if (has(text, /public domain|PD-US|PD-old|PD-1996|PD-art/i))
    return out('green', 'public_domain', 'The archive marks this as public domain.');

  if (has(text, /by-sa|share-?alike/i))
    return out('yellow', 'cc_by_sa', 'Usable with credit, but your video may have to carry the same licence. Your call.');
  if (has(text, /creativecommons\.org\/licenses\/by\/|\bCC[- ]BY\b(?!-)/i))
    return out('green', 'cc_by', 'Free to use with the credit line.');
  if (has(text, /no known restrictions|no known copyright/i))
    return out('yellow', 'no_known_restrictions', '"No known restrictions" is the archive\'s best guess, not a guarantee.');
  if (year && year > cut)
    return out('yellow', 'unclear', 'From ' + year + ', after the ' + cut + ' cut-off, with no licence stated. Probably in copyright.');
  return out('yellow', 'unclear', 'The archive gives no rights information.');
}

function creditLine(r) {
  const bits = [r.creator, r.archive].filter(Boolean);
  const lic = r.license && !/public domain/i.test(r.license) ? ' (' + r.license + ')' : '';
  return bits.length ? bits.join(' / ') + lic : (r.license || '');
}

module.exports = { judge, pdCutoff, soundCutoff, yearOf, creditLine };
