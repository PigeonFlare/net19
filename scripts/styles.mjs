import * as csstree from 'css-tree';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';

export const SAFE_ATTRIBUTE = 'data-n19-safe';
export const BARE_ATTRIBUTE = 'data-n19-bare';

const GEOMETRY = /^(?:display|position|top|right|bottom|left|inset(?:-.+)?|float|clear|(?:min-|max-)?(?:width|height|inline-size|block-size)|margin(?:-.+)?|padding(?:-.+)?|flex(?:-.+)?|grid(?:-.+)?|order|gap|row-gap|column-gap|columns|column-(?:count|width|span|fill)|justify-.+|align-.+|place-.+|overflow(?:-.+)?|transform(?:-.+)?|translate|rotate|scale|z-index|contain(?:-.+)?|aspect-ratio|zoom|box-sizing|white-space|-webkit-line-clamp|line-clamp|-webkit-box-orient|table-layout|resize|writing-mode|all)$/;

const unless = attribute => csstree.parse(`:where(:root:not([${attribute}]))`, { context: 'selector' }).children.first;
const GATES = { layout: unless(SAFE_ATTRIBUTE), hiding: unless(BARE_ATTRIBUTE) };
export const MADE_ATTRIBUTE = 'data-n19-made';
const MADE = csstree.parse(`:where([${MADE_ATTRIBUTE}],[${MADE_ATTRIBUTE}] *)`, { context: 'selector' }).children.first;
export const makesElements = script => /\b(?:createElement(?:NS)?|innerHTML|insertAdjacentHTML)\b/.test(script);

export const isLayout = (property, value) => {
  const name = property.toLowerCase();
  if (name.startsWith('--') || !GEOMETRY.test(name)) return false;
  return !(name === 'display' && /^none\s*$/i.test(value));
};

export const isHiding = (property, value) => {
  const name = property.toLowerCase();
  return (name === 'display' && /^none\s*$/i.test(value)) || (name === 'visibility' && /^(?:hidden|collapse)\s*$/i.test(value));
};
const kindOf = (property, value) => isLayout(property, value) ? 'layout' : isHiding(property, value) ? 'hiding' : 'plain';

export const HAS_ATTRIBUTE = 'data-n19-h';
const STRUCTURAL = new Set(['not', 'is', 'where', 'has', 'first-child', 'last-child', 'only-child', 'nth-child', 'nth-last-child',
  'first-of-type', 'last-of-type', 'only-of-type', 'nth-of-type', 'nth-last-of-type', 'empty', 'root']);
const LEGACY_PSEUDO_ELEMENT = /^(?:before|after|first-line|first-letter)$/;
const MAXIMUM_OF_ARGUMENTS = new Set(['is', 'not', 'has', 'matches', '-webkit-any']);

const addSpecificity = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const compareSpecificity = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const maxSpecificity = list => list.reduce((best, next) => compareSpecificity(next, best) > 0 ? next : best, [0, 0, 0]);
const argumentList = node => node.children?.first?.type === 'SelectorList' ? node.children.first : null;

export function specificity(node) {
  if (typeof node === 'string') node = csstree.parse(node, { context: 'selectorList' });
  switch (node.type) {
    case 'SelectorList': return maxSpecificity(node.children.toArray().map(specificity));
    case 'Selector': return node.children.toArray().reduce((sum, child) => addSpecificity(sum, specificity(child)), [0, 0, 0]);
    case 'IdSelector': return [1, 0, 0];
    case 'ClassSelector': case 'AttributeSelector': return [0, 1, 0];
    case 'TypeSelector': return /(?:^|\|)\*$/.test(node.name) ? [0, 0, 0] : [0, 0, 1];
    case 'PseudoElementSelector': return addSpecificity([0, 0, 1], argumentList(node) ? specificity(argumentList(node)) : [0, 0, 0]);
    case 'PseudoClassSelector': {
      const name = node.name.toLowerCase();
      if (LEGACY_PSEUDO_ELEMENT.test(name)) return [0, 0, 1];
      if (name === 'where') return [0, 0, 0];
      if (MAXIMUM_OF_ARGUMENTS.has(name)) return argumentList(node) ? specificity(argumentList(node)) : [0, 0, 0];
      const nth = node.children?.first;
      if (nth?.type === 'Nth' && nth.selector) return addSpecificity([0, 1, 0], specificity(nth.selector));
      if (argumentList(node)) return addSpecificity([0, 1, 0], specificity(argumentList(node)));
      return [0, 1, 0];
    }
    default: return [0, 0, 0];
  }
}

