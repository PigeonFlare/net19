globalThis.net19Theme = { later: /^(?:get (?:the )?app|download (?:the )?app|open (?:in|the) app|restack|restacks|chat|notes)$/i };
(() => {
  const sync = (attr, want) => {
    for (const el of document.querySelectorAll(`[${attr}]`)) if (!want.has(el)) el.removeAttribute(attr);
    for (const el of want) if (!el.hasAttribute(attr)) el.setAttribute(attr, '');
  };
  const parents = (selector, test) => new Set([...document.querySelectorAll(selector)].map(el => el.parentElement).filter(el => el && test(el)));
  const mark = () => {
    sync('data-n19-ppt', parents('[data-testid="post-preview-title"]', el => el.localName === 'div' || el.localName === 'span'));
    sync('data-n19-ufi', parents('.post-ufi.style-compressed', el => el.localName === 'div'));
    sync('data-n19-tabs-search', new Set([...document.querySelectorAll('button[aria-label="Search"]')].filter(el => el.parentElement?.matches(':has(> * [role="tablist"][aria-label="Tabs"])'))));
  };
  const run = () => {
    mark();
    if (globalThis.net19Lang?.() !== 'en') return;
    const later = document.querySelector('[data-testid="maybeLater"]');
    if (!later) return;
    net19.rename(later, 'No thanks', globalThis.net19Say?.('Let me read it first') || 'Let me read it first');
  };
  net19.watch(run);
})();
