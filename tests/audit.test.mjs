import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fitReport, fitVerdict, gateChecks, menuCoverage } from '../scripts/audit/results.mjs';

test('a release number inside a dependency version is never replaced', t => {
  const root = mkdtempSync(join(tmpdir(), 'net19-version-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts'));
  const script = join(root, 'scripts/version.mjs');
  copyFileSync('scripts/version.mjs', script);
  const previous = { version: '0.25.1', devDependencies: { esbuild: '^0.25.1' } };
  const packages = { '': previous, 'node_modules/esbuild': { version: '0.25.12', resolved: 'esbuild-0.25.12.tgz' } };
  const write = (path, content) => writeFileSync(join(root, path), JSON.stringify(content));
  const read = path => JSON.parse(readFileSync(join(root, path), 'utf8'));
  write('package.json', previous);
  write('package-lock.json', { ...previous, packages });
  write('manifest.json', previous);
  writeFileSync(join(root, 'PRIVACY.md'), 'Applies to net19 0.25.1.');
  execFileSync(process.execPath, [script, '0.25.2']);
  const next = { ...previous, version: '0.25.2' };
  assert.deepEqual(read('package.json'), next);
  assert.deepEqual(read('manifest.json'), next);
  assert.deepEqual(read('package-lock.json'), { ...next, packages: { ...packages, '': next } });
  assert.equal(readFileSync(join(root, 'PRIVACY.md'), 'utf8'), 'Applies to net19 0.25.2.');
});

test('weekly results account for broken, incomplete and unknown verdicts', () => {
  const rows = ['fit', 'damaged', 'unfit', 'overhidden', 'unthemed', 'blocked', 'unsure', 'error', 'unchecked', 'unknown']
    .map(verdict => ({ id: verdict, url: 'https://example.com/', verdict }));
  const themed = { themed: true, fit: 'fit 16/16' };
  assert.equal(fitVerdict(themed, 0, false), 'error');
  assert.equal(fitVerdict(themed, 403, false), 'blocked');
  assert.equal(fitVerdict({ ...themed, fit: 'damaged 8/8 squeezed' }, 200, true), 'damaged');
  assert.equal(fitVerdict({ ...themed, themed: false }, 200, false), 'unthemed');
  const report = fitReport(rows, 'dark');
  assert.deepEqual(report.broken, rows.slice(1, 5));
  assert.deepEqual(report.pending, rows.slice(5));
  assert.match(report.markdown, /damaged/);
  assert.equal(report.complete, false);
  assert.equal(fitReport([], 'light').complete, false);
  assert.equal(fitReport([rows[0]], 'light').complete, true);
  assert.equal(fitReport([rows[1]], 'light').broken.length, 1);
});

test('control comparisons require actual clicks and a working baseline', () => {
  const opened = { menu: { opened: true } };
  assert.equal(menuCoverage([], {}, {}).complete, false);
  for (const result of [{ missing: true }, { nav: true }, { error: 'timeout' }, { skipped: 'time' }, undefined]) {
    assert.equal(menuCoverage(['menu'], { menu: result }, opened).complete, false);
    assert.equal(menuCoverage(['menu'], opened, { menu: result }).complete, false);
  }
  assert.equal(menuCoverage(['menu'], opened, opened).complete, true);
  assert.equal(menuCoverage(['menu', 'extra'], opened, opened).complete, false);
  assert.equal(menuCoverage(['menu'], opened, { menu: { opened: false, bad: 'did not open' } }).complete, false);
});

test('a missing scheme or pixel sample cannot pass or erase an observed failure', () => {
  const light = { complete: true, pixels: true };
  const partial = gateChecks([], { light }, false);
  for (const c of Object.values(partial)) assert.equal(c.status, 'unverified');
  const done = gateChecks([], { light, dark: light }, true);
  for (const key of ['A', 'B', 'C', 'D']) assert.equal(done[key].status, 'pass');
  assert.equal(done.E.status, 'unverified');
  assert.equal(gateChecks([], { light, dark: { complete: true } }, false).D.status, 'unverified');
  const blocked = gateChecks([{ check: 'D' }], { light }, false, 'blocked');
  assert.equal(blocked.D.status, 'fail');
  assert.equal(blocked.A.status, 'unreachable');
});

test('the July 2019 Twitter sidebar is required on the signed-in timeline', () => {
  const { features } = JSON.parse(readFileSync('evidence/twitter.json', 'utf8'));
  for (const label of ['Bookmarks', 'Lists', 'Profile', 'Explore', 'Tweet']) {
    const matches = features.filter(f => new RegExp(f.match, 'i').test(label));
    assert.ok(matches.some(f => f.required && f.pages?.includes('timeline')), label);
    assert.ok(matches.every(f => f.in2019), label);
  }
});
