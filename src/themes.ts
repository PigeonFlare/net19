import themesWithConditions from '../dist/has-themes.json';

export type HandmadeTheme = {
  id: string;
  name: string;
  domains: string[];
  matches?: string[];
  exclude?: string[];
  query?: { pattern: string; params: Array<[string, string]> };
  extends?: string;
  frames?: boolean;
};

const WITH_CONDITIONS = new Set<string>(themesWithConditions);
const conditionFiles = (...ids: string[]): string[] => ids.filter(id => WITH_CONDITIONS.has(id)).map(id => `dist/themes/${id}.has.js`);

export function themeFiles(theme: HandmadeTheme): { css: string[]; js: string[] } {
  const base = theme.extends;
  return {
    css: base ? [`dist/themes/${base}.css`, `dist/themes/${theme.id}.css`] : [`dist/themes/${theme.id}.css`],
    js: ['dist/runtime.js', `themes/${base ?? theme.id}.js`, ...conditionFiles(...base ? [base, theme.id] : [theme.id]), 'dist/content.js'],
  };
}

const endings = (name: string, list: string): string[] => list.split(' ').map(ending => `${name}.${ending}`);
const GOOGLE_REGIONS = endings('google',
  'ad ae com.af com.ag al am co.ao com.ar as at com.au az ba com.bd be bf bg com.bh bi bj com.bn com.bo com.br bs bt co.bw by com.bz ca cd cf ' +
  'cg ch ci co.ck cl cm cn com.co co.cr com.cu cv com.cy cz de dj dk dm com.do dz com.ec ee com.eg es com.et fi com.fj fm fr ga ge gg com.gh ' +
  'com.gi gl gm gr com.gt gy com.hk hn hr ht hu co.id ie co.il im co.in iq is it je com.jm jo co.jp co.ke com.kh ki kg co.kr com.kw kz la ' +
  'com.lb li lk co.ls lt lu lv com.ly co.ma md me mg mk ml com.mm mn com.mt mu mv mw com.mx com.my co.mz com.na com.ng com.ni ne nl no com.np ' +
  'nr nu co.nz com.om com.pa com.pe com.pg com.ph com.pk pl pn com.pr ps pt com.py com.qa ro ru rw com.sa com.sb sc se com.sg sh si sk com.sl ' +
  'sn so sm sr st com.sv td tg co.th com.tj tl tm tn to com.tr tt com.tw co.tz com.ua co.ug co.uk com.uy co.uz com.vc co.ve co.vi com.vn vu ws ' +
  'rs co.za co.zm co.zw cat');
const GOOGLE_HOSTS = ['google.com', ...GOOGLE_REGIONS];
const onGoogle = (domains: string[], path: string) => domains.flatMap(domain => [`*://www.${domain}${path}`, `*://${domain}${path}`]);

const GOOGLE_SEARCH = ['/', '/?*', '/search*', '/webhp*', '/imghp*'].flatMap(path => onGoogle(GOOGLE_HOSTS, path));

const GOOGLE_APPS: Record<string, string[]> = {
  gmaps: [...onGoogle(GOOGLE_HOSTS, '/maps*'), '*://maps.google.com/*'],
  gcalendar: ['*://calendar.google.com/*'],
  gcontacts: ['*://contacts.google.com/*'],
  gphotos: ['*://photos.google.com/*'],
  gplay: ['*://play.google.com/*'],
  gmeet: ['*://meet.google.com/*'],
  gtranslate: ['*://translate.google.com/*'],
  gkeep: ['*://keep.google.com/*'],
  gclassroom: ['*://classroom.google.com/*'],
  gchat: ['*://chat.google.com/*'],
  gaccount: ['*://myaccount.google.com/*'],
  gfinance: ['*://www.google.com/finance*', '*://google.com/finance*'],
  glauncher: ['*://ogs.google.com/*widget/app*'],
};

