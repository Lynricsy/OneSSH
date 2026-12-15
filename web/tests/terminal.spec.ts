import { expect, test, type WebSocketRoute } from '@playwright/test'
import type { Host } from '../src/api/types'

// 同步输入下的粘贴：括号粘贴模式按每个目标会话各自的状态决定，而不是沿用源会话的
test('broadcast paste wraps bracketed paste per target session', async ({ page }) => {
  const defaults = { port: 22, username: 'root', auth_type: 'password' as const, monitor_enabled: false, archived: false, tags: [], created_at: 1 }
  const hosts: Host[] = [
    { ...defaults, id: 1, name: 'shell', addr: '192.0.2.1' },
    { ...defaults, id: 2, name: 'repl', addr: '192.0.2.2' },
  ]
  await page.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const shell: Record<string, unknown> = {
      '/api/v1/hosts': hosts,
      '/api/v1/account': { username: 'admin', password_source: 'env', password_changed_at: 0, store_enabled: true, sessions: [], logins: [], failed_24h: 0 },
      '/api/v1/system': { version: 'dev', public_url: '' },
      '/api/v1/geo': { hosts: [], origin: null },
      '/api/v1/geo/latency': [],
      '/api/v1/sftp/transfers': [],
    }
    if (request.method() === 'GET' && path in shell) return route.fulfill({ json: shell[path] })
    if (request.method() === 'GET' && path === '/api/v1/events') return route.fulfill({ status: 204, body: '' })
    await route.abort()
    throw new Error(`Unexpected fixture API: ${request.method()} ${path}`)
  })

  // 假终端：shell 一连上就开启括号粘贴（bash 5.1+ 的默认行为），repl 不开；记录各自收到的输入
  const inputs: Record<string, string[]> = { shell: [], repl: [] }
  await page.routeWebSocket(/\/api\/v1\/ws\/terminal/, (ws: WebSocketRoute) => {
    const host = new URL(ws.url()).searchParams.get('host') ?? ''
    ws.onMessage((message) => {
      const msg = JSON.parse(String(message)) as { type: string; data?: string }
      if (msg.type === 'input') inputs[host]?.push(msg.data ?? '')
    })
    ws.send(Buffer.from(host === 'shell' ? '\x1b[?2004h$ ' : '> '))
  })

  await page.goto('/terminal')
  await page.getByRole('button', { name: /shell root@/ }).click()
  await expect(page.getByText('shell · 已连接')).toBeVisible()
  await page.getByRole('button', { name: '新会话' }).click()
  await page.getByRole('menuitem', { name: /repl/ }).click()
  await expect(page.getByText('repl · 已连接')).toBeVisible()
  await page.getByRole('button', { name: '同步输入' }).click()

  // 焦点在 repl（源会话未开括号粘贴）里粘贴两行
  await page.locator('.onessh-term textarea').last().evaluate((el) => {
    const data = new DataTransfer()
    data.setData('text/plain', 'a\nb')
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })

  await expect.poll(() => inputs).toEqual({ shell: ['\x1b[200~a\rb\x1b[201~'], repl: ['a\rb'] })
})
