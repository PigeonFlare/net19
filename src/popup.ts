import type { PopupState, Settings } from './settings';

async function send<T>(type: string, extra: object = {}): Promise<T> {
  const response = await chrome.runtime.sendMessage({ type, ...extra });
  if (!response || response.error) throw new Error(response?.error || chrome.i18n.getMessage('actionError'));
  return response as T;
}

document.documentElement.lang = chrome.i18n.getMessage('@@ui_locale').replace('_', '-');
document.querySelector('.donate')!.textContent = chrome.i18n.getMessage('support');
const error = document.getElementById('error')!;
const power = document.getElementById('power') as HTMLInputElement;
const siteSwitch = document.getElementById('site-switch') as HTMLInputElement;
let settings: Settings;
let site: PopupState['site'];
let tabId: number | undefined;

const siteEnabled = (config: Settings) => !!site && !site.blocked.some(h => config.disabledHosts.includes(h)) && !config.pausedSites.includes(site.key);
function paint(): void {
  power.disabled = false;
  power.checked = settings.enabled;
  siteSwitch.checked = siteEnabled(settings);
  siteSwitch.disabled = !settings.enabled;
}
const themedHere = (config: Settings) => config.enabled && siteEnabled(config);
async function save(patch: Partial<Settings>): Promise<void> {
  const before = themedHere(settings);
  power.disabled = siteSwitch.disabled = true;
  error.hidden = true;
  try {
    settings = await send<Settings>('SETTINGS', { patch });
  } catch {
    error.textContent = chrome.i18n.getMessage('saveError');
    error.hidden = false;
    return;
  } finally {
    paint();
  }
  if (tabId !== undefined && themedHere(settings) !== before) {
    try { await chrome.tabs.reload(tabId); }
    catch {
      error.textContent = chrome.i18n.getMessage('reloadNotice');
      error.hidden = false;
    }
  }
}
power.addEventListener('change', () => { void save({ enabled: power.checked }); });
siteSwitch.addEventListener('change', () => {
  if (!site) return;
  const { key, blocked } = site;
  const pausedSites = settings.pausedSites.filter(s => s !== key);
  if (!siteSwitch.checked) pausedSites.push(key);
  void save({ disabledHosts: settings.disabledHosts.filter(host => !blocked.includes(host)), pausedSites });
});

const isWeb = (tab?: chrome.tabs.Tab) => !!tab?.url && /^https?:/.test(tab.url);
async function siteTab(): Promise<chrome.tabs.Tab | undefined> {
  const self = await chrome.tabs.getCurrent().catch(() => undefined);
  if (!self) return (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  if (self.openerTabId !== undefined) {
    const opener = await chrome.tabs.get(self.openerTabId).catch(() => undefined);
    if (isWeb(opener)) return opener;
  }
  const others = (await chrome.tabs.query({ windowId: self.windowId })).filter(tab => tab.id !== self.id && isWeb(tab)) as Array<chrome.tabs.Tab & { lastAccessed?: number }>;
  return others.sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0))[0];
}

void (async () => {
  const tab = await siteTab().catch(() => undefined);
  let host = '';
  if (tab?.url && !tab.incognito && isWeb(tab)) {
    try { host = new URL(tab.url).hostname; } catch { }
  }
  ({ settings, site } = await send<PopupState>('STATE', { host }));
  if (site) {
    tabId = tab?.id;
    document.getElementById('site')!.textContent = site.key;
    siteSwitch.setAttribute('aria-label', site.name);
    document.getElementById('site-row')!.hidden = false;
  }
  paint();
})().catch(() => {
  error.textContent = chrome.i18n.getMessage('loadError');
  error.hidden = false;
});
