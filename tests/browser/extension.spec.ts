import { chromium, expect, test, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { mkdir, readdir, readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { resolve } from 'node:path';

const PAGE = (title: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="background:#fff;color:#111"><header><a href="/">${title}</a></header><main><h1>${title}</h1>` +
  `<div id="bar" style="background:#13233a;color:#fff;width:600px;height:40px">already dark</div>` +
  `<img id="photo" width="200" height="100" src="/photo.jpg"><img id="logo" width="120" height="40" src="/logo.svg"><img id="badge" width="120" height="40" src="/badge.svg">` +
  `<a id="hero" href="/h" style="display:block;position:relative;width:400px;height:200px"><img src="/hero.jpg" width="400" height="200" style="display:block"><span style="position:absolute;left:10px;bottom:10px;color:#fff">Headline on the photo</span></a>` +
  `<dialog id="modal">modal</dialog>` +
  `<input id="q" placeholder="Search or ask a question"><button id="gen">🍌 Create images</button><a id="ask" href="/x">Ask Question</a>` +
  `<div id="results" data-net19-hidden style="display:none"><a href="/1"><h3>One</h3></a><a href="/2"><h3>Two</h3></a><a href="/3"><h3>Three</h3></a></div>` +
  `<div id="menu" style="background:rgba(250,250,252,.95);width:300px;height:40px"><a id="faint" href="/y" style="color:#fff">Find a Store</a><span id="dim" style="color:#8a8a8a">Grey on near-white</span><svg id="glyph" width="20" height="20" viewBox="0 0 20 20"><path d="M2 2h16v16H2z" fill="#f4f4f6"/></svg></div></main>` +
  `<div style="position:relative;width:500px;height:60px"><div style="position:absolute;inset:0;background:url(https://example.com/scene.jpg) #8a9bb0"></div><div style="position:relative;height:30px;background:rgba(22,22,22,.8)"><span id="veiled" style="color:#6d7176">Read mail on a picture</span></div><div style="position:relative;background:linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,.5))"><span id="veiledWhite" style="color:#fff">Starred</span></div></div><div id="shade-host" style="background:#dae0e6;width:300px"><template shadowrootmode="open"><span id="inner" style="color:#b8bcc0">Admin notifications</span></template></div></body></html>`;
let context: BrowserContext, worker: Worker, extensionId: string, requests: string[], unexpected: string[];

test.beforeEach(async ({}, info) => {
  await mkdir(info.outputDir, { recursive: true }); requests = []; unexpected = [];
  const extension = resolve('.');
  context = await chromium.launchPersistentContext(resolve(info.outputDir, 'profile'), { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
    colorScheme: 'dark', args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] });
  await context.route(/^https?:\/\//, async route => {
    const url = new URL(route.request().url());
    requests.push(url.href);
    if (/(^|\.)(youtube\.com|wikipedia\.org|reddit\.com|redditstatic\.com|example\.com)$/.test(url.hostname)) {
      const svg = { '/logo.svg': '#111', '/badge.svg': '#ffcc00' }[url.pathname];
      if (svg) await route.fulfill({ contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="${svg}"/></svg>` });
      else await route.fulfill({ contentType: 'text/html', body: PAGE(url.hostname + url.pathname) });
      return;
    }
    unexpected.push(url.href); await route.abort();
  });
  worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker'); extensionId = new URL(worker.url()).host;
  await expect.poll(() => worker.evaluate(async () => globalThis.chrome?.scripting ? (await chrome.scripting.getRegisteredContentScripts()).length : 0)).toBeGreaterThan(15);
});
test.afterEach(async ({}, info) => {
  if (liveHeaders && info.status !== info.expectedStatus) {
    await context?.pages().at(-1)?.screenshot({ path: info.outputPath('failure.png'), timeout: 3000 }).catch(() => {});
  }
  await context?.close();
  expect(unexpected).toEqual([]);
});

const scripts = () => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).map(s => s.id).sort());
const redirects = () => worker.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.action.redirect?.regexSubstitution).length);
async function open(url: string): Promise<Page> { const page = await context.newPage(); await page.goto(url); return page; }

async function popupFor(url: string, tabId: number): Promise<Page> {
  const popup = await context.newPage();
  await popup.addInitScript(({ url, tabId }) => {
    if (chrome.tabs) Object.assign(chrome.tabs, { query: async () => [{ id: tabId, url, incognito: false }] });
  }, { url, tabId });
  await popup.setViewportSize({ width: 260, height: 200 });
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  return popup;
}

