import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ALL = JSON.parse(readFileSync(new URL('./urls.json', import.meta.url), 'utf8'));
const EXTRA = JSON.parse(readFileSync(new URL('./pages.json', import.meta.url), 'utf8'));
const EXT = resolve(process.env.EXT || REPO);
const OUT = resolve(process.env.OUT || 'test-results/gate');
const SITE_MS = Number(process.env.SITE_MINUTES || 8) * 60e3;
const PAGE_MS = 110e3;
const SETTLE_MS = Number(process.env.SETTLE_MS || 8000);
const INNER = Number(process.env.INNER ?? 3);
const MENU_SCHEMES = (process.env.MENU_SCHEMES || 'light').split(',');
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const VW = 1200, VH = 720;
const STOPS = [0, 700, 2200, 'bottom', 'up'];
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const proxy = process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`] : [];
const BLOCKED = /just a moment|prove your humanity|human verification|access denied|verify|captcha|attention required|are you a robot|unusual traffic|request blocked|pardon our interruption|robot or human|security check|403 forbidden|before you continue/i;
const WALLTEXT = /unusual traffic|confirm you are (a )?human|i'm not a robot|recaptcha|enter the characters you see|press (and|&) hold|prove your humanity|verify you are human|checking your browser/i;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const version = () => { try { return JSON.parse(readFileSync(`${EXT}/manifest.json`, 'utf8')).version; } catch { return 'unknown'; } };
const within = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);

function gateProbe(o) {
  const W = innerWidth, H = innerHeight;
  const roots = [document];
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  const up = e => e.parentElement || e.parentNode?.host || null;
  const has = (a, b) => { for (let p = b; p; p = up(p)) if (p === a) return true; return false; };
  const related = (a, b) => has(a, b) || has(b, a);
  const deepHit = (x, y) => { let h = document.elementFromPoint(x, y); while (h && h.shadowRoot) { const i = h.shadowRoot.elementFromPoint(x, y); if (!i || i === h) break; h = i; } return h; };
  const norm = s => (s || '').replace(/\s+/g, ' ').trim();
  const pathOf = el => { for (let p = el; p; p = up(p)) if (p.tagName === 'A' && p.hasAttribute('href')) { try { return new URL(p.href, location.href).pathname; } catch { return ''; } } return ''; };
  const texts = new Map();
  const textOf = el => { let t = texts.get(el); if (t === undefined) { t = norm((el.textContent || '').slice(0, 400)).slice(0, 30); texts.set(el, t); } return t; };
  const key = (el, text) => [el.tagName.toLowerCase(), text === undefined ? textOf(el) : norm(text).slice(0, 30), (el.getAttribute('aria-label') || '').slice(0, 30), pathOf(el)].join('|');
  const name = e => (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')).slice(0, 60);
  const box = r => [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
  const styles = new Map();
  const cs = e => { let c = styles.get(e); if (!c) { c = getComputedStyle(e); styles.set(e, c); } return c; };
  const shown = e => !e.checkVisibility || e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const rgba = c => { const m = (c || '').match(/[\d.]+/g); return m ? { r: +m[0], g: +m[1], b: +m[2], a: m[3] === undefined ? 1 : +m[3] } : { r: 0, g: 0, b: 0, a: 0 }; };
  const clips = new Map();
  const clipOf = e => {
    const parent = up(e); if (!parent || parent === document.documentElement || !(parent instanceof Element)) return { l: 0, t: 0, r: W, b: H };
    let c = clips.get(parent); if (c) return c;
    c = { ...clipOf(parent) };
    const s = cs(parent);
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const q = parent.getBoundingClientRect(); c = { l: Math.max(c.l, q.left), t: Math.max(c.t, q.top), r: Math.min(c.r, q.right), b: Math.min(c.b, q.bottom) }; }
    clips.set(parent, c); return c;
  };
  const selfClip = el => { const s = cs(el); if (s.clip !== 'auto' && s.position === 'absolute' || s.clipPath !== 'none' && /inset\(50%|circle\(0|rect\(0/.test(s.clipPath)) return null; let c = clipOf(el); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const q = el.getBoundingClientRect(); c = { l: Math.max(c.l, q.left), t: Math.max(c.t, q.top), r: Math.min(c.r, q.right), b: Math.min(c.b, q.bottom) }; } return c; };
  const scopes = new Map();
  const scopeOf = el => { const chain = []; let s = 0; for (let p = el; p && p !== document.documentElement; p = up(p)) { if (!(p instanceof Element)) continue; if (scopes.has(p)) { s = scopes.get(p); break; } chain.push(p); const c = cs(p); if (p !== el && (/auto|scroll/.test(c.overflowY + c.overflowX) || c.position === 'fixed' || c.position === 'sticky' || /^(ASIDE|NAV|HEADER|FOOTER|DIALOG)$/.test(p.tagName) || /^(complementary|navigation|dialog|banner|contentinfo)$/.test(p.getAttribute('role') || ''))) { s = scopes.size + 1; scopes.set(p, s); chain.pop(); break; } } for (const c of chain) scopes.set(c, s); return s; };
  const cut = (q, c) => ({ left: Math.max(q.left, c.l), top: Math.max(q.top, c.t), right: Math.min(q.right, c.r), bottom: Math.min(q.bottom, c.b) });
  const out = { url: location.href, title: document.title.slice(0, 80), textLen: (document.body?.innerText || '').length, head: (document.body?.innerText || '').slice(0, 600), mode: document.documentElement.getAttribute('data-net19-mode') || '', fit: document.documentElement.getAttribute('data-n19-fit') || '', safe: document.documentElement.hasAttribute('data-n19-safe'), bare: document.documentElement.hasAttribute('data-n19-bare'),
    scrollWidth: document.documentElement.scrollWidth, floating: [], covers: [], overlaps: [], narrow: [], lowContrast: [], lightCells: [], items: [] };

  const lines = [];
  for (const root of roots) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n; (n = tw.nextNode()) && lines.length < 1500;) {
      const el = n.parentElement, t = norm(n.nodeValue);
      if (t.length < 2 || !el || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TEXTAREA|OPTION|TITLE)$/.test(el.tagName)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const raw = [...rg.getClientRects()].filter(q => q.width > 2 && q.height > 4 && q.bottom > 0 && q.top < H && q.right > 0 && q.left < W);
      if (!raw.length || !shown(el)) continue;
      const c = selfClip(el);
      if (!c) continue;
      const rects = raw.map(q => cut(q, c)).filter(q => q.right - q.left > 2 && q.bottom - q.top > 4);
      if (!rects.length) continue;
      const s = cs(el);
      if (rgba(s.color).a < .1 || parseFloat(s.fontSize) < 4) continue;
      lines.push({ el, t, rects, raw, key: key(el, t) });
    }
  }

  for (const L of lines) {
    if (L.t.length <= 60) continue;
    const l = Math.min(...L.raw.map(q => q.left)), r = Math.max(...L.raw.map(q => q.right));
    if (r - l < 90 && L.raw.length > 1) out.narrow.push({ key: L.key, box: box({ left: l, top: Math.min(...L.raw.map(q => q.top)), right: r, bottom: Math.max(...L.raw.map(q => q.bottom)) }), detail: `${L.t.length} chars in ${Math.round(r - l)}px` });
  }

  const bgPaints = p => { if (!(p instanceof Element)) return false; if (/^(IMG|VIDEO|CANVAS|IFRAME|svg|PICTURE)$/i.test(p.tagName)) return true; const c = cs(p); return rgba(c.backgroundColor).a >= .5 || (c.backgroundImage !== 'none' && !!c.backgroundImage); };
  const pinnedCache = new Map();
  const pinned = el => { for (let p = el; p && p !== document.documentElement; p = up(p)) { if (!(p instanceof Element)) continue; if (pinnedCache.has(p)) return pinnedCache.get(p); const c = cs(p); if (c.position === 'fixed' || c.position === 'sticky') { const r = p.getBoundingClientRect(); const v = (r.top <= 90 && r.bottom <= 170) || (r.bottom >= H - 90 && r.top >= H - 170); pinnedCache.set(p, v); return v; } } return false; };
  const flat = [];
  lines.forEach((L, i) => L.rects.slice(0, 4).forEach(q => flat.push({ i, q })));
  flat.sort((a, b) => a.q.top - b.q.top);
  const seenPair = new Set();
  for (let x = 0; x < flat.length && out.overlaps.length < 40; x++) {
    const A = flat[x];
    for (let y = x + 1; y < flat.length && flat[y].q.top < A.q.bottom; y++) {
      const B = flat[y]; if (A.i === B.i) continue;
      const a = lines[A.i], b = lines[B.i];
      if (related(a.el, b.el)) continue;
      const ix = Math.min(A.q.right, B.q.right) - Math.max(A.q.left, B.q.left), iy = Math.min(A.q.bottom, B.q.bottom) - Math.max(A.q.top, B.q.top);
      if (ix <= 0 || iy <= 0) continue;
      const small = Math.min((A.q.right - A.q.left) * (A.q.bottom - A.q.top), (B.q.right - B.q.left) * (B.q.bottom - B.q.top));
      if (ix * iy <= .3 * small) continue;
      const hit = deepHit(Math.max(A.q.left, B.q.left) + ix / 2, Math.max(A.q.top, B.q.top) + iy / 2);
      if (!hit || !(related(hit, a.el) || related(hit, b.el))) continue;
      const under = related(hit, a.el) ? b.el : a.el;
      let hidden = false;
      for (let p = hit; p && !has(p, under); p = up(p)) if (bgPaints(p)) { hidden = true; break; }
      if (hidden) continue;
      const k = [a.key, b.key].sort().join(' ⨯ ');
      if (seenPair.has(k)) continue; seenPair.add(k);
      out.overlaps.push({ key: k, boxes: [box(A.q), box(B.q)], detail: `"${a.t.slice(0, 30)}" over "${b.t.slice(0, 30)}" (${name(a.el)} / ${name(b.el)})` });
    }
  }

  const all = [];
  for (const root of roots) for (const el of root.querySelectorAll('*')) all.push(el);
  const bars = [];
  for (const el of all) {
    const s = cs(el);
    if (s.position !== 'fixed' && s.position !== 'sticky') continue;
    const r = el.getBoundingClientRect();
    if (r.width < .4 * W || r.height < 24 || r.height > .6 * H || r.bottom <= 0 || r.top >= H || !shown(el)) continue;
    if (r.top < 90 || r.bottom > H - 90) continue;
    if (s.position === 'sticky') { const top = parseFloat(s.top), bottom = parseFloat(s.bottom); const stuck = (!isNaN(top) && Math.abs(r.top - top) < 2) || (!isNaN(bottom) && Math.abs(H - r.bottom - bottom) < 2); if (!stuck || scrollY < 1) continue; }
    const bg = rgba(s.backgroundColor);
    if (bg.a < .5 && s.backgroundImage === 'none' && !textOf(el)) continue;
    if (bars.some(b => has(b, el))) continue;
    bars.push(el);
    out.floating.push({ key: key(el), box: box(r), detail: `${s.position} ${name(el)} at y=${Math.round(r.top)} (${Math.round(r.width)}×${Math.round(r.height)})` });
  }

  const sample = () => {
    const cells = [], rects = [];
    for (const root of roots) for (const m of root.querySelectorAll('img,video,canvas,picture,iframe,svg')) { const r = m.getBoundingClientRect(); if (r.width >= 8 && r.height >= 8 && r.bottom > 0 && r.top < H) rects.push(r); }
    for (let gy = 0; gy < 14; gy++) for (let gx = 0; gx < 24; gx++) {
      const x = (gx + .5) * W / 24, y = (gy + .5) * H / 14;
      const el = deepHit(x, y);
      if (!el || /^(IMG|VIDEO|CANVAS|IFRAME|PICTURE|svg)$/i.test(el.tagName) || el.closest('svg')) { cells.push(null); continue; }
      let owner = null, media = false;
      if (rects.some(r => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)) { cells.push(null); continue; }
      for (const p of document.elementsFromPoint(x, y).slice(0, 8)) { if (/^(IMG|VIDEO|CANVAS|IFRAME|PICTURE|svg)$/i.test(p.tagName) && +cs(p).opacity > 0 || /url\(/.test(cs(p).backgroundImage)) { media = true; break; } if (rgba(cs(p).backgroundColor).a >= .5) break; }
      if (media) { cells.push(null); continue; }
      for (let p = el; p; p = up(p)) { if (!(p instanceof Element)) continue; const c = cs(p); if (c.backgroundImage !== 'none' && /url\(/.test(c.backgroundImage)) { media = true; break; } if (rgba(c.backgroundColor).a >= .5) { owner = p; break; } }
      if (media) { cells.push(null); continue; }
      owner = owner || document.documentElement;
      cells.push({ key: key(owner), name: name(owner) });
    }
    return cells;
  };
  out.cells = sample();
  const textAt = (x, y) => { const el = deepHit(x, y); if (!el) return true; if (/^(IMG|VIDEO|CANVAS|IFRAME|PICTURE|svg|path)$/i.test(el.tagName)) return true; for (const n of el.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) { const rg = document.createRange(); rg.selectNodeContents(n); for (const q of rg.getClientRects()) if (x >= q.left - 8 && x <= q.right + 8 && y >= q.top - 8 && y <= q.bottom + 8) return true; } return false; };
  out.edges = [[6, H - 6], [W - 6, H - 6], [6, H / 2], [W - 6, H / 2]].map(([x, y]) => ({ x, y, clean: !textAt(x, y) && !pinned(deepHit(x, y)) }));
  const colorOf = el => { const svg = el.matches('svg') ? el : el.querySelector('svg'); if (svg) { const c = cs(svg.querySelector('path') || svg); return c.fill && c.fill !== 'none' && !/url/.test(c.fill) ? c.fill : c.color; } return cs(el).color; };
  const ATTRS = ['aria-pressed', 'aria-checked', 'aria-selected'];
  out.toggles = [];
  for (const root of roots) for (const a of root.querySelectorAll('[aria-pressed=true],[aria-checked=true],[aria-selected=true],[data-icon$="-fill"]')) {
    if (out.toggles.length >= 30) break;
    const r = a.getBoundingClientRect(); if (r.width < 4 || r.bottom <= 0 || r.top >= H || !shown(a)) continue;
    const attr = ATTRS.find(x => a.getAttribute(x) === 'true');
    let sibs = [];
    for (let p = a.parentElement, i = 0; p && i < 4 && !sibs.length; p = p.parentElement, i++) sibs = [...p.querySelectorAll(attr ? `${a.tagName}[${attr}=false]` : `[data-icon]:not([data-icon$="-fill"])`)].filter(x => x !== a && shown(x) && !x.contains(a));
    if (!sibs.length) continue;
    const on = colorOf(a), off = colorOf(sibs[0]);
    out.toggles.push({ key: key(a), box: box(r), on, off, same: on === off, detail: `active ${attr || 'data-icon=' + a.getAttribute('data-icon')} "${textOf(a) || a.getAttribute('aria-label') || ''}" drawn ${on}, same as inactive sibling` });
  }

  const contrast = (f, b) => { const ch = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; const l = c => .2126 * ch(c.r) + .7152 * ch(c.g) + .0722 * ch(c.b); const [x, y] = [l(f), l(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  for (const L of lines.slice(0, 700)) {
    let bg = null;
    for (let p = L.el; p; p = up(p)) { if (!(p instanceof Element)) continue; const c = cs(p); if (c.backgroundImage !== 'none') break; const b = rgba(c.backgroundColor); if (b.a >= .9) { bg = b; break; } }
    if (!bg) continue;
    const f = rgba(cs(L.el).color), mix = { r: f.r * f.a + bg.r * (1 - f.a), g: f.g * f.a + bg.g * (1 - f.a), b: f.b * f.a + bg.b * (1 - f.a) };
    const ratio = contrast(mix, bg);
    if (ratio >= 1.7) continue;
    const q = L.rects[0], hit = deepHit((q.left + q.right) / 2, (q.top + q.bottom) / 2);
    if (!hit || !related(hit, L.el)) continue;
    out.lowContrast.push({ key: L.key, box: box(q), detail: `"${L.t.slice(0, 30)}" contrast ${ratio.toFixed(2)} (${cs(L.el).color} on rgb(${bg.r},${bg.g},${bg.b}))` });
    if (out.lowContrast.length >= 40) break;
  }

  const linkOf = el => { for (let p = el; p; p = up(p)) if (p.tagName === 'A' && p.hasAttribute('href')) return p; return null; };
  const uncovered = (el, r) => { const x = Math.min(Math.max((r.left + r.right) / 2, 1), W - 1), y = Math.min(Math.max((r.top + r.bottom) / 2, 1), H - 1); const hit = deepHit(x, y); return !!hit && related(hit, el); };
  const clippedAway = (el, r) => { const c = el.matches('a,button,[role=button]') ? clipOf(el) : selfClip(el); if (!c) return true; const q = cut(r, c); return (q.right - q.left) < (r.right - r.left) * .8 || (q.bottom - q.top) < (r.bottom - r.top) * .8; };
  const r05 = v => Math.round(v * 2) / 2;
  const items = [];
  const add = (el, r, kind, text, fs) => {
    if (!r || r.width < 1 || r.height < 1 || r.right <= 0 || r.bottom <= 0 || r.left >= W || r.top >= H) return;
    if (!uncovered(el, r) || !shown(el) || clippedAway(el, r)) return;
    const a = linkOf(el);
    items.push({ key: [el.tagName.toLowerCase(), norm(text).slice(0, 30), el.getAttribute('aria-label') || '', a ? pathOf(a) : ''].join('|'), kind, tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || '', l: r05(r.left), t: r05(r.top), r: r05(r.right), b: r05(r.bottom), fs: fs || 0, scope: scopeOf(el), full: r.left >= 0 && r.top >= 0 && r.right <= W && r.bottom <= H });
  };
  for (const root of roots) {
    for (const el of root.querySelectorAll('a[href],button,[role=button],img,svg,h1,h2,h3,h4,time')) {
      if (items.length > 2500) break;
      const r = el.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= H) continue;
      const tag = el.tagName.toLowerCase();
      if ((tag === 'img' || tag === 'svg') && (r.width < 12 || r.height < 12)) continue;
      if (tag !== 'svg' && el.closest('svg')) continue;
      if (tag === 'svg' && el.parentElement?.closest('svg')) continue;
      const kind = /^(img|svg)$/.test(tag) ? 'media' : tag === 'a' ? 'link' : /^h\d$/.test(tag) ? 'heading' : tag === 'time' ? 'time' : 'button';
      add(el, r, kind, el.getAttribute('alt') || (kind === 'media' ? '' : (el.textContent || '').slice(0, 200)), 0);
    }
  }
  const textDone = new Set();
  for (const L of lines) { if (textDone.has(L.el)) continue; textDone.add(L.el); add(L.el, L.raw[0], 'text', L.t, parseFloat(cs(L.el).fontSize)); }
  const rank = { text: 0, heading: 1, time: 1, media: 2, button: 3, link: 4 };
  items.sort((a, b) => rank[a.kind] - rank[b.kind]);
  const kept = [];
  for (const it of items) if (!kept.some(k => Math.abs(k.l - it.l) <= 1 && Math.abs(k.t - it.t) <= 1 && Math.abs(k.r - it.r) <= 1 && Math.abs(k.b - it.b) <= 1)) kept.push(it);
  kept.sort((a, b) => a.t - b.t || a.l - b.l);
  out.items = kept.slice(0, 700);

  const sheet = '*,*::before,*::after{pointer-events:auto!important}';
  const added = roots.map(root => { const s = document.createElement('style'); s.textContent = sheet; (root === document ? document.head || document.documentElement : root).appendChild(s); return s; });
  try {
    const CLICK = 'a[href],button,[role=button],[role=link],[role=tab],[role=menuitem],label,input,select,summary';
    const paints = (p, x, y) => {
      if (!(p instanceof Element)) return false;
      if (/^(IMG|VIDEO|CANVAS|IFRAME|svg|PICTURE)$/i.test(p.tagName)) return true;
      const c = cs(p);
      if (rgba(c.backgroundColor).a >= .5 || (c.backgroundImage !== 'none' && c.backgroundImage)) return true;
      for (const n of p.childNodes) if (n.nodeType === 3 && n.nodeValue.trim()) { const rg = document.createRange(); rg.selectNodeContents(n); for (const q of rg.getClientRects()) if (x >= q.left && x <= q.right && y >= q.top && y <= q.bottom) return true; }
      return false;
    };
    const faded = p => { for (let a = p; a; a = up(a)) if (a instanceof Element && +cs(a).opacity < .1) return true; return false; };
    const targets = [];
    for (const L of lines) { const q = L.rects[0]; targets.push({ el: L.el, key: L.key, q, text: true }); if (L.rects.length > 2) targets.push({ el: L.el, key: L.key, q: L.rects[L.rects.length >> 1], text: true }); }
    for (const root of roots) for (const el of root.querySelectorAll('a[href],button,[role=button],input:not([type=hidden]),select,textarea,[role=tab]')) {
      const r = el.getBoundingClientRect(); if (r.width < 6 || r.height < 6 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W || !shown(el)) continue;
      const q = cut(r, clipOf(el)); if (q.right - q.left < 4 || q.bottom - q.top < 4) continue;
      targets.push({ el, key: key(el), q, text: false });
    }
    const seen = new Set();
    for (const T of targets.slice(0, 1200)) {
      if (out.covers.length >= 60) break;
      const x = (T.q.left + T.q.right) / 2, y = (T.q.top + T.q.bottom) / 2;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const hit = deepHit(x, y);
      if (!hit || related(hit, T.el)) continue;
      if (faded(hit)) continue;
      let cover = null;
      for (let p = hit; p && !has(p, T.el); p = up(p)) if (paints(p, x, y)) { cover = p; break; }
      if (!cover) continue;
      if (pinned(cover) && !pinned(T.el)) continue;
      const click = hit.closest?.(CLICK);
      if (click) {
        let near = click; for (let i = 0; i < 3 && near; i++) near = up(near);
        if (T.text && near && has(near, T.el) && !(T.el.closest?.(CLICK))) continue;
        const tr = T.el.getBoundingClientRect(), cr = click.getBoundingClientRect();
        if (!T.text && T.el.matches(CLICK) && cr.left >= tr.left - 1 && cr.right <= tr.right + 1 && cr.top >= tr.top - 1 && cr.bottom <= tr.bottom + 1) continue;
      }
      const k = `${T.key} ▸ ${key(cover)}`;
      if (seen.has(k)) continue; seen.add(k);
      out.covers.push({ key: k, boxes: [box(T.q), box(cover.getBoundingClientRect())], detail: `${T.text ? 'text' : 'control'} "${(T.text ? T.key.split('|')[1] : textOf(T.el) || T.el.getAttribute('aria-label') || '').slice(0, 30)}" (${name(T.el)}) under ${name(cover)}` });
    }
  } finally { for (const s of added) s.remove(); }
  for (const l of lines) delete l.el;
  return out;
}

function unwall() {
  const WALL = /cookie|consent|privacy|terms of (use|service)|legal terms|personal data|your choices/i, OK = /^(i )?(agree|accept|accept all|allow all|got it|ok|okay|continue|i understand|close)$/i;
  const hidden = [];
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el);
    if (c.position !== 'fixed' || !el.checkVisibility()) continue;
    const r = el.getBoundingClientRect();
    if (r.width * r.height < innerWidth * innerHeight * .08) continue;
    const t = (el.innerText || '').trim();
    if (t.length > 2500 || !WALL.test(t) || ![...el.querySelectorAll('button,a,[role=button]')].some(b => OK.test((b.innerText || b.getAttribute('aria-label') || '').trim()))) continue;
    if (hidden.some(h => h.contains(el))) continue;
    hidden.push(el);
  }
  if (!hidden.length) return 0;
  for (const el of document.querySelectorAll('body *')) {
    const c = getComputedStyle(el), r = el.getBoundingClientRect();
    if (c.position === 'fixed' && r.width >= innerWidth * .9 && r.height >= innerHeight * .9 && !(el.innerText || '').trim() && !hidden.some(h => h.contains(el) || el.contains(h))) hidden.push(el);
  }
  for (const el of hidden) el.style.setProperty('display', 'none', 'important');
  for (const el of [document.documentElement, document.body]) { const c = getComputedStyle(el); if (c.overflowY === 'hidden' || c.overflow === 'hidden') el.style.setProperty('overflow', 'visible', 'important'); if (c.position === 'fixed') el.style.setProperty('position', 'static', 'important'); }
  return hidden.length;
}

function scrollStop(to) {
  const se = document.scrollingElement || document.documentElement;
  let sc = se;
  if (se.scrollHeight - se.clientHeight < 50) {
    let best = null, area = 0;
    for (const el of document.querySelectorAll('body *')) {
      if (el.scrollHeight - el.clientHeight < 50) continue;
      const c = getComputedStyle(el); if (!/auto|scroll|overlay/.test(c.overflowY)) continue;
      const r = el.getBoundingClientRect(), a = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      if (a > area) { area = a; best = el; }
    }
    if (best && area > innerWidth * innerHeight * .3) sc = best;
  }
  const max = sc.scrollHeight - sc.clientHeight;
  const y = to === 'bottom' ? max : Math.min(to, max);
  const r = sc === se ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : sc.getBoundingClientRect();
  const mx = Math.round(Math.max(r.left, 0) + (Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * .5), my = Math.round(Math.max(r.top, 0) + (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * .6);
  if (to === null) return { y: sc === se ? scrollY : sc.scrollTop, max, height: sc.scrollHeight, inner: sc !== se, mx, my };
  if (sc === se) window.scrollTo(0, y); else sc.scrollTop = y;
  return { y: sc === se ? scrollY : sc.scrollTop, max, height: sc.scrollHeight, inner: sc !== se };
}

function innerLinks() {
  const roots = [document];
  for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  const SKIP = /log-?in|sign-?in|sign-?up|signup|register|join|cart|basket|checkout|account|settings|preferences|help|support|legal|privacy|terms|cookie|polic|language|locale|lang=|careers|jobs|contact|advertis|accessibility|download|subscribe|premium|\/ap\/|redirect|logout|sitemap|feedback|about|press|investor|gift|registry|returns|orders|wishlist|notifications|messages/i;
  const TYPES = [['search', /\/search|\/results|[?&](q|k|query|search_query)=/], ['video', /^\/watch|\/video|\/videos\/|\/shorts\/|\/clip\//], ['post', /\/comments\/|\/status\/\d|\/posts?\/|\/thread|\/questions\/\d+/], ['article', /\/article|\/news\/|\/story|\/20\d\d\/\d\d\/|\/blog\/|\/p\/[^/]+$/], ['wiki', /\/wiki\/[^:]+$/], ['product', /\/dp\/|\/itm\/|\/product|\/ip\/|\/gp\/product/], ['title', /\/title\/tt|\/name\/nm/], ['profile', /\/user\/|\/u\/|\/@|\/channel\/|\/c\/|\/in\//], ...(/github\.com$/.test(location.hostname) ? [['repository', /^\/[\w.-]+\/[\w.-]+\/?$/]] : [])];
  const out = new Map();
  for (const r of roots) for (const a of r.querySelectorAll('a[href]')) {
    let u; try { u = new URL(a.href); } catch { continue; }
    if (u.origin !== location.origin || u.pathname.length < 2 || SKIP.test(u.pathname + u.search)) continue;
    const keep = /\/search|\/results|^\/watch|^\/s$/.test(u.pathname);
    const url = u.origin + u.pathname + (keep ? u.search.replace(/&.*/, '') : '');
    if (url === location.origin + location.pathname || out.has(url)) continue;
    const rr = a.getBoundingClientRect(); if (rr.width < 2 || rr.height < 2) continue;
    const type = (TYPES.find(([, re]) => re.test(u.pathname + (keep ? u.search : ''))) || ['page'])[0];
    out.set(url, { url, type, len: u.pathname.length });
  }
  return [...out.values()];
}

const PICKS = {
  twitchLive: () => { const RES = /^\/(directory|videos|settings|search|downloads|jobs|p|turbo|prime|friends|subscriptions|inventory|wallet|drops)\b/; for (const a of document.querySelectorAll('a[data-a-target="preview-card-image-link"], article a[href], a[href]')) { const p = new URL(a.href).pathname; if (/^\/[A-Za-z0-9_]{3,25}$/.test(p) && !RES.test(p)) return location.origin + p; } return null; },
  redditPost: () => { const roots = [document]; for (let i = 0; i < roots.length; i++) for (const el of roots[i].querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot); for (const r of roots) for (const a of r.querySelectorAll('a[href*="/comments/"]')) { const u = new URL(a.href); if (u.origin === location.origin) return u.origin + u.pathname; } return null; },
  cnnArticle: () => { for (const a of document.querySelectorAll('a[href]')) { const u = new URL(a.href); if (/cnn\.com$/.test(u.hostname) && /^\/20\d\d\/\d\d\/\d\d\/politics\/.+/.test(u.pathname)) return u.origin + u.pathname; } return null; },
  tweet: () => { const all = [...document.querySelectorAll('a[href*="/status/"]')].map(a => new URL(a.href).pathname); const photo = all.find(p => /\/status\/\d+\/photo\/\d/.test(p)); const p = photo ? photo.replace(/\/photo\/\d+$/, '') : all.find(p => /^\/[^/]+\/status\/\d+$/.test(p)); return p ? location.origin + p : null; },
  photo: () => { const a = document.querySelector('a[href*="/photo/"]'); return a ? location.origin + new URL(a.href).pathname : location.origin + location.pathname.replace(/\/$/, '') + '/photo/1'; },
};

function menuHelpers() {
  if (window.__gate) return;
  const vis = e => { if (!e || !e.isConnected) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }); };
  const name = e => e ? (e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '')).slice(0, 60) : null;
  const BAD = /sign ?in|log ?in|sign ?up|register|cookie|consent|privacy|language|region|country|locale|open (in )?app|get the app|download|install|account/i;
  const POP = '[role=menu],[role=listbox],[role=dialog],[role=alertdialog],[role=tooltip],[data-open],[open],[popover],dialog';
  const label = e => (e.getAttribute('aria-label') || e.innerText || e.textContent || e.id || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const box = r => [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
  window.__gate = {
    triggers(scope) {
      const out = [], seen = {};
      const base = scope ? [...document.querySelectorAll(scope)].filter(vis).pop() : document;
      if (!base) return out;
      for (const e of base.querySelectorAll('[aria-haspopup]:not([aria-haspopup=false]),[aria-expanded=false],summary')) {
        if (!vis(e) || e.disabled || e.getAttribute('aria-disabled') === 'true') continue;
        const r = e.getBoundingClientRect(); if (r.top + scrollY > 2400 || r.width < 4 || r.height < 4) continue;
        let k = label(e); if (!k || BAD.test(k) || BAD.test(e.getAttribute('title') || '')) continue;
        const a = e.closest('a[href]'); if (a) { const h = a.getAttribute('href'); if (!/^(#|javascript:)/.test(h)) { try { const u = new URL(a.href); if (u.pathname !== location.pathname || u.host !== location.host) continue; } catch { continue; } } }
        if (scope) k = 'lightbox: ' + k;
        seen[k] = (seen[k] || 0) + 1; if (seen[k] > 1) k += '#' + seen[k];
        out.push(k); e.setAttribute('data-gate-key', k); if (out.length >= 30) break;
      }
      return out;
    },
    prep(k) {
      const e = [...document.querySelectorAll('[data-gate-key]')].find(x => x.getAttribute('data-gate-key') === k); if (!e || !vis(e)) return null;
      e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      document.querySelectorAll('[data-gate-seen]').forEach(x => x.removeAttribute('data-gate-seen'));
      document.querySelectorAll(POP).forEach(x => { if (vis(x)) x.setAttribute('data-gate-seen', ''); });
      for (const x of document.querySelectorAll('body *')) { const p = getComputedStyle(x).position; if ((p === 'absolute' || p === 'fixed') && vis(x)) x.setAttribute('data-gate-seen', ''); }
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const h = document.elementFromPoint(x, y), hit = !!h && (e.contains(h) || h.contains(e));
      return { x, y, hit, cover: hit ? null : name(h), box: box(r) };
    },
    after(k) {
      const e = [...document.querySelectorAll('[data-gate-key]')].find(x => x.getAttribute('data-gate-key') === k);
      let o = null, via = null;
      const ac = e?.getAttribute('aria-controls'); if (ac) { const c = document.getElementById(ac.split(' ')[0]); if (vis(c)) { o = c; via = 'aria-controls'; } }
      if (!o) { const n = [...document.querySelectorAll(POP)].filter(x => vis(x) && !x.hasAttribute('data-gate-seen') && x !== e && !x.contains(e)); if (n.length) { o = n[n.length - 1]; via = 'new'; } }
      if (!o) { let best = 0; for (const x of document.querySelectorAll('body *')) { if (x.hasAttribute('data-gate-seen') || x === e || x.contains(e) || e?.contains(x)) continue; const p = getComputedStyle(x).position; if (p !== 'absolute' && p !== 'fixed' || !vis(x)) continue; const q = x.getBoundingClientRect(); const a = q.width * q.height; if (q.width >= 20 && q.height >= 20 && a > best && (x.innerText || '').trim()) { best = a; o = x; via = 'new layer'; } } }
      const exp = e ? e.getAttribute('aria-expanded') : null;
      const tb = e && vis(e) ? box(e.getBoundingClientRect()) : null;
      if (!o) return { opened: false, exp, gone: !e, tbox: tb };
      const r = o.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const inView = cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight && r.left > -r.width / 2 && r.top > -r.height / 2, big = r.width >= 20 && r.height >= 20;
      const h = inView ? document.elementFromPoint(cx, cy) : null;
      const onTop = !!h && (o.contains(h) || h.contains(o) && h !== document.body && h !== document.documentElement);
      return { opened: true, via, exp, box: box(r), tbox: tb, big, inView, onTop, what: name(o), cover: onTop ? null : name(h) };
    },
    media() {
      const m = [...document.querySelectorAll('a[href*="/photo/"], [data-testid="tweetPhoto"], [aria-haspopup=dialog] img')].find(x => { const r = x.getBoundingClientRect(); return vis(x) && r.width >= 40 && r.height >= 40; });
      if (!m) return null;
      m.scrollIntoView({ block: 'center', behavior: 'instant' });
      document.querySelectorAll('[data-gate-seen]').forEach(x => x.removeAttribute('data-gate-seen'));
      document.querySelectorAll('[role=dialog],[aria-modal=true],dialog').forEach(x => { if (vis(x)) x.setAttribute('data-gate-seen', ''); });
      const r = m.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, box: box(r) };
    },
    lightbox() {
      const d = [...document.querySelectorAll('[role=dialog],[aria-modal=true],dialog')].filter(x => vis(x) && !x.hasAttribute('data-gate-seen')).pop();
      if (!d) return { opened: false };
      d.setAttribute('data-gate-lightbox', '');
      const r = d.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const h = document.elementFromPoint(Math.min(Math.max(cx, 1), innerWidth - 1), Math.min(Math.max(cy, 1), innerHeight - 1));
      return { opened: true, box: box(r), big: r.width >= 20 && r.height >= 20, inView: cx >= 0 && cy >= 0 && cx <= innerWidth && cy <= innerHeight, onTop: !!h && d.contains(h), what: name(d), cover: h && !d.contains(h) ? name(h) : null };
    },
    safeSpot() { const h = document.elementFromPoint(5, 400); return !h || !h.closest('a,button,[role=button],[role=link],input,select,textarea,label,summary,[onclick],[tabindex]'); },
  };
}

const launch = async (withExt, scheme) => {
  const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: VW, height: VH }, deviceScaleFactor: 1, colorScheme: scheme, userAgent: UA, ignoreHTTPSErrors: true,
    args: [...proxy, ...(withExt ? [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`] : ['--disable-extensions'])] });
  if (withExt) {
    const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker');
    await worker.evaluate(async () => { while ((await chrome.scripting.getRegisteredContentScripts()).length < 10) await new Promise(r => setTimeout(r, 200)); });
  }
  return ctx;
};

