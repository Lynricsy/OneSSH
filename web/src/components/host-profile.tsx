import { ArrowClockwise } from '@phosphor-icons/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { DescriptionList } from '@/components/ui/description-list'
import { Panel, PanelBody, PanelGrid, PanelHeader } from '@/components/ui/panel'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { formatSize } from '@/lib/file-types'
import { usageTone } from '@/lib/tone'

export type SysInfo = {
  host_id: number
  hostname: string
  fqdn: string
  os_name: string
  os_id: string
  os_version: string
  os_codename: string
  kernel: string
  kernel_build: string
  arch: string
  cpu_model: string
  cpu_cores: number
  cpu_sockets: number
  cpu_mhz: number
  mem_total_kb: number
  mem_available_kb: number
  swap_total_kb: number
  swap_free_kb: number
  uptime_seconds: number
  boot_time: string
  load: number[] | null
  virtualization: string
  vendor: string
  product: string
  timezone: string
  remote_time: string
  users: number
  processes: number
  shell: string
  identity: string
  disks: Array<{ source: string; fstype: string; total_kb: number; used_kb: number; mount: string }>
  addrs: Array<{ iface: string; addr: string; v6: boolean }>
  gateway: string
  dns: string[]
  ports: Array<{ proto: string; addr: string; port: string; process: string }>
  top: Array<{ pid: string; user: string; cpu: number; mem: number; rss_kb: number; comm: string }>
  services: number
  failed_units: string[]
  containers: Array<{ name: string; image: string; status: string }>
  packages: number
  updates: number
  reboot_required: boolean
  collected_at: number
  collect_ms: number
}

type TopProcess = SysInfo['top'][number]

function uptimeText(sec: number) {
  if (!sec) return '—'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return d ? `${d} 天 ${h} 小时` : h ? `${h} 小时 ${m} 分` : `${m} 分钟`
}

/** 一行「标签 … 读数」+ 下方进度条；颜色按 75 / 90 阈值 */
function Meter({ label, value, pct, mono }: { label: React.ReactNode; value: React.ReactNode; pct: number; mono?: boolean }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className={mono ? 'min-w-0 truncate font-mono text-text' : 'text-muted'}>{label}</span>
        <span className="shrink-0 text-muted">{value}</span>
      </div>
      <Progress value={pct / 100} tone={usageTone(pct)} />
    </div>
  )
}

const TOP_COLUMNS: Column<TopProcess>[] = [
  {
    key: 'comm',
    title: '进程',
    render: (p) => (
      <span className="block truncate font-mono text-xs" title={`PID ${p.pid} · ${p.user}`}>
        {p.comm}
      </span>
    ),
  },
  { key: 'cpu', title: 'CPU', className: 'w-20 text-right', render: (p) => `${p.cpu.toFixed(1)}%` },
  {
    key: 'rss',
    title: '内存',
    className: 'w-24 text-right',
    render: (p) => <span className="text-muted">{formatSize(p.rss_kb * 1024)}</span>,
  },
]

