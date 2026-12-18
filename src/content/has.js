(() => {
  const listed = globalThis.net19Has;
  if (!listed?.length || globalThis.net19HasStarted) return;
  globalThis.net19HasStarted = true;
  const MARK = 'data-n19-h';
  const PAUSE_PER_COST = 8;
  const MAX_PENDING = 4000;
  const MAX_ROOTS = 24;
  const conditions = [...new Map(listed.map(entry => [entry[0], entry])).values()]
    .map(([token, query, fixed, scope, attributes, context = []]) => ({ token, query, fixed, scope, attributes, context }));
  const groups = [...Map.groupBy(conditions, c => c.fixed)].map(([fixed, members]) => ({ fixed, members }));
  const candidates = groups.map(group => group.fixed).join(',');
  const beside = conditions.filter(c => c.scope !== 'subtree');
  const besideTokens = new Set(beside.map(c => c.token));
  const reach = beside.some(c => c.scope === 'siblings') ? Infinity : beside.length ? 1 : 0;
  const watchesText = conditions.some(c => /:empty/i.test(c.query));
  const attributeFilter = [...new Set([MARK, ...conditions.flatMap(c => c.attributes)])];
  const contextual = new Set(conditions.flatMap(c => c.context));
  const known = new Set(conditions.map(c => c.token));

  const wanted = el => {
    const tokens = [];
    if (el.matches(candidates)) for (const { fixed, members } of groups) if (el.matches(fixed)) for (const c of members) if (el.matches(c.query)) tokens.push(c.token);
    return tokens;
  };
  const write = (el, tokens, owned = known) => {
    const current = el.getAttribute(MARK);
    const had = current ? current.split(/\s+/).filter(Boolean) : [];
    const next = [...had.filter(token => !owned.has(token)), ...tokens];
    if (had.length === next.length && had.every(token => next.includes(token))) return;
    if (next.length) el.setAttribute(MARK, next.join(' ')); else el.removeAttribute(MARK);
  };
  const settle = (el, seen) => {
    if (seen.has(el) || !el.isConnected) return;
    seen.add(el);
    write(el, wanted(el));
  };
  const settleBeside = (el, seen) => {
    if (seen.has(el) || !el.isConnected) return;
    write(el, beside.filter(c => el.matches(c.query)).map(c => c.token), besideTokens);
  };
  const settleWithin = (root, seen) => {
    const found = new Map();
    const add = (el, token) => { const tokens = found.get(el); if (tokens) tokens.push(token); else found.set(el, [token]); };
    for (const c of conditions) {
      if (root.matches(c.query)) add(root, c.token);
      for (const el of root.querySelectorAll(c.query)) add(el, c.token);
    }
    for (const el of root.querySelectorAll(`[${MARK}]`)) if (!found.has(el)) found.set(el, []);
    if (!found.has(root) && root.hasAttribute(MARK)) found.set(root, []);
    for (const [el, tokens] of found) if (!seen.has(el)) { seen.add(el); write(el, tokens); }
  };

  let pending = [], whole = true, queued = false, ready = 0, observer = null;
  const before = (el, near) => {
    for (let sibling = el?.previousElementSibling, steps = 0; sibling && steps < reach && !near.has(sibling); sibling = sibling.previousElementSibling, steps++) near.add(sibling);
  };
  const climb = (start, dirty, near) => {
    for (let el = start; el && !dirty.has(el); el = el.parentElement) {
      dirty.add(el);
      if (reach) before(el, near);
    }
  };
  const incremental = (records, seen) => {
    const dirty = new Set(), near = new Set(), scopes = new Set(), touched = [];
    for (const record of records) {
      if (record.type === 'attributes') {
        if (record.attributeName === MARK) { touched.push(record.target); continue; }
        climb(record.target, dirty, near);
        if (contextual.has(record.attributeName)) scopes.add(record.target);
      } else if (record.type === 'characterData') climb(record.target.parentElement, dirty, near);
      else {
        climb(record.target.nodeType === 1 ? record.target : record.target.parentElement, dirty, near);
        let prior = reach ? record.previousSibling : null;
        while (prior && prior.nodeType !== 1) prior = prior.previousSibling;
        if (prior) { near.add(prior); if (reach > 1) before(prior, near); }
        for (const node of record.addedNodes) if (node.nodeType === 1) (node.firstElementChild ? scopes.add(node) : dirty.add(node));
      }
    }
    const roots = [...scopes].filter(root => {
      if (!root.isConnected) return false;
      for (let above = root.parentElement; above; above = above.parentElement) if (scopes.has(above)) return false;
      return true;
    });
    if (roots.length > MAX_ROOTS) settleWithin(document.documentElement, seen);
    else for (const root of roots) settleWithin(root, seen);
    for (const el of dirty) settle(el, seen);
    for (const el of touched) settle(el, seen);
    for (const el of near) settleBeside(el, seen);
  };
  const evaluate = () => {
    queued = false;
    const started = performance.now();
    const records = pending.concat(observer.takeRecords());
    pending = [];
    const seen = new Set();
    if (whole) { whole = false; settleWithin(document.documentElement, seen); } else incremental(records, seen);
    observer.takeRecords();
    const finished = performance.now();
    ready = finished + (finished - started) * PAUSE_PER_COST;
  };
  const schedule = () => {
    if (queued) return;
    queued = true;
    const wait = ready - performance.now();
    if (wait > 0) setTimeout(() => requestAnimationFrame(evaluate), wait);
    else requestAnimationFrame(evaluate);
  };
  observer = new MutationObserver(records => {
    if (!whole) {
      pending.push(...records);
      if (pending.length > MAX_PENDING) { pending = []; whole = true; }
    }
    schedule();
  });
  observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter, characterData: watchesText });
  if (document.documentElement) evaluate();
})();
