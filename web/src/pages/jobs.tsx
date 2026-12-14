import { ArrowClockwise, ArrowDown, Broadcast, FileText, WarningCircle } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useJobLogs, useJobs, useKillJob, useKillJobs } from '@/api/queries'
import type { JobStatus } from '@/api/types'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Code } from '@/components/ui/code'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Dialog } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { SelectionBar } from '@/components/ui/selection-bar'
import { Spinner } from '@/components/ui/spinner'
import { StatRow } from '@/components/ui/stat-row'
import { cn } from '@/lib/cn'
import { formatBytes, formatTime } from '@/lib/format'

/**
 * 后端只会产出 running / exited / killed / lost 四种状态（internal/jobs/manager.go）。
 * 只有「正在跑」和「进程失联」值得上状态色：exited 拿不到 exit code，涂绿等于替它宣布成功。
 * title 保留原始英文，排障时不必翻代码。
 */
function JobBadge({ status, refreshError }: { status: string; refreshError?: string }) {
  // 主机没连上时 status 只是上次快照，照旧显示「运行中」会把猜测说成事实
  if (refreshError)
    return (
      <Badge variant="warning" title={`${status} · ${refreshError}`}>
        状态未知
      </Badge>
    )
  if (status === 'running')
    return (
      <Badge variant="accent" title={status}>
        <Spinner className="size-3" />
        运行中
      </Badge>
    )
  if (status === 'lost')
    return (
      <Badge variant="warning" title={status}>
        已失联
      </Badge>
    )
  const label = status === 'exited' ? '已退出' : status === 'killed' ? '已终止' : status
  return (
    <Badge appearance="outline" title={status}>
      {label}
    </Badge>
  )
}

function JobLogs({ job }: { job: JobStatus }) {
  const logs = useJobLogs(job.job.id, job.job.status === 'running')
  const content = logs.data?.pages.map((page) => page.content).join('') ?? ''
  const total = logs.data?.pages[0]?.total_bytes ?? job.log_bytes
  if (logs.isError && !content) {
    return <EmptyState icon={<WarningCircle />} title="日志读取失败" description={(logs.error as Error).message} />
  }
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3 text-xs text-muted">
        <span>合并日志 · {formatBytes(total)}</span>
        {job.job.exit_code != null && <span className="font-mono">退出码 {job.job.exit_code}</span>}
      </div>
      <pre className="max-h-[55dvh] min-h-40 overflow-auto rounded-md bg-term-bg px-3 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-term-fg">
        {content || (logs.isLoading ? '正在读取…' : '（暂无输出）')}
      </pre>
      {logs.hasNextPage && (
        <Button
          className="mt-2"
          size="sm"
          loading={logs.isFetchingNextPage}
          onClick={() => void logs.fetchNextPage()}
        >
          <ArrowDown size={14} />
          继续读取
        </Button>
      )}
    </div>
  )
}

