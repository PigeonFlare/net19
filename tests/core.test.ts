import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { settingsFrom } from '../src/settings';
import { compileHas, compileTheme, hasScript, inlineFonts, makesElements, neverMatching, newHasRecord, rootHasSelectors, specificity } from '../scripts/styles.mjs';
import { pathToFileURL } from 'node:url';
import { OFF_MS, THEMES, THEMED_DOMAINS, offSections, offStale, siteKey, themeExcludes, themeCover, themeFiles, themeFor, themeMatches, themePaused } from '../src/themes';

const rule = (id: string) => THEMES.find(theme => theme.id === id)!;

test('settings keep only the two switches', () => {
  assert.deepEqual(settingsFrom(null), { enabled: true, disabledHosts: [], pausedSites: [] });
  assert.deepEqual(settingsFrom({ enabled: false, year: 2012, waitMs: 3000, disabledHosts: ['www.youtube.com', 'bad host', 7] }), { enabled: false, disabledHosts: ['www.youtube.com'], pausedSites: [] });
});

test('net19 only touches the sites it has a theme for', () => {
  const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
  assert.deepEqual(manifest.host_permissions, THEMED_DOMAINS.map(domain => `*://*.${domain}/*`));
  assert.ok(!manifest.web_accessible_resources && !manifest.permissions.includes('offscreen') && !manifest.permissions.includes('webNavigation'));
  assert.ok(!manifest.permissions.includes('cookies'));
  assert.match(manifest.content_security_policy.extension_pages, /connect-src 'none';/);
  for (const theme of THEMES) {
    for (const file of [...themeFiles(theme).css, ...themeFiles(theme).js]) assert.ok(existsSync(file), `${theme.id}: ${file}`);
    for (const pattern of themeMatches(theme)) assert.ok(theme.domains.some(domain => pattern.includes(domain)), pattern);
  }
  assert.equal(themeFor('www.youtube.com')?.id, 'youtube');
  assert.equal(themeFor('m.youtube.com')?.id, 'youtube');
  assert.equal(themeFor('notyoutube.com'), undefined);
  assert.equal(themeFor('example.com'), undefined);
  assert.equal(themeFor('mail.google.com')?.id, 'gmail');
  assert.equal(themeFor('www.google.co.uk')?.id, 'google');
  assert.ok(themeMatches(rule('gmaps')).includes('*://www.google.de/maps*'));
  assert.ok(themeMatches(rule('googleapps')).includes('*://www.google.fr/*') && rule('googleapps').exclude!.includes('*://www.google.fr/search*'));
  for (const host of ['www.amazon.fr', 'www.ebay.de', 'de.yelp.ch', 'www.tripadvisor.ca', 'www.expedia.co.jp', 'www.aol.co.uk'])
    assert.ok(themeFor(host) && themeCover(themeFor(host)!, host) > 0, host);
  assert.equal(themeCover(themeFor('mail.aol.com')!, 'mail.aol.com'), 0);
});

test('the per-site switch pauses the whole site, whichever host it was set on', () => {
  assert.ok(themePaused(rule('reddit'), ['reddit.com']));
  assert.ok(themePaused(rule('shreddit'), ['www.reddit.com']));
  assert.ok(themePaused(rule('reddit'), ['old.reddit.com']));
  assert.ok(!themePaused(rule('reddit'), ['notreddit.com', 'youtube.com']));
  assert.equal(siteKey('www.Google.com'), 'google.com');
  assert.deepEqual(themeExcludes(rule('gmail'), ['mail.google.com', 'youtube.com']), ['*://mail.google.com/*', '*://www.mail.google.com/*']);
  assert.deepEqual(themeExcludes(rule('youtube'), ['mail.google.com']), []);
});

