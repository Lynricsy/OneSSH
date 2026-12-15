import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  ArrowsOut,
  Broadcast,
  ClipboardText,
  Columns,
  Copy,
  CornersIn,
  DownloadSimple,
  Eraser,
  FolderOpen,
  GearSix,
  GridFour,
  Lightning,
  MagnifyingGlass,
  Minus,
  PencilSimple,
  Plugs,
  Plus,
  Rows,
  SquareHalf,
  Trash,
  X,
} from '@phosphor-icons/react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import type { ApiError } from '@/api/client'
import { uploadWithProgress } from '@/api/fs'
import { useHosts } from '@/api/queries'
import { CountryFlag } from '@/components/country-flag'
import { LatencyPill } from '@/components/location-cell'
import { Alert } from '@/components/ui/alert'
import { useConfirm, type ConfirmOptions } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { PanelHeader } from '@/components/ui/panel'
import { Segmented } from '@/components/ui/segmented'
import { Switch } from '@/components/ui/switch'
import { TabStrip, TabStripClose, TabStripItem } from '@/components/ui/tab-strip'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip } from '@/components/ui/tooltip'
import { cn } from '@/lib/cn'
import { formatSize } from '@/lib/file-types'
import { DEFAULT_SNIPPETS, sessionName, terminals, THEMES, useTerminals, type Snippet, type TermSession, type TermStatus } from '@/lib/terminal-manager'
import { useServerLocations } from '@/lib/use-locations'

type LayoutMode = 'single' | 'columns' | 'rows' | 'grid'
const PANE_COUNT: Record<LayoutMode, number> = { single: 1, columns: 2, rows: 2, grid: 4 }

type StatusTone = 'warn' | 'ok' | 'idle' | 'fail'
const STATUS: Record<TermStatus, { label: string; tone: StatusTone }> = {
  connecting: { label: '连接中', tone: 'warn' },
  connected: { label: '已连接', tone: 'ok' },
  closed: { label: '已断开', tone: 'idle' },
  error: { label: '连接失败', tone: 'fail' },
}
/** 控制台底色上的状态点颜色（标签条、状态栏） */
const SURFACE_DOT: Record<StatusTone, string> = {
  warn: 'var(--warning)',
  ok: 'var(--success)',
  idle: 'var(--faint)',
  fail: 'var(--danger)',
}
/** 终端配色底上的状态点颜色（窗格头部）：在全部终端配色上都可辨 */
const PANE_DOT: Record<StatusTone, string> = {
  warn: 'var(--term-warn)',
  ok: 'var(--term-ok)',
  idle: 'var(--term-idle)',
  fail: 'var(--term-fail)',
}

function useClock(ms = 1000) {
  const [, setTick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), ms)
    return () => clearInterval(t)
  }, [ms])
}

