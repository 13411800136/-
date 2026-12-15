/*
 * 登录页视觉回归截图（人工检查用，不进入测试断言）
 * 用途：在 1440×900 / 1024×768 / 390×844 三种视口下截取 /login
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:8788';
const OUT = 'tests/evidence/ui';
const shots = [
  { name: 'login-auth-1440', width: 1440, height: 900 },
  { name: 'login-auth-1024', width: 1024, height: 768 },
  { name: 'login-auth-390', width: 390, height: 844 }
];

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });

for (const shot of shots) {
  const page = await browser.newPage({
    viewport: { width: shot.width, height: shot.height },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai'
  });
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await page.waitForSelector('.auth-card');
  await page.screenshot({ path: `${OUT}/${shot.name}.png`, fullPage: true });
  console.log(`saved ${OUT}/${shot.name}.png`);
  await page.close();
}

// 选中态与错误态各截一张，确认样式分支
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
const roles = page.locator('.auth-role');
if ((await roles.count()) > 2) await roles.nth(2).click();
await page.screenshot({ path: `${OUT}/login-auth-selected.png`, fullPage: true });
console.log(`saved ${OUT}/login-auth-selected.png`);

await page.fill('#login-username', 'admin');
await page.fill('#login-password', 'wrong-password-for-screenshot');
await page.click('.auth-submit');
await page.waitForSelector('.auth-flash', { timeout: 8000 });
await page.screenshot({ path: `${OUT}/login-auth-error.png`, fullPage: true });
console.log(`saved ${OUT}/login-auth-error.png`);

await browser.close();