test('a themed site is styled from its first paint; any other site is left alone and nothing is fetched', async () => {
  const themed = await open('https://www.youtube.com/');
  await expect(themed.locator('html')).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
  expect(await themed.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--n19-page').trim())).toMatch(/^#/);
  const other = await open('https://www.example.com/page');
  await other.waitForTimeout(500);
  await expect(other.locator('html')).not.toHaveAttribute('data-net19-mode', /.*/);
  expect(await other.evaluate(() => document.querySelectorAll('style,link').length)).toBe(0);
  expect(await other.url()).toBe('https://www.example.com/page');
  expect(requests.filter(url => /archive\.org|archive\.(is|ph|today)/.test(url))).toEqual([]);
  expect(await scripts()).not.toContain('net19-start');
  await themed.evaluate(() => { const ask = document.createElement('button'); ask.id = 'late-ask'; ask.setAttribute('aria-label', 'Ask Gemini'); document.body.append(ask); });
  await expect(themed.locator('#late-ask')).toHaveAttribute('data-net19-hidden', '');
  await themed.evaluate(() => { const tool = document.createElement('div'); tool.id = 'late-label'; tool.setAttribute('role', 'button'); tool.textContent = '0'; document.body.append(tool); setTimeout(() => tool.setAttribute('aria-label', 'Ask Gemini'), 100); });
  await expect(themed.locator('#late-label')).toHaveAttribute('data-net19-hidden', '');
  await themed.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await expect(themed.locator('html')).toHaveAttribute('data-n19-fit', /^fit/);
  expect(await fitRecords()).toEqual([]);
});

test('the device decides light or dark: a light site is recolored for a dark device, with pictures untouched, dark icons turned light and dark bars kept', async () => {
  const page = await open('https://www.youtube.com/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-net19-recolor', 'dark');
  await expect(html).toHaveAttribute('data-net19-mode', 'dark');
  expect(await html.evaluate(el => getComputedStyle(el).filter)).toBe('none');
  const light = (selector: string, property: string) => page.locator(selector).evaluate((el, p) => {
    const m = getComputedStyle(el).getPropertyValue(p).match(/[\d.]+/g)!.map(Number);
    return (.2126 * m[0] + .7152 * m[1] + .0722 * m[2]) / 255;
  }, property);
  await expect.poll(() => light('body', 'background-color')).toBeLessThan(.2);
  await expect.poll(() => light('h1', 'color')).toBeGreaterThan(.6);
  expect(await light('#bar', 'background-color')).toBeLessThan(.2);
  expect(await page.locator('#photo').evaluate(el => getComputedStyle(el).filter)).toBe('none');
  await expect(page.locator('#logo')).toHaveAttribute('data-net19-glyph', '');
  await page.waitForTimeout(300);
  await expect(page.locator('#badge')).not.toHaveAttribute('data-net19-glyph', /.*/);
  expect(await page.locator('#hero span').evaluate(el => getComputedStyle(el).color)).toBe('rgb(255, 255, 255)');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(html).not.toHaveAttribute('data-net19-recolor', /.*/);
  await expect.poll(() => light('body', 'background-color')).toBeGreaterThan(.9);
});

test('switching the device scheme on a loaded page recolors what is in view at once, after a long page, and every switch after that does it again', async () => {
  const page = await context.newPage();
  const devtools = await context.newCDPSession(page);
  const errors: string[] = [];
  devtools.on('Runtime.exceptionThrown', ({ exceptionDetails: e }) => {
    if (e.url?.startsWith('chrome-extension://') || e.stackTrace?.callFrames.some(f => f.url.startsWith('chrome-extension://'))) errors.push(e.exception?.description ?? e.text);
  });
  await devtools.send('Runtime.enable');
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('https://www.youtube.com/');
  await page.waitForLoadState('load');
  await page.evaluate(() => {
    const far = document.createElement('div');
    far.style.cssText = 'position:absolute;top:6000px;left:0';
    for (let i = 0; i < 20000; i++) { const row = document.createElement('div'); row.style.cssText = 'color:#111;background:#fff;border:1px solid #ddd'; row.textContent = 'row'; far.append(row); }
    document.body.prepend(far);
  });
  await page.waitForTimeout(1500);
  const html = page.locator('html');
  const luma = (selector: string, property: string) => page.locator(selector).evaluate((el, p) => {
    const m = getComputedStyle(el).getPropertyValue(p).match(/[\d.]+/g)!.map(Number);
    return (.2126 * m[0] + .7152 * m[1] + .0722 * m[2]) / 255;
  }, property);
  for (let round = 0; round < 2; round++) {
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html).toHaveAttribute('data-net19-recolor', 'dark');
    await expect.poll(() => luma('h1', 'color'), { timeout: 700 }).toBeGreaterThan(.6);
    await expect.poll(() => luma('#dim', 'color'), { timeout: 700 }).toBeGreaterThan(.45);
    await expect(page.locator('#logo')).toHaveAttribute('data-net19-glyph', '');
    await expect(html).not.toHaveAttribute('data-net19-settling', /.*/);
    expect(errors).toEqual([]);
    await expect.poll(() => page.locator('#menu, #menu *').evaluateAll(els => els.filter(e => e.getAttribute('data-net19-ink') === 'dark' && getComputedStyle(e.closest('#menu')!).backgroundColor.match(/\d+/g)!.slice(0, 3).every(v => +v < 90)).length)).toBe(0);
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html).not.toHaveAttribute('data-net19-recolor', /.*/);
    await expect.poll(() => luma('h1', 'color')).toBeLessThan(.3);
  }
});

test('content inserted after load is recolored in the frame it appears, in-view first, never hidden, and same-value attribute writes cost nothing', async () => {
  const page = await open('https://www.youtube.com/');
  await expect(page.locator('html')).toHaveAttribute('data-net19-recolor', 'dark');
  await page.waitForLoadState('load');
  await page.waitForTimeout(3500);
  const first = await page.evaluate(() => new Promise<string[]>(done => {
    const far = document.createElement('div');
    far.style.cssText = 'position:absolute;top:4000px;left:0';
    for (let i = 0; i < 6000; i++) { const row = document.createElement('div'); row.style.cssText = 'color:#111;background:#fff;border:1px solid #ddd'; row.textContent = 'row'; far.append(row); }
    document.body.append(far);
    const late = document.createElement('div');
    late.id = 'late';
    late.innerHTML = '<span id="count" style="color:#0f0f0f">1.2K</span><svg id="thumb" width="16" height="16" viewBox="0 0 16 16"><path d="M1 1h14v14H1z" fill="#030303"/></svg>';
    document.querySelector('main')!.prepend(late);
    requestAnimationFrame(() => setTimeout(() => {
      const late = document.getElementById('late')!, style = getComputedStyle(late);
      done([getComputedStyle(document.getElementById('count')!).color, getComputedStyle(document.querySelector('#thumb path')!).fill, style.opacity, style.visibility]);
    }));
  }));
  const luma = (value: string) => { const m = value.match(/[\d.]+/g)!.map(Number); return (.2126 * m[0] + .7152 * m[1] + .0722 * m[2]) / 255; };
  expect(luma(first[0]), `text ${first[0]}`).toBeGreaterThan(.6);
  expect(luma(first[1]), `icon ${first[1]}`).toBeGreaterThan(.6);
  expect(first.slice(2)).toEqual(['1', 'visible']);
  await page.evaluate(() => document.querySelector('main')!.setAttribute('class', 'feed'));
  await page.waitForTimeout(300);
  const rereads = await page.evaluate(() => new Promise<number>(done => {
    let seen = 0;
    const main = document.querySelector('main')!;
    new MutationObserver(records => { seen += records.length; }).observe(main, { attributes: true, subtree: true, attributeFilter: ['data-net19-reading'] });
    let left = 10;
    const again = () => { main.setAttribute('class', 'feed'); if (--left) requestAnimationFrame(again); else setTimeout(() => done(seen), 300); };
    again();
  }));
  expect(rereads).toBe(0);
});

test('nested page updates keep surviving controls and shadow content themed', async () => {
  const page = await open('https://www.youtube.com/');
  await expect(page.locator('html')).toHaveAttribute('data-net19-recolor', 'dark');
  await page.evaluate(() => {
    const host = document.createElement('section');
    document.body.prepend(host);
    const group = document.createElement('div');
    host.append(group);
    group.innerHTML = '<button id="new-ask">Ask AI</button><button id="normal">Ask Question</button>';
    const moved = document.createElement('div');
    group.append(moved);
    moved.attachShadow({ mode: 'open' }).innerHTML = '<span style="color:#111">Moved text</span>';
    moved.id = 'relocated';
    host.after(moved);
    const transient = document.createElement('button');
    host.append(transient);
    transient.remove();
  });
  await expect(page.locator('#new-ask')).toHaveAttribute('data-net19-hidden', '');
  await expect(page.locator('#normal')).toBeVisible();
  await expect(page.locator('#relocated span')).toHaveAttribute('data-net19-rc', /.+/);
});