const NEVER = 'n19-never';
export function neverMatching([ids, classes, types]) {
  return `#${NEVER}`.repeat(ids) + `.${NEVER}`.repeat(classes) + `:not(${NEVER})`.repeat(types) + ':not(*)';
}

const marker = token => `[${HAS_ATTRIBUTE}~="${token}"]`;
function markerFor(token, wanted, inWhere) {
  if (inWhere || compareSpecificity(wanted, [0, 1, 0]) === 0) return marker(token);
  if (compareSpecificity(wanted, [0, 0, 0]) === 0) return `:where(${marker(token)})`;
  const own = compareSpecificity(wanted, [0, 1, 0]) > 0 ? marker(token) : `:where(${marker(token)})`;
  return `:is(${own},${neverMatching(wanted)})`;
}

const hasToken = (fixed, argument) => {
  const digest = createHash('sha256').update(`${fixed}\u0000${argument}`).digest();
  return digest.readUInt32BE(0).toString(36).padStart(7, '0').slice(-7);
};

const nestedSelectorLists = node => {
  const lists = [];
  if (node.type !== 'PseudoClassSelector' && node.type !== 'PseudoElementSelector') return lists;
  node.children?.forEach(child => {
    if (child.type === 'SelectorList') lists.push(child);
    else if (child.type === 'Nth' && child.selector) lists.push(child.selector);
  });
  return lists;
};

function structuralOnly(list) {
  let structural = true;
  csstree.walk(list, node => {
    if (node.type === 'PseudoElementSelector' || node.type === 'NestingSelector') structural = false;
    else if (node.type === 'PseudoClassSelector' && !STRUCTURAL.has(node.name.toLowerCase())) structural = false;
  });
  return structural;
}

function hasScope(list) {
  let scope = 'subtree';
  list.children.forEach(relative => {
    const first = relative.children.first;
    if (first?.type !== 'Combinator' || !/^[+~]$/.test(first.name)) return;
    const adjacentOnly = first.name === '+' && !relative.children.toArray().slice(1).some(node => node.type === 'Combinator' && /^[+~]$/.test(node.name));
    scope = adjacentOnly && scope !== 'siblings' ? 'next' : 'siblings';
  });
  const widens = selector => selector.children.some(node => node.type === 'Combinator') ||
    selector.children.some(node => node.type === 'PseudoClassSelector' && node.name.toLowerCase() === 'root');
  csstree.walk(list, node => {
    if (node.type === 'PseudoClassSelector' && node.name.toLowerCase() !== 'has')
      for (const inner of nestedSelectorLists(node)) if (inner.children.some(widens)) scope = 'document';
  });
  return scope;
}

function dependsOn(list) {
  const names = new Set();
  csstree.walk(list, node => {
    if (node.type === 'AttributeSelector') names.add(node.name.name.toLowerCase());
    else if (node.type === 'ClassSelector') names.add('class');
    else if (node.type === 'IdSelector') names.add('id');
  });
  return [...names].sort();
}

const isStatic = node => node.type === 'IdSelector' || node.type === 'ClassSelector' || node.type === 'AttributeSelector' ||
  (node.type === 'TypeSelector' && !/(?:^|\|)\*$/.test(node.name)) ||
  (node.type === 'PseudoClassSelector' && /^(?:is|where)$/i.test(node.name) && !!argumentList(node) &&
    argumentList(node).children.toArray().every(selector => !selector.children.isEmpty && selector.children.toArray().every(isStatic)));

export const newHasRecord = () => ({ conditions: new Map(), rewritten: new Map(), native: [] });

const SAME_ELEMENT = new Set(['is', 'not', 'where', 'matches']);
const ANCESTRY = new Set([' ', '>']);
const isContextStatic = node => isStatic(node) ||
  (node.type === 'PseudoClassSelector' && /^(?:is|where)$/i.test(node.name) && !!argumentList(node) &&
    argumentList(node).children.toArray().every(selector => !selector.children.isEmpty &&
      selector.children.toArray().every(part => part.type === 'Combinator' ? ANCESTRY.has(part.name) : isStatic(part))));

