import { Link, NavLink, useLocation } from 'react-router-dom'
import { useHosts } from '@/api/queries'
import { CaretLineLeft, CaretLineRight } from '@phosphor-icons/react'
import { cn } from '@/lib/cn'
import { LogoTile } from '@/components/brand/logo'
import { useUpdateInfo } from '@/lib/update-check'
import { Tooltip } from '@/components/ui/tooltip'
import { navGroups } from './nav-items'

/** 有新版本时指向「关于」页：那里给出发布说明和按部署方式区分的升级方法 */
const ABOUT_PATH = '/settings?tab=about'

export function Brand({ collapsed, className }: { collapsed?: boolean; className?: string }) {
  const { current, available } = useUpdateInfo()
  return (
    <div className={cn('flex items-center gap-2.5', collapsed ? 'justify-center' : 'px-3', className)}>
      {collapsed && available ? (
        <Tooltip content={`有新版本 ${available.version}`}>
          <Link to={ABOUT_PATH} aria-label={`有新版本 ${available.version}，查看升级方法`} className="relative">
            <LogoTile className="size-8" />
            <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-surface bg-accent" />
          </Link>
        </Tooltip>
      ) : (
        <LogoTile className="size-8" />
      )}
      {!collapsed && (
        <span className="flex min-w-0 flex-col leading-none">
          <span className="flex items-baseline gap-1.5">
            <span className="text-[15px] font-semibold tracking-tight text-text">OneSSH</span>
            {current && <span className="font-mono text-[10.5px] text-faint">{current}</span>}
          </span>
          <span className="mt-1 text-[10px] font-medium tracking-[0.12em] text-muted uppercase">SSH Gateway</span>
        </span>
      )}
      {!collapsed && available && (
        <Link
          to={ABOUT_PATH}
          title={`新版本 ${available.version}：查看发布说明与升级方法`}
          className="ml-auto shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[10.5px] font-medium text-accent transition-colors hover:bg-accent/20"
        >
          可更新
        </Link>
      )}
    </div>
  )
}

/** 导航列表：桌面侧边栏与移动端抽屉共用同一份渲染 */
export function NavList({
  collapsed,
  onNavigate,
}: {
  collapsed?: boolean
  onNavigate?: () => void
}) {
  // 折叠态要把导航项塞进 Tooltip 的 asChild 触发器，而 Radix 会把 NavLink 的
  // className 函数当字符串拼接掉，样式会整段失效——所以激活态自己算，className 保持字符串。
  const { pathname } = useLocation()

  return (
    <nav className="flex flex-col gap-6 px-3">
      {navGroups.map((group, gi) => (
        <div key={group.title ?? `group-${gi}`} className="space-y-0.5">
          {group.title && !collapsed && (
            <p className="px-2.5 pb-1.5 text-[11px] font-medium tracking-[0.08em] text-muted uppercase">
              {group.title}
            </p>
          )}
          {group.items.map(({ to, label, icon: Icon }) => {
            const isActive = to === '/' ? pathname === '/' : pathname.startsWith(to)
            const link = (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                onClick={onNavigate}
                className={cn(
                  'relative flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] font-medium transition-colors duration-150',
                  collapsed && 'justify-center px-0',
                  isActive
                    ? 'bg-linear-to-r from-accent/16 to-accent/2 text-accent shadow-[inset_0_0_0_1px_var(--accent-soft)]'
                    : 'text-muted hover:bg-surface-2 hover:text-text',
                )}
              >
                {/* 竖条偏移量必须等于 nav 的 px-3：正好贴在滚动容器左边缘，不会被 overflow 裁掉 */}
                {isActive && (
                  <span className="absolute top-1.5 bottom-1.5 -left-3 w-0.5 rounded-r-full bg-accent" />
                )}
                <Icon size={17} weight={isActive ? 'fill' : 'regular'} />
                {!collapsed && label}
              </NavLink>
            )
            return collapsed ? (
              <Tooltip key={to} content={label}>
                {link}
              </Tooltip>
            ) : (
              link
            )
          })}
        </div>
      ))}
    </nav>
  )
}

/** 侧边栏底部的网关状态卡：一眼确认网关在线、纳管了多少台主机 */
function GatewayStatus() {
  const { data: hosts = [] } = useHosts()
  const active = hosts.filter((host) => !host.archived)
  const monitored = active.filter((host) => host.monitor_enabled).length
  return (
    <div className="mx-3 mb-3 overflow-hidden rounded-[12px] border border-border bg-linear-to-br from-accent/10 via-surface to-[var(--accent-2)]/8 p-3">
      <p className="flex items-center gap-2 text-[12px] font-medium text-text">
        <span className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-success" />
        </span>
        网关运行中
      </p>
      <p className="mt-1.5 text-[11.5px] leading-5 text-muted">
        纳管 <b className="font-semibold text-text tabular-nums">{active.length}</b> 台主机 · 监控{' '}
        <b className="font-semibold text-text tabular-nums">{monitored}</b> 台
      </p>
      <p className="mt-1 text-[11px] text-faint">
        按 <kbd className="rounded border border-border bg-surface px-1 font-mono text-[10px]">Ctrl K</kbd> 快速跳转
      </p>
    </div>
  )
}

export function Sidebar({
  collapsed,
  onToggle,
}: {
  collapsed: boolean
  onToggle: () => void
}) {
  const toggle = (
    <button
      type="button"
      onClick={onToggle}
      aria-label={collapsed ? '展开侧边栏' : '折叠侧边栏'}
      className={cn(
        'flex h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] text-muted transition-colors hover:bg-surface-2 hover:text-text',
        collapsed && 'justify-center px-0',
      )}
    >
      {collapsed ? <CaretLineRight size={17} /> : <CaretLineLeft size={17} />}
      {!collapsed && '折叠'}
    </button>
  )

  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-surface/85 backdrop-blur-xl lg:flex',
        collapsed ? 'w-16' : 'w-62',
      )}
    >
      <div className="flex h-14 shrink-0 items-center">
        <Brand collapsed={collapsed} className="w-full" />
      </div>
      <div className="flex-1 overflow-y-auto pt-2 pb-4">
        <NavList collapsed={collapsed} />
      </div>
      {!collapsed && <GatewayStatus />}
      {/* 顶边框把折叠钮与导航分开，避免它被误读成第五个分组 */}
      <div className="shrink-0 border-t border-border px-3 py-2">
        {collapsed ? <Tooltip content="展开侧边栏">{toggle}</Tooltip> : toggle}
      </div>
    </aside>
  )
}
