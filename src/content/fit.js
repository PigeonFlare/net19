(() => {
  const theme = globalThis.net19Theme;
  if (!theme || globalThis.net19FitStarted || window.top !== window) return;
  globalThis.net19FitStarted = true;
  const root = document.documentElement;
  const SAFE = 'data-n19-safe';
  const BARE = 'data-n19-bare';
  const REPORT = 'data-n19-fit';
  const STORE = 'net19-fit';
  const MAX_SECTIONS = 200;
  const FITS_TO_RECOVER = 2;
  const storage = globalThis.chrome?.storage?.local;
  const PHONE_WIDTH = 760;
  const TOUCH_WIDTH = 1000;
  const DESIGN_WIDTH = 1100;
  const touchOnly = matchMedia('(pointer: coarse) and (hover: none)');
  const width = () => Math.min(innerWidth || Infinity, screen.width || Infinity);
  const small = () => width() < PHONE_WIDTH || (touchOnly.matches && width() < TOUCH_WIDTH);
  let forced = small();
  if (forced) root.setAttribute(SAFE, '');

  const section = () => {
    const first = location.pathname.split('/')[1] || '';
    const place = `${location.hostname.replace(/^www\./, '')}/${/^[a-z][a-z-]{0,23}$/i.test(first) ? first.toLowerCase() : '*'}`;
    return width() < DESIGN_WIDTH ? `${place} narrow` : place;
  };
  const records = () => storage ? storage.get(STORE).then(stored => stored[STORE] || {}, () => ({})) : Promise.resolve({});
  let writes = Promise.resolve();
  const remember = (key, record) => {
    if (!storage) return;
    writes = writes.then(async () => {
      const all = await records();
      const stored = all[key];
      if (record.off ? stored?.off : record.safe ? stored?.safe && !stored.bare === !record.bare && stored.fits === record.fits : !stored) return;
      if (record.safe || record.off) all[key] = record; else delete all[key];
      const keys = Object.keys(all);
      for (const old of keys.slice(0, Math.max(0, keys.length - MAX_SECTIONS))) delete all[old];
      await storage.set({ [STORE]: all });
    }).catch(() => {});
  };
  let current = { key: section(), record: { safe: false, fits: 0 } };
  const recall = () => {
    const key = section();
    return records().then(all => {
      current = { key, record: all[key] || { safe: false, fits: 0 } };
      wear();
    });
  };
  const wear = () => {
    root.toggleAttribute(SAFE, forced || !!current.record.safe || !!theme.misfit);
    root.toggleAttribute(BARE, !!current.record.bare);
  };

  const PROBE = 'a[href],button,input:not([type=hidden]),textarea,select,img,video,h1,h2,h3,[role=button],[role=link]';
  const MAX_PROBED = 1500;
  const MAX_HIT_TESTS = 300;
  const buriedAt = (el, box, width, height) => {
    const x = Math.min(width - 1, Math.max(0, box.left + box.width / 2)), y = Math.min(height - 1, Math.max(0, box.top + box.height / 2));
    const top = document.elementFromPoint(x, y);
    if (!top || top === el || el.contains(top) || top.contains(el)) return false;
    const cover = top.closest(PROBE);
    if (cover) {
      const over = cover.getBoundingClientRect();
      return !(over.left >= box.left - 1 && over.right <= box.right + 1 && over.top >= box.top - 1 && over.bottom <= box.bottom + 1);
    }
    const near = el.parentElement?.parentElement?.parentElement;
    return !(near && near !== document.body && near !== root && near.contains(top));
  };
  const measure = (found, hitTest = false) => {
    const width = innerWidth, height = innerHeight;
    const stride = Math.max(1, Math.ceil(found.length / MAX_PROBED));
    let shown = 0, onScreen = 0, buried = 0, tested = 0;
    for (let i = 0; i < found.length; i += stride) {
      const el = found[i];
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })) continue;
      const box = el.getBoundingClientRect();
      const minimum = el.tagName === 'IMG' || el.tagName === 'VIDEO' ? 32 : 2;
      if (box.width < minimum || box.height < minimum) continue;
      shown += stride;
      if (!(box.bottom > 0 && box.top < height && box.right > 0 && box.left < width)) continue;
      onScreen += stride;
      if (hitTest && tested < MAX_HIT_TESTS) { tested++; if (buriedAt(el, box, width, height)) buried++; }
    }
    const page = document.scrollingElement || root;
    return { shown, onScreen, buried, probed: found.length, span: page.scrollWidth, tall: page.scrollHeight };
  };
  const TEXT = 'p,li,h1,h2,h3,article';
  const MAX_TEXTS = 120;
  const LONG_TEXT = 60;
  const NARROW = 90;
  const squeezedNow = () => {
    const found = document.querySelectorAll(TEXT);
    const stride = Math.max(1, Math.ceil(found.length / MAX_TEXTS));
    let long = 0, narrow = 0;
    for (let i = 0; i < found.length; i += stride) {
      const el = found[i];
      if (el.textContent.length <= LONG_TEXT) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (el.innerText.trim().length <= LONG_TEXT) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      long++;
      if (box.width < NARROW) narrow++;
    }
    return narrow >= 3 && narrow >= long * .3;
  };
  const DEFAULT_FLOOR = .6;
  const floorHere = () => {
    const floor = typeof theme.fitFloor === 'function' ? theme.fitFloor() : theme.fitFloor;
    return typeof floor === 'number' ? floor : DEFAULT_FLOOR;
  };
  const MIN_SHOWN = 12;
  const widened = (full, safe) => full.span > Math.max(safe.span, innerWidth) + (innerWidth < DESIGN_WIDTH ? 16 : innerWidth * .25);
  const pinned = (full, safe) => safe.tall > innerHeight * 2 && full.tall < innerHeight * 1.15 && full.tall < safe.tall * .4;
  const piled = (full, safe) => full.buried - safe.buried > Math.max(8, safe.onScreen * .2);
  const DEFAULT_HIDE_FLOOR = .2;
  const MIN_BARE = 30;
  const hideFloor = () => typeof theme.hideFloor === 'number' ? theme.hideFloor : DEFAULT_HIDE_FLOOR;
  const mayOverHide = safe => safe.probed >= MIN_BARE && safe.shown < safe.probed * hideFloor();
  const overHidden = (safe, bare) => !!bare && bare.shown >= MIN_BARE && safe.shown < bare.shown * hideFloor();
  const verdict = (full, safe, bare) => {
    const floor = floorHere();
    if (safe.squeezed && (!bare || bare.squeezed) && width() >= DESIGN_WIDTH) return 'damaged';
    if (overHidden(safe, bare)) return 'overhidden';
    if (theme.misfit) return 'unfit';
    if (safe.shown < MIN_SHOWN) return 'unsure';
    if (full.shown < safe.shown * floor) return 'unfit';
    if (safe.onScreen >= 10 && full.onScreen < safe.onScreen * floor * .4) return 'unfit';
    return widened(full, safe) || piled(full, safe) || pinned(full, safe) ? 'unfit' : 'fit';
  };

  const scrollPositions = () => {
    const moved = [];
    const page = document.scrollingElement || root;
    if (page.scrollTop || page.scrollLeft) moved.push([page, page.scrollTop, page.scrollLeft]);
    for (const el of document.body?.getElementsByTagName('*') || []) if (el.scrollTop || el.scrollLeft) moved.push([el, el.scrollTop, el.scrollLeft]);
    return moved;
  };
  const compare = () => {
    const moved = scrollPositions();
    const wasSafe = root.hasAttribute(SAFE), wasBare = root.hasAttribute(BARE);
    const probes = document.querySelectorAll(PROBE);
    const reveal = new CSSStyleSheet();
    reveal.replaceSync('*::before,*::after{pointer-events:auto!important}');
    const sheets = document.adoptedStyleSheets;
    try {
      root.removeAttribute(SAFE);
      root.removeAttribute(BARE);
      sheets.push(reveal);
      const full = measure(probes, true);
      root.setAttribute(SAFE, '');
      const safe = { ...measure(probes, true), squeezed: squeezedNow() };
      sheets.pop();
      let bare = null;
      if (mayOverHide(safe)) { root.setAttribute(BARE, ''); bare = { ...measure(probes), squeezed: squeezedNow() }; }
      return { full, safe, bare, result: verdict(full, safe, bare) };
    } finally {
      if (sheets.at(-1) === reveal) sheets.pop();
      root.toggleAttribute(SAFE, wasSafe);
      root.toggleAttribute(BARE, wasBare);
      for (const [el, top, left] of moved) { el.scrollTop = top; el.scrollLeft = left; }
    }
  };

  const judge = () => {
    if (forced || !document.body || document.visibilityState === 'hidden') return;
    const started = performance.now();
    const { full, safe, bare, result } = compare();
    root.setAttribute(REPORT, `${result} ${full.shown}/${safe.shown}${bare ? `/${bare.shown}` : ''} ${full.onScreen}/${safe.onScreen}${widened(full, safe) ? ' wide' : ''}${piled(full, safe) ? ' piled' : ''}${pinned(full, safe) ? ' pinned' : ''}${theme.misfit ? ' misfit' : ''}${safe.squeezed ? ' squeezed' : ''} ${Math.round(performance.now() - started)}ms`);
    const { key, record } = current;
    if (record.off) return;
    if (result === 'damaged') {
      current.record = { ...record, off: true };
      remember(key, { off: true, since: Date.now() });
    } else if (result === 'unfit' || result === 'overhidden') {
      current.record = result === 'overhidden' ? { safe: true, bare: true, fits: 0 } : { safe: true, fits: 0 };
      wear();
      remember(key, current.record);
    } else if (result === 'fit' && record.safe) {
      const fitsInARow = record.fits + 1;
      current.record = fitsInARow >= FITS_TO_RECOVER ? { safe: false, fits: 0 } : { ...record, fits: fitsInARow };
      remember(key, current.record);
    }
  };

  const SETTLE_MS = 2500;
  const MISFIT_SETTLE_MS = 500;
  const MIN_GAP_MS = 5000;
  let timer = 0, lastJudged = 0;
  const schedule = delay => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const idle = globalThis.requestIdleCallback || (run => setTimeout(run, 0));
      idle(() => {
        if (Date.now() - lastJudged < MIN_GAP_MS) return schedule(MIN_GAP_MS);
        lastJudged = Date.now();
        judge();
      }, { timeout: 2000 });
    }, delay);
  };
  new MutationObserver(() => {
    if ((forced || current.record.safe || theme.misfit) && !root.hasAttribute(SAFE)) root.setAttribute(SAFE, '');
    if (current.record.bare && !root.hasAttribute(BARE)) root.setAttribute(BARE, '');
  }).observe(root, { attributes: true, attributeFilter: [SAFE, BARE] });
  const ready = recall();
  const start = () => ready.then(() => schedule(SETTLE_MS));
  if (document.readyState === 'complete') start(); else addEventListener('load', start, { once: true });
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !root.hasAttribute(REPORT)) start(); });
  globalThis.navigation?.addEventListener?.('navigatesuccess', () => {
    if (section() === current.key) return schedule(SETTLE_MS);
    if (current.record.safe) { current.record = { safe: false, fits: 0 }; wear(); }
    recall().then(() => schedule(SETTLE_MS));
  });
  let lastWidth = width(), resizing = 0;
  addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      if (width() === lastWidth) return;
      lastWidth = width();
      const wasForced = forced;
      forced = small();
      if (forced) return root.setAttribute(SAFE, '');
      if (wasForced || section() !== current.key) recall().then(() => schedule(SETTLE_MS));
      else schedule(SETTLE_MS);
    }, 250);
  });
  document.addEventListener('net19-misfit', () => ready.then(() => {
    wear();
    if (document.readyState === 'complete') schedule(MISFIT_SETTLE_MS);
  }));
  const REQUEST_GAP_MS = 1000;
  let lastRequested = -Infinity;
  document.addEventListener('net19-fit-check', () => {
    if (performance.now() - lastRequested < REQUEST_GAP_MS) return;
    lastRequested = performance.now();
    lastJudged = Date.now();
    ready.then(judge);
  });
})();
