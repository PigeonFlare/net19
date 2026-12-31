import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkStore, listing, locales } from '../scripts/store.mjs';
import { THEMES } from '../src/themes.ts';

const names = [...new Set(THEMES.map(theme => theme.name.split(/ and | & /)[0]).filter(name => name.length > 2))];
const site = new RegExp('(?<![a-z])(?:' + names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![a-z])', 'gi');

function checkKeywords(text) {
  const mentions = text.replace(/https?:\/\/\S+/g, '').match(site) ?? [];
  assert.ok(mentions.length <= 3, `Too many site mentions: ${mentions.join(', ')}`);
  assert.equal(new Set(mentions.map(s => s.toLowerCase())).size, mentions.length, 'Repeated site name');
}

test('each declared store language has reviewed copy and translated popup messages', () => {
  checkStore(JSON.parse(readFileSync('manifest.json', 'utf8')));
  assert.deepEqual(readdirSync('docs/store').filter(f => f.endsWith('.txt')).sort(), locales.map(l => l + '.txt'));
  const english = listing('en');
  assert.equal(english.summary, JSON.parse(readFileSync('package.json', 'utf8')).description);
  for (const locale of locales) {
    const copy = listing(locale);
    assert.ok(copy.extensionName.startsWith('net19'));
    assert.ok(copy.summary.includes(String(THEMES.length)) && copy.description.includes(String(THEMES.length)), locale);
    assert.ok(copy.description.endsWith('https://github.com/PigeonFlare/net19/issues'));
    for (const key of ['extensionName', 'summary', 'description']) checkKeywords(copy[key]);
    if (locale !== 'en') for (const key in english) assert.notEqual(copy[key], english[key], `${locale} needs a translation for ${key}`);
  }
});

test('store checks catch site lists and keyword repetition in long descriptions', () => {
  assert.throws(() => checkKeywords('Google、YouTube、Reddit、Wikipedia'), /Too many/);
  assert.throws(() => checkKeywords('YouTube, youtube'), /Repeated/);
});
