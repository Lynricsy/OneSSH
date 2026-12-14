import { lazy, Suspense, useEffect } from 'react'
import { IconContext } from '@phosphor-icons/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Toaster } from 'sonner'
import { UNAUTHORIZED_EVENT } from '@/api/client'
import { AppShell } from '@/components/layout/app-shell'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeProvider, useTheme } from '@/lib/theme'
import { ActivityPage } from '@/pages/activity'
import { DashboardPage } from '@/pages/dashboard'
import { FilesPage } from '@/pages/files'
import { HostsPage } from '@/pages/hosts'
import { JobsPage } from '@/pages/jobs'
import { KeysPage } from '@/pages/keys'
import { LoginPage } from '@/pages/login'
import { MemoriesPage } from '@/pages/memories'
import { MetricsPage } from '@/pages/metrics'
import { NotFoundPage } from '@/pages/not-found'
import { OAuthAuthorizePage } from '@/pages/oauth-authorize'
import { TerminalPage } from '@/pages/terminal'
import { TokensPage } from '@/pages/tokens'
import { SettingsPage } from '@/pages/settings'

// 地图页带着世界边界数据（约 100 KB），按需加载，不拖慢其余页面
const MapPage = lazy(() => import('@/pages/map').then((m) => ({ default: m.MapPage })))

// 组件画廊只在开发构建注册，生产包里不含该页面
const UiGallery = import.meta.env.DEV ? lazy(() => import('@/pages/ui-gallery')) : null

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 1, refetchOnWindowFocus: false },
  },
})

/** 任何请求拿到 401 都会广播事件，这里统一跳登录并记住来路 */
function AuthGuard() {
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    const onUnauthorized = () => {
      if (location.pathname === '/login') return
      // 必须连查询串一起记：OAuth 授权入口的全部参数都在 search 里，丢了就只能让用户从客户端重来
      navigate('/login', {
        replace: true,
        state: { from: location.pathname + location.search },
      })
    }
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized)
  }, [navigate, location.pathname, location.search])

  return null
}

/** Toaster 需要读主题，因此必须在 ThemeProvider 内部 */
function ThemedToaster() {
  const { resolved } = useTheme()
  // 窄屏 56 = 顶条 48px + 8px 间距：toast 不盖住汉堡钮与搜索钮；配色走令牌，不用 richColors 的彩底
  return (
    <Toaster
      position="top-center"
      theme={resolved}
      offset={{ top: 12 }}
      mobileOffset={{ top: 56, left: 16, right: 16 }}
      toastOptions={{
        style: {
          '--normal-bg': 'var(--surface)',
          '--normal-border': 'var(--border)',
          '--normal-text': 'var(--text)',
          '--border-radius': 'var(--radius-lg)',
        } as React.CSSProperties,
      }}
    />
  )
}

export default function App() {
  return (
    <IconContext.Provider value={{ size: 16, weight: 'regular' }}>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <MotionConfig reducedMotion="user">
            <TooltipProvider delayDuration={200}>
              <BrowserRouter>
                <AuthGuard />
                <Routes>
                  <Route path="/login" element={<LoginPage />} />
                  {/* 授权页是给第三方客户端看的独立全页，不套 AppShell 的导航与顶栏 */}
                  <Route path="/oauth/authorize" element={<OAuthAuthorizePage />} />
                  {UiGallery && (
                    <Route
                      path="/__ui"
                      element={
                        <Suspense fallback={null}>
                          <UiGallery />
                        </Suspense>
                      }
                    />
                  )}
                  <Route element={<AppShell />}>
                    <Route index element={<DashboardPage />} />
                    <Route
                      path="map"
                      element={
                        <Suspense fallback={<Skeleton className="m-6 h-96" />}>
                          <MapPage />
                        </Suspense>
                      }
                    />
                    <Route path="hosts" element={<HostsPage />} />
                    <Route path="keys" element={<KeysPage />} />
                    <Route path="tokens" element={<TokensPage />} />
                    <Route path="terminal" element={<TerminalPage />} />
                    <Route path="files" element={<FilesPage />} />
                    <Route path="jobs" element={<JobsPage />} />
                    <Route path="activity" element={<ActivityPage />} />
                    <Route path="metrics" element={<MetricsPage />} />
                    <Route path="memories" element={<MemoriesPage />} />
                    <Route path="settings" element={<SettingsPage />} />
                    {/* 未知路径仍留在 AppShell 内，用户可直接从侧边栏跳走 */}
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                </Routes>
              </BrowserRouter>
              <ThemedToaster />
            </TooltipProvider>
          </MotionConfig>
        </QueryClientProvider>
      </ThemeProvider>
    </IconContext.Provider>
  )
}