test('pictures keep their exact colors when a page is recolored either way', async () => {
  const stripes = [[255, 255, 255], [128, 128, 128], [220, 40, 40], [20, 40, 160], [0, 0, 0]];
  const pixels = Buffer.alloc(200 * 40 * 3);
  for (let y = 0; y < 40; y++) for (let x = 0; x < 200; x++) pixels.set(stripes[Math.floor(x / 40)], (y * 200 + x) * 3);
  const png = await sharp(pixels, { raw: { width: 200, height: 40, channels: 3 } }).png().toBuffer();
  await context.route('https://www.youtube.com/swatch.png', route => route.fulfill({ contentType: 'image/png', body: png }));
  for (const [scheme, dark] of [['light', true], ['dark', false]] as const) {
    await context.route('https://www.youtube.com/colors', route => route.fulfill({ contentType: 'text/html',
      body: `<!doctype html><html${dark ? ' dark' : ''}><body style="margin:0;background:${dark ? '#0f0f0f' : '#fff'};color:${dark ? '#fff' : '#111'}"><p>${'Words '.repeat(40)}</p><img id="swatch" src="/swatch.png" width="200" height="40"></body></html>` }));
    const page = await context.newPage();
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto('https://www.youtube.com/colors');
    await expect(page.locator('html')).toHaveAttribute('data-net19-recolor', scheme);
    await page.waitForTimeout(300);
    const shot = await page.locator('#swatch').screenshot();
    const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const scale = info.width / 200;
    stripes.forEach((want, i) => {
      const at = (Math.round(20 * scale) * info.width + Math.round((i * 40 + 20) * scale)) * 3;
      const got = [data[at], data[at + 1], data[at + 2]];
      expect(Math.max(...got.map((v, c) => Math.abs(v - want[c]))), `${scheme} device, stripe ${i}: ${got} vs ${want}`).toBeLessThanOrEqual(10);
    });
    await page.close();
    await context.unroute('https://www.youtube.com/colors');
  }
});

test('post-2019 features are hidden and unreadable text is given readable ink, on every themed site', async () => {
  const page = await context.newPage(); await page.emulateMedia({ colorScheme: 'light' }); await page.goto('https://www.youtube.com/');
  await expect(page.locator('#gen')).toBeHidden();
  await expect(page.locator('#ask')).toBeVisible();
  await expect(page.locator('#q')).toHaveAttribute('placeholder', 'Search');
  await expect(page.locator('#faint')).toHaveAttribute('data-net19-ink', /.+/);
  const brightestChannel = () => page.locator('#faint').evaluate(e => Math.max(...getComputedStyle(e).color.match(/\d+/g)!.slice(0, 3).map(Number)));
  await expect.poll(brightestChannel).toBeLessThan(120);
  await expect(page.locator('#dim')).toHaveAttribute('data-net19-ink', /^rgb/);
  await expect(page.locator('#glyph')).toHaveAttribute('data-net19-icon', 'dark');
  await expect(page.locator('#bar')).not.toHaveAttribute('data-net19-ink', /.*/);
  await expect(page.locator('#veiled')).toHaveAttribute('data-net19-ink', /.+/);
  expect(Math.min(...await page.locator('#veiled').evaluate(e => getComputedStyle(e).color.match(/\d+/g)!.slice(0, 3).map(Number)))).toBeGreaterThan(180);
  await expect(page.locator('#veiledWhite')).not.toHaveAttribute('data-net19-ink', 'dark');
  expect(Math.min(...await page.locator('#veiledWhite').evaluate(e => getComputedStyle(e).color.match(/\d+/g)!.slice(0, 3).map(Number)))).toBeGreaterThan(230);
  await expect.poll(() => page.evaluate(() => document.querySelector('#shade-host')!.shadowRoot!.querySelector('#inner')!.getAttribute('data-net19-ink'))).toBeTruthy();
  await expect(page.locator('#results')).toBeVisible();
});

test('Wikipedia opens in its legacy skin', async () => {
  const page = await open('https://en.wikipedia.org/wiki/Cat');
  expect(page.url()).toBe('https://en.wikipedia.org/wiki/Cat?useskin=vector');
});

test('Reddit keeps its own address signed in or out, with no account check, and gets the 2019 theme', async () => {
  await context.addCookies([{ name: 'reddit_session', value: 'fixture', domain: '.reddit.com', path: '/', secure: true, httpOnly: true }]);
  const page = await open('https://www.reddit.com/r/pics/?sort=top');
  await expect(page.locator('html')).toHaveAttribute('data-net19-mode', 'dark');
  expect(page.url()).toBe('https://www.reddit.com/r/pics/?sort=top');
  expect(await redirects()).toBe(0);
  expect(requests.filter(url => url.includes('/api/me.json'))).toEqual([]);
});

const REDESIGN = (broken: boolean) => `<!doctype html><html><head><meta charset="utf-8"><title>Redesign</title>` +
  (broken ? '<style>:root:not([data-n19-safe]) #feed{display:none}</style>' : '') +
  `</head><body><header><a href="/">Home</a></header><ytd-reel-shelf-renderer id="shorts"><a href="/shorts/x">Shorts</a></ytd-reel-shelf-renderer><main id="feed">${Array.from({ length: 24 }, (_, i) => `<p><a href="/v${i}">Video ${i}</a></p>`).join('')}</main></body></html>`;
const fitRecords = () => worker.evaluate(async () => Object.keys((await chrome.storage.local.get('net19-fit'))['net19-fit'] || {}));

test('the layout check avoids head mutations and checks each page in the same section', async () => {
  await context.route('https://www.youtube.com/watch?*', route => route.fulfill({
    contentType: 'text/html', body: REDESIGN(route.request().url().endsWith('broken')),
  }));
  const page = await open('https://www.youtube.com/watch?v=good');
  const verify = async (result: RegExp) => {
    await expect(page.locator('html')).toHaveAttribute('data-net19-mode', 'dark');
    const changes = await page.evaluate(async () => {
      let count = 0;
      const observer = new MutationObserver(records => { count += records.length; });
      observer.observe(document.head, { childList: true });
      document.dispatchEvent(new CustomEvent('net19-fit-check'));
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      count += observer.takeRecords().length;
      observer.disconnect();
      return count;
    });
    await expect(page.locator('html')).toHaveAttribute('data-n19-fit', result);
    expect(changes).toBe(0);
    await expect(page.locator('#feed a').first()).toBeVisible();
  };
  await verify(/^fit /);
  await page.goto('https://www.youtube.com/watch?v=broken');
  await verify(/^unfit /);
});

