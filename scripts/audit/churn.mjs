import { auditBrowser } from './browser.mjs';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const ALL = JSON.parse(readFileSync(new URL('./urls.json', import.meta.url), 'utf8'));
const pick = process.argv.slice(2);
const EXT = resolve(process.env.EXT || '.');
const OUT = resolve(process.env.OUT || 'test-results/churn.jsonl');
const SCHEME = process.env.SCHEME || 'light';
const SETTLE_MS = Number(process.env.SETTLE_MS || 4000);
const LIMIT_MS = 2;

mkdirSync(dirname(OUT), { recursive: true });
const targets = process.env.URLS ? Object.entries(JSON.parse(process.env.URLS)) : Object.entries(ALL).filter(([id]) => !pick.length || pick.includes(id));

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
    const response = await page.goto(url, { waitUntil: 'load', timeout: 40000 });
    if (!response?.ok()) return null;
    await page.waitForTimeout(SETTLE_MS);
    return await page.evaluate(bench);
  } catch { return null; } finally { await page.close().catch(() => {}); }
};

const KINDS = ['child', 'attr', 'style', 'cls'];
const [plain, themed] = await Promise.all([auditBrowser(null, SCHEME), auditBrowser(EXT, SCHEME)]);
const costly = [], unverified = [];
for (const [id, url] of targets) {
  const [without, withNet19] = await Promise.all([visit(plain, url), visit(themed, url)]);
  appendFileSync(OUT, JSON.stringify({ id, url, scheme: SCHEME, without, with: withNet19 }) + '\n');
  if (!without || !withNet19?.themed) { unverified.push(id); continue; }
  const worst = Math.max(...KINDS.map(kind => withNet19[kind] - without[kind]));
  if (worst > LIMIT_MS) costly.push(`${id} (+${worst.toFixed(1)} ms)`);
  const shown = side => KINDS.map(kind => side[kind]).join('/');
  console.log(`${worst.toFixed(1).padStart(6)} ${id.padEnd(16)} without ${shown(without)} with ${shown(withNet19)} nodes ${withNet19.nodes}`);
}
if (unverified.length) console.log('Unverified:', unverified.join(', '));
console.log(costly.length ? `over ${LIMIT_MS} ms of added style recalculation per change: ${costly.join(', ')}` : `No measured result exceeded ${LIMIT_MS} ms per change`);
await Promise.race([Promise.all([plain.close(), themed.close()]), new Promise(done => setTimeout(done, 4000))]).catch(() => {});
process.exit(Number(!targets.length || unverified.length > 0 || costly.length > 0));