export const THEMES: HandmadeTheme[] = [
  { id: 'google', name: 'Google', domains: GOOGLE_HOSTS, matches: GOOGLE_SEARCH },
  { id: 'gmail', name: 'Gmail', domains: ['google.com'], matches: ['*://mail.google.com/*'] },
  { id: 'gdrive', name: 'Google Drive and Docs', domains: ['google.com'], matches: ['*://drive.google.com/*', '*://docs.google.com/*'] },
  { id: 'gnews', name: 'Google News', domains: ['google.com'], matches: ['*://news.google.com/*'] },
  { id: 'googleapps', name: 'Google', domains: [...GOOGLE_HOSTS, 'about.google', 'blog.google', 'store.google'],
    matches: ['*://*.google.com/*', '*://google.com/*', ...onGoogle(GOOGLE_REGIONS, '/*'), '*://about.google/*', '*://blog.google/*', '*://store.google/*', '*://*.store.google/*'],
    exclude: [...GOOGLE_SEARCH, '*://mail.google.com/*', '*://drive.google.com/*', '*://docs.google.com/*', '*://news.google.com/*', ...Object.values(GOOGLE_APPS).flat()] },
  ...Object.entries(GOOGLE_APPS).map(([id, matches]): HandmadeTheme => ({ id, name: 'Google', domains: id === 'gmaps' ? GOOGLE_HOSTS : ['google.com'], matches, extends: 'googleapps', ...(id === 'glauncher' ? { frames: true } : {}) })),
  { id: 'youtube', name: 'YouTube', domains: ['youtube.com'] },
  { id: 'wikipedia', name: 'Wikipedia', domains: ['wikipedia.org'],
    query: { pattern: '^https://[a-z-]+\\.wikipedia\\.org/wiki/[^?#]*(#.*)?$', params: [['useskin', 'vector']] } },
  { id: 'reddit', name: 'Reddit', domains: ['reddit.com'], matches: ['*://old.reddit.com/*'] },
  { id: 'shreddit', name: 'Reddit', domains: ['reddit.com'], matches: ['*://www.reddit.com/*', '*://reddit.com/*', '*://new.reddit.com/*', '*://sh.reddit.com/*', '*://np.reddit.com/*'] },
  { id: 'github', name: 'GitHub', domains: ['github.com'] },
  { id: 'yahoo', name: 'Yahoo', domains: ['yahoo.com'] },
  { id: 'twitch', name: 'Twitch', domains: ['twitch.tv'] },
  { id: 'amazon', name: 'Amazon', domains: endings('amazon', 'com co.uk de co.jp in ca com.mx com.br fr es it nl com.au sg ae sa se pl com.tr com.be eg ie') },
  { id: 'ebay', name: 'eBay', domains: endings('ebay', 'com co.uk de fr it es ca com.au at ch ie nl be pl com.sg com.hk com.my ph') },
  { id: 'bing', name: 'Bing', domains: ['bing.com'] },
  { id: 'duckduckgo', name: 'DuckDuckGo', domains: ['duckduckgo.com'] },
  { id: 'stackoverflow', name: 'Stack Overflow', domains: ['stackoverflow.com'] },
  { id: 'cnn', name: 'CNN', domains: ['cnn.com'] },
  { id: 'medium', name: 'Medium', domains: ['medium.com'] },
  { id: 'substack', name: 'Substack', domains: ['substack.com'] },
  { id: 'imdb', name: 'IMDb', domains: ['imdb.com'] },
  { id: 'espn', name: 'ESPN', domains: ['espn.com'] },
  { id: 'facebook', name: 'Facebook', domains: ['facebook.com'] },
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'] },
  { id: 'twitter', name: 'Twitter', domains: ['x.com', 'twitter.com'] },
  { id: 'linkedin', name: 'LinkedIn', domains: ['linkedin.com'] },
  { id: 'yelp', name: 'Yelp', domains: endings('yelp', 'com ca co.uk com.au de fr es it ie at ch be nl co.nz com.sg com.hk co.jp com.br com.mx pl pt se dk no fi cz com.tr') },
  { id: 'discord', name: 'Discord', domains: ['discord.com'] },
  { id: 'telegram', name: 'Telegram', domains: ['telegram.org'], matches: ['*://web.telegram.org/*'] },
  { id: 'whatsapp', name: 'WhatsApp', domains: ['whatsapp.com'], matches: ['*://web.whatsapp.com/*'] },
  { id: 'tumblr', name: 'Tumblr', domains: ['tumblr.com'], matches: ['*://www.tumblr.com/*', '*://tumblr.com/*'] },
  { id: 'messenger', name: 'Messenger', domains: ['messenger.com'] },
  { id: 'apple', name: 'Apple', domains: ['apple.com'] },
  { id: 'fandom', name: 'Fandom', domains: ['fandom.com'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com'] },
  { id: 'merriamwebster', name: 'Merriam-Webster', domains: ['merriam-webster.com'] },
  { id: 'walmart', name: 'Walmart', domains: ['walmart.com'] },
  { id: 'tripadvisor', name: 'Tripadvisor', domains: endings('tripadvisor', 'com co.uk ca com.au de fr es it in ie co.nz com.sg com.my com.ph nl be at ch se dk no fi pt co com.br com.mx com.ar cl jp co.kr com.tw com.hk co.id co.za') },
  { id: 'weather', name: 'The Weather Channel', domains: ['weather.com'] },
  { id: 'spotify', name: 'Spotify', domains: ['spotify.com'] },
  { id: 'indeed', name: 'Indeed', domains: ['indeed.com'] },
  { id: 'nih', name: 'NIH / PubMed', domains: ['nih.gov'] },
  { id: 'clevelandclinic', name: 'Cleveland Clinic', domains: ['clevelandclinic.org'] },
  { id: 'accuweather', name: 'AccuWeather', domains: ['accuweather.com'] },
  { id: 'zillow', name: 'Zillow', domains: ['zillow.com'] },
  { id: 'quora', name: 'Quora', domains: ['quora.com'] },
  { id: 'britannica', name: 'Britannica', domains: ['britannica.com'] },
  { id: 'homedepot', name: 'The Home Depot', domains: ['homedepot.com'] },
  { id: 'nygov', name: 'NY.gov', domains: ['ny.gov'] },
  { id: 'microsoft', name: 'Microsoft', domains: ['microsoft.com'] },
  { id: 'mapquest', name: 'MapQuest', domains: ['mapquest.com'] },
  { id: 'target', name: 'Target', domains: ['target.com'] },
  { id: 'cambridge', name: 'Cambridge Dictionary', domains: ['cambridge.org'], matches: ['*://dictionary.cambridge.org/*'] },
  { id: 'mayoclinic', name: 'Mayo Clinic', domains: ['mayoclinic.org'] },
  { id: 'netflix', name: 'Netflix', domains: ['netflix.com'] },
  { id: 'foxnews', name: 'Fox News', domains: ['foxnews.com'] },
  { id: 'adobe', name: 'Adobe', domains: ['adobe.com'] },
  { id: 'rottentomatoes', name: 'Rotten Tomatoes', domains: ['rottentomatoes.com'] },
  { id: 'usps', name: 'USPS', domains: ['usps.com'] },
  { id: 'timeanddate', name: 'timeanddate.com', domains: ['timeanddate.com'] },
  { id: 'allrecipes', name: 'Allrecipes', domains: ['allrecipes.com'] },
  { id: 'etsy', name: 'Etsy', domains: ['etsy.com'] },
  { id: 'dictionary', name: 'Dictionary.com', domains: ['dictionary.com'] },
  { id: 'fedex', name: 'FedEx', domains: ['fedex.com'] },
  { id: 'lowes', name: "Lowe's", domains: ['lowes.com'] },
  { id: 'wunderground', name: 'Weather Underground', domains: ['wunderground.com'] },
  { id: 'costco', name: 'Costco', domains: endings('costco', 'com ca') },
  { id: 'weathergov', name: 'National Weather Service', domains: ['weather.gov'] },
  { id: 'craigslist', name: 'craigslist', domains: ['craigslist.org'] },
  { id: 'trustpilot', name: 'Trustpilot', domains: ['trustpilot.com'] },
  { id: 'canva', name: 'Canva', domains: ['canva.com'] },
  { id: 'ziprecruiter', name: 'ZipRecruiter', domains: ['ziprecruiter.com'] },
  { id: 'genius', name: 'Genius', domains: ['genius.com'] },
  { id: 'gettyimages', name: 'Getty Images', domains: endings('gettyimages', 'com co.uk ca com.au de fr es it in ie nl be at ch se dk no fi co.jp com.mx com.br ae co.nz pt') },
  { id: 'realtor', name: 'realtor.com', domains: ['realtor.com'] },
  { id: 'nycgov', name: 'NYC.gov', domains: ['nyc.gov'] },
  { id: 'expedia', name: 'Expedia', domains: endings('expedia', 'com co.uk ca de fr es it com.au co.in ie co.nz nl be at ch se dk no fi mx com.br co.jp co.kr com.sg com.hk com.my com.ph co.th com.tw com.ar') },
  { id: 'shutterstock', name: 'Shutterstock', domains: ['shutterstock.com'] },
  { id: 'nfl', name: 'NFL', domains: ['nfl.com'] },
  { id: 'collins', name: 'Collins Dictionary', domains: ['collinsdictionary.com'] },
  { id: 'mlb', name: 'MLB', domains: ['mlb.com'] },
  { id: 'ubereats', name: 'Uber Eats', domains: ['ubereats.com'] },
  { id: 'bbc', name: 'BBC', domains: ['bbc.com', 'bbc.co.uk'] },
  { id: 'healthline', name: 'Healthline', domains: ['healthline.com'] },
  { id: 'kbb', name: 'Kelley Blue Book', domains: ['kbb.com'] },
  { id: 'stanford', name: 'Stanford', domains: ['stanford.edu'], matches: ['*://www.stanford.edu/*'] },
  { id: 'cvs', name: 'CVS', domains: ['cvs.com'] },
  { id: 'bestbuy', name: 'Best Buy', domains: ['bestbuy.com'] },
  { id: 'oanda', name: 'OANDA', domains: ['oanda.com'] },
  { id: 'uga', name: 'University of Georgia', domains: ['uga.edu'], matches: ['*://www.uga.edu/*'] },
  { id: 'nypost', name: 'New York Post', domains: ['nypost.com'] },
  { id: 'aa', name: 'American Airlines', domains: ['aa.com'] },
  { id: 'ytblog', name: 'YouTube Official Blog', domains: ['blog.youtube'] },
  { id: 'openai', name: 'OpenAI', domains: ['openai.com'] },
  { id: 'walgreens', name: 'Walgreens', domains: ['walgreens.com'] },
  { id: 'gocom', name: 'ABC', domains: ['go.com', 'abcnews.com', 'abc.com'] },
  { id: 'usnews', name: 'U.S. News & World Report', domains: ['usnews.com'] },
  { id: 'cagov', name: 'CA.gov', domains: ['ca.gov'], matches: ['*://www.ca.gov/*'] },
  { id: 'booking', name: 'Booking.com', domains: ['booking.com'] },
  { id: 'istockphoto', name: 'iStock', domains: ['istockphoto.com'] },
  { id: 'washingtonpost', name: 'The Washington Post', domains: ['washingtonpost.com'] },
  { id: 'nbcnews', name: 'NBC News', domains: ['nbcnews.com'] },
  { id: 'cbsnews', name: 'CBS News', domains: ['cbsnews.com'] },
  { id: 'usatoday', name: 'USA Today', domains: ['usatoday.com'] },
  { id: 'wsj', name: 'The Wall Street Journal', domains: ['wsj.com'] },
  { id: 'apnews', name: 'AP News', domains: ['apnews.com'] },
  { id: 'reuters', name: 'Reuters', domains: ['reuters.com'] },
  { id: 'npr', name: 'NPR', domains: ['npr.org'] },
  { id: 'huffpost', name: 'HuffPost', domains: ['huffpost.com'] },
  { id: 'politico', name: 'Politico', domains: ['politico.com'] },
  { id: 'bloomberg', name: 'Bloomberg', domains: ['bloomberg.com'] },
  { id: 'businessinsider', name: 'Business Insider', domains: ['businessinsider.com'] },
  { id: 'theverge', name: 'The Verge', domains: ['theverge.com'] },
  { id: 'techcrunch', name: 'TechCrunch', domains: ['techcrunch.com'] },
  { id: 'latimes', name: 'Los Angeles Times', domains: ['latimes.com'] },
  { id: 'whatsappsite', name: 'WhatsApp', domains: ['whatsapp.com'], matches: ['*://www.whatsapp.com/*', '*://whatsapp.com/*', '*://faq.whatsapp.com/*', '*://business.whatsapp.com/*', '*://blog.whatsapp.com/*'] },
  { id: 'telegramsite', name: 'Telegram', domains: ['telegram.org'], matches: ['*://telegram.org/*', '*://*.telegram.org/*'], exclude: ['*://web.telegram.org/*'] },
  { id: 'wechat', name: 'WeChat', domains: ['wechat.com'], exclude: ['*://web.wechat.com/*'] },
  { id: 'viber', name: 'Viber', domains: ['viber.com'] },
  { id: 'line', name: 'LINE', domains: ['line.me'] },
  { id: 'yandex', name: 'Yandex', domains: ['yandex.ru', 'yandex.com', 'ya.ru'] },
  { id: 'yahoojp', name: 'Yahoo! JAPAN', domains: ['yahoo.co.jp'] },
  { id: 'seznam', name: 'Seznam.cz', domains: ['seznam.cz'] },
  { id: 'trendyol', name: 'Trendyol', domains: ['trendyol.com'] },
  { id: 'ozon', name: 'Ozon', domains: endings('ozon', 'ru kz by') },
  { id: 'wildberries', name: 'Wildberries', domains: endings('wildberries', 'ru by am kg uz ge') },
  { id: 'baidu', name: 'Baidu', domains: ['baidu.com'] },
  { id: 'namuwiki', name: 'Namuwiki', domains: ['namu.wiki'] },
  { id: 'handwiki', name: 'HandWiki', domains: ['handwiki.org'] },
  { id: 'tvtropes', name: 'TV Tropes', domains: ['tvtropes.org'] },
  { id: 'bulbapedia', name: 'Bulbapedia', domains: ['bulbagarden.net'], matches: ['*://bulbapedia.bulbagarden.net/*'],
    query: { pattern: '^https://bulbapedia\\.bulbagarden\\.net/wiki/[^?#]*(#.*)?$', params: [['useskin', 'monobook']] } },
  { id: 'wiktionary', name: 'Wiktionary', domains: ['wiktionary.org'],
    query: { pattern: '^https://[a-z-]+\\.wiktionary\\.org/wiki/[^?#]*(#.*)?$', params: [['useskin', 'vector']] } },
  { id: 'wikivoyage', name: 'Wikivoyage', domains: ['wikivoyage.org'],
    query: { pattern: '^https://[a-z-]+\\.wikivoyage\\.org/wiki/[^?#]*(#.*)?$', params: [['useskin', 'vector']] } },
  { id: 'commons', name: 'Wikimedia Commons', domains: ['wikimedia.org'], matches: ['*://commons.wikimedia.org/*'],
    query: { pattern: '^https://commons\\.wikimedia\\.org/wiki/[^?#]*(#.*)?$', params: [['useskin', 'vector']] } },
  { id: 'miraheze', name: 'Miraheze', domains: ['miraheze.org'],
    query: { pattern: '^https://meta\\.miraheze\\.org/wiki/[^?#]*(#.*)?$', params: [['useskin', 'vector']] } },
  { id: 'localwiki', name: 'LocalWiki', domains: ['localwiki.org'] },
  { id: 'steam', name: 'Steam', domains: ['steampowered.com', 'steamcommunity.com'] },
  { id: 'itchio', name: 'itch.io', domains: ['itch.io'] },
  { id: 'poki', name: 'Poki', domains: ['poki.com'] },
  { id: 'xbox', name: 'Xbox', domains: ['xbox.com'] },
  { id: 'chess', name: 'Chess.com', domains: ['chess.com'] },
  { id: 'roblox', name: 'Roblox', domains: ['roblox.com'] },
  { id: 'aol', name: 'AOL', domains: ['aol.com', 'aol.co.uk', 'aol.ca'], matches: ['aol.com', 'aol.co.uk', 'aol.ca'].flatMap(domain => [`*://www.${domain}/*`, `*://${domain}/*`]) },
  { id: 'redfin', name: 'Redfin', domains: endings('redfin', 'com ca') },
  { id: 'ups', name: 'UPS', domains: ['ups.com'] },
  { id: 'mailru', name: 'Mail.ru', domains: ['mail.ru'], matches: ['*://mail.ru/*', '*://www.mail.ru/*'] },
  { id: 'qq', name: 'Tencent QQ.com', domains: ['qq.com'], matches: ['*://www.qq.com/*', '*://qq.com/*'] },
  { id: 'ign', name: 'IGN', domains: ['ign.com'] },
  { id: 'patreon', name: 'Patreon', domains: ['patreon.com'] },
  { id: 'givesendgo', name: 'GiveSendGo', domains: ['givesendgo.com'] },
  { id: 'fundrazr', name: 'FundRazr', domains: ['fundrazr.com'] },
  { id: 'freefunder', name: 'FreeFunder', domains: ['freefunder.com'] },
  { id: 'buymeacoffee', name: 'Buy Me a Coffee', domains: ['buymeacoffee.com'] },
  { id: 'kickstarter', name: 'Kickstarter', domains: ['kickstarter.com'] },
  { id: 'indiegogo', name: 'Indiegogo', domains: ['indiegogo.com'] },
  { id: 'givebutter', name: 'Givebutter', domains: ['givebutter.com'] },
  { id: 'donorbox', name: 'Donorbox', domains: ['donorbox.org'] },
];

export function themeMatches(theme: HandmadeTheme): string[] {
  return theme.matches ?? theme.domains.flatMap(domain => [`*://${domain}/*`, `*://*.${domain}/*`]);
}

const within = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);

export function themeCover(theme: HandmadeTheme, hostname: string): number {
  const host = hostname.toLowerCase();
  return Math.max(0, ...themeMatches(theme).map(pattern => {
    const site = pattern.split('/')[2] ?? '';
    return site === host ? 2 : site.startsWith('*.') && within(host, site.slice(2)) ? 1 : 0;
  }));
}

export function themeFor(hostname: string): HandmadeTheme | undefined {
  const host = hostname.toLowerCase();
  const found = THEMES.filter(theme => theme.domains.some(domain => within(host, domain)));
  return found.reduce<HandmadeTheme | undefined>((best, theme) => !best || themeCover(theme, host) > themeCover(best, host) ? theme : best, undefined);
}

export function themePaused(theme: HandmadeTheme, disabledHosts: string[]): boolean {
  return disabledHosts.some(host => theme.domains.some(domain => within(host, domain) || within(domain, host)));
}

export const siteKey = (hostname: string) => hostname.toLowerCase().replace(/^www\./, '');
export const siteMatches = (site: string) => [`*://${site}/*`, `*://www.${site}/*`];

export const SECTION = /^([a-z0-9.-]+)\/([a-z][a-z-]{0,23}|\*)( narrow)?$/;
export const OFF_MS = 3 * 24 * 60 * 60 * 1000;

export function safeMatches(key: string): string[] {
  const [, host, place] = SECTION.exec(key) ?? [];
  return [host, `www.${host}`].flatMap(site => place === '*' ? [`*://${site}/`, `*://${site}/?*`] : [`*://${site}/${place}`, `*://${site}/${place}/*`, `*://${site}/${place}?*`]);
}

export type FitRecord = { safe?: boolean; bare?: boolean; fits?: number; off?: boolean; since?: number };
const offFresh = (record: FitRecord | undefined, now: number) => typeof record?.since === 'number' && Math.abs(now - record.since) < OFF_MS;
export const offSections = (records: Record<string, FitRecord>, now: number) => Object.keys(records).filter(key => records[key]?.off && SECTION.test(key) && offFresh(records[key], now)).sort();
export const offStale = (records: Record<string, FitRecord>, now: number) => Object.keys(records).filter(key => records[key]?.off && !(SECTION.test(key) && offFresh(records[key], now)));

export function themeExcludes(theme: HandmadeTheme, pausedSites: string[], offKeys: string[] = []): string[] {
  return [...new Set([...(theme.exclude ?? []), ...pausedSites.filter(site => theme.domains.some(domain => within(site, domain))).flatMap(siteMatches),
    ...offKeys.filter(key => theme.domains.some(domain => within(SECTION.exec(key)![1], domain))).flatMap(safeMatches)])];
}

export const THEMED_DOMAINS = [...new Set(THEMES.flatMap(theme => theme.domains))];