async function load(page, url) {
  const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 }).catch(() => null);
  await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(SETTLE_MS);
  return resp?.status() ?? 0;
}

async function wheelTo(page, to) {
  let info = await page.evaluate(scrollStop, null);
  if (to === 'up') {
    if (info.y < 300) return null;
    await page.mouse.move(info.mx, info.my);
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, -300); await page.waitForTimeout(150); }
    return { ...await page.evaluate(scrollStop, null), by: 'wheel' };
  }
  const target = to === 'bottom' ? info.max : Math.min(to, info.max);
  if (target <= info.y + 4) return info;
  await page.mouse.move(info.mx, info.my);
  for (let stall = 0, i = 0; i < 60 && info.y < target - 4 && stall < 3; i++) {
    const before = info.y;
    await page.mouse.wheel(0, Math.min(400, target - info.y));
    await page.waitForTimeout(120);
    info = await page.evaluate(scrollStop, null);
    stall = info.y <= before + 1 ? stall + 1 : 0;
  }
  if (info.y < target - 50) { const r = await page.evaluate(scrollStop, to); return { ...r, by: 'script' }; }
  return { ...info, by: 'wheel' };
}

async function journey(ctx, url, scheme, withExt, wantLinks) {
  const page = await ctx.newPage();
  page.on('dialog', d => d.dismiss().catch(() => {}));
  const res = { stops: [], shots: [], status: 0 };
  try {
    res.status = await load(page, url);
    res.title = await page.title().catch(() => '');
    res.finalUrl = page.url();
    res.walls = await within(page.evaluate(unwall), 10000, 0).catch(() => 0);
    if (res.walls) await page.waitForTimeout(800);
    if (wantLinks) res.links = await within(page.evaluate(innerLinks), 20000, []).catch(() => []);
    for (const to of STOPS) {
      const pos = await within(wheelTo(page, to), 30000, null).catch(() => null);
      if (!pos) { res.stops.push(to === 'up' ? { to, skipped: 'not scrolled' } : { to, error: 'scroll failed' }); res.shots.push(null); continue; }
      if (typeof to === 'number' && to !== 0 && pos.max < (to === 'bottom' ? 1 : to * .5) && res.stops.length) { res.stops.push({ to, skipped: 'page too short', pos }); res.shots.push(null); continue; }
      await page.mouse.move(VW - 2, VH - 2);
      await page.waitForTimeout(to === 'bottom' ? 2500 : 1500);
      const m = await within(page.evaluate(gateProbe, { scheme }), 40000, { error: 'probe timeout' }).catch(e => ({ error: String(e.message).slice(0, 100) }));
      m.to = to; m.pos = pos;
      res.stops.push(m);
      res.shots.push(await page.screenshot({ type: 'jpeg', quality: 80, timeout: 15000 }).catch(() => null));
    }
    await page.evaluate(scrollStop, 0).catch(() => {});
    await page.waitForTimeout(1000);
  } catch (e) { res.error = String(e.message).slice(0, 120); }
  res.page = page;
  return res;
}