export function JobsPage() {
  const jobs = useJobs()
  const killJob = useKillJob()
  const killJobs = useKillJobs()
  const navigate = useNavigate()
  const [confirmJobId, setConfirmJobId] = useState<string | null>(null)
  const [logsJobId, setLogsJobId] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [batchConfirm, setBatchConfirm] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  // 列表每 4 秒轮询：已退出/被终止的任务留在选中态只会误导下一次批量终止，随数据自动剔除
  useEffect(() => {
    const rows = jobs.data
    if (!rows) return
    setSelected((prev) => {
      if (prev.size === 0) return prev
      // 只剔除「响应里确实存在且已不再 running」的任务。反过来按 running 白名单过滤的话，
      // 响应里暂时缺席的 id（批量终止失败后的重试目标、竞态中的旧快照）会被静默清掉，
      // 用户就再也点不到重试了
      const settled = new Set(
        rows.filter((item) => item.job.status !== 'running').map((item) => item.job.id),
      )
      const next = new Set([...prev].filter((id) => !settled.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [jobs.data])

  /**
   * 旋转只由点击驱动：把 isFetching 直接绑到 animate-spin 的话，4 秒轮询会让图标无故自转。
   * 点击期间重复点击不再叠加请求。
   */
  const refresh = async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      await jobs.refetch()
    } finally {
      setRefreshing(false)
    }
  }

  const actions = (item: JobStatus) => (
    <div className="flex justify-end gap-1.5">
      <Button size="sm" onClick={() => setLogsJobId(item.job.id)}>
        <FileText size={14} />
        日志
      </Button>
      {item.job.status === 'running' && (
        <Button size="sm" variant="danger" onClick={() => setConfirmJobId(item.job.id)}>
          终止
        </Button>
      )}
    </div>
  )

  const columns: Column<JobStatus>[] = [
    {
      key: 'job',
      title: '任务',
      render: (item) => (
        <div className="min-w-0">
          <Code>{item.job.id.slice(0, 8)}</Code>
          <p className="mt-1 max-w-[220px] truncate text-xs text-muted lg:max-w-[420px]" title={item.job.command}>
            {item.job.command}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      title: '状态',
      className: 'w-[1%] whitespace-nowrap',
      render: (item) => <JobBadge status={item.job.status} refreshError={item.refresh_error} />,
    },
    {
      key: 'log_bytes',
      title: '日志',
      className: 'w-[1%] whitespace-nowrap text-muted',
      render: (item) => formatBytes(item.log_bytes),
    },
    {
      key: 'started_at',
      title: '启动时间',
      className: 'hidden w-[1%] whitespace-nowrap text-muted lg:table-cell',
      render: (item) => formatTime(item.job.started_at),
    },
    {
      key: 'actions',
      title: '操作',
      className: 'w-40 text-right',
      render: actions,
    },
  ]

  const isEmpty = !jobs.isLoading && jobs.data?.length === 0
  const knownJobs = (jobs.data ?? []).filter((j) => !j.refresh_error)
  const unknownCount = (jobs.data?.length ?? 0) - knownJobs.length

  return (
    <>
      <PageHeader
        title="后台任务"
        subtitle="远程无驻留进程生命周期 · 每 4 秒自动刷新"
        actions={
          <Button onClick={() => void refresh()}>
            <ArrowClockwise className={cn(refreshing && 'animate-spin')} />
            刷新
          </Button>
        }
      />

      {(jobs.data?.length ?? 0) > 0 && (
        // refresh_error 的行在表格里显示为「状态未知」，status 只是上次快照，不能计入各状态
        <StatRow
          items={[
            { label: '运行中', value: knownJobs.filter((j) => j.job.status === 'running').length, hint: '每 4 秒刷新状态' },
            {
              label: '正常结束',
              value: knownJobs.filter((j) => j.job.status === 'exited' && j.job.exit_code === 0).length,
              hint: '退出码 0',
            },
            {
              label: '异常退出',
              value: knownJobs.filter((j) => j.job.status === 'exited' && (j.job.exit_code ?? 0) !== 0).length,
              hint: '退出码非 0',
            },
            {
              label: '失联',
              value: knownJobs.filter((j) => j.job.status === 'lost').length,
              hint: '主机重启或进程被外部终止',
            },
            ...(unknownCount > 0
              ? [{ label: '状态未知', value: unknownCount, hint: '主机暂时连不上，无法确认', tone: 'warning' as const }]
              : []),
          ]}
        />
      )}

      {jobs.isError ? (
        // 拉取失败原本是静默的（query 没有全局 error toast），只剩一具空表头，这里给出原因和重试
        <EmptyState
          fill
          icon={<WarningCircle className="text-danger" />}
          title="任务列表加载失败"
          description={(jobs.error as Error).message}
          action={<Button onClick={() => void refresh()}>重试</Button>}
        />
      ) : isEmpty ? (
        <EmptyState
          fill
          icon={<Broadcast />}
          title="暂无后台任务"
          description="Agent 用 job_start 启动的远程进程会出现在这里。"
          action={<Button onClick={() => navigate('/activity')}>查看活动记录</Button>}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={jobs.data}
          rowKey={(item) => item.job.id}
          loading={jobs.isLoading}
          selection={{
            selected,
            onChange: setSelected,
            // 只有运行中的任务能终止，其余行禁用勾选
            isRowSelectable: (item) => item.job.status === 'running',
            label: (item) => `选择任务 ${item.job.id.slice(0, 8)}`,
          }}
          renderCard={(item) => (
            <>
              <div className="flex items-center justify-between gap-3">
                <Code>{item.job.id.slice(0, 8)}</Code>
                <JobBadge status={item.job.status} refreshError={item.refresh_error} />
              </div>
              <p className="mt-1.5 line-clamp-2 font-mono text-xs break-all text-muted">{item.job.command}</p>
              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted">
                <span>
                  日志 {formatBytes(item.log_bytes)} · {formatTime(item.job.started_at)}
                </span>
                {actions(item)}
              </div>
            </>
          )}
        />
      )}

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button variant="danger" size="sm" onClick={() => setBatchConfirm(true)}>
          终止
        </Button>
      </SelectionBar>

      <Dialog
        open={logsJobId != null}
        onOpenChange={(open) => {
          if (!open) setLogsJobId(null)
        }}
        title="后台任务日志"
        description={logsJobId ? `job_id · ${logsJobId}` : undefined}
        size="lg"
      >
        {logsJobId && jobs.data ? (
          <JobLogs
            job={
              // 列表可能已刷新掉这条任务，用只带 id 的占位记录兜底：日志按 job_id 拉取，与它是否还在列表里无关
              jobs.data.find((item) => item.job.id === logsJobId) ?? {
                job: {
                  id: logsJobId,
                  host_id: 0,
                  command: '',
                  cwd: '',
                  status: 'exited',
                  exit_code: null,
                  started_at: 0,
                  finished_at: null,
                },
                log_bytes: 0,
              }
            }
          />
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={confirmJobId !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmJobId(null)
        }}
        danger
        title="终止任务？"
        description="远程进程会收到终止信号，未落盘的输出可能丢失。"
        confirmText="终止"
        onConfirm={async () => {
          if (confirmJobId !== null) await killJob.mutateAsync(confirmJobId)
        }}
      />

      <ConfirmDialog
        open={batchConfirm}
        onOpenChange={setBatchConfirm}
        danger
        title={`批量终止 ${selected.size} 个任务？`}
        description="这些远程进程会收到终止信号，未落盘的输出可能丢失。"
        confirmText="终止"
        onConfirm={async () => {
          // 失败的留在选中态，方便对照着重试
          const { failedIds } = await killJobs.mutateAsync([...selected])
          setSelected(new Set(failedIds))
        }}
      />
    </>
  )
}
