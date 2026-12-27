import { settingsFrom, SETTINGS_KEY, type Settings } from './settings';
import { SECTION, THEMES, offSections, offStale, safeMatches, siteMatches, themeExcludes, themeFiles, themeFor, themeMatches, themePaused, type FitRecord, type HandmadeTheme } from './themes';
import { navigationRules } from './navigation';

let sync: Promise<unknown> = Promise.resolve();
let settingsWrites: Promise<unknown> = Promise.resolve();

async function settings(): Promise<Settings> {
  return settingsFrom((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY]);
}

function syncScripts(): Promise<unknown> {
  sync = sync.catch(() => undefined).then(async () => {
    const [config, registered] = await Promise.all([settings(), chrome.scripting.getRegisteredContentScripts()]);
    const active = (theme: HandmadeTheme) => config.enabled && !themePaused(theme, config.disabledHosts);
    const oldRules = await chrome.declarativeNetRequest.getDynamicRules();
    const rules = navigationRules(config);
    if (canonical(oldRules) !== canonical(rules)) await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: oldRules.map(rule => rule.id), addRules: rules });
    const records = await fitRecords();
    const off = offSections(records, Date.now());
    const desired: chrome.scripting.RegisteredContentScript[] = THEMES.filter(active).map(theme => ({
      id: `net19-theme-${theme.id}`, matches: themeMatches(theme), ...exclude(themeExcludes(theme, config.pausedSites, off)), ...themeFiles(theme), runAt: 'document_start', allFrames: !!theme.frames, persistAcrossSessions: true }));
    const paused = [...new Set([...config.pausedSites.flatMap(siteMatches), ...off.flatMap(safeMatches)])].sort();
    const watched = [...new Set(THEMES.filter(active).flatMap(themeMatches))].sort();
    if (watched.length) desired.push({ id: 'net19-watch', matches: watched, ...exclude(paused), js: ['dist/main.js'], world: 'MAIN', runAt: 'document_start', persistAcrossSessions: true });
    await reconcile(registered.filter(script => script.id.startsWith('net19-') && !script.id.startsWith(SAFE_ID)), desired);
    await syncSafe(config, registered, records);
  });
  return sync;
}

const canonical = (value: unknown): string => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);

const exclude = (list: string[]) => list.length ? { excludeMatches: list } : {};

const SAFE_ID = 'net19-safe';
const FIT_KEY = 'net19-fit';

async function fitRecords(): Promise<Record<string, FitRecord>> {
  const records = ((await chrome.storage.local.get(FIT_KEY))[FIT_KEY] ?? {}) as Record<string, FitRecord>;
  const stale = offStale(records, Date.now());
  if (!stale.length) return records;
  const kept = Object.fromEntries(Object.entries(records).filter(([key]) => !stale.includes(key)));
  await chrome.storage.local.set({ [FIT_KEY]: kept });
  return kept;
}

async function syncSafe(config: Settings, registered: chrome.scripting.RegisteredContentScript[], records: Record<string, FitRecord>): Promise<void> {
  const keys = Object.keys(records).filter(key => {
    const theme = records[key]?.safe && SECTION.test(key) ? themeFor(SECTION.exec(key)![1]) : undefined;
    return config.enabled && theme && !themePaused(theme, config.disabledHosts);
  });
  const group = (narrow: boolean) => [...new Set(keys.filter(key => key.endsWith(' narrow') === narrow).flatMap(safeMatches))].sort();
  const desired: chrome.scripting.RegisteredContentScript[] = [[SAFE_ID, 'dist/safe.js', group(false)], [`${SAFE_ID}-narrow`, 'dist/safe-narrow.js', group(true)]]
    .filter(([, , matches]) => matches.length)
    .map(([id, file, matches]) => ({ id: id as string, js: [file as string], matches: matches as string[], ...exclude([...new Set(config.pausedSites.flatMap(siteMatches))].sort()), runAt: 'document_start', persistAcrossSessions: true }));
  await reconcile(registered.filter(script => script.id.startsWith(SAFE_ID)), desired);
}

type Script = chrome.scripting.RegisteredContentScript;
const shape = (s: Script) => JSON.stringify([[...s.matches ?? []].sort(), [...s.excludeMatches ?? []].sort(), s.css ?? [], s.js ?? [], !!s.allFrames, s.world ?? 'ISOLATED', s.runAt ?? 'document_idle']);

async function reconcile(current: Script[], desired: Script[]): Promise<void> {
  const now = new Map(current.map(s => [s.id, s]));
  const wanted = new Set(desired.map(s => s.id));
  const gone = current.filter(s => !wanted.has(s.id)).map(s => s.id);
  const changed = desired.filter(s => now.has(s.id) && shape(now.get(s.id)!) !== shape(s)).map(s => ({ ...s, excludeMatches: s.excludeMatches ?? [] }));
  const added = desired.filter(s => !now.has(s.id));
  if (gone.length) await chrome.scripting.unregisterContentScripts({ ids: gone });
  if (changed.length) await chrome.scripting.updateContentScripts(changed);
  if (added.length) await chrome.scripting.registerContentScripts(added);
}

async function cleanUp(): Promise<void> {
  const stored = await chrome.storage.local.get(null);
  const stale = Object.keys(stored).filter(key => key !== SETTINGS_KEY && key !== FIT_KEY);
  if (stale.length) await chrome.storage.local.remove(stale);
  await chrome.storage.session.clear();
  const session = await chrome.declarativeNetRequest.getSessionRules();
  if (session.length) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: session.map(rule => rule.id) });
}

function isPopup(sender: chrome.runtime.MessageSender): boolean {
  return sender.id === chrome.runtime.id && sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL('popup.html');
}

async function handle(message: unknown, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (!message || typeof message !== 'object' || !isPopup(sender)) throw new Error('Invalid sender');
  const m = message as { type?: string; patch?: Partial<Settings> };
  if (m.type === 'STATE') return { settings: await settings() };
  if (m.type === 'SETTINGS') {
    const change = settingsWrites.catch(() => undefined).then(async () => {
      const previous = await settings();
      const config = settingsFrom({ ...previous, ...m.patch });
      await chrome.storage.local.set({ [SETTINGS_KEY]: config });
      try {
        await syncScripts();
      } catch (error) {
        await chrome.storage.local.set({ [SETTINGS_KEY]: previous });
        await syncScripts();
        throw error;
      }
      return config;
    });
    settingsWrites = change;
    return change;
  }
  throw new Error('Unknown net19 action');
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  void handle(message, sender).then(respond, () => respond({ error: 'net19 could not complete this action.' }));
  return true;
});
chrome.runtime.onInstalled.addListener(({ reason }) => {
  const tidy = reason === 'install' || reason === 'update' ? cleanUp().then(() => chrome.storage.local.remove(FIT_KEY)).catch(() => undefined) : Promise.resolve();
  void tidy.then(syncScripts).catch(() => undefined);
});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[FIT_KEY]) void syncScripts().catch(() => undefined); });
chrome.runtime.onStartup.addListener(() => { void syncScripts().catch(() => undefined); });
void syncScripts().catch(() => undefined);