async function clickThrough(ctx, page, url, keys, withExt, deadline) {
  const out = {};
  for (const k of keys) {
    if (Date.now() > deadline) { out[k] = { skipped: 'time' }; continue; }
    try {
      await page.evaluate(menuHelpers);
      if (!await page.evaluate(k => document.querySelector(`[data-gate-key="${CSS.escape(k)}"]`) !== null, k)) await page.evaluate(() => window.__gate.triggers());
      const pre = await page.evaluate(k => window.__gate.prep(k), k);
      if (!pre) { out[k] = { missing: true }; continue; }
      await page.waitForTimeout(300);
      const p2 = await page.evaluate(k => window.__gate.prep(k), k) || pre;
      const before = page.url(), pages = ctx.pages().length;
      await page.mouse.click(p2.x, p2.y);
      await page.waitForTimeout(900);
      for (const p of ctx.pages().slice(pages)) await p.close().catch(() => {});
      if (page.url() !== before) { out[k] = { nav: true }; await load(page, url); await page.evaluate(menuHelpers); await page.evaluate(() => window.__gate.triggers()); continue; }
      const post = await page.evaluate(k => window.__gate.after(k), k);
      const r = { hit: p2.hit, tcover: p2.cover, tbox0: p2.box, ...post };
      r.bad = !r.hit ? 'trigger covered' : !r.opened ? 'did not open' : !r.big ? 'opened smaller than 20×20' : !r.inView ? 'opened outside the viewport' : !r.onTop ? `opened under ${r.cover}` : null;
      if (r.bad && withExt) r.shot = await page.screenshot({ type: 'jpeg', quality: 80, timeout: 10000 }).catch(() => null);
      out[k] = r;
      await page.keyboard.press('Escape').catch(() => {});
      if (await page.evaluate(() => window.__gate.safeSpot()).catch(() => false)) await page.mouse.click(5, 400);
      await page.waitForTimeout(300);
      if (page.url() !== before) { await load(page, url); await page.evaluate(menuHelpers); await page.evaluate(() => window.__gate.triggers()); }
    } catch (e) { out[k] = { error: String(e.message).slice(0, 80) }; try { await load(page, url); } catch {} }
  }
  return out;
}

