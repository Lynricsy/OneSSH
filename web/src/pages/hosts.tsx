import {
  Archive,
  CaretUp,
  ChartLine,
  DotsThree,
  FolderOpen,
  GlobeHemisphereEast,
  HardDrives,
  Key,
  LockKey,
  MagnifyingGlass,
  Plus,
  Pulse,
  Terminal,
  UploadSimple,
} from '@phosphor-icons/react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Controller, useForm } from 'react-hook-form'
import { useEffect, useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  useArchiveHost,
  useDeleteHost,
  useDeleteHosts,
  useHosts,
  useKeys,
  useResetFingerprint,
  useSaveHost,
  useTestHost,
  useUnarchiveHost,
} from '@/api/queries'
import type { Host, HostPayload } from '@/api/types'
import { HostConnection } from '@/components/host-connection'
import { InlineKeyUpload } from '@/components/inline-key-upload'
import { LocationCell } from '@/components/location-cell'
import { StatStrip } from '@/components/ui/stat-strip'
import { isLocated, useServerLocations } from '@/lib/use-locations'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Badge, Dot } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Code } from '@/components/ui/code'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Dialog } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EmptyState } from '@/components/ui/empty-state'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MultiSelect } from '@/components/ui/multi-select'
import { PageHeader } from '@/components/ui/page-header'
import { PageTransition } from '@/components/ui/page-transition'
import { Select } from '@/components/ui/select'
import { SelectionBar } from '@/components/ui/selection-bar'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/cn'

type ConfirmState =
  | { kind: 'reset' | 'delete' | 'archive'; host: Host }
  | { kind: 'batch-delete' }
  | null

const emptyForm: HostPayload = {
  name: '',
  username: '',
  addr: '',
  port: 22,
  auth_type: 'password',
  password: undefined,
  key_id: undefined,
  jump_host: undefined,
  monitor_enabled: true,
  tags: [],
}

/** 与后端 hostmanager.normalizeTags 对齐：最多 16 个标签，每个至多 32 个 Unicode 字符 */
const MAX_TAGS = 16
const MAX_TAG_LENGTH = 32

/**
 * 后端 hostmanager.normalizeTags 走 Go 的 strings.ToLower：逐 rune 的 simple 小写映射。
 * JS 的 toLowerCase 对整串按完整 Unicode 规则来，还会看上下文——`ΟΣ` 的词尾 Σ 落成 ς，
 * `ΟΣ` 与 `οσ` 于是拿到两个不同的键，前端判重就和后端不是同一套规则了。
 * 所以逐 code point 单独取小写切断上下文（Σ 恒为 σ），再对「单个 code point 被展开成多个」
 * 的情况只保留首个（`İ` → `i` + U+0307，Go 只映射到 `i`），结果正好等于 simple 映射。
 */
const simpleLowerKey = (tag: string) => {
  let key = ''
  for (const ch of tag) {
    const lower = ch.toLowerCase()
    if (lower.length === ch.length) {
      key += lower
      continue
    }
    // 按 code point 解构，取首个映射；代理对不会被劈成半个字符
    const [head] = lower
    key += head
  }
  return key
}

/**
 * 按上面那把小写键去重、保留首次出现的拼写，与后端 normalizeTags 判定同一批标签重复。
 * 候选列表与已选值共用一份规则，`Web` 与 `web`、`ΟΣ` 与 `οσ` 都不会同时存在。
 */
