import {
  CaretUpDown,
  GearSix,
  LockKey,
  MagnifyingGlass,
  SidebarSimple,
  SignOut,
  UserCircle,
} from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { logout, useAccount } from '@/api/account'
import { useHosts } from '@/api/queries'
import { LogoTile } from '@/components/brand/logo'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Kbd } from '@/components/ui/kbd'
import { ThemeMenuItems } from '@/components/ui/theme-menu'
import { Tooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/cn'
import { useUpdateInfo } from '@/lib/update-check'
import { navGroups } from './nav-items'

/** 有新版本时指向「关于」页：那里给出发布说明和按部署方式区分的升级方法 */
const ABOUT_PATH = '/settings?tab=about'

/** 侧栏行的统一外观：导航项、折叠钮共用 */
const rowClass =
  'flex h-8 items-center gap-2 rounded-md px-2 text-sm text-muted transition-colors duration-100 hover:bg-surface-2 hover:text-text'

export function Brand({ collapsed, className }: { collapsed?: boolean; className?: string }) {
  const { current, available } = useUpdateInfo()
  return (
    <div className={cn('flex min-w-0 items-center gap-2', collapsed && 'justify-center', className)}>
      {collapsed && available ? (
        <Tooltip content={`有新版本 ${available.version}`}>
          <Link to={ABOUT_PATH} aria-label={`有新版本 ${available.version}，查看升级方法`} className="relative rounded-md">
            <LogoTile className="size-7" />
            <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-bg bg-accent" />
          </Link>
        </Tooltip>
      ) : (
        <LogoTile className="size-7" />
      )}
      {!collapsed && (
        <span className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-base font-semibold text-text">OneSSH</span>
          {current && <span className="truncate font-mono text-2xs text-faint">{current}</span>}
        </span>
      )}
      {!collapsed && available && (
        <Link
          to={ABOUT_PATH}
          title={`新版本 ${available.version}：查看发布说明与升级方法`}
          className="ml-auto shrink-0 rounded-sm"
        >
          <Badge variant="accent">可更新</Badge>
        </Link>
      )}
    </div>
  )
}

/** 搜索触发器：打开命令面板 */
function SearchTrigger({ collapsed, onOpen }: { collapsed?: boolean; onOpen: () => void }) {
  if (collapsed) {
    return (
      <Tooltip content="搜索">
        <Button variant="ghost" size="icon" aria-label="搜索" onClick={onOpen}>
          <MagnifyingGlass />
        </Button>
      </Tooltip>
    )
  }
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex h-8 w-full items-center gap-2 rounded-md border border-border bg-surface px-2 text-xs text-faint transition-colors duration-100 hover:text-muted"
    >
      <MagnifyingGlass size={14} className="shrink-0" />
      <span className="min-w-0 flex-1 truncate text-left">搜索主机、页面或操作…</span>
      <Kbd>Ctrl K</Kbd>
    </button>
  )
}