async function mediaTest(ctx, page, withExt, deadline) {
  const out = {};
  try {
    await page.evaluate(menuHelpers);
    const m = await page.evaluate(() => window.__gate.media());
    if (!m) return out;
    await page.waitForTimeout(300);
    const m2 = await page.evaluate(() => window.__gate.media()) || m;
    const pages = ctx.pages().length;
    await page.mouse.click(m2.x, m2.y);
    await page.waitForTimeout(1800);
    for (const p of ctx.pages().slice(pages)) await p.close().catch(() => {});
    const r = await page.evaluate(() => window.__gate.lightbox());
    r.tbox = m2.box;
    r.bad = !r.opened ? 'media click opened no dialog' : !r.big ? 'lightbox smaller than 20×20' : !r.inView ? 'lightbox outside the viewport' : !r.onTop ? `lightbox under ${r.cover}` : null;
    if (r.bad && withExt) r.shot = await page.screenshot({ type: 'jpeg', quality: 80, timeout: 10000 }).catch(() => null);
    out['lightbox'] = r;
    if (r.opened) {
      const inner = (await page.evaluate(() => window.__gate.triggers('[data-gate-lightbox]')).catch(() => [])).slice(0, 5);
      Object.assign(out, await clickThrough(ctx, page, page.url(), inner, withExt, deadline));
    }
    await page.keyboard.press('Escape').catch(() => {});
  } catch (e) { out['lightbox'] = { error: String(e.message).slice(0, 80) }; }
  return out;
}