const duration = (from?: number, to?: number) => {
  if (!from) return '—'
  const s = Math.max(0, Math.floor(((to ?? Date.now()) - from) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`
}

function loadSnippets(): Snippet[] {
  try {
    const raw = JSON.parse(localStorage.getItem('onessh-term-snippets') ?? 'null') as Snippet[] | null
    return Array.isArray(raw) ? raw : DEFAULT_SNIPPETS
  } catch {
    return DEFAULT_SNIPPETS
  }
}

/* ── 单个窗格：把会话的 DOM 容器挂进来，离开时停回停车场 ── */

function TermPane({
  session,
  focused,
  onFocus,
  showHeader,
  onDropFiles,
  onClose,
}: {
  session?: TermSession
  focused: boolean
  onFocus: () => void
  showHeader: boolean
  onDropFiles: (session: TermSession, files: File[]) => void
  onClose: (session: TermSession) => void
}) {
  const mountRef = useRef<HTMLDivElement>(null)
  const [dragging, setDragging] = useState(false)
  const id = session?.id

  useEffect(() => {
    const mount = mountRef.current
    if (!id || !mount) return
    terminals.attach(id, mount)
    const ro = new ResizeObserver(() => terminals.scheduleFit(id))
    ro.observe(mount)
    return () => {
      ro.disconnect()
      terminals.detach(id, mount)
    }
  }, [id])

  useEffect(() => {
    if (focused && id) terminals.focus(id)
  }, [focused, id])

  const theme = (THEMES[terminals.settings.theme] ?? THEMES.onessh).theme
  const st = session ? STATUS[session.status] : null

  return (
    <section
      onMouseDown={onFocus}
      onDragOver={(event) => {
        if (!session || !Array.from(event.dataTransfer.types).includes('Files')) return
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        if (!session) return
        event.preventDefault()
        setDragging(false)
        const files = Array.from(event.dataTransfer.files)
        if (files.length) onDropFiles(session, files)
      }}
      // 窗格颜色跟随终端配色（数据驱动），头部、按钮、浮层由 .term-pane-* 从这两个变量混色
      className="term-pane relative flex min-h-0 min-w-0 flex-col"
      style={{ '--pane-bg': theme.background, '--pane-fg': theme.foreground } as React.CSSProperties}
    >
      {showHeader && session && st && (
        <div
          className={cn(
            'term-pane-header relative flex h-6 shrink-0 items-center gap-2 px-2 text-xs',
            focused && 'before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-accent',
          )}
        >
          <span className="size-1.5 shrink-0 rounded-full" style={{ background: PANE_DOT[st.tone] }} />
          <span className="min-w-0 flex-1 truncate font-medium">
            {sessionName(session)}
            {session.title && <span className="term-pane-dim"> · {session.title}</span>}
          </span>
          <button type="button" title="关闭" aria-label="关闭" onClick={() => onClose(session)} className="term-pane-btn -mr-1.5 grid size-6 place-items-center rounded-sm">
            <X size={14} />
          </button>
        </div>
      )}
      <div className="relative min-h-0 flex-1 p-1.5">
        <div ref={mountRef} className="h-full w-full" />
        {!session && <div className="term-pane-dim absolute inset-0 grid place-items-center text-xs">点击上方标签放到这个窗格</div>}
        {session && (session.status === 'closed' || session.status === 'error') && (
          <div className="term-pane-overlay absolute right-3 bottom-3 flex items-center gap-2 rounded-md px-3 py-2 text-xs">
            <span>{session.status === 'error' ? '连接失败' : '会话已结束'}</span>
            <Button size="sm" variant="primary" onClick={() => void terminals.connect(session.id)}>
              <ArrowClockwise size={14} />
              重新连接
            </Button>
            <button type="button" onClick={() => onClose(session)} className="term-pane-btn h-7 rounded-md px-2.5 text-xs font-medium">
              关闭
            </button>
          </div>
        )}
        {dragging && (
          <div className="term-pane-drop pointer-events-none absolute inset-2 grid place-items-center rounded-lg border-2 border-dashed">
            <p className="term-pane-overlay rounded-md px-3 py-1.5 text-sm">松开上传到 {session?.host}:{session?.cwd || '~'}</p>
          </div>
        )}
      </div>
    </section>
  )
}

/* ── 页面 ── */

export function TerminalPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { data: allHosts = [] } = useHosts()
  const hosts = useMemo(() => allHosts.filter((h) => !h.archived), [allHosts])
  const geo = useServerLocations()
  const { sessions, settings, broadcast } = useTerminals()
  const [activeId, setActiveId] = useState<string | null>(() => sessions[sessions.length - 1]?.id ?? null)
  const [layout, setLayout] = useState<LayoutMode>(() => (localStorage.getItem('onessh-term-layout') as LayoutMode) || 'single')
  const [panes, setPanes] = useState<Array<string | null>>([])
  const [focusPane, setFocusPane] = useState(0)
  const [sidebar, setSidebar] = useState(() => localStorage.getItem('onessh-term-sidebar') !== '0')
  const [snippets, setSnippets] = useState<Snippet[]>(loadSnippets)
  const [editingSnippet, setEditingSnippet] = useState<Snippet | null>(null)
  const [renaming, setRenaming] = useState<TermSession | null>(null)
  const [renameValue, setRenameValue] = useState('')
  // key = 会话 id + 缓冲区版本：命中位置只在同一会话、同一份缓冲区内容上有效
  const [search, setSearch] = useState<{ open: boolean; q: string; hits: Array<{ row: number; col: number }>; i: number; key: string }>({ open: false, q: '', hits: [], i: 0, key: '' })
  const [dragTab, setDragTab] = useState<string | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [confirm, confirmElement] = useConfirm()
  // 确认框逐个排队：多个文件同时冲突时依次询问，不让后一个顶掉前一个
  const confirmQueue = useRef<Promise<unknown>>(Promise.resolve())
  const confirmInTurn = useCallback(
    (options: ConfirmOptions) => {
      const next = confirmQueue.current.then(() => confirm(options))
      confirmQueue.current = next
      return next
    },
    [confirm],
  )
  useClock()

  useEffect(() => localStorage.setItem('onessh-term-layout', layout), [layout])
  useEffect(() => localStorage.setItem('onessh-term-sidebar', sidebar ? '1' : '0'), [sidebar])
  useEffect(() => localStorage.setItem('onessh-term-snippets', JSON.stringify(snippets)), [snippets])

  const open = useCallback((host: string, cwd?: string) => {
    const id = terminals.create(host, { cwd })
    setActiveId(id)
    return id
  }, [])

  // ?host=&cwd= 直达：文件管理器「在终端中打开」、命令面板、地图都会带着它跳过来
  useEffect(() => {
    const host = params.get('host')
    if (!host || !hosts.some((h) => h.name === host)) return
    open(host, params.get('cwd') || undefined)
    params.delete('host')
    params.delete('cwd')
    setParams(params, { replace: true })
  }, [params, setParams, hosts, open])

  // 当前会话被关闭：退到最后一个
  useEffect(() => {
    if (activeId && sessions.some((s) => s.id === activeId)) return
    setActiveId(sessions[sessions.length - 1]?.id ?? null)
  }, [sessions, activeId])

  // 切换会话：上一个会话的命中计数不再适用
  useEffect(() => setSearch((st) => ({ ...st, hits: [], i: 0 })), [activeId])

  // 维护分屏窗格里的会话：保留仍存在的，空位按标签顺序补齐，焦点窗格始终显示当前会话
  useEffect(() => {
    const count = PANE_COUNT[layout]
    setPanes((prev) => {
      const alive = new Set(sessions.map((s) => s.id))
      const next: Array<string | null> = Array.from({ length: count }, (_, i) => (prev[i] && alive.has(prev[i]!) ? prev[i] : null))
      const fi = Math.min(focusPane, count - 1)
      if (activeId && !next.includes(activeId)) next[fi] = activeId
      for (let i = 0; i < count; i++) {
        if (next[i]) continue
        const free = sessions.find((s) => !next.includes(s.id))
        if (free) next[i] = free.id
      }
      return next.length === prev.length && next.every((v, i) => v === prev[i]) ? prev : next
    })
  }, [layout, sessions, activeId, focusPane])

  const active = sessions.find((s) => s.id === activeId)
  const activate = (id: string) => {
    setActiveId(id)
    const idx = panes.indexOf(id)
    if (idx >= 0) setFocusPane(idx)
    else if (layout !== 'single') setPanes((p) => p.map((v, i) => (i === focusPane ? id : v)))
  }

  const closeSession = async (s: TermSession) => {
    if (
      settings.confirmClose &&
      s.status === 'connected' &&
      !(await confirmInTurn({ title: `关闭与 ${sessionName(s)} 的会话？`, description: '正在运行的前台程序会被终止。', danger: true }))
    )
      return
    terminals.close(s.id)
  }

  // 页面级快捷键：Alt+数字切换、Ctrl+Shift+F 搜索（终端内其余按键全部交给 shell）
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey && /^Digit[1-9]$/.test(event.code)) {
        const s = sessions[Number(event.code.slice(5)) - 1]
        if (s) {
          event.preventDefault()
          activate(s.id)
        }
      } else if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.code === 'KeyF') {
        event.preventDefault()
        setSearch((st) => ({ ...st, open: true }))
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const runSearch = (q: string, step = 0) => {
    if (!active) return
    const key = `${active.id}:${terminals.get(active.id)?.revision ?? 0}`
    const cached = q === search.q && search.key === key && search.hits.length > 0
    // 切换了会话或有新输出：缓存的命中可能已不存在，重新查找
    const hits = cached ? search.hits : terminals.search(active.id, q)
    if (!hits.length) {
      setSearch({ open: true, q, hits: [], i: 0, key })
      return
    }
    let i = hits.length - 1
    if (cached) i = (search.i + step + hits.length) % hits.length
    else if (q === search.q && search.key.startsWith(`${active.id}:`)) {
      // 同一会话缓冲区有变化：从上次停留的命中继续，找不到就从最后一个开始
      const prev = search.hits[search.i]
      const at = prev ? hits.findIndex((h) => h.row === prev.row && h.col === prev.col) : -1
      if (at >= 0) i = (at + step + hits.length) % hits.length
    }
    setSearch({ open: true, q, hits, i, key })
    terminals.reveal(active.id, hits[i], q.length)
  }

  const exportLog = () => {
    if (!active) return
    const text = terminals.exportText(active.id)
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${active.host}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.log`
    a.click()
    URL.revokeObjectURL(url)
  }

  const uploadToSession = (s: TermSession, files: File[]) => {
    const host = hosts.find((h) => h.name === s.host)
    if (!host) return
    const dir = s.cwd || '~'
    const upload = (file: File, dest: string, id: string | number, overwrite: boolean) => {
      uploadWithProgress(host.id, dest, file, (loaded, total) => toast.loading(`上传 ${file.name}：${Math.round((loaded / Math.max(1, total)) * 100)}%`, { id }), overwrite).promise
        .then(() => toast.success(`已上传到 ${dest}`, { id }))
        .catch((e: ApiError) => {
          // 目标已存在：问过用户才覆盖，不静默替换远端文件
          if (e.status === 409 && !overwrite) {
            void confirmInTurn({ title: `${s.host}:${dest} 已存在，要覆盖吗？`, confirmText: '覆盖', danger: true }).then((ok) => {
              if (ok) upload(file, dest, id, true)
              else toast.info(`已跳过 ${file.name}：目标已存在`, { id })
            })
            return
          }
          toast.error(`上传失败：${e.message}`, { id })
        })
    }
    for (const file of files) {
      const dest = `${dir.replace(/\/+$/, '')}/${file.name}`
      upload(file, dest, toast.loading(`上传 ${file.name} → ${s.host}:${dest}`), false)
    }
  }

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void rootRef.current?.requestFullscreen()
  }

  const hostPicker = (trigger: React.ReactNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[60vh] overflow-y-auto">
        <DropdownMenuLabel>新建会话</DropdownMenuLabel>
        {hosts.map((h) => (
          <DropdownMenuItem key={h.id} onSelect={() => open(h.name)}>
            <CountryFlag code={geo.geoById.get(h.id)?.country_code} />
            <span className="flex-1">{h.name}</span>
            <span className="font-mono text-xs text-faint">{h.username}</span>
          </DropdownMenuItem>
        ))}
        {active && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => open(active.host, active.cwd)}>
              <Copy className="text-muted" />
              复制当前会话（{active.host}）
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const count = PANE_COUNT[layout]
  const visiblePanes = sessions.length ? panes.slice(0, count) : []

  const toolButton = 'data-[on=true]:text-accent data-[on=true]:hover:text-accent'

  return (
    <div ref={rootRef} className="flex h-shell flex-col overflow-hidden bg-surface">
      <h1 className="sr-only">终端</h1>
      {/* 顶栏：会话标签 + 工具 */}
      <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-bg">
        <div className="flex min-w-0 flex-1 items-stretch">
          {sessions.length === 0 && <span className="flex items-center px-3 text-xs text-muted">还没有会话</span>}
          {sessions.length > 0 && (
            <TabStrip aria-label="终端会话" className="min-w-0 border-b-0">
              {sessions.map((s, index) => {
                const st = STATUS[s.status]
                const isActive = s.id === activeId
                const loc = geo.geoById.get(hosts.find((h) => h.name === s.host)?.id ?? -1)
                return (
                  <TabStripItem
                    key={s.id}
                    active={isActive}
                    emphasized
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData('text/x-term-tab', s.id)
                      setDragTab(s.id)
                    }}
                    onDragEnd={() => setDragTab(null)}
                    onDragOver={(event) => dragTab && event.preventDefault()}
                    onDrop={(event) => {
                      const id = event.dataTransfer.getData('text/x-term-tab')
                      if (id) terminals.move(id, index)
                    }}
                    onClick={() => activate(s.id)}
                    onDoubleClick={() => {
                      setRenaming(s)
                      setRenameValue(s.label ?? '')
                    }}
                    onAuxClick={(event) => event.button === 1 && void closeSession(s)}
                    title={`${s.host}${s.cwd ? `:${s.cwd}` : ''} · 双击重命名 · Alt+${index + 1}`}
                    className={cn('min-w-32 pr-1.5', dragTab === s.id && 'opacity-50')}
                  >
                    <span className="size-1.5 shrink-0 rounded-full" style={{ background: SURFACE_DOT[st.tone] }} />
                    <CountryFlag code={loc?.country_code} />
                    <span className="min-w-0 flex-1 truncate font-medium">{sessionName(s)}</span>
                    {(s.unread || s.bell) && !isActive && <span className={cn('size-1.5 shrink-0 rounded-full', s.bell ? 'bg-warning' : 'bg-accent')} title={s.bell ? '响铃' : '有新输出'} />}
                    <TabStripClose
                      aria-label="关闭会话"
                      onClick={(event) => {
                        event.stopPropagation()
                        void closeSession(s)
                      }}
                      className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    />
                  </TabStripItem>
                )
              })}
            </TabStrip>
          )}
          {hostPicker(
            <Button variant="ghost" size="sm" className="mx-1 shrink-0 self-center">
              <Plus size={14} />
              新会话
            </Button>,
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5 border-l border-border px-1.5">
          <Segmented
            size="sm"
            aria-label="分屏布局"
            value={layout}
            onChange={setLayout}
            className="mr-1"
            options={[
              { value: 'single', title: '单窗格', label: <SquareHalf size={14} /> },
              { value: 'columns', title: '左右分屏', label: <Columns size={14} /> },
              { value: 'rows', title: '上下分屏', label: <Rows size={14} /> },
              { value: 'grid', title: '四宫格', label: <GridFour size={14} /> },
            ]}
          />
          <Tooltip content={broadcast ? '关闭同步输入' : '同步输入：键盘输入同时发送到所有已连接的会话'} side="bottom">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="同步输入"
              aria-pressed={broadcast}
              onClick={() => terminals.setBroadcast(!broadcast)}
              className={cn(broadcast && 'bg-warning-soft text-warning hover:bg-warning-soft hover:text-warning')}
            >
              <Broadcast />
            </Button>
          </Tooltip>
          <Tooltip content="搜索输出 (Ctrl+Shift+F)" side="bottom">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="搜索输出"
              aria-pressed={search.open}
              disabled={!active}
              onClick={() => setSearch((s) => ({ ...s, open: !s.open }))}
              data-on={search.open}
              className={toolButton}
            >
              <MagnifyingGlass />
            </Button>
          </Tooltip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="终端设置">
                <GearSix />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>字号</DropdownMenuLabel>
              <div className="flex items-center gap-2 px-2 pb-2">
                <Button size="icon-sm" aria-label="减小字号" onClick={() => terminals.updateSettings({ fontSize: Math.max(10, settings.fontSize - 1) })}>
                  <Minus size={14} />
                </Button>
                <span className="flex-1 text-center text-sm font-medium">{settings.fontSize}px</span>
                <Button size="icon-sm" aria-label="增大字号" onClick={() => terminals.updateSettings({ fontSize: Math.min(26, settings.fontSize + 1) })}>
                  <Plus size={14} />
                </Button>
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>配色</DropdownMenuLabel>
              <div className="grid grid-cols-2 gap-1 px-1.5 pb-2">
                {Object.entries(THEMES).map(([key, t]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={settings.theme === key}
                    onClick={() => terminals.updateSettings({ theme: key })}
                    className={cn(
                      'flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs transition-colors duration-100',
                      settings.theme === key ? 'border-accent bg-accent-soft text-text' : 'border-border text-muted hover:text-text',
                    )}
                  >
                    <span className="flex h-3.5 w-6 shrink-0 overflow-hidden rounded-sm border border-border" style={{ background: t.theme.background }}>
                      <span className="m-auto size-1.5 rounded-full" style={{ background: t.theme.green }} />
                      <span className="m-auto size-1.5 rounded-full" style={{ background: t.theme.blue }} />
                    </span>
                    <span className="truncate">{t.label}</span>
                  </button>
                ))}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>光标</DropdownMenuLabel>
              <div className="flex gap-1 px-1.5 pb-2">
                {(['block', 'bar', 'underline'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={settings.cursorStyle === c}
                    onClick={() => terminals.updateSettings({ cursorStyle: c })}
                    className={cn(
                      'flex-1 rounded-md border px-2 py-1.5 text-xs transition-colors duration-100',
                      settings.cursorStyle === c ? 'border-accent bg-accent-soft text-text' : 'border-border text-muted hover:text-text',
                    )}
                  >
                    {c === 'block' ? '方块' : c === 'bar' ? '竖线' : '下划线'}
                  </button>
                ))}
              </div>
              <DropdownMenuSeparator />
              {(
                [
                  ['copyOnSelect', '选中即复制'],
                  ['rightClickPaste', '右键粘贴 / 复制'],
                  ['cursorBlink', '光标闪烁'],
                  ['confirmClose', '关闭已连接会话前确认'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center justify-between gap-2 px-2 py-1.5 text-sm text-text">
                  {label}
                  <Switch checked={settings[key]} onCheckedChange={(v) => terminals.updateSettings({ [key]: v })} />
                </label>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Tooltip content={sidebar ? '收起快捷命令' : '展开快捷命令'} side="bottom">
            <Button variant="ghost" size="icon-sm" aria-label="快捷命令" aria-pressed={sidebar} onClick={() => setSidebar((v) => !v)} data-on={sidebar} className={toolButton}>
              <Lightning />
            </Button>
          </Tooltip>
          <Tooltip content="全屏" side="bottom">
            <Button variant="ghost" size="icon-sm" aria-label="全屏" onClick={toggleFullscreen}>
              {document.fullscreenElement ? <CornersIn /> : <ArrowsOut />}
            </Button>
          </Tooltip>
        </div>
      </div>

      {broadcast && (
        <Alert
          tone="warning"
          className="shrink-0 rounded-none border-b border-border"
          action={
            <Button variant="link" size="sm" onClick={() => terminals.setBroadcast(false)}>
              关闭
            </Button>
          }
        >
          <p>
            同步输入已开启：你在任意窗格里敲的每个键都会同时发送到{' '}
            <span className="font-semibold">{sessions.filter((s) => s.status === 'connected').length}</span> 个已连接的会话。
          </p>
        </Alert>
      )}

      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 flex-col">
          {sessions.length === 0 ? (
            <div className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 pb-8">
              <EmptyState
                icon={<Plugs />}
                title="选择一台服务器开始"
                description="会话在后台保持连接：切换页面或标签都不会断开，支持分屏与同步输入。"
              />
              <div className="mx-auto grid w-full max-w-3xl gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {hosts.map((h) => {
                  const loc = geo.geoById.get(h.id)
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => open(h.name)}
                      className="flex items-center gap-2.5 rounded-md border border-border px-3 py-2 text-left transition-colors duration-100 hover:bg-bg"
                    >
                      <Plugs className="shrink-0 text-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-sm font-medium text-text">
                          <CountryFlag code={loc?.country_code} />
                          <span className="truncate">{h.name}</span>
                        </span>
                        <span className="block truncate font-mono text-xs text-muted">
                          {h.username}@{loc?.city || h.addr}
                        </span>
                      </span>
                      <LatencyPill item={geo.latencyById.get(h.id)} />
                    </button>
                  )
                })}
              </div>
            </div>
          ) : (
            <div
              className={cn(
                'grid min-h-0 flex-1 gap-px bg-border',
                layout === 'columns' && 'grid-cols-2',
                layout === 'rows' && 'grid-rows-2',
                layout === 'grid' && 'grid-cols-2 grid-rows-2',
              )}
            >
              {visiblePanes.map((id, i) => (
                <TermPane
                  key={`${layout}-${i}`}
                  session={sessions.find((s) => s.id === id)}
                  focused={id === activeId}
                  showHeader={layout !== 'single'}
                  onFocus={() => {
                    setFocusPane(i)
                    if (id) setActiveId(id)
                  }}
                  onDropFiles={uploadToSession}
                  onClose={closeSession}
                />
              ))}
            </div>
          )}

          {search.open && active && (
            <div className="absolute top-2 right-2 z-20 flex items-center gap-1 rounded-md border border-border bg-surface p-1 shadow-pop">
              <Input
                autoFocus
                aria-label="搜索输出"
                value={search.q}
                onChange={(event) => setSearch({ open: true, q: event.target.value, hits: [], i: 0, key: '' })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') runSearch(search.q, event.shiftKey ? 1 : -1)
                  if (event.key === 'Escape') {
                    setSearch((s) => ({ ...s, open: false }))
                    terminals.focus(active.id)
                  }
                }}
                placeholder={`在 ${sessionName(active)} 的输出中搜索…`}
                prefix={<MagnifyingGlass />}
                className="h-7 w-56 text-xs"
              />
              <span className="min-w-12 text-center text-xs text-muted">{search.hits.length ? `${search.i + 1}/${search.hits.length}` : search.q ? '0' : ''}</span>
              <Button size="sm" variant="ghost" onClick={() => runSearch(search.q, -1)}>
                上一个
              </Button>
              <Button size="sm" variant="ghost" onClick={() => runSearch(search.q, 1)}>
                下一个
              </Button>
              <Button size="icon-sm" variant="ghost" aria-label="关闭搜索" onClick={() => setSearch((s) => ({ ...s, open: false }))}>
                <X size={14} />
              </Button>
            </div>
          )}

          {/* 当前会话状态栏 */}
          {active && (
            <div className="flex h-7 shrink-0 items-center gap-3 overflow-hidden border-t border-border bg-bg px-3 text-xs whitespace-nowrap text-muted">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-text">
                <span className="size-1.5 shrink-0 rounded-full" style={{ background: SURFACE_DOT[STATUS[active.status].tone] }} />
                <span className="truncate">
                  {sessionName(active)} · {STATUS[active.status].label}
                </span>
              </span>
              <span className="hidden sm:inline">时长 {duration(active.connectedAt, active.status === 'connected' ? undefined : active.closedAt)}</span>
              <span className="hidden sm:inline">
                {active.cols}×{active.rows}
              </span>
              <span className="hidden md:inline">↓ {formatSize(active.bytesIn)} · ↑ {formatSize(active.bytesOut)}</span>
              {active.title && <span className="hidden truncate lg:inline">标题：{active.title}</span>}
              <span className="ml-auto flex shrink-0 items-center gap-0.5">
                {[
                  { label: '复制选中 (Ctrl+Shift+C)', icon: <Copy size={14} />, run: () => terminals.copySelection(active.id) },
                  { label: '粘贴 (Ctrl+Shift+V)', icon: <ClipboardText size={14} />, run: () => void terminals.pasteFromClipboard(active.id) },
                  { label: '清屏', icon: <Eraser size={14} />, run: () => terminals.clear(active.id) },
                  { label: '发送 Ctrl+C', icon: <span className="font-mono text-2xs font-semibold">^C</span>, run: () => terminals.input(active.id, '\x03') },
                  { label: '导出输出为 .log', icon: <DownloadSimple size={14} />, run: exportLog },
                  { label: '在文件管理中打开', icon: <FolderOpen size={14} />, run: () => navigate(`/files?host=${hosts.find((h) => h.name === active.host)?.id ?? ''}${active.cwd ? `&path=${encodeURIComponent(active.cwd)}` : ''}`) },
                  { label: '重命名', icon: <PencilSimple size={14} />, run: () => (setRenaming(active), setRenameValue(active.label ?? '')) },
                  active.status === 'connected'
                    ? { label: '断开', icon: <Plugs size={14} />, run: () => terminals.disconnect(active.id) }
                    : { label: '重新连接', icon: <ArrowClockwise size={14} />, run: () => void terminals.connect(active.id) },
                ].map((b) => (
                  <Tooltip key={b.label} content={b.label} side="top">
                    <Button variant="ghost" size="icon-xs" aria-label={b.label} onClick={b.run}>
                      {b.icon}
                    </Button>
                  </Tooltip>
                ))}
              </span>
            </div>
          )}
        </div>

        {/* 快捷命令侧栏 */}
        {sidebar && (
          <aside className="hidden w-64 shrink-0 flex-col border-l border-border bg-surface lg:flex">
            <PanelHeader
              title="快捷命令"
              description={broadcast ? '将发送到所有会话' : active ? `发送到 ${sessionName(active)}` : '先打开一个会话'}
              actions={
                <Button size="icon-sm" variant="ghost" aria-label="添加" onClick={() => setEditingSnippet({ id: `s${Date.now()}`, name: '', command: '', enter: true })}>
                  <Plus />
                </Button>
              }
            />
            <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
              {snippets.map((sn) => (
                <li key={sn.id} className="group relative">
                  <button
                    type="button"
                    disabled={!active || active.status !== 'connected'}
                    onClick={() => active && terminals.run(active.id, sn.command, sn.enter)}
                    className="w-full px-3 py-2 text-left transition-colors duration-100 hover:bg-bg focus-visible:-outline-offset-2 disabled:opacity-50"
                    title={sn.command}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-medium text-text">
                      <Lightning size={14} className="shrink-0 text-accent" />
                      <span className="truncate">{sn.name}</span>
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-xs text-muted">{sn.command}</span>
                  </button>
                  <div className="absolute top-1.5 right-1.5 hidden gap-0.5 group-focus-within:flex group-hover:flex">
                    <Button size="icon-xs" aria-label="编辑" onClick={() => setEditingSnippet(sn)}>
                      <PencilSimple size={14} />
                    </Button>
                    <Button size="icon-xs" aria-label="删除" className="hover:text-danger" onClick={() => setSnippets((list) => list.filter((x) => x.id !== sn.id))}>
                      <Trash size={14} />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-border px-3 py-2 text-xs text-faint">
              <p>Ctrl+Shift+C / V 复制粘贴 · 右键粘贴</p>
              <p>Alt+1…9 切换会话 · 拖文件到终端上传</p>
              <Button variant="link" size="sm" className="mt-1" onClick={() => setSnippets(DEFAULT_SNIPPETS)}>
                恢复默认命令
              </Button>
            </div>
          </aside>
        )}
      </div>

      {confirmElement}

      <Dialog
        open={editingSnippet != null}
        onOpenChange={(o) => !o && setEditingSnippet(null)}
        size="md"
        title={editingSnippet && snippets.some((s) => s.id === editingSnippet.id) ? '编辑快捷命令' : '添加快捷命令'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingSnippet(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              disabled={!editingSnippet?.name.trim() || !editingSnippet?.command.trim()}
              onClick={() => {
                if (!editingSnippet) return
                setSnippets((list) => (list.some((s) => s.id === editingSnippet.id) ? list.map((s) => (s.id === editingSnippet.id ? editingSnippet : s)) : [...list, editingSnippet]))
                setEditingSnippet(null)
              }}
            >
              保存
            </Button>
          </>
        }
      >
        {editingSnippet && (
          <div className="space-y-3">
            <Field label="名称" required>
              {(id) => <Input id={id} autoFocus value={editingSnippet.name} onChange={(e) => setEditingSnippet({ ...editingSnippet, name: e.target.value })} placeholder="例如 重启 nginx" />}
            </Field>
            <Field label="命令" required hint="可以写多行；会原样发送到终端">
              {(id) => <Textarea id={id} rows={4} value={editingSnippet.command} onChange={(e) => setEditingSnippet({ ...editingSnippet, command: e.target.value })} placeholder="systemctl restart nginx && systemctl status nginx --no-pager" />}
            </Field>
            <label className="flex items-center gap-2 text-sm text-text">
              <Switch checked={editingSnippet.enter} onCheckedChange={(v) => setEditingSnippet({ ...editingSnippet, enter: v })} />
              发送后自动回车执行
            </label>
          </div>
        )}
      </Dialog>

      <Dialog
        open={renaming != null}
        onOpenChange={(o) => !o && setRenaming(null)}
        size="sm"
        title="重命名会话"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenaming(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                if (renaming) terminals.rename(renaming.id, renameValue)
                setRenaming(null)
              }}
            >
              保存
            </Button>
          </>
        }
      >
        <Field label="显示名称" hint="留空则显示主机名">
          {(id) => (
            <Input
              id={id}
              autoFocus
              value={renameValue}
              placeholder={renaming?.host}
              onChange={(e) => setRenameValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && renaming) {
                  terminals.rename(renaming.id, renameValue)
                  setRenaming(null)
                }
              }}
            />
          )}
        </Field>
      </Dialog>
    </div>
  )
}