test('a section whose theme damaged the page is left native for three days, then the theme gets another try', () => {
  const now = Date.now();
  const records = { 'google.com/search': { off: true, since: now - 1000 }, 'google.com/search narrow': { off: true, since: now - 2000 }, 'youtube.com/*': { off: true, since: now - OFF_MS - 1 },
    'reddit.com/r': { safe: true, fits: 0 }, 'bad key': { off: true, since: now }, 'twitch.tv/x': { off: true } };
  assert.deepEqual(offSections(records, now), ['google.com/search', 'google.com/search narrow']);
  assert.deepEqual(offStale(records, now).sort(), ['bad key', 'twitch.tv/x', 'youtube.com/*']);
  const search = ['*://google.com/search', '*://google.com/search/*', '*://google.com/search?*', '*://www.google.com/search', '*://www.google.com/search/*', '*://www.google.com/search?*'];
  assert.deepEqual(themeExcludes(rule('google'), [], offSections(records, now)), search);
  assert.deepEqual(themeExcludes(rule('youtube'), [], offSections(records, now)), []);
  assert.deepEqual(themeExcludes(rule('youtube'), ['youtube.com'], ['youtube.com/*']), ['*://youtube.com/*', '*://www.youtube.com/*', '*://youtube.com/', '*://youtube.com/?*', '*://www.youtube.com/', '*://www.youtube.com/?*']);
});

test('Wikipedia gets its legacy skin by URL parameter, once', () => {
  const { pattern } = rule('wikipedia').query!;
  assert.ok(new RegExp(pattern).test('https://en.wikipedia.org/wiki/Cat'));
  assert.ok(!new RegExp(pattern).test('https://en.wikipedia.org/wiki/Cat?useskin=vector'));
});