const vOverlap = (a, b) => Math.min(a.b, b.b) - Math.max(a.t, b.t);
const hOverlap = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l);
function pairs(items) {
  const out = [], n = items.length;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j) continue;
    const A = items[i], B = items[j];
    const hg = B.l - A.r;
    if (A.scope !== B.scope) continue;
    if (hg >= -0.5 && hg <= 48 && vOverlap(A, B) >= .5 * Math.min(A.b - A.t, B.b - B.t)) {
      const top = Math.min(A.t, B.t), bot = Math.max(A.b, B.b);
      if (!items.some((C, k) => k !== i && k !== j && C.l >= A.r - .5 && C.r <= B.l + .5 && C.b > top && C.t < bot)) {
        const off = Math.abs((A.t + A.b) / 2 - (B.t + B.b) / 2);
        let aligned = off < 1.25 || Math.abs(A.t - B.t) < 1.25 || Math.abs(A.b - B.b) < 1.25;
        if (!aligned && A.kind === 'text' && B.kind === 'text' && A.fs !== B.fs && Math.abs(A.b - B.b) <= 2.5) aligned = true;
        const edge = Math.min(off, Math.abs(A.t - B.t), Math.abs(A.b - B.b));
        out.push({ dir: 'row', a: A, b: B, off: Math.round(edge * 2) / 2, aligned, near: !aligned && edge >= 2 && edge <= 8 });
      }
    }
    const vg = B.t - A.b;
    if (vg >= -0.5 && vg <= 28 && hOverlap(A, B) >= .5 * Math.min(A.r - A.l, B.r - B.l)) {
      const left = Math.min(A.l, B.l), right = Math.max(A.r, B.r);
      if (!items.some((C, k) => k !== i && k !== j && C.t >= A.b - .5 && C.b <= B.t + .5 && C.r > left && C.l < right)) {
        const dl = Math.abs(A.l - B.l), dr = Math.abs(A.r - B.r), dc = Math.abs((A.l + A.r) / 2 - (B.l + B.r) / 2);
        const m = Math.min(dl, dr, dc);
        out.push({ dir: 'col', a: A, b: B, off: Math.round(m * 2) / 2, edge: m === dl ? 'left' : m === dr ? 'right' : 'centre', aligned: m < 1.25, near: m >= 2 && m <= 8 });
      }
    }
  }
  return out;
}
const pkey = p => `${p.dir}§${p.a.key}§${p.b.key}`;
const indexPairs = list => { const m = new Map(); for (const p of list) { const k = pkey(p); if (!m.has(k)) m.set(k, []); m.get(k).push(p); } return m; };

