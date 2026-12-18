import { chromium } from '@playwright/test';
import * as csstree from 'css-tree';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { THEMES } from '../../src/themes.ts';

const ALL = JSON.parse(readFileSync(new URL('./urls.json', import.meta.url), 'utf8'));
const pick = process.argv.slice(2);
const EXT = resolve(process.env.EXT || '.');
const OUT = resolve(process.env.OUT || 'test-results/has.jsonl');
const MAP = resolve(EXT, 'artifacts/audit/has-map.json');
const SCHEME = process.env.SCHEME || 'light';
const SETTLE_MS = Number(process.env.SETTLE_MS || 5000);
const SCROLL = process.env.SCROLL !== '0';
const PARALLEL = Number(process.env.PARALLEL || 2);
const TRIES = 4;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const proxy = process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`] : [];

const rewritten = JSON.parse(readFileSync(MAP, 'utf8'));
mkdirSync(dirname(OUT), { recursive: true });
const targets = process.env.URLS ? Object.entries(JSON.parse(process.env.URLS)) : Object.entries(ALL).filter(([id]) => !pick.length || pick.includes(id));

const PSEUDO_ELEMENT = /^(?:before|after|first-line|first-letter)$/i;
function queryable(selector) {
  const list = csstree.parse(selector, { context: 'selectorList' });
  list.children.forEach(complex => {
    complex.children.forEach((node, item, nodes) => {
      if (node.type === 'PseudoElementSelector' || (node.type === 'PseudoClassSelector' && PSEUDO_ELEMENT.test(node.name))) nodes.remove(item);
    });
    const parts = complex.children.toArray();
    if (!parts.length || parts.at(-1).type === 'Combinator') complex.children.appendData({ type: 'TypeSelector', name: '*' });
  });
  return csstree.generate(list);
}

const pairsFor = id => {
  const theme = THEMES.find(t => t.id === id);
  const ids = theme?.extends ? [theme.extends, id] : [id];
  return ids.flatMap(themeId => Object.entries(rewritten[themeId] || {}).map(([original, compiled]) => [queryable(original), queryable(compiled)]));
};

const compare = pairs => {
  const describe = el => `${el.localName}${el.id ? '#' + el.id : ''}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''}`;
  const out = { checked: 0, matched: 0, skipped: 0, mismatches: [] };
  for (const [original, compiled] of pairs) {
    let a, b;
    try { a = new Set(document.querySelectorAll(original)); b = new Set(document.querySelectorAll(compiled)); } catch { out.skipped++; continue; }
    out.checked++;
    if (a.size) out.matched++;
    const missing = [...a].filter(el => !b.has(el)), extra = [...b].filter(el => !a.has(el));
    if (missing.length || extra.length) out.mismatches.push({ original, missing: missing.length, extra: extra.length, sample: [...missing, ...extra].slice(0, 2).map(describe) });
  }
  return out;
};

async function settled(page, pairs) {
  let result = await page.evaluate(compare, pairs);
  for (let i = 1; i < TRIES && result.mismatches.length; i++) {
    await page.waitForTimeout(700);
    const again = await page.evaluate(compare, pairs.filter(([original]) => result.mismatches.some(m => m.original === original)));
    result = { ...result, mismatches: again.mismatches };
  }
  return result;
}

const context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, colorScheme: SCHEME, userAgent: UA, ignoreHTTPSErrors: true,
  args: [...proxy, `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] });
const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
await worker.evaluate(async () => { while ((await chrome.scripting.getRegisteredContentScripts()).length < 10) await new Promise(r => setTimeout(r, 200)); });

const failed = [], unreachable = [], clean = [];
async function visit([id, url]) {
  const pairs = pairsFor(id);
  if (!pairs.length) return;
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: 40000 }).catch(() => null);
    await page.waitForTimeout(SETTLE_MS);
    const themed = await page.evaluate(() => document.documentElement.hasAttribute('data-net19-mode')).catch(() => false);
    if (!response || response.status() >= 400 || !themed) { unreachable.push(`${id}${response ? ` ${response.status()}` : ''}${themed ? '' : ' unthemed'}`); appendFileSync(OUT, JSON.stringify({ id, url, unreachable: true }) + '\n'); return; }
    const first = await settled(page, pairs);
    let scrolled = null;
    if (SCROLL) {
      await page.mouse.wheel(0, 860);
      await page.waitForTimeout(2500);
      scrolled = await settled(page, pairs);
    }
    appendFileSync(OUT, JSON.stringify({ id, url, scheme: SCHEME, first, scrolled }) + '\n');
    const mismatches = [...first.mismatches, ...(scrolled?.mismatches || [])];
    console.log(`${String(mismatches.length).padStart(3)} ${id.padEnd(16)} ${first.checked} selectors, ${first.matched} matching${first.skipped ? `, ${first.skipped} not queryable` : ''}${scrolled ? ', scrolled' : ''}`);
    for (const m of mismatches) console.log(`      ${m.missing ? `-${m.missing}` : ''}${m.extra ? ` +${m.extra}` : ''} ${m.original.slice(0, 160)} ${m.sample.join(' ')}`);
    (mismatches.length ? failed : clean).push(id);
  } catch (error) {
    unreachable.push(`${id} ${String(error.message).slice(0, 60)}`);
  } finally { await page.close().catch(() => {}); }
}

const queue = [...targets];
await Promise.all(Array.from({ length: PARALLEL }, async () => { while (queue.length) await visit(queue.shift()); }));
console.log(`${clean.length} sites match, ${failed.length} with mismatches${failed.length ? `: ${failed.join(', ')}` : ''}`);
if (unreachable.length) console.log(`not reached: ${unreachable.join(', ')}`);
await Promise.race([context.close(), new Promise(done => setTimeout(done, 4000))]).catch(() => {});
process.exit(failed.length ? 1 : 0);
