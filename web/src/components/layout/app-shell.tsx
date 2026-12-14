import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Outlet, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { logout } from '@/api/account'
import { useIdleLock } from '@/lib/idle-lock'
import { useHosts } from '@/api/queries'
import { LogoTile } from '@/components/brand/logo'
import { CommandPalette } from '@/components/command-palette'
import { Sheet } from '@/components/ui/sheet'
import { Spinner } from '@/components/ui/spinner'
import { MobileBar } from './mobile-bar'
import { Brand, NavList, Sidebar, SidebarFooter } from './sidebar'

const SIDEBAR_KEY = 'onessh-sidebar'

export function AppShell() {
  const hosts = useHosts()
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === 'collapsed')
  const [navOpen, setNavOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const navigate = useNavigate()
  const qc = useQueryClient()
  const onIdle = useCallback(() => {
    void logout().then(() => {
      qc.clear()
      navigate('/login', { replace: true, state: { from: window.location.pathname + window.location.search } })
      toast.info('长时间没有操作，已自动退出登录')
    })
  }, [navigate, qc])
  useIdleLock(onIdle)

  // Ctrl/⌘ + K 唤起快速跳转。终端页让出这个组合键：shell 里 Ctrl+K 是「删到行尾」
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return
      if (window.location.pathname.startsWith('/terminal')) return
      event.preventDefault()
      setPaletteOpen((open) => !open)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const toggle = () =>
    setCollapsed((prev) => {
      localStorage.setItem(SIDEBAR_KEY, prev ? 'expanded' : 'collapsed')
      return !prev
    })

  // 首次拉取 /hosts 兼作鉴权探针：401 会由 client 广播事件，AuthGuard 负责跳转
  if (hosts.isLoading) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-4 bg-surface">
        <LogoTile className="size-11" />
        <Spinner className="size-5 text-accent" />
      </div>
    )
  }

  return (
    <div className="flex min-h-dvh bg-surface text-text">
      {/* 视觉样式全部放在 focus: 变体里：sr-only 会把 padding 归零，
          写成基础类会和它同优先级打架，聚焦时挤成一坨 */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-accent-fg focus:shadow-pop"
      >
        跳到主内容
      </a>
      <Sidebar collapsed={collapsed} onToggle={toggle} onOpenSearch={() => setPaletteOpen(true)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileBar onOpenNav={() => setNavOpen(true)} onOpenSearch={() => setPaletteOpen(true)} />
        {/* 页面自带留白：列表页的表格与分区网格需要满幅 */}
        <main id="main" className="flex min-w-0 flex-1 flex-col">
          <Outlet />
        </main>
      </div>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      <Sheet
        open={navOpen}
        onOpenChange={setNavOpen}
        side="left"
        title="导航"
        header={<Brand />}
        width="264px"
      >
        <div className="flex min-h-full flex-col">
          <div className="flex-1 py-3">
            <NavList onNavigate={() => setNavOpen(false)} />
          </div>
          <SidebarFooter />
        </div>
      </Sheet>
    </div>
  )
}
