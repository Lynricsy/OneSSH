import { useMemo } from 'react'
import { ChartLine } from '@phosphor-icons/react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useHosts, useMetrics } from '@/api/queries'
import { Button } from '@/components/ui/button'
import { chartAxisTick, chartCursor, chartGrid, ChartLegend, ChartTooltip } from '@/components/ui/chart'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { Panel, PanelBody, PanelGrid, PanelHeader } from '@/components/ui/panel'
import { Select } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { HostProfile } from '@/components/host-profile'

/** 系列元信息单点定义：图例取色、Tooltip 的中文名/单位/小数位都从这里来，避免各处各写一份 */
const SERIES = {
  cpu_pct: { label: 'CPU', color: 'var(--chart-1)', unit: '%', digits: 1 },
  mem_pct: { label: '内存', color: 'var(--chart-2)', unit: '%', digits: 1 },
  load1: { label: 'Load 1', color: 'var(--chart-3)', unit: '', digits: 2 },
  disk_pct: { label: '磁盘', color: 'var(--chart-4)', unit: '%', digits: 1 },
} as const

type SeriesKey = keyof typeof SERIES

/** 按系列名（即 Line/Area 的 name）找回单位与小数位 */
const SERIES_BY_LABEL = new Map(Object.values(SERIES).map((s) => [s.label as string, s]))

/** 左边距归零：Y 轴刻度靠 YAxis 的 width 让位，负边距会把「100%」这类刻度裁掉半个字 */
const CHART_MARGIN = { top: 8, right: 4, bottom: 0, left: 0 } as const

const TOOLTIP_TIME = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const AXIS_TIME = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/**
 * 时间轴用数值型 + scale=time：60 个采样点若按分类轴逐点打标签必然重叠，
 * 数值轴配合 minTickGap 才能让 recharts 自行抽稀到可读密度。
 * 两张图共用同一份配置，刻度位置才会上下对齐。
 */
const TIME_AXIS: React.ComponentProps<typeof XAxis> = {
  dataKey: 'ts',
  type: 'number',
  scale: 'time',
  domain: ['dataMin', 'dataMax'],
  tickFormatter: (value: number) => AXIS_TIME.format(value),
  minTickGap: 56,
  tickMargin: 8,
  tickLine: false,
  tick: chartAxisTick,
  stroke: 'var(--border)',
}

const tooltip = (
  <ChartTooltip
    formatLabel={(label) => TOOLTIP_TIME.format(Number(label))}
    formatValue={(value, name) => {
      const meta = SERIES_BY_LABEL.get(name)
      return `${value.toFixed(meta?.digits ?? 1)}${meta?.unit ?? ''}`
    }}
  />
)

/** 两条序列共用的折线外观：recharts 自带的描线动画会在每次容器尺寸变化时重放，关掉 */
const seriesProps = (key: SeriesKey) => ({
  type: 'monotone' as const,
  dataKey: key,
  name: SERIES[key].label,
  stroke: SERIES[key].color,
  strokeWidth: 1.5,
  dot: false,
  activeDot: { r: 3, strokeWidth: 0 },
  isAnimationActive: false,
})