function alignment(withStops, withoutStops) {
  const W = withStops.map(s => s?.items ? pairs(s.items) : []);
  const O = indexPairs(withoutStops.flatMap(s => s?.items ? pairs(s.items) : []));
  const wIdx = W.map(indexPairs);
  const full = withStops.map(s => new Map((s?.items || []).map(it => [it.key, it])));
  const known = new Set(withoutStops.flatMap(s => (s?.items || []).map(it => it.key)));
  const found = [], seen = new Set();
  W.forEach((list, si) => {
    for (const p of list) {
      if (!p.near || !known.has(p.a.key) || !known.has(p.b.key)) continue;
      const k = pkey(p); if (seen.has(k)) continue;
      let contradicted = false;
      W.forEach((_, sj) => { if (sj === si || contradicted) return; const a = full[sj].get(p.a.key), b = full[sj].get(p.b.key), there = wIdx[sj].get(k); if (a?.full && b?.full && there && !there.some(q => q.near)) contradicted = true; });
      if (contradicted) continue;
      const wo = O.get(k) || [];
      if (wo.some(q => q.near)) continue;
      seen.add(k);
      found.push({ ...p, stop: si, without: wo.length ? (wo.some(q => q.aligned) ? 'aligned' : `off ${wo[0].off}`) : 'not neighbours' });
    }
  });
  const shape = f => `${f.dir}|${f.a.tag}:${f.a.kind}:${f.a.role}|${f.b.tag}:${f.b.kind}:${f.b.role}`;
  const groups = new Map();
  for (const f of found) { const s = shape(f); if (!groups.has(s)) groups.set(s, []); groups.get(s).push(f); }
  const out = [];
  for (const [, g] of groups) {
    g.sort((x, y) => x.off - y.off);
    const used = new Set();
    for (const f of g) {
      if (used.has(f)) continue;
      const cl = g.filter(x => !used.has(x) && Math.abs(x.off - f.off) <= 0.5);
      if (cl.length >= 3) { cl.forEach(x => used.add(x)); out.push({ ...f, repeat: cl.length }); } else { used.add(f); out.push({ ...f, repeat: 1 }); }
    }
  }
  return out.map(f => ({ check: 'B', kind: f.dir === 'row' ? 'row near-miss' : 'column near-miss', key: pkey(f), stop: f.stop, boxes: [[f.a.l, f.a.t, f.a.r, f.a.b], [f.b.l, f.b.t, f.b.r, f.b.b]], repeat: f.repeat,
    detail: `${f.dir === 'row' ? 'row' : 'column ' + f.edge} off ${f.off}px: ${f.a.kind} "${f.a.key.split('|')[1] || f.a.key.split('|')[2] || f.a.tag}" vs ${f.b.kind} "${f.b.key.split('|')[1] || f.b.key.split('|')[2] || f.b.tag}" (without: ${f.without})${f.repeat > 1 ? ` ×${f.repeat}` : ''}` }));
}

function rowBreaks(withStops, withoutStops) {
  const out = [], seen = new Set();
  const solid = it => it.kind === 'button' || it.kind === 'media' || it.kind === 'heading';
  withoutStops.forEach((os, i) => {
    const ws = withStops[i];
    if (!os?.items || !ws?.items) return;
    const wk = new Map();
    for (const it of ws.items) if (it.full) { if (!wk.has(it.key)) wk.set(it.key, []); wk.get(it.key).push(it); }
    const specific = k => { const [, t, l, h] = k.split('|'); return !!(t || l || h); };
    for (const p of pairs(os.items)) {
      if (p.dir !== 'row' || !p.aligned || !(solid(p.a) || solid(p.b)) || p.a.b - p.a.t > 80 || p.b.b - p.b.t > 80 || !p.a.full || !p.b.full || !specific(p.a.key) || !specific(p.b.key)) continue;
      let a = null, b = null, best = Infinity;
      for (const x of wk.get(p.a.key) || []) for (const y of wk.get(p.b.key) || []) { if (x === y) continue; const d = Math.hypot((x.l + x.r) / 2 - (y.l + y.r) / 2, (x.t + x.b) / 2 - (y.t + y.b) / 2); if (d < best) { best = d; a = x; b = y; } }
      if (!a || !b) continue;
      const dc = Math.abs((a.t + a.b) / 2 - (b.t + b.b) / 2);
      if (dc <= 8 || vOverlap(a, b) >= .5 * Math.min(a.b - a.t, b.b - b.t) || Math.max(a.l, b.l) - Math.min(a.r, b.r) > 200) continue;
      const k = `break§${p.a.key}§${p.b.key}`; if (seen.has(k)) continue; seen.add(k);
      const nm = x => x.key.split('|')[1] || x.key.split('|')[2] || x.tag;
      out.push({ check: 'B', kind: 'row broken', key: k, stop: i, boxes: [[a.l, a.t, a.r, a.b], [b.l, b.t, b.r, b.b]], detail: `${p.a.kind} "${nm(p.a)}" and ${p.b.kind} "${nm(p.b)}" share a line without; with they are ${Math.round(dc)}px apart vertically` });
    }
  });
  return out;
}

function compare(w, o, scheme, menusW, menusO) {
  const f = [];
  const okW = w.stops.filter(s => !s.error && !s.skipped), okO = o.stops.filter(s => !s.error && !s.skipped);
  const baseline = kind => new Set(okO.flatMap(s => (s[kind] || []).map(x => x.key)));
  const once = new Set();
  const push = (check, kind, x, stop) => { const k = `${check}|${kind}|${x.key}`; if (once.has(k)) return; once.add(k); f.push({ check, kind, key: x.key, stop, boxes: x.boxes || [x.box], detail: x.detail }); };
  const hW = okW[0]?.pos?.height || 0, hO = okO[0]?.pos?.height || 0;
  if (hW && hO && (hW < hO * .75 || hW > hO * 1.25)) f.push({ check: 'A', kind: 'scroll length', key: 'scroll', stop: 0, boxes: [], detail: `scroll height ${hW} with vs ${hO} without` });
  const s0 = okW[0];
  if (s0) {
    if (s0.safe) f.push({ check: 'A', kind: 'engine fallback', key: 'safe', stop: 0, boxes: [], detail: 'data-n19-safe present (theme switched to safe layout)' });
    if (s0.bare) f.push({ check: 'A', kind: 'engine fallback', key: 'bare', stop: 0, boxes: [], detail: 'data-n19-bare present (theme stripped)' });
    const last = okW[okW.length - 1];
    if (!/^fit/.test(last.fit || s0.fit)) f.push({ check: 'A', kind: 'engine fit', key: 'fit', stop: 0, boxes: [], detail: `data-n19-fit="${last.fit || s0.fit}"` });
    if (s0.mode !== scheme) f.push({ check: 'D', kind: 'mode attribute', key: 'mode', stop: 0, boxes: [], detail: `data-net19-mode="${s0.mode}" in ${scheme}` });
  }
  const ovW = Math.max(0, ...okW.map(s => s.scrollWidth - VW)), ovO = Math.max(0, ...okO.map(s => s.scrollWidth - VW));
  if (ovW > 40 && ovO <= 40) f.push({ check: 'A', kind: 'horizontal overflow', key: 'hoverflow', stop: 0, boxes: [], detail: `page ${ovW}px wider than the viewport` });
  const kinds = [['floating', 'A', 'floating bar'], ['covers', 'A', 'covered'], ['overlaps', 'A', 'text over text'], ['narrow', 'A', 'squeezed text'], ['lowContrast', 'D', 'low contrast']];
  for (const [field, check, kind] of kinds) { const base = baseline(field); w.stops.forEach((s, i) => { if (s.error || s.skipped) return; for (const x of s[field] || []) if (!base.has(x.key)) push(check, kind, x, i); }); }
  if (scheme === 'dark') {
    const native = okO.length && okO.every(s => (s.lightCells || []).reduce((n, x) => n + x.cells, 0) < 168);
    const own = native ? baseline('lightCells') : new Set();
    w.stops.forEach((s, i) => { if (s.error || s.skipped) return; for (const x of s.lightCells || []) if (x.cells >= 2 && !own.has(x.key)) push('D', 'light in dark', x, i); });
  }
  const okG = list => list.filter(s => !s.error && !s.skipped && s.grid);
  const gw = okG(w.stops), go = okG(o.stops);
  if (gw.length > 1 && go.length > 1) {
    for (let e = 0; e < 4; e++) {
      const cleanAll = l => l.every(s => s.edges?.[e]?.clean);
      if (!cleanAll(gw) || !cleanAll(go)) continue;
      const steady = l => l.every(s => dist(s.grid.edges[e], l[0].grid.edges[e]) <= 12);
      if (!steady(go) || steady(gw)) continue;
      const bad = gw.find(s => dist(s.grid.edges[e], gw[0].grid.edges[e]) > 12), i = w.stops.indexOf(bad), pt = bad.edges[e];
      f.push({ check: 'D', kind: 'background continuity', key: `edge${e}`, stop: i, boxes: [[pt.x - 20, pt.y - 20, pt.x + 20, pt.y + 20].map(Math.round)], detail: `page background at (${Math.round(pt.x)},${Math.round(pt.y)}) is rgb(${gw[0].grid.edges[e]}) at the first stop but rgb(${bad.grid.edges[e]}) at stop ${bad.to}; without the extension it stays rgb(${go[0].grid.edges[e]})` });
      break;
    }
    const nativeBg = commonColor(go[0].grid.cells, go[0].cells);
    for (const st of gw) {
      const themed = commonColor(st.grid.cells, st.cells);
      if (!nativeBg || !themed || dist(nativeBg.c, themed.c) <= 12) continue;
      const hits = []; st.grid.cells.forEach((c, i) => { if (st.cells[i] && dist(c, nativeBg.c) <= 6) hits.push(i); });
      if (hits.length < 7) continue;
      const xs = hits.map(i => i % 24), ys = hits.map(i => Math.floor(i / 24));
      const bx = [Math.min(...xs) * VW / 24, Math.min(...ys) * VH / 14, (Math.max(...xs) + 1) * VW / 24, (Math.max(...ys) + 1) * VH / 14].map(Math.round);
      const owners = [...new Set(hits.map(i => st.cells[i].name))].slice(0, 3).join(', ');
      push('D', 'native colour island', { key: `island|${owners}`, box: bx, detail: `${hits.length} cells show the site's own background rgb(${nativeBg.c}) on a page themed rgb(${themed.c}) (${owners})` }, w.stops.indexOf(st));
    }
  }
  const offToggles = new Map(okO.flatMap(s => (s.toggles || []).map(t => [t.key, t])));
  w.stops.forEach((s, i) => { if (s.error || s.skipped) return; for (const t of s.toggles || []) { const b = offToggles.get(t.key); if (t.same && b && !b.same) push('D', 'active state colour', t, i); } });
  f.push(...alignment(w.stops.map(s => s.error || s.skipped ? null : s), o.stops.map(s => s.error || s.skipped ? null : s)));
  f.push(...rowBreaks(w.stops.map(s => s.error || s.skipped ? null : s), o.stops.map(s => s.error || s.skipped ? null : s)));
  if (menusW) for (const [k, r] of Object.entries(menusW)) {
    if (!r.bad) continue;
    const b = menusO?.[k];
    if (b && (b.bad || b.nav || b.error || b.missing || b.skipped)) continue;
    f.push({ check: 'C', kind: 'menu', key: k, stop: 'menu', boxes: [r.tbox || r.tbox0, r.box].filter(Boolean), detail: `"${k}": ${r.bad}${b ? '' : ' (no baseline without)'}`, shot: r.shot });
  }
  return f;
}

