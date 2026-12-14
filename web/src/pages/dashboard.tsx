import { lazy, Suspense, useMemo, useState } from 'react'
import { ArrowsClockwise, HardDrives, Plus } from '@phosphor-icons/react'
import { useQueries } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { api } from '@/api/client'
import { queryKeys, useAudit, useHosts } from '@/api/queries'
import type { Audit, Host, Metric } from '@/api/types'
import { HostConnection } from '@/components/host-connection'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { chartAxisTick, chartColor, chartCursor, chartGrid, ChartLegend, ChartTooltip } from '@/components/ui/chart'
import { DataTable, type Column } from '@/components/ui/data-table'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { Panel, PanelGrid, PanelHeader } from '@/components/ui/panel'
import { Progress } from '@/components/ui/progress'
import { Segmented } from '@/components/ui/segmented'
import { Skeleton } from '@/components/ui/skeleton'
import { StatRow, type Stat } from '@/components/ui/stat-row'
import { cn } from '@/lib/cn'
import { toneVar, usageTone, type Tone } from '@/lib/tone'

// 分布地图连同世界边界数据按需加载，不拖慢概览页首屏
const DashboardGeo = lazy(() => import('@/components/dashboard-geo'))

/* ── 数据整形 ─────────────────────────────────────────────────────── */

const RANGES = [
  { hours: 1, label: '1 小时', bucketMs: 60_000 },
  { hours: 6, label: '6 小时', bucketMs: 5 * 60_000 },
  { hours: 24, label: '24 小时', bucketMs: 15 * 60_000 },
] as const

type MetricKey = 'cpu' | 'mem' | 'load'

const METRICS: Record<MetricKey, { label: string; unit: string; digits: number }> = {
  cpu: { label: 'CPU', unit: '%', digits: 1 },
  mem: { label: '内存', unit: '%', digits: 1 },
  load: { label: '负载', unit: '', digits: 2 },
}

/** 采样间隔默认 60 秒；超过 5 分钟没有新点就不再算「新鲜」 */
const FRESH_MS = 5 * 60_000

const memPct = (m: Metric) =>
  m.mem_total_kb ? ((m.mem_used_kb ?? 0) / m.mem_total_kb) * 100 : undefined

/** 磁盘取最满的「真实」挂载点：/run、/dev/shm 这类 tmpfs 只有几十 MB，不能代表磁盘压力 */
const diskPct = (m: Metric) => {
  // df 没有输出时后端会给 disks: null，一条坏采样不能让整个概览崩掉
  const disks = m.disks ?? []
  const real = disks.filter((d) => d.total_kb >= 1 << 20)
  const list = real.length ? real : disks
  let worst: number | undefined
  for (const d of list) {
    if (!d.total_kb) continue
    const pct = (d.used_kb / d.total_kb) * 100
    worst = worst == null ? pct : Math.max(worst, pct)
  }
  return worst
}

const metricValue = (m: Metric, key: MetricKey) =>
  key === 'cpu' ? m.cpu_pct : key === 'mem' ? memPct(m) : m.load1

type HealthStatus = 'healthy' | 'warning' | 'critical' | 'stale' | 'nodata'

const STATUS_META: Record<HealthStatus, { label: string; tone: Tone }> = {
  healthy: { label: '健康', tone: 'success' },
  warning: { label: '偏高', tone: 'warning' },
  critical: { label: '告警', tone: 'danger' },
  stale: { label: '采样中断', tone: 'default' },
  nodata: { label: '无数据', tone: 'default' },
}

type Snapshot = {
  host: Host
  color: string
  series: Metric[]
  latest?: Metric
  cpu?: number
  mem?: number
  disk?: number
  load?: number
  fresh: boolean
  status: HealthStatus
}