test('theme stylesheets follow the styling-rule contract', () => {
  for (const file of readdirSync('themes').filter(name => name.endsWith('.css'))) {
    const css = readFileSync(`themes/${file}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/content:\s*["'][^"']+["']/.test(css), `${file}: generated text`);
    assert.ok(!/--ytd-rich-grid-items-per-row/.test(css), `${file}: script-computed layout variable`);
    assert.ok(!/(^|})\s*html\s*,\s*body\s*\{[^}]*background/.test(css), `${file}: html/body background`);
    if (/--n19-[a-z0-9-]+\s*:/.test(css)) assert.ok(/data-net19-mode="dark"/.test(css) || !/html\s*\{\s*--n19/.test(css), `${file}: tokens without a dark variant`);
  }
  for (const file of readdirSync('themes').filter(name => name.endsWith('.js'))) {
    const js = readFileSync(`themes/${file}`, 'utf8');
    assert.ok(/globalThis\.net19Theme\s*=/.test(js), `${file}: no theme config`);
    assert.ok(!/removeAttribute\('dark'\)|classList\.remove\([^)]*dark/i.test(js), `${file}: overrides the site's mode`);
  }
});

const ROOT_HAS_ALLOWED = new Set<string>([]);
test('no compiled theme keeps a native descendant :has() on html or body, which recalculates the whole page on every change', () => {
  assert.deepEqual(rootHasSelectors('html:has(.a) b{x:1} html:has(> body.x){x:1} body[data-x]:has(video){x:1} html { &:has(.y) { x:1 } } div:has(.a){x:1} @media (min-width:1px){body:has(.z){x:1}}'),
    ['html:has(.a) b', 'body[data-x]:has(video)', '&:has(.y)', 'body:has(.z)']);
  const violating = readdirSync('dist/themes').filter(name => name.endsWith('.css')).filter(file => rootHasSelectors(readFileSync(`dist/themes/${file}`, 'utf8')).length);
  for (const file of violating) assert.ok(ROOT_HAS_ALLOWED.has(file), `${file}: ${rootHasSelectors(readFileSync(`dist/themes/${file}`, 'utf8'))[0]}`);
  for (const file of ROOT_HAS_ALLOWED) assert.ok(violating.includes(file), `${file} no longer needs its place in ROOT_HAS_ALLOWED`);
});

test('specificity follows Selectors 4, including :is, :not, :has, :where and :nth-child(of)', () => {
  const cases: Array<[string, number[]]> = [['#a .b', [1, 1, 0]], ['*', [0, 0, 0]], ['a::before', [0, 0, 2]], ['a:before', [0, 0, 2]], [':is(#a, .b) c', [1, 0, 1]],
    [':where(#a) p', [0, 0, 1]], [':nth-child(2 of #a.b)', [1, 2, 0]], [':nth-child(2n)', [0, 1, 0]], [':has(> img)', [0, 0, 1]], [':not(.a .b, #c)', [1, 0, 0]],
    ['[x="1"]:hover', [0, 2, 0]], ['ns|*', [0, 0, 0]], ['a, #b', [1, 0, 0]]];
  for (const [selector, expected] of cases) assert.deepEqual(specificity(selector), expected, selector);
  for (const wanted of [[0, 0, 1], [0, 2, 0], [1, 0, 0], [2, 3, 4]]) {
    const never = neverMatching(wanted);
    assert.match(never, /:not\(\*\)$/);
    assert.deepEqual(specificity(never), wanted, never);
  }
});

test('structural :has() compiles to a script-set marker with the same specificity; stateful and bare ones stay native', () => {
  const record = newHasRecord();
  const token = (query: string) => [...record.conditions].find(([, c]) => c.query === query)?.[0];
  assert.equal(compileHas('.a:has(.b)', record), `.a[data-n19-h~="${token('.a:has(.b)')}"]`);
  assert.equal(compileHas('.a:has(> .b) .c', record), `.a[data-n19-h~="${token('.a:has(>.b)')}"] .c`);
  assert.equal(compileHas('.x div:has(#z)', record), `.x div:is([data-n19-h~="${token('.x div:has(#z)')}"],#n19-never:not(*))`);
  assert.equal(compileHas('p:has(> img) span', record), `p:is(:where([data-n19-h~="${token('p:has(>img)')}"]),:not(n19-never):not(*)) span`);
  assert.equal(compileHas('p:has(*)', record), `p:where([data-n19-h~="${token('p:has(*)')}"])`);
  assert.equal(compileHas('li:not(:has(> a.b))', record), `li:not(:is([data-n19-h~="${token('li:has(>a.b)')}"],.n19-never:not(n19-never):not(*)))`);
  assert.equal(compileHas('li:is(.q:has(.r), .s)', record), `li:is(.q[data-n19-h~="${token('li.q:has(.r)')}"],.s)`);
  assert.equal(compileHas('li:is(div:has(.r))', record), `li:is(div[data-n19-h~="${token('div:has(.r)')}"])`);
  assert.equal(compileHas(':where(nav:has(#id .k)) a', record), `:where(nav[data-n19-h~="${token('nav:has(#id .k)')}"]) a`);
  assert.equal(compileHas(':is(div,section):has(> h2)', record), `:is(div,section):is(:where([data-n19-h~="${token(':is(div,section):has(>h2)')}"]),:not(n19-never):not(*))`);
  assert.equal(compileHas('.m:has(:not(:first-child):empty ~ .n)', record), `.m:is([data-n19-h~="${token('.m:has(:not(:first-child):empty~.n)')}"],.n19-never.n19-never.n19-never:not(*))`);
  assert.equal(compileHas('.t:has(+ .u)', record), `.t[data-n19-h~="${token('.t:has(+.u)')}"]`);
  assert.equal(record.conditions.get(token('.t:has(+.u)')!)!.scope, 'next');
  compileHas('.t:has(~ .u)', record);
  compileHas('.t:has(+ .u + .v)', record);
  assert.deepEqual([token('.t:has(~.u)'), token('.t:has(+.u+.v)')].map(t => record.conditions.get(t!)!.scope), ['siblings', 'siblings']);
  assert.equal(compileHas('.k .x > :hover .y:has(p)', record), `.k .x>:hover .y:is(:where([data-n19-h~="${token('.k .x>* .y:has(p)')}"]),:not(n19-never):not(*))`);
  assert.deepEqual(record.conditions.get(token('.k .x>* .y:has(p)')!)!.context, ['class']);
  assert.equal(compileHas('nav ~ :hover .y:has(p)', record), `nav~:hover .y:is(:where([data-n19-h~="${token('.y:has(p)')}"]),:not(n19-never):not(*))`);
  assert.deepEqual(record.conditions.get(token('nav:has(#id .k)')!)!.attributes, ['class', 'id']);
  for (const native of ['.s:has(:hover)', '.s:has(input:focus)', 'a:has(.b::before)', ':has(.b)', '*:has(.b)', ':first-child:has(.b)'])
    assert.equal(compileHas(native, record), native.replace(/\s+/g, ''), native);
  assert.equal(compileHas(':nth-child(odd of :has(.b))', record), ':nth-child(odd of:has(.b))');
  assert.equal(compileHas('p:has(> :is(.x .y))', record), 'p:has(>:is(.x .y))');
  assert.equal(compileHas('main .a > :first-child:has(img) > *', record), `main .a>:first-child:is(:where([data-n19-h~="${token('main .a>*:has(img)')}"]),:not(n19-never):not(*))>*`);
  assert.equal(compileHas('.a > :not(:has(.b))', record), `.a>:not([data-n19-h~="${token('.a>*:has(.b)')}"])`);
  assert.equal(compileHas('.a :has(.b)', record), '.a :has(.b)');
  assert.equal(compileHas('p:has(:not(:root .z))', record), 'p:has(:not(:root .z))');
  const outer = compileHas('.o:has(.p:has(.q))', record);
  assert.equal(outer, `.o:is([data-n19-h~="${token('.o:has(.p:has(.q))')}"],.n19-never.n19-never:not(*))`);
  assert.equal(token('.p:has(.q)'), undefined);
  const before = record.conditions.size;
  compileHas('.a:has(.b) i', record);
  assert.equal(record.conditions.size, before);
  assert.equal(new Set([...record.conditions.keys()].map(t => t.length)).size, 1);
});

test('compiled :has() markers keep gating and nesting, and list their conditions for the runtime', () => {
  const record = newHasRecord();
  const css = compileTheme('.a:has(> .b) { color: red; display: none; width: 1px } .c { & .d:has(img) { top: 0 } &:has(.e) { color: blue } } .f:has(:focus) { color: red }', record);
  const [a, d, e] = ['.a:has(>.b)', ':is(.c) .d:has(img)', ':is(.c):has(.e)'].map(query => [...record.conditions].find(([, c]) => c.query === query)![0]);
  const ma = `.a[data-n19-h~="${a}"]`, md = `.d:is(:where([data-n19-h~="${d}"]),:not(n19-never):not(*))`;
  assert.equal(css, [
    `${ma}{color:red}`,
    `:where(:root:not([data-n19-bare])) ${ma},${ma}:where(:root:not([data-n19-bare])){display:none}`,
    `:where(:root:not([data-n19-safe])) ${ma},${ma}:where(:root:not([data-n19-safe])){width:1px}`,
    `:where(:root:not([data-n19-safe])) :is(.c) ${md},:is(.c):where(:root:not([data-n19-safe])) ${md}{top:0}`,
    `:is(.c)[data-n19-h~="${e}"]{color:blue}`,
    '.f:has(:focus){color:red}',
    '',
  ].join('\n'));
  assert.deepEqual(record.native, ['.f:has(:focus)']);
  assert.equal(record.rewritten.get('.a:has(>.b)'), ma);
  assert.equal(hasScript(record), `(globalThis.net19Has ??= []).push(\n${[[a, '.a:has(>.b)', '.a', 'subtree', ['class'], []], [d, ':is(.c) .d:has(img)', ':is(.c) .d', 'subtree', ['class'], ['class']], [e, ':is(.c):has(.e)', ':is(.c)', 'subtree', ['class'], []]].sort((x, y) => x[0] < y[0] ? -1 : 1).map(e => JSON.stringify(e)).join(',\n')});\n`);
  assert.equal(hasScript(newHasRecord()), '');
});

test('what a theme script builds keeps its layout in the fallback layer, where nothing else would lay it out', () => {
  assert.equal(makesElements("const a = document.createElement('a')"), true);
  assert.equal(makesElements("el.textContent = 'x'"), false);
  const css = compileTheme('.n19-row a { color: red; display: flex; width: 9px } html[data-x] .bar::before { top: 0 } html[data-x], body { margin: 0 } ::selection { width: 0 } .gone { display: none }', newHasRecord(), true);
  assert.equal(css, [
    '.n19-row a{color:red}',
    ':where(:root:not([data-n19-safe])) .n19-row a,.n19-row:where(:root:not([data-n19-safe])) a,.n19-row a:where([data-n19-made],[data-n19-made] *){display:flex;width:9px}',
    'html[data-x]:where(:root:not([data-n19-safe])) .bar::before,html[data-x] .bar:where([data-n19-made],[data-n19-made] *)::before{top:0}',
    compileTheme('html[data-x], body { margin: 0 }').trim(),
    compileTheme('::selection { width: 0 }').trim(),
    compileTheme('.gone { display: none }').trim(),
    '',
  ].join('\n'));
});

test('theme geometry and hidden features are gated so a theme can step back to its colors and fonts, then to the whole page', () => {
  const css = compileTheme('html { --n19-a: 1px; } .card { color: red; display: none; background: url(x.png); width: 2px; background-color: blue } html[data-x] .bar { margin: 0 } [data-y] { display: flex }');
  assert.equal(css, [
    'html{--n19-a:1px}',
    '.card{color:red}',
    ':where(:root:not([data-n19-bare])) .card,.card:where(:root:not([data-n19-bare])){display:none}',
    '.card{background:url(x.png)}',
    ':where(:root:not([data-n19-safe])) .card,.card:where(:root:not([data-n19-safe])){width:2px}',
    '.card{background-color:blue}',
    'html[data-x]:where(:root:not([data-n19-safe])) .bar{margin:0}',
    ':where(:root:not([data-n19-safe])) [data-y],[data-y]:where(:root:not([data-n19-safe])){display:flex}',
    '',
  ].join('\n'));
  assert.equal(compileTheme('html[data-g] { & a { color: red; order: 1 } @media (min-width: 9px) { & b { top: 0 } } } ::selection { width: 0 }'), [
    ':is(html[data-g]) a{color:red}',
    ':where(:root:not([data-n19-safe])) :is(html[data-g]) a,:is(html[data-g]):where(:root:not([data-n19-safe])) a{order:1}',
    '@media (min-width:9px){:where(:root:not([data-n19-safe])) :is(html[data-g]) b,:is(html[data-g]):where(:root:not([data-n19-safe])) b{top:0}}',
    ':where(:root:not([data-n19-safe])) ::selection,:where(:root:not([data-n19-safe]))::selection{width:0}',
    '',
  ].join('\n'));
  assert.equal(compileTheme('html[data-g] .new { visibility: hidden; opacity: 0 } .old { visibility: visible; display: block }'), [
    'html[data-g]:where(:root:not([data-n19-bare])) .new{visibility:hidden}',
    'html[data-g] .new{opacity:0}',
    '.old{visibility:visible}',
    ':where(:root:not([data-n19-safe])) .old,.old:where(:root:not([data-n19-safe])){display:block}',
    '',
  ].join('\n'));
});

test('compiled stylesheets and :has() conditions in dist/themes are up to date with themes/', async () => {
  const root = pathToFileURL(`${process.cwd()}/`);
  const expected: string[] = [], withConditions: string[] = [];
  for (const file of readdirSync('themes').filter(name => name.endsWith('.css')).sort()) {
    const id = file.replace(/\.css$/, ''), record = newHasRecord();
    assert.equal(readFileSync(`dist/themes/${file}`, 'utf8'), compileTheme(await inlineFonts(readFileSync(`themes/${file}`, 'utf8'), root), record, makesElements(existsSync(`themes/${id}.js`) ? readFileSync(`themes/${id}.js`, 'utf8') : '')), `dist/themes/${file} is stale: run npm run build`);
    expected.push(file);
    if (!record.conditions.size) continue;
    assert.equal(readFileSync(`dist/themes/${id}.has.js`, 'utf8'), hasScript(record), `dist/themes/${id}.has.js is stale: run npm run build`);
    expected.push(`${id}.has.js`);
    withConditions.push(id);
  }
  assert.deepEqual(readdirSync('dist/themes').sort(), expected.sort());
  assert.deepEqual(JSON.parse(readFileSync('dist/has-themes.json', 'utf8')), withConditions);
  assert.deepEqual(themeFiles(rule('gmeet')).js.filter(file => file.endsWith('.has.js')), ['googleapps', 'gmeet'].filter(id => withConditions.includes(id)).map(id => `dist/themes/${id}.has.js`));
});

test('evidence files back every 2019 feature with a source and name what they hide', () => {
  for (const file of readdirSync('evidence').filter(name => name.endsWith('.json'))) {
    const evidence = JSON.parse(readFileSync(`evidence/${file}`, 'utf8'));
    const id = file.replace(/\.json$/, '');
    assert.ok(existsSync(`themes/${id}.css`), `${file}: no theme named ${id}`);
    assert.ok(Array.isArray(evidence.sources) && evidence.sources.length >= 1, `${file}: no sources`);
    assert.ok(Array.isArray(evidence.features) && evidence.features.length, `${file}: no features`);
    const sources = new Set(evidence.sources.map((source: { id: string }) => source.id));
    for (const feature of evidence.features) {
      assert.doesNotThrow(() => new RegExp(feature.match, 'i'), `${file}: bad match ${feature.match}`);
      assert.equal(typeof feature.in2019, 'boolean', `${file}: ${feature.match} has no in2019`);
      if (feature.in2019) assert.ok([].concat(feature.evidence || []).some((ref: string) => sources.has(ref) || /^https?:/.test(ref)), `${file}: ${feature.match} cites no 2019 source`);
    }
  }
});

test('docs and metadata describe the current release', () => {
  const version = JSON.parse(readFileSync('manifest.json', 'utf8')).version;
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  assert.equal(JSON.parse(readFileSync('package.json', 'utf8')).version, version);
  assert.equal(lock.version, version);
  assert.equal(lock.packages[''].version, version);
  assert.match(readFileSync('PRIVACY.md', 'utf8'), new RegExp(`Applies to net19 ${version.replace(/\./g, '\\.')}\\.`));
  const counted = `${THEMES.length} `;
  for (const file of ['PRIVACY.md', 'docs/ARCHITECTURE.md']) {
    const text = readFileSync(file, 'utf8');
    for (const [, count] of text.matchAll(/\b(\d{3}) (?:popular websites|sites|themes)\b/g)) assert.equal(`${count} `, counted, `${file}: ${count} themes`);
    for (const [, count] of text.matchAll(/\b(\d{3}) domains\b/g)) assert.equal(Number(count), JSON.parse(readFileSync('manifest.json', 'utf8')).host_permissions.length, `${file}: ${count} domains`);
  }
});

test('store name and summary stay within limits and name at most three sites', () => {
  const sites = [...new Set(THEMES.map(theme => theme.name.split(/ and | & /)[0]))].filter(name => name.length > 2);
  const manifest = JSON.parse(readFileSync('manifest.json', 'utf8'));
  assert.ok(!existsSync('_locales') && !manifest.default_locale, 'every store language gets its own description to keep clean, so the listing stays English-only');
  assert.ok(manifest.name.length <= 75 && manifest.description.length <= 132);
  for (const key of ['name', 'description']) {
    const named = sites.filter(site => manifest[key].includes(site));
    assert.ok(named.length <= 3, `${key} names ${named.join(', ')}`);
  }
});

test('open-licence fonts are bundled, so no theme asks a font service that could be avoided', () => {
  for (const file of readdirSync('themes').filter(name => name.endsWith('.css'))) {
    const css = readFileSync(`themes/${file}`, 'utf8');
    assert.ok(!/fonts\.(?:gstatic|googleapis)\.com/.test(css), `${file} loads from Google Fonts`);
    for (const [, name] of css.matchAll(/url\("fonts\/([^"]+)"\)/g)) assert.ok(existsSync(`fonts/${name}`), `${file}: fonts/${name} is missing`);
    assert.ok(!/url\("fonts\//.test(readFileSync(`dist/themes/${file}`, 'utf8')), `dist/themes/${file} was built without its fonts inlined`);
  }
});
