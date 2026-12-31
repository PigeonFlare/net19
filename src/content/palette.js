import { createRecolor } from './recolor.js';
(() => {
  const theme = globalThis.net19Theme;
  if (!theme || globalThis.net19PaletteStarted) return;
  globalThis.net19PaletteStarted = true;
  const STYLE_ID = 'net19-palette';
  let canvas;
  const normal = value => {
    const text = String(value).trim().toLowerCase();
    if (/^#[0-9a-f]{6}$/.test(text)) return text;
    if (!/^(#|rgb|hsl)/.test(text)) return null;
    canvas ||= document.createElement('canvas').getContext('2d');
    canvas.fillStyle = '#010203';
    canvas.fillStyle = text;
    const result = canvas.fillStyle;
    return result === '#010203' && text !== '#010203' ? null : result;
  };
  const tables = {};
  for (const mode of ['light', 'dark']) {
    tables[mode] = new Map();
    for (const [from, to] of Object.entries(theme[mode] || {})) { const key = normal(from); if (key) tables[mode].set(key, to); }
  }
  const luminance = color => {
    const hex = normal(color);
    if (!hex || !hex.startsWith('#')) return null;
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
    return (.2126 * r + .7152 * g + .0722 * b) / 255;
  };
  const detect = () => {
    const decided = theme.detect?.();
    if (decided === 'dark' || decided === 'light') return decided;
    const bg = luminance(getComputedStyle(document.body || document.documentElement).backgroundColor);
    return bg !== null && bg < .35 ? 'dark' : 'light';
  };
  const hasMap = tables.light.size > 0 || tables.dark.size > 0;
  let sheet = null;
  let lastMode = '';
  const siteValues = table => {
    if (sheet?.sheet) sheet.sheet.disabled = true;
    const declared = new Map();
    const root = document.documentElement;
    for (const selector of ['html', 'body', ...(theme.scopes || [])]) {
      const node = selector === 'html' ? root : document.querySelector(selector);
      if (!node) continue;
      const style = getComputedStyle(node);
      for (let i = 0, count = style.length; i < count; i++) {
        const name = style[i];
        if (!name.startsWith('--') || declared.has(name)) continue;
        const to = table.get(normal(style.getPropertyValue(name)));
        if (to) declared.set(name, to);
      }
    }
    if (sheet?.sheet) sheet.sheet.disabled = false;
    return declared;
  };
  const device = matchMedia('(prefers-color-scheme: dark)');
  let recolor;
  theme.rejudge = () => recolor?.refresh();
  let lastSig = null;
  const signature = root => [root.className, root.getAttribute('style'), ...(theme.watch || []).map(a => root.getAttribute(a)), document.body?.className, document.body?.style.background, document.body?.style.backgroundColor, device.matches].join('|');
  const apply = (force = false) => {
    const root = document.documentElement;
    if (!root) return;
    const sig = signature(root);
    if (!force && sig === lastSig) return;
    lastSig = sig;
    if (sheet?.sheet) sheet.sheet.disabled = true;
    const shown = root.getAttribute('data-net19-mode');
    if (shown) root.removeAttribute('data-net19-mode');
    const mode = recolor ? recolor.pause(detect) : detect();
    if (shown) root.setAttribute('data-net19-mode', shown);
    if (sheet?.sheet) sheet.sheet.disabled = false;
    const fixed = typeof theme.only === 'function' ? theme.only() : theme.only;
    const wanted = fixed === 'dark' || fixed === 'light' ? fixed : device.matches ? 'dark' : 'light';
    if (root.getAttribute('data-net19-mode') !== wanted) root.setAttribute('data-net19-mode', wanted);
    if (wanted !== mode) {
      recolor ||= createRecolor(theme);
      recolor.start(wanted);
    } else if (recolor) {
      recolor.stop();
      recolor = null;
    }
    if (!hasMap || mode === lastMode && !force) return;
    lastMode = mode;
    const table = tables[mode];
    if (!table.size) {
      if (sheet?.textContent) sheet.textContent = '';
      return;
    }
    const declared = siteValues(table);
    const body = [...declared].map(([name, to]) => `${name}:${to} !important`).join(';');
    const selectors = ['html:root', ...(theme.scopes || []).map(s => `html ${s}`)].join(',');
    if (!sheet) { sheet = document.createElement('style'); sheet.id = STYLE_ID; (document.head || root).append(sheet); }
    const text = body ? `${selectors}{${body}}` : '';
    if (sheet.textContent !== text) sheet.textContent = text;
  };
  let queued = false, rescan = false, timer = 0;
  const later = full => {
    rescan = rescan || full;
    if (full && !timer) timer = setTimeout(() => { timer = 0; run(); }, 400);
    if (!timer && !queued) { queued = true; requestAnimationFrame(() => { queued = false; if (!timer) run(); }); }
  };
  const run = () => { const full = rescan; rescan = false; apply(full); };
  const watch = () => {
    apply(true);
    const observer = new MutationObserver(records => {
      let attributes = false, sheets = false;
      for (const r of records) {
        if (r.type === 'attributes' && r.attributeName !== 'data-net19-mode' && r.attributeName !== 'data-net19-recolor') attributes = true;
        else if (r.type === 'childList') for (const n of r.addedNodes) if (n !== sheet && !/^net19-/.test(n.id || '') && (n.nodeName === 'STYLE' || n.nodeName === 'LINK')) sheets = true;
      }
      if (attributes || sheets) later(sheets);
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: theme.watch || ['class', 'dark', 'data-color-mode', 'data-theme', 'style'] });
    new MutationObserver(() => {
      const root = document.documentElement;
      if (!root.hasAttribute('data-net19-mode') || (recolor && !root.hasAttribute('data-net19-recolor'))) apply(true);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-net19-mode', 'data-net19-recolor'] });
    if (hasMap && document.head) observer.observe(document.head, { childList: true });
    if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    new MutationObserver(() => { if (document.body) observer.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] }); }).observe(document.documentElement, { childList: true });
    addEventListener('load', () => later(true), { once: true });
    device.addEventListener('change', () => {
      clearTimeout(timer);
      timer = 0;
      rescan = true;
      later(false);
    });
  };
  if (document.body) watch();
  else new MutationObserver((_, observer) => { if (document.body) { observer.disconnect(); watch(); } })
    .observe(document.documentElement || document, { childList: true, subtree: true });
})();
