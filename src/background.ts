import { settingsFrom, SETTINGS_KEY, type PopupState, type Settings } from './settings';
import { SECTION, THEMES, offSections, offStale, safeMatches, siteKey, siteMatches, themeCover, themeExcludes, themeFiles, themeFor, themeMatches, themePaused, type FitRecord } from './themes';
import { navigationRules } from './navigation';

let sync: Promise<unknown> = Promise.resolve();
let settingsWrites: Promise<unknown> = Promise.resolve();

async function settings(): Promise<Settings> {
  return settingsFrom((await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY]);
}

function syncScripts(): Promise<unknown> {
  sync = sync.catch(() => undefined).then(async () => {
    const [stored, registered, oldRules] = await Promise.all([
      chrome.storage.local.get<{ [SETTINGS_KEY]?: unknown; [FIT_KEY]?: Record<string, FitRecord> }>([SETTINGS_KEY, FIT_KEY]),
      chrome.scripting.getRegisteredContentScripts(),
      chrome.declarativeNetRequest.getDynamicRules(),
    ]);
    const config = settingsFrom(stored[SETTINGS_KEY]);
    const active = config.enabled ? THEMES.filter(theme => !themePaused(theme, config.disabledHosts)) : [];
    const rules = navigationRules(config);
    if (canonical(oldRules) !== canonical(rules)) await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: oldRules.map(rule => rule.id), addRules: rules });
    const records = await fitRecords(stored[FIT_KEY] ?? {});
    const off = offSections(records, Date.now());
    const desired: Script[] = active.map(theme => ({
      id: `net19-theme-${theme.id}`, matches: themeMatches(theme), ...exclude(themeExcludes(theme, config.pausedSites, off)), ...themeFiles(theme), runAt: 'document_start', allFrames: !!theme.frames, persistAcrossSessions: true }));
    const paused = [...new Set(config.pausedSites.flatMap(siteMatches))].sort();
    const excluded = off.length ? [...new Set([...paused, ...off.flatMap(safeMatches)])].sort() : paused;
    const watched = [...new Set(desired.flatMap(script => script.matches!))].sort();
    if (watched.length) desired.push({ id: 'net19-watch', matches: watched, ...exclude(excluded), js: ['dist/main.js'], world: 'MAIN', runAt: 'document_start', persistAcrossSessions: true });
    desired.push(...safeScripts(config, records, paused));
    await reconcile(registered.filter(script => script.id.startsWith('net19-')), desired);
  });
  return sync;
}

const canonical = (value: unknown): string => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);

const exclude = (list: string[]) => list.length ? { excludeMatches: list } : {};

const SAFE_ID = 'net19-safe';
const FIT_KEY = 'net19-fit';

async function fitRecords(records: Record<string, FitRecord>): Promise<Record<string, FitRecord>> {
  const stale = new Set(offStale(records, Date.now()));
  if (!stale.size) return records;
  const kept = Object.fromEntries(Object.entries(records).filter(([key]) => !stale.has(key)));
  await chrome.storage.local.set({ [FIT_KEY]: kept });
  return kept;
}

function safeScripts(config: Settings, records: Record<string, FitRecord>, paused: string[]): Script[] {
  if (!config.enabled) return [];
  const groups = [new Set<string>(), new Set<string>()];
  for (const [key, record] of Object.entries(records)) {
    const match = record?.safe && SECTION.exec(key);
    if (!match) continue;
    const theme = themeFor(match[1]);
    if (!theme || themePaused(theme, config.disabledHosts)) continue;
    const group = groups[match[3] ? 1 : 0];
    for (const pattern of safeMatches(key)) group.add(pattern);
  }
  const scripts: Script[] = [];
  for (const [index, group] of groups.entries()) {
    if (!group.size) continue;
    const suffix = index ? '-narrow' : '';
    scripts.push({ id: SAFE_ID + suffix, js: [`dist/safe${suffix}.js`], matches: [...group].sort(), ...exclude(paused), runAt: 'document_start', persistAcrossSessions: true });
  }
  return scripts;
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
  const m = message as { type?: string; host?: string; patch?: Partial<Settings> };
  if (m.type === 'STATE') {
    const state: PopupState = { settings: await settings() };
    const host = typeof m.host === 'string' ? m.host : '';
    const theme = host && themeFor(host);
    if (theme && themeCover(theme, host)) {
      const blocked = state.settings.disabledHosts.filter(h => themePaused(theme, [h]));
      state.site = { key: siteKey(host), name: theme.name, blocked };
    }
    return state;
  }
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
  void handle(message, sender).then(respond, () => respond({ error: chrome.i18n.getMessage('actionError') }));
  return true;
});
chrome.runtime.onInstalled.addListener(({ reason }) => {
  const tidy = reason === 'install' || reason === 'update' ? cleanUp().then(() => chrome.storage.local.remove(FIT_KEY)).catch(() => undefined) : Promise.resolve();
  void tidy.then(syncScripts).catch(() => undefined);
});
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[FIT_KEY]) void syncScripts().catch(() => undefined); });
chrome.runtime.onStartup.addListener(() => { void syncScripts().catch(() => undefined); });
void syncScripts().catch(() => undefined);