function snapshotOf(host: Host, series: Metric[], color: string, now: number): Snapshot {
  const latest = series[series.length - 1]
  if (!latest) return { host, color, series, fresh: false, status: 'nodata' }
  // CPU 需要两次采样做差分，刚重启后的首个点没有它：退回最近一个有值的点，而不是显示破折号
  const cpu = latest.cpu_pct ?? [...series].reverse().find((m) => m.cpu_pct != null)?.cpu_pct
  const mem = memPct(latest)
  const disk = diskPct(latest)
  const fresh = now - latest.ts < FRESH_MS
  const worst = Math.max(cpu ?? 0, mem ?? 0, disk ?? 0)
  const status: HealthStatus = !fresh ? 'stale' : worst >= 90 ? 'critical' : worst >= 75 ? 'warning' : 'healthy'
  return { host, color, series, latest, cpu, mem, disk, load: latest.load1, fresh, status }
}

/** 把各主机不齐的采样点按时间桶对齐，供多序列图表共用一条 X 轴 */
function bucketize(snapshots: Snapshot[], key: MetricKey, bucketMs: number) {
  const rows = new Map<number, Record<string, number>>()
  const sums = new Map<number, { sum: number; n: number }>()
  for (const snap of snapshots) {
    const acc = new Map<number, { sum: number; n: number }>()
    for (const m of snap.series) {
      const value = metricValue(m, key)
      if (value == null || Number.isNaN(value)) continue
      const bucket = Math.floor(m.ts / bucketMs) * bucketMs
      const cur = acc.get(bucket) ?? { sum: 0, n: 0 }
      cur.sum += value
      cur.n += 1
      acc.set(bucket, cur)
    }
    for (const [bucket, { sum, n }] of acc) {
      const row = rows.get(bucket) ?? { ts: bucket }
      row[`h${snap.host.id}`] = sum / n
      rows.set(bucket, row)
      const total = sums.get(bucket) ?? { sum: 0, n: 0 }
      total.sum += sum / n
      total.n += 1
      sums.set(bucket, total)
    }
  }
  return [...rows.values()]
    .map((row): Record<string, number> & { ts: number; avg: number } => {
      const total = sums.get(row.ts)
      return { ...row, ts: row.ts, avg: total ? total.sum / total.n : 0 }
    })
    .sort((a, b) => a.ts - b.ts)
}

const average = (values: Array<number | undefined>) => {
  const list = values.filter((v): v is number => v != null && !Number.isNaN(v))
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : undefined
}

const fmtPct = (v?: number, digits = 0) => (v == null ? '—' : `${v.toFixed(digits)}%`)

const timeFmt = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' })

