const brokenFits = new Set(['unfit', 'overhidden', 'damaged', 'unthemed']);

export function fitVerdict({ themed, fit }, status, blocked) {
  const [verdict] = fit.split(' ');
  if (brokenFits.has(verdict)) return verdict;
  if (!status) return 'error';
  if (blocked || status >= 400) return 'blocked';
  if (!themed) return 'unthemed';
  return verdict || 'unchecked';
}

export function fitReport(results, scheme) {
  const broken = results.filter(r => brokenFits.has(r.verdict));
  const pending = results.filter(r => r.verdict !== 'fit' && !brokenFits.has(r.verdict));
  const passed = results.length - broken.length - pending.length;
  const summary = `${results.length} checked in ${scheme} mode. ${passed} fit, ${broken.length} broken, ${pending.length} unverified.`;
  const lines = [summary];
  for (const [title, group] of [['Stopped fitting', broken], ['Unverified', pending]]) {
    if (!group.length) continue;
    lines.push('', '### ' + title, '');
    for (const { id, url, verdict, fit } of group) {
      const detail = fit?.startsWith(verdict) ? fit : verdict;
      lines.push(`- **${id}** ${url} (${detail})`);
    }
  }
  return { summary, markdown: lines.join('\n') + '\n', broken, pending, complete: passed > 0 && passed === results.length };
}

export function menuCoverage(keys, withTheme, baseline) {
  const tested = result => result && !result.skipped && !result.error && !result.missing && !result.nav && typeof result.opened === 'boolean';
  const comparable = keys.filter(k => tested(withTheme[k]) && tested(baseline[k]) && !baseline[k].bad);
  return { tested: comparable.length, complete: comparable.length > 0 && comparable.length === keys.length };
}

export function gateChecks(findings, schemes, menus, blocked) {
  const both = ['light', 'dark'].every(s => schemes[s]?.complete);
  const status = (check, ran) => {
    const n = findings.filter(f => f.check === check).length;
    return { status: n ? 'fail' : blocked ? 'unreachable' : ran ? 'pass' : 'unverified', n };
  };
  return {
    A: status('A', both),
    B: status('B', both),
    C: status('C', menus),
    D: status('D', both && schemes.light.pixels && schemes.dark.pixels),
    E: status('E', false),
  };
}