async function pixelGrid(page, shot, edges) {
  await page.setContent(`<canvas width="${VW}" height="${VH}"></canvas>`);
  return page.evaluate(async ({ src, W, H, edges }) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.querySelector('canvas').getContext('2d'); c.drawImage(img, 0, 0, W, H);
    const med = (x, y, n) => { const d = c.getImageData(Math.max(0, Math.round(x - n / 2)), Math.max(0, Math.round(y - n / 2)), n, n).data; const px = []; for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2], 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]]); px.sort((a, b) => a[3] - b[3]); return px[px.length >> 1].slice(0, 3); };
    const cells = [];
    for (let gy = 0; gy < 14; gy++) for (let gx = 0; gx < 24; gx++) cells.push(med((gx + .5) * W / 24, (gy + .5) * H / 14, 13));
    return { cells, edges: (edges || []).map(e => med(Math.min(Math.max(e.x, 5), W - 5), Math.min(Math.max(e.y, 5), H - 5), 9)) };
  }, { src: `data:image/jpeg;base64,${shot.toString('base64')}`, W: VW, H: VH, edges });
}
const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const commonColor = (grid, cells) => { const groups = []; grid.forEach((c, i) => { if (!cells?.[i]) return; const g = groups.find(x => dist(x.c, c) <= 6); if (g) g.n++; else groups.push({ c, n: 1 }); }); groups.sort((a, b) => b.n - a.n); return groups[0] || null; };

async function lightCells(page, shot, cells) {
  if (!shot || !cells) return [];
  await page.setContent(`<canvas width="${VW}" height="${VH}"></canvas>`);
  const lum = await page.evaluate(async ({ src, W, H }) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.querySelector('canvas').getContext('2d'); c.drawImage(img, 0, 0, W, H);
    const out = [];
    for (let gy = 0; gy < 14; gy++) for (let gx = 0; gx < 24; gx++) {
      const x = Math.round((gx + .5) * W / 24) - 6, y = Math.round((gy + .5) * H / 14) - 6, d = c.getImageData(x, y, 13, 13).data;
      const L = []; for (let i = 0; i < d.length; i += 4) L.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255);
      L.sort((a, b) => a - b);
      out.push(L[L.length >> 1]);
    }
    return out;
  }, { src: `data:image/jpeg;base64,${shot.toString('base64')}`, W: VW, H: VH });
  const owners = new Map();
  cells.forEach((c, i) => {
    if (!c || lum[i] <= .6) return;
    const gx = i % 24, gy = Math.floor(i / 24), x = (gx + .5) * VW / 24, y = (gy + .5) * VH / 14;
    const g = owners.get(c.key) || { key: c.key, cells: 0, l: VW, t: VH, r: 0, b: 0, name: c.name };
    g.cells++; g.l = Math.min(g.l, x - VW / 48); g.t = Math.min(g.t, y - VH / 28); g.r = Math.max(g.r, x + VW / 48); g.b = Math.max(g.b, y + VH / 28); owners.set(c.key, g);
  });
  return [...owners.values()].map(g => ({ key: g.key, cells: g.cells, box: [g.l, g.t, g.r, g.b].map(Math.round), detail: `${g.cells} light cells (screen pixels) on ${g.name}` }));
}

async function cropAll(cropper, page, findings, shots, prefix) {
  let n = 0;
  for (const x of findings) {
    const shot = x.shot || (typeof x.stop === 'number' ? shots[x.stop] : null);
    delete x.shot;
    if (!shot || !x.boxes.length) continue;
    const l = Math.max(0, Math.min(...x.boxes.map(b => b[0])) - 30), t = Math.max(0, Math.min(...x.boxes.map(b => b[1])) - 30);
    const r = Math.min(VW, Math.max(...x.boxes.map(b => b[2])) + 30), b = Math.min(VH, Math.max(...x.boxes.map(b => b[3])) + 30);
    if (r - l < 8 || b - t < 8) continue;
    const file = `${OUT}/crops/${prefix}-${++n}.png`;
    try {
      await page.setContent(`<body style="margin:0;width:${VW}px;height:${VH}px;position:relative;overflow:hidden"><img src="data:image/jpeg;base64,${shot.toString('base64')}" style="position:absolute;left:0;top:0;width:${VW}px;height:${VH}px;image-rendering:pixelated">${x.boxes.map((q, i) => `<div style="position:absolute;left:${q[0] - 1}px;top:${q[1] - 1}px;width:${q[2] - q[0]}px;height:${q[3] - q[1]}px;border:1px solid ${['#f00', '#06f', '#0a0'][i % 3]}"></div>`).join('')}</body>`);
      await page.screenshot({ path: file, clip: { x: l, y: t, width: r - l, height: b - t } });
      x.crop = file;
    } catch {}
  }
}

function pickInner(links, taken) {
  const order = ['article', 'post', 'video', 'profile', 'product', 'wiki', 'repository', 'title', 'search'];
  const chosen = [];
  for (const type of order) {
    if (chosen.length >= INNER) break;
    if (taken.includes(type)) continue;
    const l = links.filter(x => x.type === type).sort((a, b) => b.len - a.len)[0];
    if (l) chosen.push(l);
  }
  return chosen.map(l => ({ type: l.type, url: l.url }));
}

async function resolvePlan(ctx, site) {
  const out = [];
  for (const e of EXTRA[site] || []) {
    if (e.url) { out.push({ type: e.type, url: e.url, source: 'pages.json' }); continue; }
    const from = e.from.startsWith('@') ? out.find(p => p.type === e.from.slice(1))?.url : e.from;
    if (!from) { out.push({ type: e.type, url: e.fallback || null, source: 'unresolved' }); continue; }
    const page = await ctx.newPage();
    let url = null;
    try { await load(page, from); url = await within(page.evaluate(PICKS[e.pick]), 15000, null).catch(() => null); } finally { await page.close().catch(() => {}); }
    out.push({ type: e.type, url: url || e.fallback || null, source: url ? `picked from ${from}` : e.fallback ? 'fallback' : 'unresolved' });
  }
  return out;
}

const statusOf = (findings, check, ran) => { if (!ran) return { status: 'unverified', n: 0 }; const n = findings.filter(f => f.check === check).length; return { status: n ? 'fail' : 'pass', n }; };