/** 指标页顶部的「服务器档案」：操作系统、内核、硬件、网络、端口与进程 */
export function HostProfile({ hostId }: { hostId: number }) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: ['sysinfo', hostId],
    queryFn: () => api<SysInfo>(`/hosts/${hostId}/sysinfo`),
    staleTime: 5 * 60_000,
    retry: false,
  })
  // 刷新失败时旧数据仍在显示，必须明确告诉用户这份信息没更新，并给出重试入口
  const refresh = useMutation({
    mutationFn: () => api<SysInfo>(`/hosts/${hostId}/sysinfo?refresh=1`),
    onSuccess: (fresh) => qc.setQueryData(['sysinfo', hostId], fresh),
    onError: (err) =>
      toast.error(`刷新服务器信息失败：${(err as Error).message}`, {
        action: { label: '重试', onClick: () => refresh.mutate() },
      }),
  })
  const info = query.data

  if (query.isLoading) {
    return (
      <div className="border-b border-border px-4 py-4 md:px-6">
        <Skeleton className="h-56" />
      </div>
    )
  }
  if (query.isError || !info) {
    return (
      <div className="border-b border-border px-4 py-3 md:px-6">
        <Alert
          tone="danger"
          action={
            <Button size="sm" onClick={() => void query.refetch()}>
              重试
            </Button>
          }
        >
          读取服务器信息失败：{(query.error as Error)?.message}
        </Alert>
      </div>
    )
  }

  const memUsed = info.mem_total_kb - info.mem_available_kb
  const memPct = info.mem_total_kb ? (memUsed / info.mem_total_kb) * 100 : 0
  const swapUsed = info.swap_total_kb - info.swap_free_kb
  const cores = Math.max(1, info.cpu_cores)
  const realDisks = (info.disks ?? []).filter((d) => d.total_kb > 0)
  const facts = [
    { label: '已运行', value: uptimeText(info.uptime_seconds) },
    { label: '启动时间', value: info.boot_time },
    { label: '时区 / 服务器时间', value: `${info.timezone || '—'} · ${info.remote_time.slice(11, 16) || '—'}` },
    { label: '在线用户 / 进程', value: `${info.users} 人 · ${info.processes} 个进程` },
    { label: '已装软件包 / 运行服务', value: `${info.packages || '—'} · ${info.services || '—'} 个服务` },
    {
      label: '登录身份 / Shell',
      value: `${info.identity.split(' ')[0]?.replace(/^uid=\d+\(|\)$/g, '') || '—'} · ${info.shell.split('/').pop() || '—'}`,
      mono: true,
    },
  ].map((fact) => ({ ...fact, title: fact.value }))

  return (
    <>
      {/* 系统档案 */}
      <Panel flush className="border-b border-border px-4 py-4 md:px-6">
        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-text">{info.os_name || '未知系统'}</h2>
            <p className="mt-0.5 font-mono text-xs text-muted">
              {info.hostname}
              {info.fqdn && info.fqdn !== info.hostname && ` (${info.fqdn})`} · Linux {info.kernel} · {info.arch}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {info.virtualization && (
                <Badge>{info.virtualization === '物理机' ? '物理机' : `虚拟化 · ${info.virtualization}`}</Badge>
              )}
              {(info.vendor || info.product) && <Badge>{[info.vendor, info.product].filter(Boolean).join(' ')}</Badge>}
              {info.os_codename && <Badge>代号 {info.os_codename}</Badge>}
              {info.reboot_required && <Badge variant="warning">需要重启以完成更新</Badge>}
              {info.updates > 0 && <Badge variant="info">{info.updates} 个可更新的软件包</Badge>}
              {info.failed_units.length > 0 && (
                <Badge variant="danger" title={info.failed_units.join('\n')}>
                  {info.failed_units.length} 个失败的服务
                </Badge>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Button size="sm" loading={refresh.isPending} onClick={() => refresh.mutate()}>
              {!refresh.isPending && <ArrowClockwise size={14} />}
              刷新信息
            </Button>
            <p className="text-xs text-faint">
              采集于 {new Date(info.collected_at * 1000).toLocaleTimeString('zh-CN', { hour12: false })} · 用时 {info.collect_ms} ms
            </p>
          </div>
        </div>
        <DescriptionList
          className="mt-4"
          layout="grid"
          columns="grid-cols-2 md:grid-cols-3 xl:grid-cols-6"
          items={facts}
        />
        {info.kernel_build && (
          <p className="mt-3 truncate font-mono text-xs text-faint" title={info.kernel_build}>
            内核构建：{info.kernel_build}
          </p>
        )}
      </Panel>

      <PanelGrid className="lg:grid-cols-3">
        <Panel flush>
          <PanelHeader title="处理器" />
          <PanelBody className="space-y-3">
            <div>
              <p className="text-sm font-medium text-text">{info.cpu_model || '未知型号'}</p>
              <p className="mt-0.5 text-xs text-muted">
                {info.cpu_cores} 核{info.cpu_sockets > 1 ? ` · ${info.cpu_sockets} 路` : ''}
                {info.cpu_mhz ? ` · ${(info.cpu_mhz / 1000).toFixed(2)} GHz` : ''}
              </p>
            </div>
            {(info.load ?? []).map((l, i) => (
              <Meter
                key={i}
                label={`${['1 分钟', '5 分钟', '15 分钟'][i]}负载`}
                value={
                  <>
                    <span className="font-medium text-text">{l.toFixed(2)}</span> <span className="text-faint">/ {cores}</span>
                  </>
                }
                pct={(l / cores) * 100}
              />
            ))}
          </PanelBody>
        </Panel>

        <Panel flush>
          <PanelHeader title="内存" />
          <PanelBody className="space-y-3">
            <p className="text-xl font-semibold text-text">
              {memPct.toFixed(0)}%<span className="ml-1.5 text-xs font-normal text-muted">已用</span>
            </p>
            <Progress value={memPct / 100} tone={usageTone(memPct)} />
            <p className="text-xs text-muted">
              {formatSize(memUsed * 1024)} / {formatSize(info.mem_total_kb * 1024)} · 可用 {formatSize(info.mem_available_kb * 1024)}
            </p>
            <div className="border-t border-border pt-3">
              {info.swap_total_kb > 0 ? (
                <Meter
                  label="交换分区"
                  value={`${formatSize(swapUsed * 1024)} / ${formatSize(info.swap_total_kb * 1024)}`}
                  pct={(swapUsed / info.swap_total_kb) * 100}
                />
              ) : (
                <div className="flex justify-between text-xs text-muted">
                  <span>交换分区</span>
                  <span className="text-text">未启用</span>
                </div>
              )}
            </div>
          </PanelBody>
        </Panel>

        <Panel flush>
          <PanelHeader title="磁盘" actions={<span className="text-xs text-muted">{realDisks.length} 个挂载点</span>} />
          <PanelBody className="space-y-3">
            {realDisks.slice(0, 6).map((d) => (
              <Meter
                key={`${d.source}-${d.mount}`}
                mono
                label={
                  <span title={d.source}>
                    {d.mount}
                    {d.fstype && <span className="ml-1.5 text-2xs text-faint">{d.fstype}</span>}
                  </span>
                }
                value={`${formatSize(d.used_kb * 1024)} / ${formatSize(d.total_kb * 1024)}`}
                pct={(d.used_kb / d.total_kb) * 100}
              />
            ))}
            {realDisks.length === 0 && <p className="text-xs text-muted">没有读取到磁盘信息</p>}
          </PanelBody>
        </Panel>
      </PanelGrid>

      <PanelGrid className="lg:grid-cols-3">
        <Panel flush>
          <PanelHeader title="网络" />
          <PanelBody className="space-y-3">
            <ul className="space-y-1.5">
              {info.addrs.slice(0, 8).map((a) => (
                <li key={`${a.iface}-${a.addr}`} className="flex items-center gap-2 text-xs">
                  <span className="w-16 shrink-0 truncate rounded-sm bg-neutral-soft px-1.5 py-0.5 text-center font-mono text-muted">
                    {a.iface}
                  </span>
                  <span className="min-w-0 truncate font-mono text-text" title={a.addr}>
                    {a.addr}
                  </span>
                  {a.v6 && <span className="text-2xs text-faint">IPv6</span>}
                </li>
              ))}
            </ul>
            <div className="space-y-1 border-t border-border pt-3 text-xs">
              <p className="flex gap-2">
                <span className="w-12 shrink-0 text-muted">网关</span>
                <span className="truncate font-mono text-text">{info.gateway.replace(/^default via /, '').split(' ')[0] || '—'}</span>
              </p>
              <p className="flex gap-2">
                <span className="w-12 shrink-0 text-muted">DNS</span>
                <span className="truncate font-mono text-text">{info.dns.join('  ') || '—'}</span>
              </p>
            </div>
          </PanelBody>
        </Panel>

        <Panel flush>
          <PanelHeader title="监听端口" actions={<span className="text-xs text-muted">{info.ports.length} 个</span>} />
          <PanelBody>
            <div className="flex flex-wrap gap-1.5">
              {info.ports.slice(0, 30).map((p) => (
                <Badge key={`${p.addr}-${p.port}-${p.process}`} title={`${p.addr}:${p.port}`}>
                  <span className="font-mono font-semibold text-text">{p.port}</span>
                  {p.process}
                  {(p.addr === '127.0.0.1' || p.addr === '::1') && <span>本地</span>}
                </Badge>
              ))}
              {info.ports.length === 0 && <p className="text-xs text-muted">没有读取到监听端口（可能缺少 ss / netstat）</p>}
            </div>
          </PanelBody>
        </Panel>

        <Panel flush>
          <PanelHeader title="CPU 占用最高的进程" />
          <DataTable inset density="compact" fixedLayout columns={TOP_COLUMNS} rows={info.top.slice(0, 8)} rowKey={(p) => p.pid} />
        </Panel>
      </PanelGrid>

      {info.containers.length > 0 && (
        <Panel flush className="border-b border-border">
          <PanelHeader title="Docker 容器" actions={<span className="text-xs text-muted">{info.containers.length} 个运行中</span>} />
          <ul className="divide-y divide-border">
            {info.containers.map((c) => (
              <li key={c.name} className="flex items-center gap-3 px-4 py-2 text-sm">
                <span className="w-28 min-w-0 shrink-0 truncate font-medium text-text sm:w-48">{c.name}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted" title={c.image}>
                  {c.image}
                </span>
                <Badge appearance="plain" variant="success" dot className="shrink-0">
                  {c.status}
                </Badge>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </>
  )
}