export function MetricsPage() {
  // 所选主机以 ?host= 为准：页面已打开时命令面板等改了 URL 也能跟着切换
  const [params, setParams] = useSearchParams()
  const picked = Number(params.get('host')) || undefined
  const hosts = useHosts()
  // 归档主机不再采样，不作为可选目标；已选主机被归档后自动退回未选择
  const activeHosts = (hosts.data ?? []).filter((item) => !item.archived)
  // 没指定时默认第一台：进页面就能看到内容，而不是一句「请选择」
  const selected = activeHosts.find((item) => item.id === picked) ?? (picked == null ? activeHosts[0] : undefined)
  const host = selected?.id
  const metrics = useMetrics(host, 24)
  const navigate = useNavigate()

  // 某次采样 df 没有输出时 disks 会是 null
  const diskMount = metrics.data?.[0]?.disks?.[0]?.mount

  const chart = useMemo(
    () =>
      (metrics.data ?? []).map((x) => ({
        ts: x.ts,
        cpu_pct: x.cpu_pct,
        load1: x.load1,
        mem_pct: x.mem_total_kb ? (100 * (x.mem_used_kb || 0)) / x.mem_total_kb : undefined,
        disk_pct: x.disks?.[0]?.total_kb
          ? (100 * x.disks[0].used_kb) / x.disks[0].total_kb
          : undefined,
      })),
    [metrics.data],
  )

  return (
    <>
      <PageHeader
        title="服务器指标"
        subtitle="系统信息、硬件与网络档案，以及 24 小时 CPU、内存、负载与磁盘趋势"
        actions={
          <Select
            className="w-52"
            value={host}
            onChange={(id) =>
              setParams(
                (prev) => {
                  const next = new URLSearchParams(prev)
                  next.set('host', String(id))
                  return next
                },
                { replace: true },
              )
            }
            options={activeHosts.map((h) => ({ value: h.id, label: h.name }))}
            placeholder="选择主机"
          />
        }
      />

      {host && <HostProfile key={host} hostId={host} />}

      {!host ? (
        <EmptyState
          fill
          icon={<ChartLine size={20} />}
          title="选择一台主机"
          // 副标题已经说了画什么，这里换成用户真正会踩的前提：只有开了监控的主机才有采样
          description="只有开启了「资源监控」的主机会持续采样，其余主机选中后为空。"
        />
      ) : metrics.isLoading ? (
        <PanelGrid>
          {[280, 260].map((height) => (
            <Panel key={height} flush className="space-y-3 p-4">
              <Skeleton className="h-4 w-40" />
              <Skeleton style={{ height }} />
            </Panel>
          ))}
        </PanelGrid>
      ) : chart.length === 0 ? (
        // 「没数据」有两种成因，指向的动作完全不同，分开说才有用
        selected && !selected.monitor_enabled ? (
          <EmptyState
            fill
            icon={<ChartLine size={20} />}
            title="该主机未开启资源监控"
            description="在主机页打开「资源监控」后，网关会按周期采集 CPU、内存、负载与磁盘。"
            action={<Button onClick={() => navigate('/hosts')}>去主机页开启</Button>}
          />
        ) : (
          <EmptyState
            fill
            icon={<ChartLine size={20} />}
            title="暂无采样数据"
            description="监控已开启，正在等待首次采集；若持续为空，请确认主机当前可连通。"
          />
        )
      ) : (
        <PanelGrid>
          <Panel flush>
            <PanelHeader
              title="CPU 与内存占用"
              actions={
                <ChartLegend
                  items={[
                    { color: SERIES.cpu_pct.color, label: 'CPU %' },
                    { color: SERIES.mem_pct.color, label: '内存 %' },
                  ]}
                />
              }
            />
            <PanelBody>
              <ResponsiveContainer width="100%" height={280}>
                {/* 右边距留出与下图右轴等宽的空白，两张图的绘图区因此完全对齐，时间刻度上下成列 */}
                <AreaChart data={chart} margin={{ ...CHART_MARGIN, right: 44 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis {...TIME_AXIS} />
                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    width={40}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}%`}
                    tick={chartAxisTick}
                  />
                  <Tooltip content={tooltip} cursor={chartCursor} />
                  <Area {...seriesProps('cpu_pct')} fill={SERIES.cpu_pct.color} fillOpacity={0.08} />
                  <Area {...seriesProps('mem_pct')} fill={SERIES.mem_pct.color} fillOpacity={0.08} />
                </AreaChart>
              </ResponsiveContainer>
            </PanelBody>
          </Panel>

          <Panel flush>
            <PanelHeader
              title="系统负载与磁盘占用"
              // 只画首个挂载点，点名是哪个盘，否则「磁盘」是句无从核对的话。
              // 带上「挂载点」前缀：根分区的 mount 就是一个 "/"，裸挂在标题后像打错的斜杠
              description={
                diskMount && (
                  <>
                    挂载点 <span className="font-mono">{diskMount}</span>
                  </>
                )
              }
              actions={
                <ChartLegend
                  items={[
                    { color: SERIES.load1.color, label: 'Load 1（左轴）' },
                    { color: SERIES.disk_pct.color, label: '磁盘 %（右轴）' },
                  ]}
                />
              }
            />
            <PanelBody>
              <ResponsiveContainer width="100%" height={260}>
                {/* 负载（约 0–3）与磁盘占用（约 60–80%）量级差一个数量级，
                    共用一根 Y 轴会把负载压成一条贴底的直线，故拆双轴 */}
                <LineChart data={chart} margin={{ ...CHART_MARGIN, right: 0 }}>
                  <CartesianGrid {...chartGrid} />
                  <XAxis {...TIME_AXIS} />
                  <YAxis yAxisId="load" width={40} axisLine={false} tickLine={false} tick={chartAxisTick} />
                  <YAxis
                    yAxisId="disk"
                    orientation="right"
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 100]}
                    width={44}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}%`}
                    tick={chartAxisTick}
                  />
                  <Tooltip content={tooltip} cursor={chartCursor} />
                  <Line yAxisId="load" {...seriesProps('load1')} />
                  <Line yAxisId="disk" {...seriesProps('disk_pct')} />
                </LineChart>
              </ResponsiveContainer>
            </PanelBody>
          </Panel>
        </PanelGrid>
      )}
    </>
  )
}