function ago(ms: number, now: number) {
  const diff = Math.max(0, now - ms)
  if (diff < 60_000) return `${Math.max(1, Math.round(diff / 1000))} 秒前`
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)} 小时前`
  return `${Math.round(diff / 86_400_000)} 天前`
}

/** 审计时间戳历史上有秒和毫秒两种口径，统一折成毫秒 */
const auditMs = (a: Audit) => (a.Ts < 1e12 ? a.Ts * 1000 : a.Ts)

const OUTCOME_META = {
  ok: { label: '成功', className: 'bg-success' },
  failed: { label: '失败', className: 'bg-danger' },
  denied: { label: '策略拒绝', className: 'bg-warning' },
} as const

const linkClass = 'text-xs font-medium text-accent underline-offset-2 hover:underline'

/* ── 小组件 ─────────────────────────────────────────────────────── */

/** 主机脉搏表里的 CPU 小走势：只画折线，不填充 */
function Sparkline({ data }: { data: Array<{ ts: number; cpu: number }> }) {
  if (data.length < 2) return <span className="text-xs text-faint">—</span>
  return (
    <LineChart width={96} height={24} data={data} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
      <YAxis hide domain={[0, (max: number) => Math.max(10, max * 1.15)]} />
      <Line type="monotone" dataKey="cpu" stroke="var(--chart-1)" strokeWidth={1.5} dot={false} isAnimationActive={false} />
    </LineChart>
  )
}

/** 百分比 + 细进度条；颜色按 75 / 90 阈值 */
function UsageCell({ value, label }: { value?: number; label: string }) {
  if (value == null) return <span className="text-faint">—</span>
  return (
    <div className="flex items-center gap-2">
      <span className="w-10 shrink-0 text-right">{fmtPct(value)}</span>
      <Progress className="w-16" value={value / 100} tone={usageTone(value)} aria-label={label} />
    </div>
  )
}

/** 没有采样点时说明原因：监控未开启的给出入口 */
function MonitorHint({ host }: { host: Host }) {
  return (
    <p className="mt-1 max-w-56 text-xs whitespace-normal text-muted">
      {host.monitor_enabled ? (
        '资源监控已开启，正在等待首个采样点。'
      ) : (
        <>
          未开启资源监控，
          <Link to="/hosts" className="text-accent hover:underline">
            去主机设置
          </Link>
          中打开后即可采集。
        </>
      )}
    </p>
  )
}

function StatusBadge({ snap }: { snap: Snapshot }) {
  const meta = STATUS_META[snap.status]
  const monitored = snap.host.monitor_enabled || snap.latest
  return (
    <Badge appearance="plain" variant={monitored ? meta.tone : 'default'} dot>
      {monitored ? meta.label : '未监控'}
    </Badge>
  )
}

/* ── 页面 ───────────────────────────────────────────────────────── */

export function DashboardPage() {
  const navigate = useNavigate()
  const { data: allHosts = [], isLoading } = useHosts()
  const audit = useAudit({})
  const [rangeHours, setRangeHours] = useState<number>(1)
  const [trendMetric, setTrendMetric] = useState<MetricKey>('cpu')
  const range = RANGES.find((r) => r.hours === rangeHours) ?? RANGES[0]

  // 概览只看在役主机：归档主机不再采样，计入覆盖率只会把数字拉低
  const hosts = useMemo(() => allHosts.filter((host) => !host.archived), [allHosts])
  const metricQueries = useQueries({
    queries: hosts.map((host) => ({
      queryKey: queryKeys.metrics(host.id, range.hours),
      queryFn: () => api<Metric[]>(`/metrics/${host.id}?hours=${range.hours}`),
      refetchInterval: 60_000,
    })),
  })
  const fetching = metricQueries.some((q) => q.isFetching)
  const now = Date.now()

  const snapshots = hosts.map((host, index) =>
    snapshotOf(host, metricQueries[index]?.data ?? [], chartColor(index), now),
  )
  const sampled = snapshots.filter((s) => s.latest)
  const freshCount = snapshots.filter((s) => s.fresh).length
  const monitored = hosts.filter((h) => h.monitor_enabled).length
  const coverage = hosts.length ? Math.round((monitored / hosts.length) * 100) : 0
  const avgCpu = average(sampled.map((s) => s.cpu))
  const avgMem = average(sampled.map((s) => s.mem))
  const fullestDisk = [...sampled].filter((s) => s.disk != null).sort((a, b) => (b.disk ?? 0) - (a.disk ?? 0))[0]
  const lastSample = Math.max(0, ...sampled.map((s) => s.latest?.ts ?? 0))
  // 统计行只有中性 / 警告 / 危险三档：资源占用的「正常」不着色
  const diskTone = fullestDisk?.disk == null ? 'accent' : usageTone(fullestDisk.disk)

  const trend = bucketize(snapshots, trendMetric, range.bucketMs)
  // 主机太多时折线会糊成一片：只画最近值最高的 6 台，其余由平均线代表
  const trendHosts = [...sampled]
    .sort((a, b) => (metricValue(b.latest!, trendMetric) ?? 0) - (metricValue(a.latest!, trendMetric) ?? 0))
    .slice(0, 6)
  const metricMeta = METRICS[trendMetric]

  const statusCounts = (Object.keys(STATUS_META) as HealthStatus[]).map((status) => ({
    status,
    ...STATUS_META[status],
    value: snapshots.filter((s) => s.status === status).length,
  }))
  const healthyPct = hosts.length
    ? Math.round((snapshots.filter((s) => s.status === 'healthy').length / hosts.length) * 100)
    : 0

  const diskBars = sampled
    .filter((s) => s.disk != null)
    .map((s) => ({ name: s.host.name, value: s.disk as number }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8)

  const audits = audit.data ?? []
  const toolCounts = new Map<string, { ok: number; failed: number; denied: number }>()
  for (const a of audits) {
    const cur = toolCounts.get(a.Tool) ?? { ok: 0, failed: 0, denied: 0 }
    const outcome = a.Outcome || (a.OK ? 'ok' : 'failed')
    cur[outcome] += 1
    toolCounts.set(a.Tool, cur)
  }
  const toolBars = [...toolCounts.entries()]
    .map(([tool, c]) => ({ tool, ...c, total: c.ok + c.failed + c.denied }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 6)
  const okRate = audits.length
    ? Math.round((audits.filter((a) => (a.Outcome || (a.OK ? 'ok' : 'failed')) === 'ok').length / audits.length) * 100)
    : null
  const recent = [...audits].sort((a, b) => auditMs(b) - auditMs(a)).slice(0, 5)

  const subtitle = isLoading
    ? undefined
    : [
        `${hosts.length} 台在役主机`,
        `${freshCount} 台有新鲜指标`,
        `监控覆盖 ${coverage}%`,
        ...(lastSample > 0 ? [`最近采样 ${ago(lastSample, now)}`] : []),
      ].join('，')

  const stats: Stat[] = [
    {
      label: '在役主机',
      value: hosts.length,
      hint: `在线 ${freshCount}，无新鲜数据 ${hosts.length - freshCount}`,
    },
    {
      label: '平均 CPU',
      value: fmtPct(avgCpu, 1),
      hint: `峰值主机 ${[...sampled].sort((a, b) => (b.cpu ?? 0) - (a.cpu ?? 0))[0]?.host.name ?? '—'}`,
    },
    {
      label: '平均内存',
      value: fmtPct(avgMem, 1),
      hint: `${sampled.filter((s) => (s.mem ?? 0) >= 75).length} 台内存偏高（≥75%）`,
    },
    {
      label: '最高磁盘',
      value: fmtPct(fullestDisk?.disk, 1),
      tone: diskTone === 'accent' ? 'default' : diskTone,
      hint: fullestDisk?.host.name ?? '取各主机最满的数据盘',
    },
  ]

  const pulseColumns: Column<Snapshot>[] = [
    {
      key: 'host',
      title: '主机',
      className: 'min-w-44',
      render: (snap) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-text">{snap.host.name}</p>
          <HostConnection host={snap.host} />
        </div>
      ),
    },
    {
      key: 'status',
      title: '状态',
      render: (snap) => (
        <>
          <StatusBadge snap={snap} />
          {!snap.latest && <MonitorHint host={snap.host} />}
        </>
      ),
    },
    { key: 'cpu', title: 'CPU', render: (snap) => <UsageCell value={snap.cpu} label={`${snap.host.name} CPU`} /> },
    { key: 'mem', title: '内存', render: (snap) => <UsageCell value={snap.mem} label={`${snap.host.name} 内存`} /> },
    { key: 'disk', title: '磁盘', render: (snap) => <UsageCell value={snap.disk} label={`${snap.host.name} 磁盘`} /> },
    {
      key: 'load',
      title: '负载',
      className: 'hidden lg:table-cell',
      render: (snap) => (snap.load == null ? <span className="text-faint">—</span> : snap.load.toFixed(2)),
    },
    {
      key: 'sampled',
      title: '最近采样',
      className: 'hidden whitespace-nowrap lg:table-cell',
      render: (snap) => <span className="text-xs text-muted">{snap.latest ? ago(snap.latest.ts, now) : '—'}</span>,
    },
    {
      key: 'trend',
      title: 'CPU 趋势',
      className: 'hidden w-32 xl:table-cell',
      render: (snap) => <Sparkline data={snap.series.map((m) => ({ ts: m.ts, cpu: m.cpu_pct ?? 0 }))} />,
    },
  ]

  return (
    <>
      <PageHeader
        title="概览"
        subtitle={subtitle}
        actions={
          <>
            <Segmented
              aria-label="时间范围"
              value={rangeHours}
              onChange={setRangeHours}
              options={RANGES.map((r) => ({ value: r.hours, label: r.label }))}
            />
            <Button
              variant="ghost"
              size="icon"
              aria-label="刷新指标"
              title="刷新指标"
              onClick={() => metricQueries.forEach((q) => void q.refetch())}
            >
              <ArrowsClockwise className={cn(fetching && 'animate-spin')} />
            </Button>
            {/* 窄屏只留图标：否则三个操作挤占整行，标题被压成「概…」 */}
            <Button variant="primary" aria-label="添加主机" className="max-sm:size-8 max-sm:px-0" onClick={() => navigate('/hosts')}>
              <Plus />
              <span className="max-sm:hidden">添加主机</span>
            </Button>
          </>
        }
      />

      {isLoading ? (
        <>
          <StatRow items={stats.map(({ label }) => ({ label, value: '' }))} loading />
          <PanelGrid className="xl:grid-cols-3">
            <Panel flush className="p-4 xl:col-span-2">
              <Skeleton className="h-80" />
            </Panel>
            <Panel flush className="p-4">
              <Skeleton className="h-80" />
            </Panel>
          </PanelGrid>
        </>
      ) : !hosts.length ? (
        allHosts.length ? (
          <EmptyState
            fill
            icon={<HardDrives size={20} />}
            title="主机均已归档"
            description="归档主机不再采样，取消归档后会重新出现在这里。"
            action={
              <Button variant="primary" onClick={() => navigate('/hosts')}>
                管理主机
              </Button>
            }
          />
        ) : (
          <EmptyState
            fill
            icon={<HardDrives size={20} />}
            title="还没有 SSH 主机"
            description="添加第一台主机后，这里会显示实时资源图表与 Agent 活动。可以在添加时直接上传私钥文件。"
            action={
              <Button variant="primary" onClick={() => navigate('/hosts')}>
                添加第一台主机
              </Button>
            }
          />
        )
      ) : (
        <>
          <StatRow items={stats} />

          {/* ── 趋势 + 健康分布 ── */}
          <PanelGrid className="xl:grid-cols-3">
            <Panel flush className="flex flex-col xl:col-span-2">
              <PanelHeader
                title="资源趋势"
                description={`近 ${range.label} · 每 ${range.bucketMs / 60_000} 分钟聚合 · ${trendHosts.length} 台主机`}
                actions={
                  <Segmented
                    aria-label="指标"
                    size="sm"
                    value={trendMetric}
                    onChange={setTrendMetric}
                    options={(Object.keys(METRICS) as MetricKey[]).map((key) => ({ value: key, label: METRICS[key].label }))}
                  />
                }
              />
              {trend.length > 1 ? (
                <div className="px-4 pt-4 pb-3">
                  <div className="h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trend} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                        <CartesianGrid {...chartGrid} />
                        <XAxis
                          dataKey="ts"
                          type="number"
                          domain={['dataMin', 'dataMax']}
                          tickFormatter={(v: number) => timeFmt.format(v)}
                          tick={chartAxisTick}
                          axisLine={false}
                          tickLine={false}
                          minTickGap={40}
                        />
                        <YAxis
                          tick={chartAxisTick}
                          axisLine={false}
                          tickLine={false}
                          width={48}
                          tickCount={5}
                          // 百分比轴按实际峰值自适应（最低 10%、最高 100%），低负载时曲线不会被压成一条贴底的线
                          domain={
                            trendMetric === 'load'
                              ? [0, 'auto']
                              : [0, (max: number) => Math.min(100, Math.max(10, Math.ceil((max * 1.25) / 5) * 5))]
                          }
                          tickFormatter={(v: number) => `${v}${metricMeta.unit}`}
                        />
                        <Tooltip
                          content={
                            <ChartTooltip
                              formatLabel={(v) => timeFmt.format(Number(v))}
                              formatValue={(v) => `${v.toFixed(metricMeta.digits)}${metricMeta.unit}`}
                            />
                          }
                          cursor={chartCursor}
                        />
                        {trendHosts.map((s) => (
                          <Line
                            key={s.host.id}
                            type="monotone"
                            dataKey={`h${s.host.id}`}
                            name={s.host.name}
                            stroke={s.color}
                            strokeWidth={1.5}
                            dot={false}
                            connectNulls
                            activeDot={{ r: 3, strokeWidth: 0 }}
                            isAnimationActive={false}
                          />
                        ))}
                        {trendHosts.length > 1 && (
                          <Line
                            type="monotone"
                            dataKey="avg"
                            name="平均"
                            stroke="var(--text)"
                            strokeDasharray="4 4"
                            strokeWidth={1.5}
                            dot={false}
                            activeDot={false}
                            isAnimationActive={false}
                          />
                        )}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <ChartLegend
                    className="mt-3"
                    items={[
                      ...trendHosts.map((s) => ({ label: s.host.name, color: s.color })),
                      ...(trendHosts.length > 1 ? [{ label: '平均', color: 'var(--text)' }] : []),
                    ]}
                  />
                </div>
              ) : (
                <EmptyState
                  size="sm"
                  className="flex-1"
                  title="所选时间范围内采样点不足"
                  description="开启监控后稍等几分钟即可看到趋势。"
                />
              )}
            </Panel>

            <Panel flush className="flex flex-col">
              <PanelHeader title="主机健康" description="按 CPU / 内存 / 磁盘最高值分级" />
              <div className="space-y-3 p-4">
                <div>
                  <p className="text-xl font-semibold text-text">{healthyPct}%</p>
                  <p className="text-xs text-muted">健康占比</p>
                </div>
                {/* 分段状态条：各段宽度按台数，与下方清单同色 */}
                <div className="flex h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                  {statusCounts
                    .filter((item) => item.value > 0)
                    .map((item) => (
                      <span
                        key={item.status}
                        className="h-full"
                        style={{ width: `${(item.value / hosts.length) * 100}%`, background: toneVar(item.tone) }}
                      />
                    ))}
                </div>
                <ul className="divide-y divide-border">
                  {statusCounts.map((item) => (
                    <li key={item.status} className="flex items-center justify-between py-2">
                      <Badge appearance="plain" variant={item.tone} dot>
                        {item.label}
                      </Badge>
                      <span className={cn('text-sm font-medium', item.value ? 'text-text' : 'text-faint')}>{item.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Panel>
          </PanelGrid>

          {/* ── 分布地图 + 网关延迟 ── */}
          <Suspense
            fallback={
              <div className="border-b border-border p-4 md:px-6">
                <Skeleton className="h-80" />
              </div>
            }
          >
            <DashboardGeo />
          </Suspense>

          {/* ── 磁盘 + Agent 活动 ── */}
          <PanelGrid className="xl:grid-cols-2">
            <Panel flush className="flex flex-col">
              <PanelHeader title="磁盘使用率" description="各主机最满的数据盘" />
              {diskBars.length ? (
                <div className="p-4" style={{ height: Math.max(152, diskBars.length * 40 + 32) }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={diskBars} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 0 }} barSize={14}>
                      <XAxis type="number" domain={[0, 100]} hide />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={112}
                        // Y 轴宽度固定，超长主机名在左侧被裁掉半截，改为尾部省略
                        tickFormatter={(name: string) => (name.length > 16 ? `${name.slice(0, 15)}…` : name)}
                        tick={{ fill: 'var(--muted)', fontSize: 12 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: 'var(--surface-2)' }}
                        content={<ChartTooltip formatValue={(v) => `${v.toFixed(1)}%`} />}
                      />
                      <Bar
                        dataKey="value"
                        name="磁盘"
                        radius={[0, 4, 4, 0]}
                        isAnimationActive={false}
                        label={{ position: 'right', fill: 'var(--muted)', fontSize: 11, formatter: (v: number) => `${v.toFixed(0)}%` }}
                      >
                        {diskBars.map((d) => (
                          <Cell key={d.name} fill={toneVar(usageTone(d.value))} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyState size="sm" className="flex-1" title="暂无磁盘数据" />
              )}
            </Panel>

            <Panel flush className="flex flex-col">
              <PanelHeader
                title="Agent 活动"
                description={
                  audits.length ? `最近 ${audits.length} 次工具调用 · 成功率 ${okRate ?? 0}%` : '还没有 Agent 调用记录'
                }
                actions={
                  <Link to="/activity" className={linkClass}>
                    全部活动
                  </Link>
                }
              />
              {audits.length ? (
                <div className="grid grid-cols-1 gap-4 p-4 2xl:grid-cols-5">
                  <div className="min-w-0 2xl:col-span-3" style={{ height: Math.max(160, toolBars.length * 36) }}>
                    <ResponsiveContainer width="100%" height="100%">
                      {/* 工具名普遍偏长（hosts_manage_list），横向条形把名称放在 Y 轴上才不会互相压字 */}
                      <BarChart data={toolBars} layout="vertical" margin={{ top: 0, right: 12, bottom: 0, left: 0 }} barSize={14}>
                        <CartesianGrid {...chartGrid} vertical horizontal={false} />
                        <XAxis type="number" allowDecimals={false} tick={chartAxisTick} axisLine={false} tickLine={false} />
                        <YAxis
                          type="category"
                          dataKey="tool"
                          width={136}
                          tick={{ fill: 'var(--muted)', fontSize: 11, fontFamily: 'var(--font-mono)' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <Tooltip
                          cursor={{ fill: 'var(--surface-2)' }}
                          content={<ChartTooltip formatValue={(v) => `${v} 次`} />}
                        />
                        <Bar dataKey="ok" stackId="a" fill="var(--success)" name="成功" isAnimationActive={false} />
                        <Bar dataKey="failed" stackId="a" fill="var(--danger)" name="失败" isAnimationActive={false} />
                        <Bar
                          dataKey="denied"
                          stackId="a"
                          fill="var(--warning)"
                          name="策略拒绝"
                          radius={[0, 4, 4, 0]}
                          isAnimationActive={false}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="divide-y divide-border 2xl:col-span-2">
                    {recent.map((a) => {
                      const outcome = OUTCOME_META[a.Outcome || (a.OK ? 'ok' : 'failed')]
                      return (
                        <li key={a.ID} className="flex items-center gap-2.5 py-2 text-xs">
                          <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', outcome.className)} />
                          <span className="sr-only">{outcome.label}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-mono font-medium text-text">{a.Tool}</span>
                            <span className="block truncate text-muted">
                              {a.Host.Valid ? a.Host.String : '网关'}
                              {a.TokenName.Valid && ` · ${a.TokenName.String}`}
                            </span>
                          </span>
                          <span className="shrink-0 text-muted">{ago(auditMs(a), now)}</span>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : (
                <EmptyState
                  size="sm"
                  className="flex-1"
                  title="在令牌页创建 Agent 令牌并接入 /mcp 后，调用记录会出现在这里。"
                />
              )}
            </Panel>
          </PanelGrid>

          {/* ── 主机脉搏 ── */}
          <section>
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 md:px-6">
              <h2 className="text-sm font-semibold text-text">
                主机脉搏
                <span className="ml-2 text-xs font-normal text-muted">
                  近 {range.label} · {hosts.length} 台
                </span>
              </h2>
              <Link to="/hosts" className={linkClass}>
                管理主机
              </Link>
            </div>
            <DataTable
              columns={pulseColumns}
              rows={snapshots}
              rowKey={(snap) => snap.host.id}
              renderCard={(snap) => (
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-text">{snap.host.name}</p>
                      <HostConnection host={snap.host} />
                    </div>
                    <StatusBadge snap={snap} />
                  </div>
                  {snap.latest ? (
                    <dl className="grid grid-cols-3 gap-3">
                      {(
                        [
                          ['CPU', snap.cpu],
                          ['内存', snap.mem],
                          ['磁盘', snap.disk],
                        ] as const
                      ).map(([label, value]) => (
                        <div key={label} className="min-w-0 space-y-1">
                          <dt className="text-xs text-muted">{label}</dt>
                          <dd className="text-sm text-text">{fmtPct(value)}</dd>
                          {value != null && (
                            <Progress value={value / 100} tone={usageTone(value)} aria-label={`${snap.host.name} ${label}`} />
                          )}
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <MonitorHint host={snap.host} />
                  )}
                </div>
              )}
            />
          </section>
        </>
      )}
    </>
  )
}
