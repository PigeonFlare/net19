import { auditBrowser } from './browser.mjs';
import { fitVerdict, fitReport } from './results.mjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ALL = JSON.parse(readFileSync(new URL('./urls.json', import.meta.url), 'utf8'));
const pick = process.argv.slice(2);
const weekly = pick.length === 1 && pick[0] === '--weekly';
if (weekly) pick.pop();
const EXT = resolve(process.env.EXT || '.');
const OUT = resolve(process.env.OUT || 'test-results/fit');
const SCHEME = process.env.SCHEME || 'light';
const SHOTS = !!process.env.SHOTS;
const PARALLEL = Number(process.env.PARALLEL || 3);
const SETTLE_MS = Number(process.env.SETTLE_MS || 5000);
const CHECK_TIMEOUT_MS = 60000 + SETTLE_MS;
const BLOCKED = /captcha|access denied|attention required|are you a robot|verify you are human|unusual traffic|request blocked|not available in your (?:country|region)|just a moment/i;

mkdirSync(OUT, { recursive: true });
const targets = process.env.URLS ? Object.entries(JSON.parse(process.env.URLS)) : Object.entries(ALL).filter(([id]) => !pick.length || pick.includes(id));
if (!targets.length || pick.some(id => !targets.some(([key]) => key === id)) || !Number.isInteger(PARALLEL) || PARALLEL < 1) throw new Error('Check site IDs and PARALLEL');
async function check(context, id, url) {
  const page = await context.newPage();
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: 40000 }).catch(() => null);
    await page.waitForTimeout(SETTLE_MS);
    const state = await page.evaluate(async () => {
      const root = document.documentElement;
      document.dispatchEvent(new CustomEvent('net19-fit-check'));
      await new Promise(r => setTimeout(r, 0));
      return { themed: root.hasAttribute('data-net19-mode'), fit: root.getAttribute('data-n19-fit') || '',
        title: document.title, text: (document.body?.innerText || '').length, finalUrl: location.href };
    });
    const status = response?.status() ?? 0;
    const elsewhere = new URL(state.finalUrl).hostname.split('.').slice(-2).join('.') !== new URL(url).hostname.split('.').slice(-2).join('.');
    const blocked = state.finalUrl.startsWith('chrome-error:') || BLOCKED.test(state.title) || state.text < 40 || (elsewhere && !state.themed);
    const verdict = fitVerdict(state, status, blocked);
    if (SHOTS) {
      await page.evaluate(() => document.documentElement.removeAttribute('data-n19-safe'));
      await page.screenshot({ path: `${OUT}/${id}-full.png` }).catch(() => {});
      await page.evaluate(() => document.documentElement.setAttribute('data-n19-safe', ''));
      await page.screenshot({ path: `${OUT}/${id}-safe.png` }).catch(() => {});
    }
    return { id, url, verdict, status, ...state };
  } finally {
    await page.close().catch(() => {});
  }
}

const results = [];
const queue = [...targets];
const save = () => writeFileSync(`${OUT}/fit.json`, JSON.stringify(results, null, 1));
async function run() {
  let context;
  try {
    for (let next; (next = queue.shift());) {
      const [id, url] = next;
      let timer, result;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          context ??= await auditBrowser(EXT, SCHEME);
          const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), CHECK_TIMEOUT_MS); });
          result = await Promise.race([check(context, id, url), timeout]);
          break;
        } catch (error) {
          const message = String(error.message).slice(0, 120);
          result = { id, url, verdict: 'error', error: message };
          await context?.close().catch(() => {});
          context = null;
          if (!/crashed|closed|context was destroyed/i.test(message)) break;
        } finally {
          clearTimeout(timer);
        }
      }
      results.push(result);
      save();
      console.log(`${result.verdict.padEnd(9)} ${id.padEnd(16)} ${result.fit || result.error || ''}`);
    }
  } finally {
    await context?.close().catch(() => {});
  }
}
await Promise.all(Array.from({ length: Math.min(PARALLEL, targets.length) }, run));

results.sort((a, b) => a.id.localeCompare(b.id));
save();
const report = fitReport(results, SCHEME);
writeFileSync(`${OUT}/report.md`, report.markdown);
writeFileSync(`${OUT}/broken.txt`, report.broken.map(r => r.id).join('\n'));
writeFileSync(`${OUT}/pending.txt`, report.pending.map(r => r.id).join('\n'));
console.log(report.summary);
process.exitCode = weekly ? Number(report.pending.length === results.length) : Number(!report.complete);