test('a theme that stops fitting a redesigned page steps back to its safe layer, with post-2019 features still hidden, then recovers once it fits again', async () => {
  let broken = true;
  await context.route('https://www.youtube.com/redesign', route => route.fulfill({ contentType: 'text/html', body: REDESIGN(broken) }));
  const page = await open('https://www.youtube.com/redesign');
  const html = page.locator('html');
  const check = () => page.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await check();
  await expect(html).toHaveAttribute('data-n19-fit', /^unfit/);
  await expect(html).toHaveAttribute('data-n19-safe', '');
  await expect(page.locator('#feed a').first()).toBeVisible();
  await expect(page.locator('#shorts')).toBeHidden();
  await expect(html).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
  await expect.poll(fitRecords).toEqual(['youtube.com/redesign']);
  await expect.poll(scripts).toContain('net19-safe');
  await page.addInitScript(() => document.addEventListener('readystatechange', () => { if (document.readyState === 'interactive') (globalThis as any).safeEarly = document.documentElement.hasAttribute('data-n19-safe'); }));
  await page.reload();
  expect(await page.evaluate(() => (globalThis as any).safeEarly)).toBe(true);
  await expect(html).toHaveAttribute('data-n19-safe', '');
  broken = false;
  for (let load = 0; load < 2; load++) {
    await page.reload();
    await expect(html).toHaveAttribute('data-n19-safe', '');
    await check();
    await expect(html).toHaveAttribute('data-n19-fit', /^fit/);
  }
  await expect.poll(fitRecords).toEqual([]);
  await expect.poll(scripts).not.toContain('net19-safe');
  await page.reload();
  await expect.poll(async () => { await check(); return html.getAttribute('data-n19-fit'); }).toMatch(/^fit/);
  await expect(html).not.toHaveAttribute('data-n19-safe', /.*/);
});

test('the mode comes back when a site\'s framework rewrites the attributes of <html>', async () => {
  const page = await open('https://www.youtube.com/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-net19-mode', 'dark');
  await expect(html).toHaveAttribute('data-net19-recolor', 'dark');
  await page.evaluate(() => { for (const a of [...document.documentElement.attributes]) document.documentElement.removeAttribute(a.name); });
  await expect(html).toHaveAttribute('data-net19-mode', 'dark');
  await expect(html).toHaveAttribute('data-net19-recolor', 'dark');
});

const OVERHIDDEN = `<!doctype html><html><head><meta charset="utf-8"><title>Shelf</title></head><body><header><a href="/">Home</a></header>` +
  `<ytd-reel-shelf-renderer id="feed">${Array.from({ length: 40 }, (_, i) => `<p><a href="/v${i}">Video ${i}</a></p>`).join('')}</ytd-reel-shelf-renderer><main><p><a href="/about">About</a></p></main></body></html>`;

test('a theme whose hiding rules swallow most of a redesigned page gives the whole page back, in its colors, and remembers it', async () => {
  await context.route('https://www.youtube.com/swallowed', route => route.fulfill({ contentType: 'text/html', body: OVERHIDDEN }));
  const page = await open('https://www.youtube.com/swallowed');
  const html = page.locator('html');
  await expect(page.locator('#feed')).toBeHidden();
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await expect(html).toHaveAttribute('data-n19-fit', /^overhidden/);
  await expect(html).toHaveAttribute('data-n19-bare', '');
  await expect(html).toHaveAttribute('data-n19-safe', '');
  await expect(page.locator('#feed a').first()).toBeVisible();
  await expect(html).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
  await expect.poll(fitRecords).toEqual(['youtube.com/swallowed']);
  await page.reload();
  await expect(html).toHaveAttribute('data-n19-bare', '');
  await expect(page.locator('#feed a').first()).toBeVisible();
});

const PINNED = `<!doctype html><html><head><meta charset="utf-8"><title>Pinned</title><style>#feed p{height:60px;margin:0}:root:not([data-n19-safe]) #feed{position:fixed;top:46px;left:0;right:0;height:46px;overflow:visible}</style></head>` +
  `<body><header><a href="/">Home</a></header><main id="feed">${Array.from({ length: 48 }, (_, i) => `<p><a href="/v${i}">Video ${i}</a></p>`).join('')}</main></body></html>`;

test('a theme that stops the page scrolling falls back', async () => {
  await context.route('https://www.youtube.com/pinned', route => route.fulfill({ contentType: 'text/html', body: PINNED }));
  const page = await open('https://www.youtube.com/pinned');
  const html = page.locator('html');
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await expect(html).toHaveAttribute('data-n19-fit', /^unfit .*pinned/);
  await expect(html).toHaveAttribute('data-n19-safe', '');
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight)).toBeGreaterThan(1600);
});

const BACKDROP = (escapes: boolean) => `<!doctype html><html><head><meta charset="utf-8"><title>Backdrop</title><style>#wrap{position:relative}#top{position:relative;height:50px}#top::before{content:"";position:absolute;inset:0;background:#123456;pointer-events:none}` +
  (escapes ? ':root:not([data-n19-safe]) #top{position:static}' : '') + `</style></head>` +
  `<body><div id="wrap"><header id="top"><a href="/">Home</a></header>${Array.from({ length: 40 }, (_, i) => `<p><a href="/v${i}">Video ${i}</a></p>`).join('')}</div></body></html>`;

test('a backdrop that escapes over the page falls back', async () => {
  await context.route('https://www.youtube.com/backdrop', route => route.fulfill({ contentType: 'text/html', body: BACKDROP(true) }));
  const page = await open('https://www.youtube.com/backdrop');
  const html = page.locator('html');
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await expect(html).toHaveAttribute('data-n19-fit', /^unfit .*piled/);
  await expect(html).toHaveAttribute('data-n19-safe', '');
  const other = await context.newPage();
  await context.route('https://www.youtube.com/backdrop-kept', route => route.fulfill({ contentType: 'text/html', body: BACKDROP(false) }));
  await other.goto('https://www.youtube.com/backdrop-kept');
  await other.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await expect(other.locator('html')).toHaveAttribute('data-n19-fit', /^fit/);
  await expect(other.locator('html')).not.toHaveAttribute('data-n19-safe', /.*/);
});

const LONG = (i: number) => `Paragraph ${i} carries a full sentence of ordinary article text, long enough to wrap across a normal column of reading width.`;
const ARTICLE = (body: string, script = '') => `<!doctype html><html><head><meta charset="utf-8"><title>Article</title></head><body><header>${Array.from({ length: 14 }, (_, i) => `<a href="/n${i}">Link ${i}</a> `).join('')}</header>` +
  `<main><h1>Article</h1>${body}</main>${script}</body></html>`;
