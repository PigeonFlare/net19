import { chromium } from '@playwright/test';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ALL = JSON.parse(readFileSync(new URL('./urls.json', import.meta.url), 'utf8'));
const pick = process.argv.slice(2);
const EXT = resolve(process.env.EXT || '.');
const OUT = resolve(process.env.OUT || 'test-results/churn.jsonl');
const SCHEME = process.env.SCHEME || 'light';
const SETTLE_MS = Number(process.env.SETTLE_MS || 4000);
const LIMIT_MS = 2;
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const proxy = process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`] : [];

mkdirSync(dirname(OUT), { recursive: true });
const targets = process.env.URLS ? Object.entries(JSON.parse(process.env.URLS)) : Object.entries(ALL).filter(([id]) => !pick.length || pick.includes(id));

async function launch(withExtension) {
  const context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1280, height: 860 }, colorScheme: SCHEME, userAgent: UA, ignoreHTTPSErrors: true,
    args: [...proxy, ...(withExtension ? [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] : [])] });
  if (withExtension) {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    await worker.evaluate(async () => { while ((await chrome.scripting.getRegisteredContentScripts()).length < 10) await new Promise(r => setTimeout(r, 200)); });
  }
  return context;
}

const bench = () => {
  const spots = [[.5, .5], [.3, .4], [.7, .6], [.5, .25], [.25, .75]];
  let leaf = null;
  for (const [fx, fy] of spots) {
    const found = document.elementFromPoint(innerWidth * fx, innerHeight * fy);
    if (found && found !== document.body && found !== document.documentElement && found.tagName !== 'IFRAME') { leaf = found; break; }
  }
  if (!leaf) return null;
  const ROUNDS = 40;
  const force = () => { getComputedStyle(document.body).color; getComputedStyle(leaf).color; };
  const time = change => {
    force();
    const started = performance.now();
    for (let i = 0; i < ROUNDS; i++) { change(i); force(); }
    return +((performance.now() - started) / ROUNDS).toFixed(2);
  };
  const extra = document.createElement('span');
  return {
    child: time(i => { if (i % 2) extra.remove(); else leaf.append(extra); }),
    attr: time(i => leaf.setAttribute('aria-valuenow', i)),
    style: time(i => { leaf.style.outlineOffset = `${i % 2}px`; }),
    cls: time(i => leaf.classList.toggle('n19-churn-probe')),
    nodes: document.querySelectorAll('*').length,
    themed: document.documentElement.hasAttribute('data-net19-mode'),
  };
};

const visit = async (context, url) => {
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 40000 }).catch(() => {});
    await page.waitForTimeout(SETTLE_MS);
    return await page.evaluate(bench);
  } catch { return null; } finally { await page.close().catch(() => {}); }
};

const KINDS = ['child', 'attr', 'style', 'cls'];
const [plain, themed] = await Promise.all([launch(false), launch(true)]);
const costly = [];
for (const [id, url] of targets) {
  const [without, withNet19] = await Promise.all([visit(plain, url), visit(themed, url)]);
  appendFileSync(OUT, JSON.stringify({ id, url, scheme: SCHEME, without, with: withNet19 }) + '\n');
  if (!without || !withNet19) { console.log(`     - ${id} failed`); continue; }
  const worst = Math.max(...KINDS.map(kind => withNet19[kind] - without[kind]));
  if (worst > LIMIT_MS) costly.push(`${id} (+${worst.toFixed(1)} ms)`);
  const shown = side => KINDS.map(kind => side[kind]).join('/');
  console.log(`${worst.toFixed(1).padStart(6)} ${id.padEnd(16)} without ${shown(without)} with ${shown(withNet19)} nodes ${withNet19.nodes}${withNet19.themed ? '' : ' UNTHEMED'}`);
}
console.log(costly.length ? `over ${LIMIT_MS} ms of added style recalculation per change: ${costly.join(', ')}` : `no site adds more than ${LIMIT_MS} ms per change`);
await Promise.race([Promise.all([plain.close(), themed.close()]), new Promise(done => setTimeout(done, 4000))]).catch(() => {});
process.exit(0);