async function gatePage(ctxs, cropper, site, p, deadline, wantLinks) {
  const t0 = Date.now();
  const res = { id: p.id, type: p.type, url: p.url, schemes: {}, skipped: [] };
  const all = [];
  let links = null, ranMenus = false, blocked = null;
  for (const scheme of ['light', 'dark']) {
    if (Date.now() > deadline - 35e3) { res.skipped.push(`${scheme} (time)`); continue; }
    const [w, o] = await within(Promise.all([journey(ctxs[`with-${scheme}`], p.url, scheme, true, false), journey(ctxs[`without-${scheme}`], p.url, scheme, false, wantLinks && scheme === 'light')]), PAGE_MS, null) || [null, null];
    if (!w || !o) { res.skipped.push(`${scheme} (journey timeout)`); for (const c of ['with', 'without']) for (const pg of ctxs[`${c}-${scheme}`].pages()) await pg.close().catch(() => {}); continue; }
    if (o.links) links = o.links;
    const titleBlocked = [w, o].find(j => BLOCKED.test(j.title || '') || WALLTEXT.test(j.stops[0]?.head || '') || (j.stops[0]?.textLen ?? 0) < 60 || (j.status >= 400 && (j.stops[0]?.textLen ?? 0) < 2000) || /^chrome-error/.test(j.finalUrl || ''));
    if (titleBlocked) { blocked = `${titleBlocked === w ? 'with' : 'without'}: "${(titleBlocked.title || '').slice(0, 50)}" status ${titleBlocked.status} text ${titleBlocked.stops[0]?.textLen ?? 0}`; await w.page.close().catch(() => {}); await o.page.close().catch(() => {}); break; }
    let mW = null, mO = null;
    if (MENU_SCHEMES.includes(scheme) && Date.now() < deadline - 20e3) {
      await Promise.all([w.page.evaluate(menuHelpers), o.page.evaluate(menuHelpers)]).catch(() => {});
      const [kw, ko] = await Promise.all([w.page.evaluate(() => window.__gate.triggers()).catch(() => []), o.page.evaluate(() => window.__gate.triggers()).catch(() => [])]);
      const both = kw.filter(k => ko.includes(k));
      const base = k => k.replace(/#\d+$/, '');
      const ranked = [...both, ...kw.filter(k => !both.includes(k))];
      const keys = [...ranked.filter(k => k === base(k)), ...ranked.filter(k => k !== base(k))].slice(0, 10);
      const until = Math.min(deadline - 10e3, Date.now() + 60e3);
      [mW, mO] = await Promise.all([clickThrough(ctxs[`with-${scheme}`], w.page, p.url, keys, true, until), clickThrough(ctxs[`without-${scheme}`], o.page, p.url, keys, false, until)]);
      const lb = await Promise.all([mediaTest(ctxs[`with-${scheme}`], w.page, true, until + 30e3), mediaTest(ctxs[`without-${scheme}`], o.page, false, until + 30e3)]);
      Object.assign(mW, lb[0]); Object.assign(mO, lb[1]);
      keys.push(...new Set([...Object.keys(lb[0]), ...Object.keys(lb[1])]));
      ranMenus = true;
      res.triggers = { with: kw.length, without: ko.length, tested: keys.length, results: Object.fromEntries(keys.map(k => [k, { with: strip(mW[k]), without: strip(mO[k]) }])) };
    } else if (MENU_SCHEMES.includes(scheme)) res.skipped.push(`menus ${scheme} (time)`);
    await w.page.close().catch(() => {}); await o.page.close().catch(() => {});
    for (const j of [w, o]) for (const [i, st] of j.stops.entries()) if (st.cells && j.shots[i]) {
      if (scheme === 'dark') st.lightCells = await lightCells(cropper.page, j.shots[i], st.cells).catch(() => []);
      st.grid = await pixelGrid(cropper.page, j.shots[i], st.edges).catch(() => null);
    }
    const findings = compare(w, o, scheme, mW, mO);
    for (const x of findings) x.scheme = scheme;
    await cropAll(cropper, cropper.page, findings, w.shots, `${site}-${p.id}-${scheme}`);
    for (const [tag, j] of [['with', w], ['without', o]]) j.shots.forEach((b, i) => { if (b) writeFileSync(`${OUT}/shots/${site}-${p.id}-${scheme}-${i}-${tag}.jpg`, b); });
    all.push(...findings);
    res.schemes[scheme] = { walls: [w.walls, o.walls], title: w.title, finalUrl: w.finalUrl, status: [w.status, o.status], stops: w.stops.map((s, i) => ({ to: s.to, y: s.pos?.y, height: s.pos?.height, error: s.error, skipped: s.skipped, fit: s.fit, mode: s.mode, withoutY: o.stops[i]?.pos?.y, withoutHeight: o.stops[i]?.pos?.height })) };
  }
  res.ms = Date.now() - t0;
  if (blocked) { res.unreachable = blocked; res.checks = Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map(c => [c, { status: 'unreachable', n: 0 }])); res.findings = []; return { res, links }; }
  const ran = Object.keys(res.schemes).length > 0;
  res.findings = all;
  res.checks = { A: statusOf(all, 'A', ran), B: statusOf(all, 'B', ran), C: statusOf(all, 'C', ranMenus), D: statusOf(all, 'D', ran && res.schemes.dark && res.schemes.light), E: { status: 'unverified', reference: existsSync(`${REPO}/evidence/reference/${site}/${p.type}.png`) } };
  if (ran && !res.schemes.dark && res.checks.D.status === 'unverified') res.checks.D.note = 'dark not run';
  return { res, links };
}
const strip = r => { if (!r) return r; const { shot, ...rest } = r; return rest; };

async function gateSite(site, cropper) {
  const home = ALL[site];
  if (!home) { log(site, 'not in urls.json'); return; }
  const t0 = Date.now(), deadline = t0 + SITE_MS;
  const file = `${OUT}/${site}.json`;
  const prior = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const result = { site, version: version(), date: new Date().toISOString(), ext: EXT, signedOut: true, viewport: `${VW}x${VH}`, plan: prior?.plan || null, pages: [], skipped: [] };
  const ctxs = {};
  try {
    for (const s of ['light', 'dark']) { ctxs[`with-${s}`] = await launch(true, s); ctxs[`without-${s}`] = await launch(false, s); }
    const plan = result.plan || [{ id: 'home', type: 'home', url: home }];
    const needInner = !result.plan;
    if (!result.plan) { for (const e of await resolvePlan(ctxs['without-light'], site)) if (e.url) plan.push({ id: e.type, ...e }); else result.skipped.push(`${e.type} (could not resolve)`); }
    result.plan = plan;
    for (let i = 0; i < plan.length; i++) {
      const p = plan[i];
      if (ONLY && !ONLY.includes(p.id)) continue;
      if (Date.now() > deadline - 60e3) { result.skipped.push(`${p.id} (site time budget)`); result.pages.push({ id: p.id, type: p.type, url: p.url, skipped: ['site time budget'], checks: Object.fromEntries(['A', 'B', 'C', 'D', 'E'].map(c => [c, { status: 'unverified' }])) }); continue; }
      const { res, links } = await gatePage(ctxs, cropper, site, p, Math.min(deadline, Date.now() + 2 * PAGE_MS + 90e3), needInner && p.id === 'home');
      result.pages.push(res);
      if (needInner && p.id === 'home' && links) {
        const extraTypes = plan.map(q => q.type);
        const homeUrl = new URL(home);
        for (const l of pickInner(links.filter(l => l.url !== homeUrl.origin + homeUrl.pathname && !plan.some(q => q.url === l.url)), extraTypes)) plan.push({ id: `inner-${l.type}`, type: l.type, url: l.url, source: 'home link' });
      }
      const c = res.checks;
      const line = `${site} ${p.id} ${['A', 'B', 'C', 'D', 'E'].map(k => `${k}:${c[k].status === 'fail' ? `fail(${c[k].n})` : c[k].status}`).join(' ')} ${Math.round((res.ms || 0) / 1000)}s${res.skipped?.length ? ' skipped ' + res.skipped.join(',') : ''}${res.unreachable ? ' ' + res.unreachable : ''} ${p.url}`;
      log(line); appendFileSync(`${OUT}/summary.txt`, line + '\n');
      writeFileSync(file, JSON.stringify(result, null, 1));
    }
  } catch (e) { result.error = String(e.message).slice(0, 200); log(site, 'error', result.error); }
  finally { for (const c of Object.values(ctxs)) await c.close().catch(() => {}); }
  result.ms = Date.now() - t0;
  writeFileSync(file, JSON.stringify(result, null, 1));
}

function status() {
  const rows = [], versions = new Set(), dates = [];
  const runs = existsSync(OUT) ? readdirSync(OUT).filter(f => f.endsWith('.json')).map(f => { try { return JSON.parse(readFileSync(`${OUT}/${f}`, 'utf8')); } catch { return null; } }).filter(r => r?.site && r.pages) : [];
  const bySite = new Map(runs.map(r => [r.site, r]));
  const cell = c => !c ? 'unverified' : c.status === 'fail' ? `fail(${c.n})` : c.status;
  for (const site of Object.keys(ALL)) {
    const r = bySite.get(site);
    if (!r) { rows.push(`| ${site} | home | unverified | unverified | unverified | unverified | unverified |`); continue; }
    versions.add(r.version); dates.push(r.date.slice(0, 10));
    for (const p of r.pages) rows.push(`| ${site} | ${p.id} | ${['A', 'B', 'C', 'D'].map(k => cell(p.checks?.[k])).join(' | ')} | ${p.checks?.E?.status === 'unreachable' ? 'unreachable' : 'unverified'}${p.checks?.E?.reference ? ' (reference on file)' : ''} |`);
    for (const p of (r.plan || []).filter(q => !r.pages.some(x => x.id === q.id))) rows.push(`| ${site} | ${p.id} | unverified | unverified | unverified | unverified | unverified |`);
  }
  const md = `# Site status\n\nGenerated by \`npm run audit:gate -- --status\` from the gate outputs in \`${OUT}\`.\n\n- Build: ${[...versions].join(', ') || version()}\n- Date: ${[...new Set(dates)].sort().join(', ') || new Date().toISOString().slice(0, 10)}\n- Session: signed out, viewport ${VW}×${VH}, light and dark\n- Sites gated: ${runs.length} of ${Object.keys(ALL).length}; every other site is unverified\n\nA structure (scroll length, engine fallback, floating bars, covered text and controls, text over text, squeezed text, horizontal overflow). B alignment (2–8px near-misses against neighbours). C function (menu and dialog triggers clicked with a real mouse; light scheme). D mode (data-net19-mode, light regions in dark from screen pixels, low-contrast text, background continuity across scroll stops, native-colour islands, active-toggle colours). E reference (manual; never automated).\n\nA cell is \`pass\` only when the gate ran that check on that page and found nothing present with the extension that is absent without it. \`fail(n)\` counts findings. \`unverified\` means the check did not run (time budget, page never reached, or manual). \`unreachable\` means a bot or consent wall.\n\n| Site | Page | A | B | C | D | E |\n|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`;
  writeFileSync(`${REPO}/docs/STATUS.md`, md);
  console.log(`docs/STATUS.md: ${rows.length} rows from ${runs.length} gated sites`);
}

const args = process.argv.slice(2);
if (args.includes('--status')) { status(); process.exit(0); }
mkdirSync(`${OUT}/crops`, { recursive: true }); mkdirSync(`${OUT}/shots`, { recursive: true });
const cropBrowser = await chromium.launch({ headless: true });
const cropper = { page: await (await cropBrowser.newContext({ viewport: { width: VW, height: VH }, deviceScaleFactor: 3 })).newPage() };
for (const site of args.filter(a => !a.startsWith('--'))) { log('gate', site); await gateSite(site, cropper); }
await cropBrowser.close().catch(() => {});
process.exit(0);