const dedupeTags = (tags: string[]) => {
  const seen = new Set<string>()
  return tags.filter((tag) => {
    const key = simpleLowerKey(tag)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * TOFU 未完成是全新主机的正常初始状态，不是故障。
 * 用一个警告色小圆点点到为止，避免整列黄色 badge 把视线从主机名上抢走。
 */
const FingerprintCell = ({ host }: { host: Host }) =>
  host.hostkey_fp ? (
    <Code className="max-w-full" copyable title={host.hostkey_fp}>
      {host.hostkey_fp}
    </Code>
  ) : (
    <span className="inline-flex items-center gap-2 text-[12px] text-muted">
      <Dot className="bg-warning" />
      待首次信任
    </span>
  )

/**
 * 监控开关是状态而非属性，与指纹共用「圆点 + 文字」这一套状态语汇。
 * 归档主机的开关配置仍保留，但轮询已停，统一压成灰点，不让「启用」暗示仍在采集。
 */
const MonitorCell = ({ host }: { host: Host }) => (
  <span
    className={cn(
      'inline-flex items-center gap-2 text-[12px]',
      host.archived ? 'text-faint' : 'text-muted',
    )}
    title={host.archived && host.monitor_enabled ? '归档期间不采集，取消归档后恢复' : undefined}
  >
    <Dot className={host.monitor_enabled && !host.archived ? 'bg-accent' : 'bg-border-strong'} />
    {!host.monitor_enabled ? '关闭' : host.archived ? '已暂停' : '启用'}
  </span>
)

/** 主机名 + 归档标记：桌面表格与移动卡片共用，徽章固定宽度、不随长名被截断 */
const HostName = ({ host }: { host: Host }) => (
  <div className="flex min-w-0 items-center gap-2">
    <span
      className={cn('truncate leading-5 font-medium', host.archived ? 'text-muted' : 'text-text')}
    >
      {host.name}
    </span>
    {host.archived && <Badge className="shrink-0">已归档</Badge>}
  </div>
)

/** 标签是分组属性而非状态：平铺徽章、允许换行，没有标签时用破折号留白 */
const TagsCell = ({ host }: { host: Host }) =>
  host.tags.length > 0 ? (
    <span className="flex flex-wrap items-center gap-1">
      {host.tags.map((tag) => (
        <Badge key={tag} variant="accent">
          {tag}
        </Badge>
      ))}
    </span>
  ) : (
    <span className="text-muted">—</span>
  )


export function HostsPage() {
  const hosts = useHosts()
  const keys = useKeys()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Host>()
  const [testingId, setTestingId] = useState<number>()
  const [confirm, setConfirm] = useState<ConfirmState>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  // 主机弹窗里的「就地上传私钥」面板；没有任何密钥时直接展开，省一次点击
  const [uploadOpen, setUploadOpen] = useState(false)
  const monitorId = useId()
  const save = useSaveHost(editing?.id)
  const deleteHost = useDeleteHost()
  const deleteHosts = useDeleteHosts()
  const resetFingerprint = useResetFingerprint()
  const archiveHost = useArchiveHost()
  const unarchiveHost = useUnarchiveHost()
  const testHost = useTestHost()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const geo = useServerLocations({ includeArchived: true })
  const {
    register,
    control,
    watch,
    reset,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<HostPayload>({ defaultValues: emptyForm, shouldUnregister: true })
  const authType = watch('auth_type')

  // 列表一次拉全量且无服务端分页，过滤全部在前端本地做，改动即生效、不发请求
  const [query, setQuery] = useState('')
  const [filterTags, setFilterTags] = useState<string[]>([])
  const [filterAuth, setFilterAuth] = useState<'all' | 'password' | 'key'>('all')
  const [filterMonitor, setFilterMonitor] = useState<'all' | 'on' | 'off'>('all')
  // 归档主机默认隐藏：它们已退出日常运维，混在列表里只会稀释注意力
  const [filterArchived, setFilterArchived] = useState<'active' | 'archived' | 'all'>('active')
  const tagFilterId = useId()
  const authFilterId = useId()
  const monitorFilterId = useId()
  const archivedFilterId = useId()

  /** 全部主机已有标签的去重集合，同时喂给过滤条与表单的可选项 */
  const allTags = useMemo(
    () => [...new Set((hosts.data ?? []).flatMap((host) => host.tags))].sort(),
    [hosts.data],
  )

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return (hosts.data ?? []).filter((host) => {
      if (
        q &&
        ![host.name, host.addr, host.username].some((text) => text.toLowerCase().includes(q))
      )
        return false
      // 标签取「任一交集即命中」：多选是扩面而不是收窄
      if (filterTags.length > 0 && !host.tags.some((tag) => filterTags.includes(tag))) return false
      if (filterAuth !== 'all' && host.auth_type !== filterAuth) return false
      if (filterMonitor !== 'all' && host.monitor_enabled !== (filterMonitor === 'on')) return false
      if (filterArchived !== 'all' && host.archived !== (filterArchived === 'archived'))
        return false
      return true
    })
  }, [hosts.data, query, filterTags, filterAuth, filterMonitor, filterArchived])

  /**
   * 过滤条把主机移出视野后，它就不该继续留在选中态里：批量删除只作用于当前看得见的选择，
   * 否则改一次筛选就可能删掉一台根本不在列表里的主机。
   */
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0) return prev
      const visible = new Set(filtered.map((host) => host.id))
      const next = new Set([...prev].filter((id) => visible.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [filtered])

  /** 列表本身非空、只是被过滤条件清空时，换一套空态文案引导清除条件 */
  const narrowedToNothing = (hosts.data?.length ?? 0) > 0 && filtered.length === 0

  const openCreate = () => {
    setEditing(undefined)
    reset(emptyForm)
    setUploadOpen(false)
    setDialogOpen(true)
  }

  const openEdit = (host: Host) => {
    setEditing(host)
    // 私密凭据不能由列表响应恢复；显式清空可避免误把旧值再次提交。
    // 跳板在视图里是 id、在载荷里是 name，回显时换算一次。
    reset({
      ...host,
      password: undefined,
      jump_host: hosts.data?.find((item) => item.id === host.jump_host_id)?.name,
    })
    setUploadOpen(false)
    setDialogOpen(true)
  }

  const submit = handleSubmit(async (values) => {
    // 空字符串是「直连」选项的值，归一成 undefined 才符合后端「省略即清除」的整体替换语义。
    const base = { ...values, jump_host: values.jump_host || undefined }
    const payload: HostPayload =
      values.auth_type === 'key'
        ? { ...base, password: undefined }
        : { ...base, key_id: undefined, password: values.password || undefined }
    await save.mutateAsync(payload)
    setDialogOpen(false)
  })

  const test = async (host: Host) => {
    setTestingId(host.id)
    const request = testHost.mutateAsync(host.id)
    toast.promise(request, {
      loading: `正在连接 ${host.name}`,
      success: (result) => result.output || '连接成功',
      error: (error) => (error as Error).message,
    })
    try {
      await request
    } catch {
      // 错误已由 toast.promise 呈现，这里只负责收敛 loading 状态。
    } finally {
      setTestingId(undefined)
    }
  }

  const hostMenu = (host: Host) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`${host.name} 操作`}>
          <DotsThree size={18} weight="bold" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {!host.archived && (
          <>
            <DropdownMenuItem onSelect={() => navigate(`/terminal?host=${encodeURIComponent(host.name)}`)}>
              <Terminal size={14} />
              打开终端
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate(`/files?host=${host.id}`)}>
              <FolderOpen size={14} />
              浏览文件
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate(`/metrics?host=${host.id}`)}>
              <ChartLine size={14} />
              查看指标
            </DropdownMenuItem>
            {/* 地图页默认不含归档主机，未定位主机也不在落点里：只给能真正定位到的主机这一项 */}
            {isLocated(geo.geoById.get(host.id)) && (
              <DropdownMenuItem onSelect={() => navigate(`/map?host=${host.id}`)}>
                <GlobeHemisphereEast size={14} />
                在地图中查看
              </DropdownMenuItem>
            )}
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openEdit(host)}>编辑</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setConfirm({ kind: 'reset', host })}>
          重置指纹
        </DropdownMenuItem>
        {host.archived ? (
          // 取消归档只是恢复原状，不需要二次确认
          <DropdownMenuItem onSelect={() => unarchiveHost.mutate(host.id)}>取消归档</DropdownMenuItem>
        ) : (
          <DropdownMenuItem onSelect={() => setConfirm({ kind: 'archive', host })}>
            归档
          </DropdownMenuItem>
        )}
        <DropdownMenuItem danger onSelect={() => setConfirm({ kind: 'delete', host })}>
          删除
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  // 命令面板 / 其他页面带 ?new=1 进来：直接打开添加主机弹窗
  useEffect(() => {
    if (searchParams.get('new') !== '1') return
    openCreate()
    searchParams.delete('new')
    setSearchParams(searchParams, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams])

  const activeHosts = (hosts.data ?? []).filter((host) => !host.archived)
  const hostStats = {
    active: activeHosts.length,
    archived: (hosts.data?.length ?? 0) - activeHosts.length,
    key: activeHosts.filter((host) => host.auth_type === 'key').length,
    password: activeHosts.filter((host) => host.auth_type === 'password').length,
    monitored: activeHosts.filter((host) => host.monitor_enabled).length,
    pending: activeHosts.filter((host) => !host.hostkey_fp).length,
  }

  // 显式列宽：属性列定宽、余量全部给主机名列，避免最后一列前出现上百像素空档。
  const columns: Column<Host>[] = [
    {
      key: 'name',
      title: '主机',
      className: 'min-w-[220px]',
      render: (host) => (
        <div className="min-w-0">
          <HostName host={host} />
          <HostConnection host={host} />
        </div>
      ),
    },
    {
      key: 'location',
      title: '位置 / 延迟',
      className: 'hidden w-[190px] lg:table-cell',
      render: (host) => (
        <LocationCell info={geo.geoById.get(host.id)} latency={geo.latencyById.get(host.id)} />
      ),
    },
    {
      key: 'auth_type',
      title: '认证',
      className: 'w-[112px]',
      render: (host) => (
        <span className="text-[13px] text-muted">
          {host.auth_type === 'key' ? 'SSH 密钥' : '密码'}
        </span>
      ),
    },
    {
      key: 'tags',
      title: '标签',
      className: 'w-[168px]',
      render: (host) => <TagsCell host={host} />,
    },
    {
      key: 'hostkey_fp',
      title: '指纹',
      className: 'hidden w-[280px] 2xl:table-cell',
      render: (host) => <FingerprintCell host={host} />,
    },
    {
      key: 'monitor_enabled',
      title: '监控',
      className: 'w-[104px]',
      render: (host) => <MonitorCell host={host} />,
    },
    {
      key: 'actions',
      title: '操作',
      className: 'w-[136px] text-right',
      render: (host) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            size="sm"
            variant="outline"
            // 定宽：spinner 出现时按钮不再变宽，避免整行操作区在测试过程中抖动
            className="min-w-[76px]"
            loading={testingId === host.id}
            onClick={() => void test(host)}
          >
            测试
          </Button>
          {hostMenu(host)}
        </div>
      ),
    },
  ]

  const emptyState = (
    <EmptyState
      icon={<HardDrives size={22} />}
      title="还没有 SSH 主机"
      description="添加主机后即可使用终端、文件与指标。"
      action={
        <Button variant="primary" onClick={openCreate}>
          <Plus size={15} />
          添加主机
        </Button>
      }
    />
  )

  const noMatchState = (
    <EmptyState
      icon={<MagnifyingGlass size={22} />}
      title="没有匹配过滤条件的主机"
      description="换个关键词，或放宽标签、认证、监控与归档筛选。"
      action={
        <Button
          variant="outline"
          onClick={() => {
            setQuery('')
            setFilterTags([])
            setFilterAuth('all')
            setFilterMonitor('all')
            setFilterArchived('all')
          }}
        >
          清除筛选
        </Button>
      }
    />
  )

  return (
    <PageTransition>
      <PageHeader
        title="主机"
        subtitle="SSH 目标、认证方式与 TOFU 指纹"
        actions={
          <Button variant="primary" onClick={openCreate}>
            <Plus size={15} />
            添加主机
          </Button>
        }
      />

      <StatStrip
        items={[
          {
            label: '在役主机',
            value: hostStats.active,
            hint: hostStats.archived ? `另有 ${hostStats.archived} 台已归档` : '没有归档主机',
            icon: <HardDrives size={18} weight="duotone" />,
            tone: '#14b8a6',
            onClick: () => setFilterArchived('active'),
          },
          {
            label: '密钥认证',
            value: hostStats.key,
            hint: `${hostStats.password} 台使用密码`,
            icon: <Key size={18} weight="duotone" />,
            tone: '#6366f1',
            onClick: () => setFilterAuth('key'),
          },
          {
            label: '资源监控',
            value: hostStats.monitored,
            hint: hostStats.active ? `覆盖 ${Math.round((hostStats.monitored / hostStats.active) * 100)}%` : '—',
            icon: <Pulse size={18} weight="duotone" />,
            tone: '#22c55e',
            onClick: () => setFilterMonitor('on'),
          },
          {
            label: '待首次信任',
            value: hostStats.pending,
            hint: hostStats.pending ? '点「测试」完成 TOFU 指纹固定' : '指纹全部已固定',
            icon: <LockKey size={18} weight="duotone" />,
            tone: hostStats.pending ? '#f59e0b' : '#94a3b8',
          },
          {
            label: '分布地区',
            value: geo.countries.length,
            hint: geo.avgLatency != null ? `平均延迟 ${geo.avgLatency} ms` : `${geo.cityCount} 座城市`,
            icon: <GlobeHemisphereEast size={18} weight="duotone" />,
            tone: '#0ea5e9',
            onClick: () => navigate('/map'),
          },
          {
            label: '已归档',
            value: hostStats.archived,
            hint: '保留配置，退出监控与 MCP',
            icon: <Archive size={18} weight="duotone" />,
            tone: '#94a3b8',
            onClick: () => setFilterArchived('archived'),
          },
        ]}
      />

      {/* 一份过滤条同时驱动桌面表格与移动端卡片；窄屏下各项整行堆叠 */}
      <Card className="mb-4 flex flex-wrap items-center gap-2 p-2.5">
        <div className="min-w-0 flex-1 sm:min-w-[200px]">
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索名称、地址或用户名"
            aria-label="搜索名称、地址或用户名"
            spellCheck={false}
            prefix={<MagnifyingGlass size={14} />}
          />
        </div>
        <label htmlFor={tagFilterId} className="sr-only">
          按标签筛选
        </label>
        <div className="w-full sm:w-44">
          <MultiSelect
            id={tagFilterId}
            value={filterTags}
            onChange={setFilterTags}
            placeholder="全部标签"
            searchPlaceholder="搜索标签…"
            options={allTags.map((tag) => ({ value: tag, label: tag }))}
          />
        </div>
        <label htmlFor={authFilterId} className="sr-only">
          按认证方式筛选
        </label>
        <Select
          id={authFilterId}
          className="w-full sm:w-36"
          value={filterAuth}
          onChange={setFilterAuth}
          options={[
            { value: 'all', label: '全部认证' },
            { value: 'password', label: '密码' },
            { value: 'key', label: 'SSH 密钥' },
          ]}
        />
        <label htmlFor={monitorFilterId} className="sr-only">
          按监控状态筛选
        </label>
        <Select
          id={monitorFilterId}
          className="w-full sm:w-36"
          value={filterMonitor}
          onChange={setFilterMonitor}
          options={[
            { value: 'all', label: '全部监控' },
            { value: 'on', label: '启用' },
            { value: 'off', label: '关闭' },
          ]}
        />
        <label htmlFor={archivedFilterId} className="sr-only">
          按归档状态筛选
        </label>
        <Select
          id={archivedFilterId}
          className="w-full sm:w-36"
          value={filterArchived}
          onChange={setFilterArchived}
          options={[
            { value: 'active', label: '未归档' },
            { value: 'archived', label: '已归档' },
            { value: 'all', label: '全部主机' },
          ]}
        />
      </Card>

      <Card className="hidden md:block">
        <DataTable
          columns={columns}
          rows={filtered}
          rowKey={(host) => host.id}
          loading={hosts.isLoading}
          empty={narrowedToNothing ? noMatchState : emptyState}
          selection={{ selected, onChange: setSelected }}
        />
      </Card>

      <div className="space-y-3 md:hidden">
        {hosts.isLoading ? (
          Array.from({ length: 3 }, (_, index) => (
            <Card key={index} className="space-y-3 p-4">
              <Skeleton className="h-5 w-2/5" />
              <Skeleton className="h-4 w-3/5" />
              <Skeleton className="h-8 w-full" />
            </Card>
          ))
        ) : filtered.length ? (
          filtered.map((host) => (
            <Card
              key={host.id}
              className={cn('min-w-0 p-4', selected.has(host.id) && 'border-accent')}
            >
              <div className="flex min-w-0 items-start justify-between gap-2">
                <div className="flex min-w-0 items-start gap-2.5">
                  <Checkbox
                    className="mt-1"
                    checked={selected.has(host.id)}
                    onCheckedChange={() =>
                      setSelected((prev) => {
                        const next = new Set(prev)
                        if (next.has(host.id)) next.delete(host.id)
                        else next.add(host.id)
                        return next
                      })
                    }
                    aria-label={`选择主机 ${host.name}`}
                  />
                  <div className="min-w-0 pt-0.5">
                    <HostName host={host} />
                    <HostConnection host={host} />
                  </div>
                </div>
                {hostMenu(host)}
              </div>
              {/* 窄屏没有表头，用定值标签列把属性对齐成一张迷你规格表 */}
              <dl className="mt-3 grid grid-cols-[52px_minmax(0,1fr)] items-center gap-y-2 text-[12px]">
                <dt className="text-muted">认证</dt>
                <dd className="text-text">{host.auth_type === 'key' ? 'SSH 密钥' : '密码'}</dd>
                <dt className="text-muted">标签</dt>
                <dd className="min-w-0">
                  <TagsCell host={host} />
                </dd>
                <dt className="text-muted">跳板</dt>
                <dd className="text-text">
                  {hosts.data?.find((item) => item.id === host.jump_host_id)?.name ?? '直连'}
                </dd>
                <dt className="text-muted">指纹</dt>
                <dd className="min-w-0">
                  <FingerprintCell host={host} />
                </dd>
                <dt className="text-muted">监控</dt>
                <dd>
                  <MonitorCell host={host} />
                </dd>
              </dl>
              <Button
                className="mt-4 w-full"
                variant="outline"
                loading={testingId === host.id}
                onClick={() => void test(host)}
              >
                测试连接
              </Button>
            </Card>
          ))
        ) : (
          <Card className="p-4">{narrowedToNothing ? noMatchState : emptyState}</Card>
        )}
      </div>

      <Dialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        size="md"
        title={editing ? '编辑主机' : '添加主机'}
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setDialogOpen(false)}>
              取消
            </Button>
            <Button type="submit" form="host-form" variant="primary" loading={save.isPending}>
              保存
            </Button>
          </>
        }
      >
        {/* 6 列栅格：端口只占 2 列，凭据与认证方式并排——切换认证方式时不再挤动下方行 */}
        <form id="host-form" className="grid gap-4 sm:grid-cols-6" onSubmit={submit}>
          <Field label="名称" required error={errors.name?.message} className="sm:col-span-3">
            {(id) => (
              <Input
                id={id}
                autoFocus
                invalid={Boolean(errors.name)}
                {...register('name', { required: '请输入名称' })}
              />
            )}
          </Field>
          <Field label="用户名" required error={errors.username?.message} className="sm:col-span-3">
            {(id) => (
              <Input
                id={id}
                invalid={Boolean(errors.username)}
                {...register('username', { required: '请输入用户名' })}
              />
            )}
          </Field>
          <Field label="地址" required error={errors.addr?.message} className="sm:col-span-4">
            {(id) => (
              <Input
                id={id}
                invalid={Boolean(errors.addr)}
                placeholder="主机名或 IP 地址"
                {...register('addr', { required: '请输入地址' })}
              />
            )}
          </Field>
          <Field label="端口" required error={errors.port?.message} className="sm:col-span-2">
            {(id) => (
              <Input
                id={id}
                type="number"
                min={1}
                max={65535}
                // 端口不适合用步进箭头微调，隐藏原生 spinner 免得悬停时冒出与体系无关的控件
                className="tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                invalid={Boolean(errors.port)}
                {...register('port', {
                  required: '请输入端口',
                  valueAsNumber: true,
                  min: { value: 1, message: '端口不能小于 1' },
                  max: { value: 65535, message: '端口不能大于 65535' },
                })}
              />
            )}
          </Field>
          <Field
            label="认证方式"
            required
            error={errors.auth_type?.message}
            className="sm:col-span-3"
          >
            {(id) => (
              <Controller
                name="auth_type"
                control={control}
                rules={{ required: '请选择认证方式' }}
                render={({ field }) => (
                  <Select
                    id={id}
                    value={field.value}
                    onChange={field.onChange}
                    invalid={Boolean(errors.auth_type)}
                    options={[
                      { value: 'password', label: '密码' },
                      { value: 'key', label: 'SSH 密钥' },
                    ]}
                  />
                )}
              />
            )}
          </Field>

          {authType === 'key' ? (
            <Field
              label="密钥"
              required
              error={errors.key_id?.message}
              hint={keys.data?.length === 0 ? '还没有密钥，可在下方直接上传私钥文件' : undefined}
              className="sm:col-span-3"
            >
              {(id) => (
                <Controller
                  name="key_id"
                  control={control}
                  rules={{ required: '请选择或上传密钥' }}
                  render={({ field }) => (
                    <Select
                      id={id}
                      value={field.value}
                      onChange={field.onChange}
                      options={(keys.data ?? []).map((key) => ({ value: key.id, label: key.name }))}
                      placeholder="选择密钥"
                      invalid={Boolean(errors.key_id)}
                    />
                  )}
                />
              )}
            </Field>
          ) : (
            <Field
              label={editing ? '新密码' : '密码'}
              required={!editing}
              error={errors.password?.message}
              hint={editing ? '留空则不修改' : undefined}
              className="sm:col-span-3"
            >
              {(id) => (
                <Input
                  id={id}
                  type="password"
                  autoComplete="new-password"
                  invalid={Boolean(errors.password)}
                  {...register('password', { required: editing ? false : '请输入密码' })}
                />
              )}
            </Field>
          )}

          {authType === 'key' && (
            <div className="space-y-2 sm:col-span-6">
              {(uploadOpen || keys.data?.length === 0) && (
                <InlineKeyUpload
                  existingNames={(keys.data ?? []).map((key) => key.name)}
                  onCreated={(key) => {
                    setValue('key_id', key.id, { shouldValidate: true, shouldDirty: true })
                    setUploadOpen(false)
                  }}
                />
              )}
              {(keys.data?.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setUploadOpen((open) => !open)}
                  className="inline-flex items-center gap-1.5 rounded-[6px] px-1 py-0.5 text-[12px] font-medium text-accent transition-colors hover:text-accent-hover"
                >
                  {uploadOpen ? <CaretUp size={13} /> : <UploadSimple size={13} />}
                  {uploadOpen ? '收起上传' : '没有合适的密钥？上传私钥文件'}
                </button>
              )}
            </div>
          )}

          <Field label="跳板主机" hint="选中后先经该主机建立隧道再连目标" className="sm:col-span-6">
            {(id) => (
              <Controller
                name="jump_host"
                control={control}
                render={({ field }) => (
                  <Select
                    id={id}
                    // 选项取主机 id 而非主机名：后端只校验名称非空、不限字符集，任何字符串哨兵
                    // 都可能与真实主机名撞车；id 恒为正整数，0 可以安全表示「直连」。
                    // 载荷仍按名称提交，两侧在这里换算。
                    value={hosts.data?.find((item) => item.name === field.value)?.id ?? 0}
                    onChange={(value) =>
                      field.onChange(hosts.data?.find((item) => item.id === value)?.name ?? '')
                    }
                    placeholder="直连（不使用跳板）"
                    options={[
                      { value: 0, label: '直连（不使用跳板）' },
                      ...(hosts.data ?? [])
                        // 后端拒绝让未归档主机经由已归档跳板连接；仅保留当前已选中的值以便原样回显
                        .filter((item) => item.name !== editing?.name && (!item.archived || item.name === field.value))
                        .map((item) => ({ value: item.id, label: item.name })),
                    ]}
                  />
                )}
              />
            )}
          </Field>

          <Field
            label="标签"
            hint={`用于按用途或环境分组，可输入新标签回车创建；最多 ${MAX_TAGS} 个、每个 ${MAX_TAG_LENGTH} 字符`}
            className="sm:col-span-6"
          >
            {(id) => (
              <Controller
                name="tags"
                control={control}
                render={({ field }) => {
                  // 已选值先归一，勾选/回车/创建三条路径就都从同一份干净数组出发
                  const current = dedupeTags(field.value ?? [])
                  return (
                    <MultiSelect
                      id={id}
                      value={current}
                      // 所有选择入口都收敛到这里：勾选与回车同样要按小写键去重，不只是创建路径
                      onChange={(next) => field.onChange(dedupeTags(next))}
                      placeholder="选择或创建标签"
                      searchPlaceholder="搜索或输入新标签…"
                      // 候选 = 已有标签 ∪ 当前值：刚创建、还没保存到任何主机的标签也要能回显 label；
                      // 同一份去重让下拉里不会并列出现 `Web` 与 `web`
                      options={dedupeTags([...current, ...allTags]).map((tag) => ({
                        value: tag,
                        label: tag,
                      }))}
                      maxSelected={MAX_TAGS}
                      onCreateOption={(label) => {
                        const tag = label.trim()
                        if (!tag) return
                        // 限制与后端一致，拦在输入这一刻，而不是等提交才回一句报错
                        if ([...tag].length > MAX_TAG_LENGTH) {
                          toast.error(`标签「${tag}」超过 ${MAX_TAG_LENGTH} 字符`)
                          return
                        }
                        if (current.length >= MAX_TAGS) {
                          toast.error(`标签最多 ${MAX_TAGS} 个`)
                          return
                        }
                        field.onChange(dedupeTags([...current, tag]))
                      }}
                    />
                  )
                }}
              />
            )}
          </Field>

          {/* 开关不是会报错的字段，改用一块 surface-2 行：说明与控件同一行，也给表单收了个尾 */}
          <Controller
            name="monitor_enabled"
            control={control}
            render={({ field }) => (
              <div className="flex items-center justify-between gap-4 rounded-[8px] bg-surface-2 px-3 py-2.5 sm:col-span-6">
                <div className="space-y-0.5">
                  <Label htmlFor={monitorId}>资源监控</Label>
                  <p className="text-[12px] text-muted">定期采集 CPU、内存、负载与磁盘</p>
                </div>
                <Switch id={monitorId} checked={field.value} onCheckedChange={field.onChange} />
              </div>
            )}
          />
        </form>
      </Dialog>

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button variant="danger" size="sm" onClick={() => setConfirm({ kind: 'batch-delete' })}>
          删除
        </Button>
      </SelectionBar>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null)
        }}
        title={
          confirm?.kind === 'reset'
            ? '重置主机指纹？'
            : confirm?.kind === 'archive'
              ? '归档主机？'
              : confirm?.kind === 'batch-delete'
                ? `批量删除 ${selected.size} 台主机？`
                : '删除主机？'
        }
        description={
          confirm?.kind === 'reset'
            ? `${confirm.host.name} 下次连接将重新执行 TOFU 首次信任。`
            : confirm?.kind === 'archive'
              ? `${confirm.host.name} 归档后保留配置、凭据、令牌授权与历史记录，但停止监控、断开连接，Agent 将无法再看到或操作这台主机；随时可取消归档恢复。`
              : confirm?.kind === 'batch-delete'
                ? '所选主机及其令牌授权会一并失效，此操作不可撤销。'
                : `${confirm?.host.name ?? ''} 及其令牌授权会一并失效，此操作不可撤销。`
        }
        confirmText={
          confirm?.kind === 'reset' ? '重置' : confirm?.kind === 'archive' ? '归档' : '删除'
        }
        danger={confirm?.kind === 'delete' || confirm?.kind === 'batch-delete'}
        onConfirm={async () => {
          if (!confirm) return
          if (confirm.kind === 'reset') return resetFingerprint.mutateAsync(confirm.host.id)
          if (confirm.kind === 'delete' || confirm.kind === 'archive') {
            const mutation = confirm.kind === 'delete' ? deleteHost : archiveHost
            await mutation.mutateAsync(confirm.host.id)
            // 成功才摘掉选中项：失败时保留，批量条上还能看到它并重试；
            // 归档后主机已退出日常操作，也不该继续挂在批量选择里
            setSelected((prev) => {
              if (!prev.has(confirm.host.id)) return prev
              const next = new Set(prev)
              next.delete(confirm.host.id)
              return next
            })
            return
          }
          // 失败的留在选中态：列表刷新后用户能直接看到哪些没删掉，可立即重试
          const { failedIds } = await deleteHosts.mutateAsync([...selected])
          setSelected(new Set(failedIds))
        }}
      />
    </PageTransition>
  )
}