function staticContext(compounds, joints, index) {
  const chain = [];
  for (let j = index - 1; j >= 0 && ANCESTRY.has(joints[j + 1]); j--) {
    const fixed = compounds[j].map(item => item.data).filter(isContextStatic);
    chain.unshift(fixed.length ? fixed.map(part => csstree.generate(part)).join('') : '*', joints[j + 1]);
  }
  while (chain[0] === '*') chain.splice(0, 2);
  return chain.join('');
}

function rewriteList(list, record, inWhere, outer = [], outerContext = '', outerParent = false) {
  list.children.forEach(selector => {
    let compound = [];
    const compounds = [compound], joints = [null];
    selector.children.forEach((node, item) => {
      if (node.type === 'Combinator') { compounds.push(compound = []); joints.push(node.name); } else compound.push(item);
    });
    compounds.forEach((items, index) => {
      const own = items.map(item => item.data).filter(isStatic);
      const typed = own.some(node => node.type === 'TypeSelector');
      const subject = items === compound;
      const borrowed = subject ? outer.filter(node => !(typed && node.type === 'TypeSelector') && !own.some(mine => csstree.generate(mine) === csstree.generate(node))) : [];
      const fixed = [...own, ...borrowed].sort((a, b) => (b.type === 'TypeSelector') - (a.type === 'TypeSelector'));
      const ownContext = staticContext(compounds, joints, index);
      const context = ownContext || (subject ? outerContext : '');
      const parent = ownContext ? joints[index] === '>' && compounds[index - 1].some(item => isContextStatic(item.data)) : subject && outerParent;
      for (const item of items) {
        const node = item.data;
        if (node.type !== 'PseudoClassSelector') continue;
        const name = node.name.toLowerCase();
        if (name !== 'has') {
          for (const inner of nestedSelectorLists(node)) rewriteList(inner, record, inWhere || name === 'where', SAME_ELEMENT.has(name) ? fixed : [], SAME_ELEMENT.has(name) ? context : '', SAME_ELEMENT.has(name) && parent);
          continue;
        }
        const argument = argumentList(node);
        const fixedText = context + (fixed.length ? fixed.map(part => csstree.generate(part)).join('') : '*');
        const query = fixedText + csstree.generate({ type: 'Selector', children: new csstree.List().fromArray([node]) });
        const scope = argument && hasScope(argument);
        if (!argument || !(fixed.length || parent) || !structuralOnly(argument) || scope === 'document') { record.native.push(query); continue; }
        const token = hasToken(fixedText, csstree.generate(argument));
        record.conditions.set(token, { query, fixed: fixedText, scope,
          attributes: dependsOn(csstree.parse(query, { context: 'selector' })),
          context: context ? dependsOn(csstree.parse(context.replace(/[ >]$/, ''), { context: 'selector' })) : [] });
        item.data = { type: 'Raw', value: markerFor(token, specificity(argument), inWhere) };
      }
    });
  });
}

