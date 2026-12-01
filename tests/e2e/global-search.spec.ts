import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, username = 'admin'): Promise<void> {
  await page.goto('/login', { waitUntil: 'networkidle' });
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill('Demo@2026');
  await page.getByRole('button', { name: /登录系统/ }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'));
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
}

test('顶部搜索：快捷键聚焦、结果分组、跳转订单与客户', async ({ page }) => {
  await login(page);
  const search = page.getByLabel('全局搜索');
  await expect(search).toBeVisible();

  // Ctrl+K 聚焦
  await page.keyboard.press('Control+K');
  await expect(search).toBeFocused();

  // 订单结果
  await search.fill('SO-DEMO');
  const panel = page.getByRole('listbox', { name: '搜索结果' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('.global-search-item')).not.toHaveCount(0);
  const firstOrder = panel.locator('.global-search-item').first();
  const orderText = (await firstOrder.innerText()).trim();
  await firstOrder.click();
  await page.waitForURL(/\/admin\/orders\/[A-Za-z0-9-]+$/);
  await expect(page.locator('.order-head-title')).toContainText(/SO-/);

  // 客户结果跳转基础数据
  await page.goto('/admin', { waitUntil: 'networkidle' });
  await page.keyboard.press('Control+K');
  await search.fill('CUS-001');
  await expect(panel).toBeVisible();
  await panel.locator('.global-search-label', { hasText: '客户' }).waitFor();
  await panel.locator('.global-search-item').first().click();
  await page.waitForURL(/\/admin\/master\?tab=customers/);
  await expect(page).toHaveURL(/q=/);

  // 无结果提示
  await page.keyboard.press('Control+K');
  await search.fill('不存在的关键词 ZZ');
  await expect(panel).toContainText('没有找到');
  expect(orderText.length).toBeGreaterThan(0);
});

test('搜索框可把关键词带到订单列表', async ({ page }) => {
  await login(page);
  await page.getByLabel('全局搜索').fill('SO-DEMO');
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: '在订单列表中查看全部' }).click();
  await page.waitForURL(/\/admin\/orders\?keyword=/);
  await expect(page.locator('.filter-search input')).toHaveValue('SO-DEMO');
  await expect(page.locator('.data-table tbody tr').first()).toBeVisible();
});