const SQUEEZED = ARTICLE(`<div id="column">${Array.from({ length: 20 }, (_, i) => `<p>${LONG(i)}</p>`).join('')}</div>`,
  `<script>const squeeze = () => { if (document.documentElement.hasAttribute('data-net19-mode')) document.getElementById('column').style.width = '64px'; }; squeeze(); new MutationObserver(squeeze).observe(document.documentElement, { attributes: true });</script>`);
const TABLE = ARTICLE(`<table>${Array.from({ length: 12 }, (_, r) => `<tr>${Array.from({ length: 3 }, (_, c) => `<td style="width:80px"><p>Cell ${r}-${c}</p></td>`).join('')}</tr>`).join('')}</table>` +
  `<figure style="width:80px"><p>${LONG(90)}</p><p>${LONG(91)}</p></figure>${Array.from({ length: 10 }, (_, i) => `<p>${LONG(i)}</p>`).join('')}`);

test('a page the theme script squeezes in every layer is left native from the next load on', async () => {
  await context.route('https://www.youtube.com/squeezed', route => route.fulfill({ contentType: 'text/html', body: SQUEEZED }));
  const page = await open('https://www.youtube.com/squeezed');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await expect(html).toHaveAttribute('data-n19-fit', /^damaged .* squeezed/);
  await expect.poll(fitRecords).toEqual(['youtube.com/squeezed']);
  expect(await worker.evaluate(async () => ((await chrome.storage.local.get('net19-fit'))['net19-fit'] as Record<string, { off?: boolean }>)['youtube.com/squeezed'].off)).toBe(true);
  await expect.poll(() => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).filter(s => s.id === 'net19-theme-youtube' || s.id === 'net19-watch')
    .every(s => s.excludeMatches?.includes('*://www.youtube.com/squeezed')))).toBe(true);
  await page.reload();
  await page.waitForLoadState('load');
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => [...document.documentElement.attributes].map(a => a.name).filter(name => /^data-(net19|n19)/.test(name)))).toEqual([]);
  expect(await page.locator('#column').evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(400);
  const other = await open('https://www.youtube.com/');
  await expect(other.locator('html')).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
});

test('what the theme builds is tagged and keeps its layout in the fallback layer', async () => {
  const body = `<!doctype html><html><head><meta charset="utf-8"><title>Home</title></head><body><ytd-browse page-subtype="home"><ytd-feed-nudge-renderer><div id="content-wrapper"><p>Your watch history is off</p></div></ytd-feed-nudge-renderer></ytd-browse></body></html>`;
  await context.route('https://www.youtube.com/', route => route.fulfill({ contentType: 'text/html', body }));
  const page = await open('https://www.youtube.com/');
  const circle = page.locator('.n19-best-row a span').first();
  await expect(circle).toBeVisible();
  expect(await page.locator('.n19-best').getAttribute('data-n19-made')).toBe('');
  expect(await page.evaluate(() => document.createElement('i').hasAttribute('data-n19-made'))).toBe(false);
  const size = () => circle.evaluate(el => { const box = el.getBoundingClientRect(); return [Math.round(box.width), Math.round(box.height)]; });
  expect(await size()).toEqual([64, 64]);
  await page.evaluate(() => document.documentElement.setAttribute('data-n19-safe', ''));
  expect(await size()).toEqual([64, 64]);
  expect(await page.locator('.n19-best-row').evaluate(el => getComputedStyle(el).display)).toBe('flex');
});

test('long paragraphs in a normal column, and narrow native text such as table cells, are never taken for damage', async () => {
  await context.route('https://www.youtube.com/article', route => route.fulfill({ contentType: 'text/html', body: ARTICLE(Array.from({ length: 20 }, (_, i) => `<p>${LONG(i)}</p>`).join('')) }));
  await context.route('https://www.youtube.com/table', route => route.fulfill({ contentType: 'text/html', body: TABLE }));
  for (const path of ['article', 'table']) {
    const page = await open(`https://www.youtube.com/${path}`);
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
    await expect(html).toHaveAttribute('data-n19-fit', /^fit/);
    expect(await html.getAttribute('data-n19-fit')).not.toContain('squeezed');
  }
  expect(await fitRecords()).toEqual([]);
});

const LOGIN = `<!doctype html><html><head><meta charset="utf-8"><title>Log in</title></head><body><div id="row"><div id="art"><img src="/photo.jpg" width="300" height="200"></div>` +
  `<div><div><form id="login_form"><div><div><input name="email"></div><div><input name="pass" type="password"></div><div><a href="/reg/">Create new account</a></div></div></form></div></div></div></body></html>`;

