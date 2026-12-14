import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockApi } from './fixtures/api'

/**
 * 截图巡检：每条路由 × 三种组合各截一张整页图（产物，不做快照比对），
 * 并断言无未模拟请求、无运行时错误；已迁移到新设计的路由额外检查横向溢出与 axe 对比度/点击尺寸。
 */

type RouteSpec = { name: string; path: string; ready?: (page: Page) => Locator }

const byText = (text: string) => (page: Page) => page.getByText(text, { exact: true }).first()
const byButton = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true }).first()

const SETTINGS_TABS = ['security', 'sessions', 'logins', 'prefs', 'runtime', 'about'] as const

const ROUTES: RouteSpec[] = [
  { name: 'dashboard', path: '/' },
  { name: 'map', path: '/map' },
  { name: 'hosts', path: '/hosts' },
  { name: 'keys', path: '/keys' },
  { name: 'tokens', path: '/tokens' },
  { name: 'terminal', path: '/terminal', ready: byText('选择一台服务器开始') },
  { name: 'files', path: '/files?host=1&path=/srv/app' },
  { name: 'jobs', path: '/jobs' },
  { name: 'activity', path: '/activity' },
  { name: 'metrics', path: '/metrics?host=1' },
  { name: 'memories', path: '/memories' },
  ...SETTINGS_TABS.map((tab) => ({ name: `settings-${tab}`, path: `/settings?tab=${tab}` })),
  { name: 'login', path: '/login', ready: byButton('进入控制台') },
  { name: 'oauth', path: '/oauth/authorize?client_id=demo', ready: byButton('允许访问') },
  { name: 'not-found', path: '/no-such-page', ready: byButton('返回概览') },
  { name: 'ui', path: '/__ui', ready: (page) => page.locator('h1').first() },
]

const COMBOS = [
  { name: 'light@1440x900', theme: 'light', viewport: { width: 1440, height: 900 } },
  { name: 'dark@1440x900', theme: 'dark', viewport: { width: 1440, height: 900 } },
  { name: 'light@390x844', theme: 'light', viewport: { width: 390, height: 844 } },
] as const

/** 已迁移到新设计的路由名（含状态截图名）；Step 11 删除，届时对全部路由断言 */
const MIGRATED = new Set<string>([
  'ui',
  'state-host-dialog',
  'state-command-palette',
  'state-mobile-drawer',
  'settings-security',
  'settings-sessions',
  'settings-logins',
  'settings-prefs',
  'settings-runtime',
  'settings-about',
  'login',
  'oauth',
  'not-found',
  'activity',
  'jobs',
  'memories',
  'hosts',
  'keys',
  'tokens',
  'dashboard',
  'metrics',
  'map',
  'files',
  'terminal',
  // 迁移中自查：VISUAL_MIGRATED=hosts,keys 临时把这些路由纳入断言，不必改本文件
  ...(process.env.VISUAL_MIGRATED ?? '').split(',').filter(Boolean),
])

test.describe.configure({ mode: 'parallel' })

async function open(page: Page, theme: string, path: string) {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript((value) => window.localStorage.setItem('onessh-theme', value), theme)
  const api = await mockApi(page)
  await page.goto(path)
  return { errors, api }
}

/** scope：只扫描该选择器内的元素（状态截图只检查浮层本身，背后的页面由各自路由负责） */
async function assertMigrated(page: Page, scope?: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow, '页面出现横向溢出').toBeLessThanOrEqual(0)
  const builder = new AxeBuilder({ page })
  if (scope) builder.include(scope)
  const result = await builder
    .withRules(['color-contrast', 'target-size'])
    .exclude('.term-pane')
    .exclude('.cm-editor')
    .analyze()
  const summary = result.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} — ${n.failureSummary ?? ''}`))
  expect(summary, 'axe 违规').toEqual([])
}

for (const combo of COMBOS) {
  test.describe(combo.name, () => {
    test.use({ viewport: combo.viewport })

    for (const route of ROUTES) {
      test(route.name, async ({ page }) => {
        const { errors, api } = await open(page, combo.theme, route.path)
        const ready = route.ready ? route.ready(page) : page.locator('#main h1').first()
        await expect(ready).toBeVisible()
        await page.screenshot({ path: `test-results/visual/${combo.name}/${route.name}.png`, fullPage: true })
        expect(api.unmocked, '未模拟的 API 请求').toEqual([])
        expect(errors, '页面运行时错误').toEqual([])
        if (MIGRATED.has(route.name)) await assertMigrated(page)
      })
    }
  })
}

test.describe('states', () => {
  test('host dialog', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const { errors, api } = await open(page, 'light', '/hosts')
    await page.getByRole('button', { name: '添加主机' }).first().click()
    // 等淡入结束再截图与扫描：半透明阶段的对比度没有意义
    await expect(page.getByRole('dialog')).toHaveCSS('opacity', '1')
    await page.screenshot({ path: 'test-results/visual/light@1440x900/state-host-dialog.png' })
    expect(api.unmocked).toEqual([])
    expect(errors).toEqual([])
    if (MIGRATED.has('state-host-dialog')) await assertMigrated(page, '[role="dialog"]')
  })

  test('command palette', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    const { errors, api } = await open(page, 'light', '/hosts')
    await expect(page.locator('#main h1').first()).toBeVisible()
    await page.keyboard.press('Control+K')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.screenshot({ path: 'test-results/visual/light@1440x900/state-command-palette.png' })
    expect(api.unmocked).toEqual([])
    expect(errors).toEqual([])
    if (MIGRATED.has('state-command-palette')) await assertMigrated(page, '[role="dialog"]')
  })

  test('mobile drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    const { errors, api } = await open(page, 'light', '/hosts')
    await page.getByRole('button', { name: '打开导航' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.screenshot({ path: 'test-results/visual/light@390x844/state-mobile-drawer.png' })
    expect(api.unmocked).toEqual([])
    expect(errors).toEqual([])
    if (MIGRATED.has('state-mobile-drawer')) await assertMigrated(page, '[role="dialog"]')
  })
})
