import { ArrowDown, WarningCircle } from '@phosphor-icons/react'
import { useCommandOutput, useCommandRun } from '@/api/queries'
import type { Audit, AuditOutcome, CommandRun, CommandRunStatus } from '@/api/types'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CodeBlock } from '@/components/ui/code-block'
import { DescriptionList, type DescriptionItem } from '@/components/ui/description-list'
import { EmptyState } from '@/components/ui/empty-state'
import { Spinner } from '@/components/ui/spinner'
import { auditParamEntries, formatAuditParam } from '@/lib/audit'
import { formatBytes, formatDuration } from '@/lib/format'

function formatTime(ms: number) {
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

const OUTCOME: Record<AuditOutcome, { label: string; tone: 'success' | 'danger' | 'warning' }> = {
  ok: { label: '成功', tone: 'success' },
  failed: { label: '失败', tone: 'danger' },
  denied: { label: '策略拒绝', tone: 'warning' },
}

/** 工具调用结果：审计表格、调用详情与命令详情共用；旧记录没有 Outcome 字段时按 OK 回退 */
export function OutcomeBadge({ item }: { item: Audit }) {
  const outcome: AuditOutcome = item.Outcome || (item.OK ? 'ok' : 'failed')
  const { label, tone } = OUTCOME[outcome]
  return (
    <Badge
      appearance="plain"
      variant={tone}
      dot
      title={outcome === 'denied' ? item.DenyReason || undefined : undefined}
    >
      {label}
    </Badge>
  )
}

function RunStatus({ status }: { status: CommandRunStatus }) {
  switch (status) {
    case 'running':
      return (
        <Badge variant="accent">
          <Spinner className="size-3" />
          运行中
        </Badge>
      )
    case 'succeeded':
      return <Badge variant="success">成功</Badge>
    case 'failed':
      return <Badge variant="danger">失败</Badge>
    case 'timeout':
      return <Badge variant="danger">已超时</Badge>
    case 'cancelled':
      return <Badge>已取消</Badge>
    case 'lost':
      return <Badge variant="danger">已失联</Badge>
  }
}

function OutputBlock({
  run,
  stream,
  label,
  fallback,
}: {
  run: CommandRun
  stream: 'stdout' | 'stderr' | 'combined'
  label: string
  fallback?: string
}) {
  const enabled = !run.output_expired && (run.output_available || run.status === 'running')
  const output = useCommandOutput(run.id, stream, enabled, run.status === 'running')
  const content = output.data?.pages.map((page) => page.content).join('') ?? fallback ?? ''
  const total = output.data?.pages[0]?.total_bytes

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <p className="text-xs text-muted">
          {label}
          {total != null ? ` · ${formatBytes(total)}` : ''}
        </p>
        {output.isFetching && <Spinner className="size-3.5 text-muted" />}
      </div>
      {run.output_expired ? (
        <Alert tone="info">输出已超过 7 天保留期，命令、状态和退出码仍会继续保留。</Alert>
      ) : output.isError && !content ? (
        <Alert tone={run.status === 'running' ? 'info' : 'warning'}>
          {run.status === 'running'
            ? '等待第一段输出…'
            : (output.error as Error).message || '输出暂时无法读取'}
        </Alert>
      ) : (
        <>
          <pre className="max-h-72 min-h-12 overflow-auto rounded-md bg-term-bg px-3 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-term-fg">
            {content || '（无输出）'}
          </pre>
          {output.hasNextPage && (
            <Button
              className="mt-2"
              size="sm"
              loading={output.isFetchingNextPage}
              onClick={() => void output.fetchNextPage()}
            >
              <ArrowDown size={14} />
              继续读取
            </Button>
          )}
        </>
      )}
    </div>
  )
}

export function ParamsList({ entries }: { entries: [string, unknown][] }) {
  return (
    <dl className="divide-y divide-border rounded-md border border-border">
      {entries.map(([key, value]) => (
        <div key={key} className="grid gap-1 px-3 py-2 sm:grid-cols-[8rem_minmax(0,1fr)] sm:gap-3">
          <dt className="font-mono text-xs text-muted">{key}</dt>
          <dd className="font-mono text-xs leading-5 break-words whitespace-pre-wrap">{formatAuditParam(value)}</dd>
        </div>
      ))}
    </dl>
  )
}

export function CommandRunDetail({ id, audit }: { id: string; audit?: Audit }) {
  const detail = useCommandRun(id)
  if (detail.isLoading) {
    return (
      <div className="flex min-h-48 items-center justify-center">
        <Spinner />
      </div>
    )
  }
  if (detail.isError || !detail.data) {
    return (
      <EmptyState
        icon={<WarningCircle />}
        title="执行详情加载失败"
        description={(detail.error as Error)?.message ?? '记录不存在'}
      />
    )
  }
  const run = detail.data
  const outputBytes = run.stdout_bytes + run.stderr_bytes
  // 与顶部字段同义的参数（host/cwd）不再重复列出，其余参数直接并入字段网格
  const auditEntries = audit
    ? auditParamEntries(audit).filter(
        ([key, value]) =>
          !((key === 'host' || key === 'cwd') && typeof value === 'string' && value === run[key]),
      )
    : []
  const summary: DescriptionItem[] = [
    { label: '状态', value: <RunStatus status={run.status} /> },
    ...(audit ? [{ label: '调用结果', value: <OutcomeBadge item={audit} /> }] : []),
    { label: '退出码', value: run.exit_code ?? '—', mono: true },
    { label: '耗时', value: formatDuration(run.duration_ms) },
    { label: '输出', value: formatBytes(outputBytes) },
    { label: '主机', value: run.host, title: run.host },
    { label: '工具', value: run.tool, mono: true },
    { label: '工作目录', value: run.cwd, mono: true, title: run.cwd },
    { label: '调用令牌', value: run.token_name ?? '系统', title: run.token_name ?? '系统' },
    ...auditEntries.map(([key, value]) => ({
      label: key,
      value: <span className="leading-5 whitespace-pre-wrap">{formatAuditParam(value)}</span>,
      mono: true,
    })),
  ]
  const meta: DescriptionItem[] = [
    { label: 'run_id', value: run.id, mono: true, title: run.id },
    { label: '开始', value: formatTime(run.started_at) },
    ...(run.job_id ? [{ label: 'job_id', value: run.job_id, mono: true, title: run.job_id }] : []),
    ...(run.finished_at ? [{ label: '结束', value: formatTime(run.finished_at) }] : []),
  ]
  return (
    <div className="space-y-4">
      <DescriptionList layout="grid" columns="grid-cols-2 sm:grid-cols-4" items={summary} />

      <CodeBlock label="命令" clamp>
        {run.command}
      </CodeBlock>

      {run.error && <Alert tone="danger">{run.error}</Alert>}
      {run.output_error && <Alert tone="warning">完整输出记录失败：{run.output_error}</Alert>}

      {run.job_id ? (
        <OutputBlock run={run} stream="combined" label="合并日志" />
      ) : (
        <>
          <OutputBlock run={run} stream="stdout" label="stdout" fallback={run.stdout_preview} />
          <OutputBlock run={run} stream="stderr" label="stderr" fallback={run.stderr_preview} />
        </>
      )}

      <DescriptionList
        layout="grid"
        columns="sm:grid-cols-2"
        className="border-t border-border pt-3"
        items={meta}
      />
    </div>
  )
}
