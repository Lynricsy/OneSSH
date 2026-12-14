import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChartLine,
  FolderOpen,
  GlobeHemisphereEast,
  HardDrives,
  Key,
  MagnifyingGlass,
  Moon,
  Plus,
  Sun,
  Terminal,
  Ticket,
  UploadSimple,
  type Icon,
} from '@phosphor-icons/react'
import { useNavigate } from 'react-router-dom'
import { useHosts } from '@/api/queries'
import { navGroups } from '@/components/layout/nav-items'
import { DialogShell } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Kbd } from '@/components/ui/kbd'
import { cn } from '@/lib/cn'
import { useTheme } from '@/lib/theme'

type Item = {
  id: string
  group: string
  label: string
  hint?: string
  icon: Icon
  keywords: string
  run: () => void
}

/** Ctrl/⌘ + K 唤起：跳页面、对任意主机直接开终端 / 文件 / 指标，或执行常用操作 */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const navigate = useNavigate()
  const { data: hosts = [] } = useHosts()
  const { resolved, setMode } = useTheme()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) {
      setQuery('')
      setActive(0)
    }
  }, [open])

  const items = useMemo<Item[]>(() => {
    const go = (to: string) => () => navigate(to)
    const pages: Item[] = navGroups.flatMap((group) =>
      group.items.map((item) => ({
        id: `nav:${item.to}`,
        group: '页面',
        label: item.label,
        hint: group.title ?? '总览',
        icon: item.icon,
        keywords: `${item.to} ${group.title ?? ''}`,
        run: go(item.to),
      })),
    )
    const actions: Item[] = [
      { id: 'act:host', group: '快速操作', label: '添加主机', icon: Plus, keywords: 'new host add server', run: go('/hosts?new=1') },
      { id: 'act:upload', group: '快速操作', label: '上传私钥文件', icon: UploadSimple, keywords: 'key upload import 密钥', run: go('/keys?upload=1') },
      { id: 'act:key', group: '快速操作', label: '生成 ed25519 密钥', icon: Key, keywords: 'key generate 密钥', run: go('/keys?new=1') },
      { id: 'act:token', group: '快速操作', label: '创建 Agent 令牌', icon: Ticket, keywords: 'token mcp agent', run: go('/tokens?new=1') },
      {
        id: 'act:theme',
        group: '快速操作',
        label: resolved === 'dark' ? '切换到浅色主题' : '切换到深色主题',
        icon: resolved === 'dark' ? Sun : Moon,
        keywords: 'theme dark light 主题',
        run: () => setMode(resolved === 'dark' ? 'light' : 'dark'),
      },
    ]
    const hostItems: Item[] = hosts
      .filter((host) => !host.archived)
      .flatMap((host) => {
        const keywords = `${host.name} ${host.addr} ${host.username} ${host.tags.join(' ')}`
        return [
          { id: `t:${host.id}`, group: '主机', label: host.name, hint: '打开终端', icon: Terminal, keywords: `${keywords} terminal ssh 终端`, run: go(`/terminal?host=${encodeURIComponent(host.name)}`) },
          { id: `f:${host.id}`, group: '主机', label: host.name, hint: '浏览文件', icon: FolderOpen, keywords: `${keywords} files sftp 文件`, run: go(`/files?host=${host.id}`) },
          { id: `m:${host.id}`, group: '主机', label: host.name, hint: '查看指标', icon: ChartLine, keywords: `${keywords} metrics 指标`, run: go(`/metrics?host=${host.id}`) },
          { id: `g:${host.id}`, group: '主机', label: host.name, hint: '在地图中定位', icon: GlobeHemisphereEast, keywords: `${keywords} map 地图 位置`, run: go(`/map?host=${host.id}`) },
        ]
      })
    return [...pages, ...actions, ...hostItems]
  }, [hosts, navigate, resolved, setMode])

  const filtered = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (!terms.length) return items.filter((item) => item.group !== '主机' || item.hint === '打开终端')
    return items
      .filter((item) => {
        const hay = `${item.label} ${item.hint ?? ''} ${item.keywords}`.toLowerCase()
        return terms.every((term) => hay.includes(term))
      })
      .slice(0, 60)
  }, [items, query])

  useEffect(() => setActive(0), [query])
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const run = (item?: Item) => {
    if (!item) return
    onOpenChange(false)
    item.run()
  }

  let lastGroup = ''
  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      label="快速跳转"
      animate={false}
      className="fixed top-[14vh] left-1/2 z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-border bg-surface shadow-dialog"
    >
      <div className="flex h-11 items-center gap-2.5 border-b border-border px-3">
        <MagnifyingGlass className="shrink-0 text-muted" />
        <input
          autoFocus
          aria-label="搜索页面、主机或操作"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // 输入法组合中的 Enter / 方向键属于输入法（确认、切换候选词），不能执行条目或移动高亮
            if (event.nativeEvent.isComposing || event.keyCode === 229) return
            if (event.key === 'ArrowDown') {
              event.preventDefault()
              setActive((a) => Math.min(a + 1, filtered.length - 1))
            } else if (event.key === 'ArrowUp') {
              event.preventDefault()
              setActive((a) => Math.max(a - 1, 0))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              run(filtered[active])
            }
          }}
          placeholder="搜索主机、页面或操作…（例如：德国 终端）"
          className="min-w-0 flex-1 bg-transparent text-base text-text outline-none placeholder:text-faint pointer-coarse:text-lg"
        />
        <Kbd>Esc</Kbd>
      </div>
      <div ref={listRef} className="max-h-96 overflow-y-auto p-1">
        {filtered.length === 0 && <EmptyState size="sm" title="没有找到匹配的页面、主机或操作" />}
        {filtered.map((item, index) => {
          const header = item.group !== lastGroup ? item.group : null
          lastGroup = item.group
          const Glyph = item.icon
          const highlighted = index === active
          return (
            <div key={item.id}>
              {header && <p className="px-2 pt-2 pb-1 text-xs text-faint">{header}</p>}
              <button
                type="button"
                data-index={index}
                onMouseMove={() => setActive(index)}
                onClick={() => run(item)}
                className={cn(
                  'flex h-9 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm text-text',
                  highlighted && 'bg-surface-2',
                )}
              >
                <span className={cn('shrink-0', highlighted ? 'text-text' : 'text-muted')}>
                  {item.group === '主机' ? <HardDrives /> : <Glyph />}
                </span>
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.hint && (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-faint">
                    {item.group === '主机' && <Glyph size={14} />}
                    {item.hint}
                  </span>
                )}
              </button>
            </div>
          )
        })}
      </div>
      <div className="flex h-8 items-center gap-3 border-t border-border bg-bg px-3 text-xs text-faint">
        <span className="flex items-center gap-1">
          <Kbd>↑↓</Kbd> 选择
        </span>
        <span className="flex items-center gap-1">
          <Kbd>Enter</Kbd> 打开
        </span>
        <span className="ml-auto truncate">输入主机名可直接开终端、文件或指标</span>
      </div>
    </DialogShell>
  )
}
