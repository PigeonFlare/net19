import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

export const locales = ['de', 'en', 'es', 'fr', 'ja', 'ko', 'pt_BR', 'ru', 'zh_CN'];
const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const review = new URL('docs/store/reviewed.json', root);
const fields = ['actionError', 'extensionName', 'loadError', 'reloadNotice', 'saveError', 'summary', 'support'];

export function listing(locale) {
  const messages = JSON.parse(read(`_locales/${locale}/messages.json`));
  assert.deepEqual(Object.keys(messages).sort(), fields, locale);
  const copy = { description: read(`docs/store/${locale}.txt`).trim() };
  for (const key of fields) copy[key] = messages[key].message;
  for (const [key, value] of Object.entries(copy)) {
    assert.ok(typeof value === 'string' && value.trim(), `${locale} lacks ${key}`);
  }
  assert.ok(copy.extensionName.length <= 75 && copy.summary.length <= 132 && copy.description.length <= 16000, `${locale} exceeds store limits`);
  return copy;
}

const english = listing('en');
const fingerprint = locale => createHash('sha256').update(JSON.stringify([english, listing(locale)])).digest('hex');

export function checkStore(manifest) {
  assert.equal(manifest.default_locale, 'en');
  assert.equal(manifest.name, '__MSG_extensionName__');
  assert.equal(manifest.description, '__MSG_summary__');
  assert.deepEqual(readdirSync(new URL('_locales/', root), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort(), locales);
  const reviewed = JSON.parse(readFileSync(review, 'utf8'));
  for (const locale of locales) {
    if (locale !== 'en') assert.equal(reviewed[locale], fingerprint(locale), `Review ${locale} against current English before packaging`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const reviewed = JSON.parse(readFileSync(review, 'utf8'));
  for (const locale of process.argv.slice(2)) {
    assert.ok(locales.includes(locale) && locale !== 'en', `Unknown translation: ${locale}`);
    reviewed[locale] = fingerprint(locale);
  }
  writeFileSync(review, JSON.stringify(reviewed, null, 2) + '\n');
}