test('a theme that cannot find the page structure it reshapes steps back to its safe layer by itself', async () => {
  await context.route('https://www.facebook.com/', route => route.fulfill({ contentType: 'text/html', body: LOGIN }));
  await context.route('https://www.facebook.com/photo.jpg', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"/>' }));
  const page = await open('https://www.facebook.com/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
  await expect(html).toHaveAttribute('data-n19-safe', '', { timeout: 10000 });
  await expect(html).toHaveAttribute('data-n19-fit', /^unfit .* misfit/, { timeout: 10000 });
  await expect.poll(fitRecords).toEqual(['facebook.com/*']);
});

test('on a phone-sized or touch-only screen, layout rules step aside while colors and hidden features stay; a wide window gets them back', async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('https://www.youtube.com/');
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-n19-safe', '');
  await expect(html).toHaveAttribute('data-net19-mode', /^(light|dark)$/);
  await expect(page.locator('#gen')).toBeHidden();
  await page.evaluate(() => document.dispatchEvent(new CustomEvent('net19-fit-check')));
  await page.waitForTimeout(300);
  await expect(html).not.toHaveAttribute('data-n19-fit', /.*/);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(html).not.toHaveAttribute('data-n19-safe', /.*/);
  expect(await fitRecords()).toEqual([]);
});

test('switching net19 off removes every script and rule', async () => {
  const site = await open('https://www.youtube.com/');
  await expect(site.locator('html')).toHaveAttribute('data-net19-mode', /.+/);
  const ui = await context.newPage(); await ui.goto(`chrome-extension://${extensionId}/popup.html`);
  await ui.getByLabel('net19', { exact: true }).uncheck();
  await expect.poll(scripts).toEqual([]);
  expect(await worker.evaluate(async () => (await chrome.declarativeNetRequest.getDynamicRules()).length)).toBe(0);
  await expect(site.locator('html')).not.toHaveAttribute('data-net19-mode', /.*/);
  expect((await open('https://en.wikipedia.org/wiki/Cat')).url()).toBe('https://en.wikipedia.org/wiki/Cat');
});

test('failed script registration restores the saved setting and tells the user', async () => {
  const popup = await open(`chrome-extension://${extensionId}/popup.html`);
  const power = popup.locator('#power');
  await expect(power).toBeEnabled();
  await worker.evaluate(() => {
    const api = chrome.scripting;
    const unregister = api.unregisterContentScripts;
    api.unregisterContentScripts = () => {
      api.unregisterContentScripts = unregister;
      throw new Error('Registration unavailable');
    };
  });
  await power.uncheck();
  await expect(popup.getByRole('alert')).toHaveText('Couldn’t save settings. Try again.');
  await expect(power).toBeChecked();
  await expect.poll(scripts).toContain('net19-theme-youtube');
  await popup.reload();
  await expect(power).toBeEnabled();
  await expect(power).toBeChecked();
  await power.uncheck();
  await expect.poll(scripts).toEqual([]);
  await expect(popup.getByRole('alert')).toBeHidden();
});

test('popup is two switches and a support link, nothing else', async ({}, info) => {
  const site = await open('https://www.youtube.com/watch?v=x');
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.youtube.com/*' }))[0].id!);
  const popup = await popupFor('https://www.youtube.com/watch?v=x', tabId);
  await expect(popup.locator('#site')).toHaveText('youtube.com');
  expect((await popup.locator('body').innerText()).split('\n').map(line => line.trim()).filter(Boolean)).toEqual(['net19', 'youtube.com', 'Support further development']);
  await expect(popup.locator('input[type=checkbox]')).toHaveCount(2); await expect(popup.locator('button, select, input[type=range]')).toHaveCount(0);
  await expect(popup.locator('a')).toHaveCount(1); await expect(popup.locator('a')).toHaveAttribute('href', 'https://buymeacoffee.com/0wtynrfutb');
  await popup.screenshot({ path: resolve(info.outputDir, 'popup.png') });
  await popup.locator('#site-switch').uncheck();
  const excluded = () => worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).filter(s => s.id === 'net19-theme-youtube').flatMap(s => s.excludeMatches ?? []).some(m => m.includes('youtube.com')));
  await expect.poll(excluded).toBe(true);
  await expect.poll(scripts).toContain('net19-theme-google');
  await expect(site.locator('html')).not.toHaveAttribute('data-net19-mode', /.*/);
  await popup.locator('#site-switch').check();
  await expect(site.locator('html')).toHaveAttribute('data-net19-mode', /.+/);
  await popup.locator('#power').uncheck();
  await expect(site.locator('html')).not.toHaveAttribute('data-net19-mode', /.*/);
  await popup.locator('#power').check();
  await expect(site.locator('html')).toHaveAttribute('data-net19-mode', /.+/);
});

test('the site switch pauses only the exact site it names', async () => {
  await worker.evaluate(() => chrome.storage.local.set({ settings: { enabled: false, disabledHosts: [], pausedSites: [] } }));
  const ui = await context.newPage(); await ui.goto(`chrome-extension://${extensionId}/popup.html`);
  await ui.getByLabel('net19', { exact: true }).check();
  await expect.poll(scripts).toContain('net19-theme-youtube');
  const music = await open('https://music.youtube.com/');
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'https://music.youtube.com/*' }))[0].id!);
  const popup = await popupFor('https://music.youtube.com/', tabId);
  await expect(popup.locator('#site')).toHaveText('music.youtube.com');
  await expect(popup.locator('#site-switch')).toBeChecked();
  await popup.locator('#site-switch').uncheck();
  await expect.poll(async () => (await worker.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts({ ids: ['net19-theme-youtube'] }))[0]?.excludeMatches ?? []))).toContain('*://music.youtube.com/*');
  await expect(music.locator('html')).not.toHaveAttribute('data-net19-mode', /.*/);
  await expect((await open('https://www.youtube.com/')).locator('html')).toHaveAttribute('data-net19-mode', /.+/);
  await popup.reload();
  await expect(popup.locator('#site-switch')).not.toBeChecked();
  await popup.locator('#site-switch').check();
  await expect.poll(async () => (await worker.evaluate(async () => { const s = (await chrome.scripting.getRegisteredContentScripts()).find(s => s.id === 'net19-theme-youtube'); return s ? (s.excludeMatches ?? []).length : -1; }))).toBe(0);
  await expect(music.locator('html')).toHaveAttribute('data-net19-mode', /.+/);
});

test('the popup shows no site switch on a site without a theme', async () => {
  const tabId = 1;
  const popup = await popupFor('https://www.example.com/', tabId);
  await expect(popup.locator('#site-row')).toBeHidden();
  expect((await popup.locator('body').innerText()).split('\n').map(line => line.trim()).filter(Boolean)).toEqual(['net19', 'Support further development']);
});