export function compileHas(selector, record = newHasRecord()) {
  if (!/:has\(/i.test(selector)) return selector;
  const list = csstree.parse(selector, { context: 'selectorList' });
  rewriteList(list, record, false);
  const compiled = csstree.generate(list);
  if (compiled !== selector) record.rewritten.set(selector, compiled);
  return compiled;
}

export function hasScript(record) {
  const entries = [...record.conditions].sort(([a], [b]) => a < b ? -1 : 1)
    .map(([token, { query, fixed, scope, attributes, context }]) => JSON.stringify([token, query, fixed, scope, attributes, context]));
  return entries.length ? `(globalThis.net19Has ??= []).push(\n${entries.join(',\n')});\n` : '';
}

function nestedIn(selector, parent) {
  if (!parent) return selector;
  const list = csstree.parse(selector, { context: 'selectorList' });
  list.children.forEach(complex => {
    let nested = false;
    csstree.walk(complex, { visit: 'NestingSelector', enter() { nested = true; } });
    if (nested) return;
    complex.children.prependData({ type: 'Combinator', name: ' ' });
    complex.children.prependData({ type: 'NestingSelector' });
  });
  const parentText = `:is(${parent})`;
  return csstree.generate(list).replace(/&/g, parentText);
}

function gate(selector, ungated) {
  const list = csstree.parse(selector, { context: 'selectorList' });
  const variants = [];
  list.children.forEach(complex => {
    const nodes = complex.children.toArray();
    const firstCombinator = nodes.findIndex(node => node.type === 'Combinator');
    const first = firstCombinator < 0 ? nodes : nodes.slice(0, firstCombinator);
    const type = first.find(node => node.type === 'TypeSelector')?.name.toLowerCase();
    const isRoot = type === 'html' || first.some(node => node.type === 'PseudoClassSelector' && node.name === 'root');
    const canBeRoot = isRoot || !type || type === '*';
    if (!isRoot) {
      const prefixed = csstree.clone(complex);
      prefixed.children.prependData({ type: 'Combinator', name: ' ' });
      prefixed.children.prependData(csstree.clone(ungated));
      variants.push(csstree.generate(prefixed));
    }
    if (canBeRoot) {
      const pseudoElement = first.findIndex(node => node.type === 'PseudoElementSelector');
      const at = pseudoElement < 0 ? first.length : pseudoElement;
      const appended = [...nodes.slice(0, at), csstree.clone(ungated), ...nodes.slice(at)];
      variants.push(appended.map(node => csstree.generate(node)).join(''));
    }
  });
  return variants.join(',');
}

function made(selector) {
  const list = csstree.parse(selector, { context: 'selectorList' });
  const variants = [];
  list.children.forEach(complex => {
    const nodes = complex.children.toArray();
    const start = nodes.findLastIndex(node => node.type === 'Combinator') + 1;
    const subject = nodes.slice(start);
    const isPseudoElement = node => node.type === 'PseudoElementSelector' || (node.type === 'PseudoClassSelector' && LEGACY_PSEUDO_ELEMENT.test(node.name));
    const type = subject.find(node => node.type === 'TypeSelector')?.name.toLowerCase();
    if (type === 'html' || type === 'body' || subject.some(node => node.type === 'PseudoClassSelector' && node.name === 'root')) return;
    if (subject.every(isPseudoElement)) return;
    const pseudo = subject.findIndex(isPseudoElement);
    const at = start + (pseudo < 0 ? subject.length : pseudo);
    variants.push([...nodes.slice(0, at), csstree.clone(MADE), ...nodes.slice(at)].map(node => csstree.generate(node)).join(''));
  });
  return variants.join(',');
}

function compileBlock(block, parent, out, record) {
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const selector = compileHas(parent, record);
    const text = list => list.map(d => `${d.property}:${d.value}${d.important ? '!important' : ''}`).join(';');
    const gated = {};
    for (let i = 0; i < run.length;) {
      const kind = kindOf(run[i].property, run[i].value);
      let end = i;
      while (end < run.length && kindOf(run[end].property, run[end].value) === kind) end++;
      out.push(`${kind === 'plain' ? selector : (gated[kind] ??= [gate(selector, GATES[kind]), kind === 'layout' && record.made ? made(selector) : ''].filter(Boolean).join(','))}{${text(run.slice(i, end))}}`);
      i = end;
    }
    run = [];
  };
  block.children.forEach(node => {
    if (node.type === 'Declaration') {
      if (!parent) throw new Error(`declaration outside a rule: ${node.property}`);
      run.push({ property: node.property, value: csstree.generate(node.value).trim(), important: node.important });
      return;
    }
    flush();
    if (node.type === 'Rule') compileBlock(node.block, nestedIn(csstree.generate(node.prelude), parent), out, record);
    else if (node.type === 'Atrule' && node.block && /^(?:media|supports|container|layer|scope)$/.test(node.name)) {
      const inner = [];
      compileBlock(node.block, parent, inner, record);
      if (inner.length) out.push(`@${node.name} ${node.prelude ? csstree.generate(node.prelude) : ''}{${inner.join('')}}`);
    } else if (node.type === 'Atrule') {
      if (parent) throw new Error(`@${node.name} inside a rule`);
      out.push(csstree.generate(node));
    } else throw new Error(`unparsed CSS near: ${csstree.generate(node).slice(0, 80)}`);
  });
  flush();
}

