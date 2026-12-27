import { chromium } from '@playwright/test';

export async function auditBrowser(extension, colorScheme, viewport = { width: 1280, height: 860 }) {
  const args = extension ? [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`] : ['--disable-extensions'];
  if (process.env.HTTPS_PROXY) args.push(`--proxy-server=${process.env.HTTPS_PROXY}`);
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport, colorScheme, args,
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
  });
  if (!extension) return context;
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker', { timeout: 15000 });
    await worker.evaluate(async () => {
      for (let attempt = 0; attempt < 75; attempt++) {
        const scripts = await chrome.scripting.getRegisteredContentScripts({ ids: ['net19-watch'] });
        if (scripts.length) return;
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      throw new Error('net19 did not register its content scripts');
    });
    return context;
  } catch (error) {
    await context.close();
    throw error;
  }
}