test('localized popup errors fit at toolbar width', async () => {
  for (const dir of await readdir('_locales', { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const locale = dir.name;
    const messages = JSON.parse(await readFile(`_locales/${locale}/messages.json`, 'utf8'));
    const popup = await context.newPage();
    await popup.setViewportSize({ width: 260, height: 240 });
    await popup.addInitScript(({ locale, messages }) => {
      Object.assign(chrome.i18n, { getMessage: (key: string) => key === '@@ui_locale' ? locale : messages[key].message });
      Object.assign(chrome.tabs, {
        getCurrent: async () => undefined,
        query: async () => [{ id: 1, url: 'https://www.youtube.com/' }],
        reload: async () => { throw new Error(); },
      });
      let attempts = 0;
      Object.assign(chrome.runtime, {
        sendMessage: async ({ type }: { type: string }) => {
          if (location.search === '?offline' || (type === 'SETTINGS' && !attempts++)) throw new Error();
          const settings = { enabled: type === 'STATE', disabledHosts: [], pausedSites: [] };
          return type === 'STATE' ? { settings, site: { key: 'youtube.com', name: 'YouTube', blocked: [] } } : settings;
        },
      });
    }, { locale, messages });
    const url = `chrome-extension://${extensionId}/popup.html`;
    const check = async (key: string) => {
      await expect(popup.getByRole('alert')).toHaveText(messages[key].message);
      expect(await popup.locator('.row:visible').evaluateAll(rows => rows.every(r => r.scrollHeight <= r.clientHeight && r.scrollWidth <= r.clientWidth))).toBe(true);
    };
    await popup.goto(url + '?offline');
    await expect(popup.locator('html')).toHaveAttribute('lang', locale.replace('_', '-'));
    await expect(popup.locator('.donate')).toHaveText(messages.support.message);
    await check('loadError');
    await popup.goto(url);
    await popup.locator('#power').click();
    await check('saveError');
    await expect(popup.locator('#power')).toBeChecked();
    await popup.locator('#power').uncheck();
    await check('reloadNotice');
    await popup.close();
  }
});

test('YouTube can update views and upload ages when it reuses a video card', async () => {
  const page = await open('https://www.youtube.com/results?search_query=videos');
  await expect(page.locator('html')).toHaveAttribute('data-n19-yt', 'www');
  const update = await page.evaluateHandle(() => {
    document.documentElement.lang = 'en';
    const results = document.createElement('ytd-search');
    results.innerHTML = `<ytd-video-renderer><ytd-video-meta-block><div id="metadata-line">
      <span>90M</span><span>7y ago</span>
    </div></ytd-video-meta-block></ytd-video-renderer>
    <yt-content-metadata-view-model><div class="ytContentMetadataViewModelMetadataRow">
      <span><span>5.7M</span></span><span><span>12y ago</span></span>
    </div></yt-content-metadata-view-model>`;
    const nodes = [...results.querySelectorAll('span:not(:has(span))')].map(span => span.firstChild!);
    document.body.append(results);
    return (values: string[]) => nodes.forEach((node, i) => { node.nodeValue = values[i]; });
  });
  const labels = page.locator('ytd-search span:not(:has(span)):not(.n19-sep)');
  await expect(labels).toHaveText(['90M views', '7 years ago', '5.7M views', '12 years ago']);
  await update.evaluate(write => write(['22K', '13h ago', '332K', '1y ago']));
  await expect(labels).toHaveText(['22K views', '13 hours ago', '332K views', '1 year ago']);
  await update.evaluate(write => write(['94K', '10mo ago', '1', '1m ago']));
  await expect(labels).toHaveText(['94K views', '10 months ago', '1 view', '1 minute ago']);
});

test('a compiled :has() condition follows the page before it paints, and a wiped marker comes back', async () => {
  const page = await open('https://www.youtube.com/');
  await expect(page.locator('html')).toHaveAttribute('data-n19-yt', 'www');
  const shown = () => page.evaluate(async () => {
    await null;
    await new Promise(requestAnimationFrame);
    return getComputedStyle(document.querySelector('#entry')!).display;
  });
  await page.evaluate(() => { const entry = document.createElement('ytd-guide-entry-renderer'); entry.id = 'entry'; entry.innerHTML = '<a id="link" href="/feed/library">Library</a>'; document.body.append(entry); });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('#entry')!).display)).not.toBe('none');
  const changed = await page.evaluate(async () => {
    const link = document.createElement('a'); link.id = 'downloads'; link.href = '/feed/downloads';
    document.querySelector('#entry')!.append(link);
    await null;
    await new Promise(requestAnimationFrame);
    return [getComputedStyle(document.querySelector('#entry')!).display, document.querySelector('#entry')!.getAttribute('data-n19-h')];
  });
  expect(changed[0]).toBe('none');
  expect(changed[1]).toMatch(/^[0-9a-z]{7}$/);
  await page.evaluate(() => document.querySelector('#entry')!.removeAttribute('data-n19-h'));
  await expect(page.locator('#entry')).toHaveAttribute('data-n19-h', changed[1]!);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#entry')!).display)).toBe('none');
  await page.evaluate(() => document.querySelector('#downloads')!.remove());
  expect(await shown()).not.toBe('none');
  await expect(page.locator('#entry')).not.toHaveAttribute('data-n19-h', /.*/);
  await page.evaluate(() => document.querySelector('#link')!.setAttribute('href', '/feed/downloads'));
  expect(await shown()).toBe('none');
});
const liveHeaders = process.env.NET19_LIVE_HEADERS === '1';

async function headerPage(url: string, body: string, colorScheme: 'light' | 'dark') {
  const page = await context.newPage();
  if (liveHeaders) {
    test.setTimeout(90000);
    await context.unrouteAll();
  } else {
    await page.route(new URL(url).origin + '/**', route => route.fulfill({ contentType: 'text/html', body }));
  }
  await page.emulateMedia({ colorScheme });
  await page.setViewportSize({ width: 1183, height: 800 });
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  expect(response?.ok()).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('data-net19-mode', colorScheme);
  return page;
}