export function compileTheme(css, record = newHasRecord(), makes = false) {
  record.made = makes;
  const ast = csstree.parse(css, { parseValue: false, parseCustomProperty: false, parseAtrulePrelude: true,
    onParseError: error => { throw new Error(`${error.message} at line ${error.line}`); } });
  const out = [];
  compileBlock(ast, null, out, record);
  return out.join('\n') + '\n';
}

export function rootHasSelectors(css) {
  const found = [];
  const compounds = (selector) => { const out = [[]]; selector.children.forEach((n) => n.type === 'Combinator' ? out.push([]) : out.at(-1).push(n)); return out; };
  const isRoot = (compound, parentIsRoot) => {
    let anchored = false;
    for (const n of compound) {
      if (n.type === 'TypeSelector' && /^(?:html|body)$/i.test(n.name)) anchored = true;
      else if (n.type === 'PseudoClassSelector' && n.name === 'root') anchored = true;
      else if (n.type === 'NestingSelector') anchored = parentIsRoot;
      else if (!(n.type === 'PseudoClassSelector' && n.name === 'has') && n.type !== 'AttributeSelector' && n.type !== 'ClassSelector') return false;
    }
    return anchored;
  };
  const descends = (has) => has.children?.first?.children.some((arg) => arg.children.first?.type !== 'Combinator' || arg.children.first.name === ' ');
  const visit = (block, parentIsRoot) => block.children.forEach((node) => {
    if (node.type === 'Atrule' && node.block) return visit(node.block, parentIsRoot);
    if (node.type !== 'Rule' || node.prelude.type !== 'SelectorList') return;
    let ruleIsRoot = false;
    node.prelude.children.forEach((selector) => {
      const parts = compounds(selector);
      if (parts.length === 1 && isRoot(parts[0], parentIsRoot)) ruleIsRoot = true;
      for (const compound of parts) if (isRoot(compound, parentIsRoot) && compound.some(n => n.type === 'PseudoClassSelector' && n.name === 'has' && descends(n))) found.push(csstree.generate(selector));
    });
    visit(node.block, ruleIsRoot);
  });
  visit(csstree.parse(css, { parseValue: false, parseCustomProperty: false }), false);
  return found;
}

const BUNDLED_FONT = /url\("fonts\/([a-z0-9-]+\.woff2)"\)/g;
export async function inlineFonts(css, root) {
  const names = [...new Set([...css.matchAll(BUNDLED_FONT)].map(match => match[1]))];
  const data = new Map(await Promise.all(names.map(async name => [name, (await readFile(new URL(`fonts/${name}`, root))).toString('base64')])));
  return css.replace(BUNDLED_FONT, (_, name) => `url("data:font/woff2;base64,${data.get(name)}")`);
}

export async function buildStyles(root) {
  const source = new URL('themes/', root), target = new URL('dist/themes/', root);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const withConditions = [], rewritten = {}, tokens = new Map();
  for (const file of (await readdir(source)).filter(name => name.endsWith('.css')).sort()) {
    const id = file.replace(/\.css$/, ''), record = newHasRecord();
    try {
      const script = await readFile(new URL(`${id}.js`, source), 'utf8').catch(() => '');
      await writeFile(new URL(file, target), compileTheme(await inlineFonts(await readFile(new URL(file, source), 'utf8'), root), record, makesElements(script)));
    } catch (error) {
      throw new Error(`themes/${file}: ${error.message}`);
    }
    for (const [token, { query }] of record.conditions) {
      if (tokens.has(token) && tokens.get(token) !== query) throw new Error(`themes/${file}: ${token} names both ${tokens.get(token)} and ${query}`);
      tokens.set(token, query);
    }
    if (record.conditions.size) {
      await writeFile(new URL(`${id}.has.js`, target), hasScript(record));
      withConditions.push(id);
    }
    rewritten[id] = Object.fromEntries(record.rewritten);
  }
  await writeFile(new URL('dist/has-themes.json', root), JSON.stringify(withConditions) + '\n');
  await mkdir(new URL('artifacts/audit/', root), { recursive: true });
  await writeFile(new URL('artifacts/audit/has-map.json', root), JSON.stringify(rewritten, null, 1) + '\n');
}