/** 导航列表：桌面侧边栏与移动端抽屉共用同一份渲染 */
export function NavList({ collapsed, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  // 折叠态要把导航项塞进 Tooltip 的 asChild 触发器，而 Radix 会把 NavLink 的
  // className 函数当字符串拼接掉，样式会整段失效——所以激活态自己算，className 保持字符串。
  const { pathname } = useLocation()

  return (
    <nav className="flex flex-col gap-4 px-2">
      {navGroups.map((group, gi) => (
        <div key={group.title ?? `group-${gi}`} className="flex flex-col gap-0.5">
          {group.title && !collapsed && <p className="px-2 pb-1 text-xs text-faint">{group.title}</p>}
          {group.items.map(({ to, label, icon: Icon }) => {
            const isActive = to === '/' ? pathname === '/' : pathname.startsWith(to)
            const link = (
              <NavLink
                key={to}
                to={to}
                end={to === '/'}
                onClick={onNavigate}
                aria-label={collapsed ? label : undefined}
                className={cn(
                  rowClass,
                  collapsed && 'justify-center px-0',
                  isActive && 'bg-surface font-medium text-text ring-1 ring-border ring-inset hover:bg-surface',
                )}
              >
                <Icon className={cn('shrink-0', isActive && 'text-accent')} />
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

/** 账户菜单：用户信息、设置入口、主题与退出 */
function AccountMenu({ collapsed }: { collapsed?: boolean }) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const account = useAccount()
  const username = account.data?.username ?? 'admin'
  const signOut = async () => {
    await logout()
    qc.clear()
    navigate('/login', { replace: true })
  }
  const trigger = (
    <DropdownMenuTrigger asChild>
      <button
        type="button"
        aria-label="账户菜单"
        className={cn(
          'flex h-9 w-full items-center gap-2 rounded-md px-2 text-sm text-text transition-colors duration-100 hover:bg-surface-2',
          collapsed && 'justify-center px-0',
        )}
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-fg">
          {username.slice(0, 1).toLocaleUpperCase()}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate text-left">{username}</span>
            <CaretUpDown size={14} className="shrink-0 text-faint" />
          </>
        )}
      </button>
    </DropdownMenuTrigger>
  )
  return (
    <DropdownMenu>
      {collapsed ? <Tooltip content={username}>{trigger}</Tooltip> : trigger}
      <DropdownMenuContent side="top" align="start" className="w-56">
        <div className="px-2 py-1.5">
          <p className="truncate text-sm font-semibold text-text">{username}</p>
          <p className="text-xs text-muted">管理员，{account.data?.sessions.length ?? 1} 个登录设备</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate('/settings?tab=security')}>
          <LockKey className="text-muted" />
          修改密码
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/settings?tab=sessions')}>
          <UserCircle className="text-muted" />
          登录设备与记录
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => navigate('/settings')}>
          <GearSix className="text-muted" />
          系统设置
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>主题</DropdownMenuLabel>
        <ThemeMenuItems />
        <DropdownMenuSeparator />
        <DropdownMenuItem danger onSelect={() => void signOut()}>
          <SignOut />
          退出登录
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** 侧栏底部：网关状态行、账户菜单、折叠钮（只有传入 onToggle 才渲染，移动抽屉不传） */
export function SidebarFooter({ collapsed, onToggle }: { collapsed?: boolean; onToggle?: () => void }) {
  const { data: hosts = [] } = useHosts()
  // 只计在役主机：归档主机已退出监控与 Agent 访问，不算「管理中」
  const active = hosts.filter((host) => !host.archived).length
  const toggle = onToggle && (
    <button
      type="button"
      onClick={onToggle}
      aria-label={collapsed ? '展开侧边栏' : '折叠侧边栏'}
      className={cn(rowClass, 'w-full', collapsed && 'justify-center px-0')}
    >
      <SidebarSimple className="shrink-0" />
      {!collapsed && '折叠'}
    </button>
  )
  return (
    <div className="flex shrink-0 flex-col gap-0.5 border-t border-border p-2">
      {!collapsed && (
        <Link
          to="/hosts"
          className="flex h-7 items-center gap-2 rounded-md px-2 text-xs text-muted transition-colors duration-100 hover:bg-surface-2"
        >
          <Badge appearance="plain" variant="success" dot>
            网关运行中
          </Badge>
          <span className="ml-auto">{active} 台</span>
        </Link>
      )}
      <AccountMenu collapsed={collapsed} />
      {toggle && (collapsed ? <Tooltip content="展开侧边栏">{toggle}</Tooltip> : toggle)}
    </div>
  )
}

export function Sidebar({
  collapsed,
  onToggle,
  onOpenSearch,
}: {
  collapsed: boolean
  onToggle: () => void
  onOpenSearch: () => void
}) {
  return (
    <aside
      className={cn(
        'sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-bg lg:flex',
        collapsed ? 'w-13' : 'w-56',
      )}
    >
      <div className={cn('flex h-14 shrink-0 items-center', collapsed ? 'justify-center px-2' : 'px-4')}>
        <Brand collapsed={collapsed} className="w-full" />
      </div>
      <div className={cn('shrink-0 pb-3', collapsed ? 'flex justify-center px-2' : 'px-2')}>
        <SearchTrigger collapsed={collapsed} onOpen={onOpenSearch} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <NavList collapsed={collapsed} />
      </div>
      <SidebarFooter collapsed={collapsed} onToggle={onToggle} />
    </aside>
  )
}