test('GitHub skips tab measurements for unrelated updates and skips unmapped palettes', async () => {
  const url = 'https://github.com/example/project';
  const page = await context.newPage();
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
    <html data-color-mode="auto" data-dark-theme="dark" data-light-theme="light">
    <style>:root { --project-color: #1f2328 }</style><body>
    <header class="GlobalNav"><nav aria-label="Repository"><a href="/example/project">Code</a></nav></header>
    <main><header><div id="repo-title-component"><div>Project</div></div></header><section></section></main></body></html>` }));
  await page.goto(url);
  const root = page.locator('html');
  const color = () => root.evaluate(el => getComputedStyle(el).getPropertyValue('--project-color').trim());
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(color).toBe('#24292e');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect.poll(color).toBe('#1f2328');
  const reads = await worker.evaluate(async url => {
    const [tab] = await chrome.tabs.query({ url });
    const [probe] = await chrome.scripting.executeScript({
      target: { tabId: tab.id! },
      func: async () => {
        const tabs = document.querySelector<HTMLElement>('nav[aria-label="Repository"]')!;
        const section = document.querySelector('section')!;
        const parent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent')!.get!;
        let count = 0;
        Object.defineProperty(tabs, 'offsetParent', { configurable: true, get() { count++; return parent.call(tabs); } });
        for (let n = 0; n < 8; n++) {
          section.append(document.createElement('div'));
          await new Promise(requestAnimationFrame);
        }
        await new Promise(requestAnimationFrame);
        Reflect.deleteProperty(tabs, 'offsetParent');
        return count;
      },
    });
    return probe.result;
  }, url);
  expect(reads).toBe(0);
});

for (const mode of ['light', 'dark'] as const) {
  test(`repository header keeps tabs below the title and actions in ${mode} mode`, async ({}, info) => {
    const page = await headerPage('https://github.com/microsoft/vscode', `<!doctype html><html lang="en"><body style="margin:0">
      <header class="GlobalNav"><div><div data-testid="top-nav-left"></div><div data-testid="top-nav-center"></div><div data-testid="top-nav-right"></div></div>
      <nav aria-label="Repository" style="height:48px"><a href="/microsoft/vscode">Code</a></nav></header>
      <main><header class="prc-PageLayout-Header-test"><div style="display:flex;justify-content:space-between;flex-wrap:wrap">
      <div id="repo-title-component"><div><span><strong><a href="/microsoft/vscode">vscode</a></strong></span></div></div>
      <div id="actions"><button>Watch</button><button>Fork</button><button>Star</button></div></div></header>
      <div style="display:flex;width:480px">
        <div data-testid="latest-commit" style="display:flex;min-width:0;flex:1;gap:8px">
          <div style="display:flex;white-space:nowrap">
            <div data-testid="author-link" style="display:flex"><a href="?author=a">First contributor (first-contributor)</a></div>
            <div data-testid="author-link" style="display:flex"><a href="?author=b">Second contributor (second-contributor)</a></div>
          </div>
          <div><button>Commit checks</button></div>
        </div>
        <a href="commits" style="width:180px">Commit history</a>
      </div></main></body></html>`, mode);
    const tabs = page.locator('header.GlobalNav nav[aria-label="Repository"]');
    const title = page.locator('#repo-title-component');
    await expect(title).toBeVisible();
    await expect(tabs).toBeVisible();
    for (const width of [1183, 1000, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      if (!liveHeaders) await page.locator('#actions').evaluate((e, w) => { e.style.height = w === 1000 ? '84px' : '32px'; }, width);
      await expect.poll(async () => {
        const bottom = await title.evaluate(e => {
          const controls = e.closest('header, [class*="PageLayout-Header-"]')?.querySelectorAll('a,button') ?? [];
          return Math.max(e.getBoundingClientRect().bottom, ...Array.from(controls, el => el.getBoundingClientRect().bottom));
        });
        return (await tabs.boundingBox())!.y - bottom;
      }).toBeGreaterThanOrEqual(8);
      await tabs.getByRole('link', { name: 'Code', exact: true }).click({ trial: true });
      if (liveHeaders) {
        const clone = page.locator('button[data-variant="primary"]').filter({ hasText: 'Clone or download' }).first();
        await expect(clone).toBeVisible();
        await expect.poll(() => clone.evaluate(button => {
          const row = button.parentElement!.parentElement!.getBoundingClientRect();
          const r = button.getBoundingClientRect();
          return r.right <= row.right + 1 && r.left >= row.left - 1;
        })).toBe(true);
        await page.screenshot({ path: info.outputPath(`repository-${width}.png`) });
      }
    }
    if (!liveHeaders) {
      const authors = page.locator('[data-testid="author-link"] a');
      await expect(authors).toHaveCount(2);
      for (const link of await authors.all()) await link.click({ trial: true });
      await page.getByRole('button', { name: 'Commit checks' }).click({ trial: true });
      const start = (await tabs.boundingBox())!.y;
      await page.locator('main').evaluate(main => {
        const banner = document.createElement('div');
        banner.id = 'notice';
        banner.style.height = '48px';
        main.prepend(banner);
      });
      await expect.poll(async () => (await tabs.boundingBox())!.y).toBe(start + 48);
      await page.locator('#notice').evaluate(el => el.remove());
      await expect.poll(async () => (await tabs.boundingBox())!.y).toBe(start);
      const checks = await readFile('scripts/audit/page-checks.js', 'utf8');
      const collisions = () => page.evaluate(`(() => { ${checks}; return net19Layout().collide.filter(c => c.detail.startsWith('navigation overlaps')); })()`);
      expect(await collisions()).toEqual([]);
      await tabs.evaluate(nav => {
        const title = document.querySelector('#repo-title-component')!.getBoundingClientRect();
        nav.style.setProperty('transform', `translate(${title.left - nav.querySelector('a')!.getBoundingClientRect().left}px, ${title.top - nav.getBoundingClientRect().bottom}px)`, 'important');
      });
      await expect.poll(collisions).not.toEqual([]);
    }
  });

  test(`channel header shows the subscriber count and reaches live streams in ${mode} mode`, async ({}, info) => {
    const page = await headerPage('https://www.youtube.com/@NASA/videos', `<!doctype html><html lang="en"><body>
      <ytd-browse page-subtype="channels"><yt-page-header-view-model>
      <div class="ytPageHeaderViewModelContent"><div class="ytPageHeaderViewModelVideoBannerSpacer" style="height:299px"></div>
      <div class="ytPageHeaderViewModelHeadline" style="height:80px"><yt-content-metadata-view-model><div role="group"><span>@NASA</span>
      <span role="text" aria-label="64.4 thousand subscribers, 244 videos">64.4K<span role="img"></span>244</span></div></yt-content-metadata-view-model>
      <yt-flexible-actions-view-model><button aria-label="Subscribe" class="ytSpecButtonShapeNextHost"><span class="ytSpecButtonShapeNextButtonTextContent">Subscribe</span></button></yt-flexible-actions-view-model></div></div>
      </yt-page-header-view-model><ytd-tabbed-page-header><yt-tab-group-shape>
      <yt-tab-shape role="tab" tab-title="Videos" aria-selected="true">Videos</yt-tab-shape><yt-tab-shape role="tab" tab-title="Live">Live</yt-tab-shape>
      </yt-tab-group-shape></ytd-tabbed-page-header><ytd-two-column-browse-results-renderer><ytd-rich-grid-renderer><div id="header"></div></ytd-rich-grid-renderer></ytd-two-column-browse-results-renderer></ytd-browse></body></html>`, mode);
    const metadata = page.locator('yt-page-header-view-model yt-content-metadata-view-model');
    const count = page.locator('yt-page-header-view-model .n19-count');
    await expect(count).toBeVisible();
    const videos = page.locator('yt-tab-shape[tab-title="Videos"]');
    const uploads = page.locator('.n19-uploads-title');
    await expect(videos).toBeVisible();
    await expect(uploads).toBeVisible();
    await expect.poll(async () => {
      const [label, button, tab, menu] = await Promise.all([metadata, count, videos, uploads].map(el => el.boundingBox()));
      return !!label && !!button && !!tab && !!menu && Math.max(label.y + label.height, button.y + button.height) <= tab.y && tab.y + tab.height <= menu.y;
    }).toBe(true);
    await expect(metadata).toHaveText(/^[\d.,]+[KMB]? subscribers?$/i, { useInnerText: true });
    await expect(count).toHaveText((await metadata.innerText()).trim().split(/\s/)[0]);
    if (!liveHeaders) {
      await expect(count).toHaveText('64.4K');
      await metadata.locator('[role=group]').evaluate(row => { row.innerHTML = '<span>100,051,807 subscribers</span><span>152 videos</span>'; });
      await expect(count).toHaveText('100M');
      await expect(metadata).toHaveText('100,051,807 subscribers', { useInnerText: true });
    }
    await page.locator('.n19-uploads-title').click();
    const streams = page.getByRole('menuitemradio', { name: 'Live streams' });
    await expect(streams).toBeVisible();
    if (liveHeaders) await page.screenshot({ path: info.outputPath('channel.png') });
    await streams.click();
    await expect(page).toHaveURL(/\/@NASA\/streams(?:[?#]|$)/i);
    if (liveHeaders) {
      await expect(page.locator('.n19-uploads-title')).toHaveText('Live streams');
      await expect(page.locator('ytd-rich-grid-renderer a[href*="/watch"]').first()).toBeVisible();
    }
  });
}
