import { type Settings } from './settings';
import { siteKey, themeCover, themeFor, themePaused, type HandmadeTheme } from './themes';

type State = { settings: Settings };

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
let theme: HandmadeTheme | undefined;
let site = '';
let tabId: number | undefined;

function paint(): void {
  power.disabled = false;
  power.checked = settings.enabled;
  siteSwitch.checked = !!theme && !themePaused(theme, settings.disabledHosts) && !settings.pausedSites.includes(site);
  siteSwitch.disabled = !settings.enabled;
}
const themedHere = (config: Settings) => !!theme && config.enabled && !themePaused(theme, config.disabledHosts) && !config.pausedSites.includes(site);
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
  if (!theme) return;
  const current = theme;
  const pausedSites = settings.pausedSites.filter(s => s !== site);
  if (!siteSwitch.checked) pausedSites.push(site);
  void save({ disabledHosts: settings.disabledHosts.filter(host => !themePaused(current, [host])), pausedSites });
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
  const [state, tab] = await Promise.all([send<State>('STATE'), siteTab().catch(() => undefined)]);
  settings = state.settings;
  let host = '';
  try { if (tab?.url && !tab.incognito && /^https?:$/.test(new URL(tab.url).protocol)) host = new URL(tab.url).hostname; } catch { }
  theme = host ? themeFor(host) : undefined;
  if (theme && !themeCover(theme, host)) theme = undefined;
  if (theme) {
    site = siteKey(host);
    tabId = tab?.id;
    document.getElementById('site')!.textContent = site;
    siteSwitch.setAttribute('aria-label', theme.name);
    document.getElementById('site-row')!.hidden = false;
  }
  paint();
})().catch(() => {
  error.textContent = chrome.i18n.getMessage('loadError');
  error.hidden = false;
});
