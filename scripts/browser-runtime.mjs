import { createRequire } from 'node:module';
import { existsSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);

export function browserRuntime() {
  const moduleCandidates = [process.env.PLAYWRIGHT_MODULE, 'playwright', 'C:/Users/lenovo/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'].filter(Boolean);
  let playwright;
  for (const candidate of moduleCandidates) {
    try { playwright = require(candidate); break; } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  }
  if (!playwright) throw new Error('浏览器检查需要 Playwright。可安装到开发环境，或设置 PLAYWRIGHT_MODULE 指向现有包。');
  const browserCandidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE];
  const roots = [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'ms-playwright'), 'C:/Users/lenovo/AppData/Local/ms-playwright'].filter(Boolean);
  for (const root of roots) {
    if (!existsSync(root)) continue;
    for (const folder of readdirSync(root).filter(name => /^chromium-\d+$/.test(name)).sort().reverse()) {
      browserCandidates.push(join(root, folder, 'chrome-win64/chrome.exe'));
    }
  }
  browserCandidates.push(playwright.chromium.executablePath());
  const executablePath = browserCandidates.find(candidate => candidate && existsSync(candidate));
  if (!executablePath) throw new Error('没有找到 Chromium。请安装 Playwright Chromium，或设置 PLAYWRIGHT_CHROMIUM_EXECUTABLE。');
  return { chromium: playwright.chromium, executablePath };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { chromium, executablePath } = browserRuntime();
  const browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<title>chat-ing browser check</title><main>ready</main>');
    console.log(JSON.stringify({ browserReady: (await page.title()) === 'chat-ing browser check' }));
  } finally { await browser.close(); }
}
