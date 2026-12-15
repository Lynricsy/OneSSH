import { Broadcast, MagnifyingGlass, Pulse } from '@phosphor-icons/react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useMemo, useState } from 'react'
import {
  useAudit,
  useAuditTools,
  useHosts,
  useTokens,
  type AuditFilter,
} from '@/api/queries'
import type { Audit, AuditOutcome, StreamEvent } from '@/api/types'
import { CommandRunDetail, OutcomeBadge, ParamsList } from '@/components/command-run-detail'
import { Badge } from '@/components/ui/badge'
import { CodeBlock } from '@/components/ui/code-block'
import { DataTable, type Column } from '@/components/ui/data-table'
import { DescriptionList } from '@/components/ui/description-list'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { MultiSelect } from '@/components/ui/multi-select'
import { PageHeader } from '@/components/ui/page-header'
import { Panel, PanelGrid, PanelHeader } from '@/components/ui/panel'
import { Select } from '@/components/ui/select'
import { Sheet } from '@/components/ui/sheet'
import { StatRow } from '@/components/ui/stat-row'
import { Tabs } from '@/components/ui/tabs'
import { useEventStream } from '@/hooks/use-event-stream'
import { auditParamEntries, auditSummary, parseAuditParams } from '@/lib/audit'
import { cn } from '@/lib/cn'
import { formatBytes, formatDuration } from '@/lib/format'

/** 审计与事件流的时间戳是「毫秒」，与 lib/format 的「秒」契约不同，故本页单独格式化 */
const clock = (ms: number) => new Date(ms).toLocaleTimeString('zh-CN', { hour12: false })

/** 结果筛选是单选：成功/失败/策略拒绝，另加 'all' 哨兵；工具/令牌/主机为多选数组 */
const ALL = 'all'
const MAX_AUDIT_FILTER_VALUES = 100

/** 列定义与渲染无关联状态，放模块级避免每次渲染重建 */
const auditColumns: Column<Audit>[] = [
  {
    key: 'Ts',
    title: '时间',
    // 审计日志没有时间就失去一半价值，窄屏也保留
    className: 'w-[5.5rem] font-mono text-xs text-muted',
    render: (item) => clock(item.Ts),
  },
  {
    key: 'Tool',
    title: '工具',
    className: 'w-28 font-mono text-xs',
    render: (item) => (
      <span className="block truncate" title={item.Tool}>
        {item.Tool}
      </span>
    ),
  },
  {
    key: 'ParamsJSON',
    title: '调用',
    // 这列才是「Agent 跑了什么」：命令、路径、检索式。固定布局下它不设宽度、吃掉剩余空间，
    // 窄屏也留着，靠 truncate + title 看全句
    render: (item) => {
      const summary = auditSummary(item)
      return (
        <span className="block truncate font-mono text-xs text-muted" title={summary || undefined}>
          {summary || '—'}
        </span>
      )
    },
  },
  {
    key: 'TokenName',
    title: '调用令牌',
    // 右格只有约六成宽：固定列加起来超过格宽时，不设宽度的「调用」列会被挤到 0，令牌列只在很宽的屏上出现
    className: 'hidden w-36 text-muted min-[1800px]:table-cell',
    render: (item) => {
      const label = tokenLabel(item)
      return (
        <span className="block truncate" title={label}>
          {label}
        </span>
      )
    },
  },
  {
    key: 'Host',
    title: '主机',
    className: 'hidden w-32 text-muted lg:table-cell',
    render: (item) => {
      const host = item.Host?.Valid ? item.Host.String : '—'
      return (
        <span className="block truncate" title={host}>
          {host}
        </span>
      )
    },
  },
  {
    key: 'OK',
    title: '调用结果',
    className: 'w-[5.5rem]',
    render: (item) => <OutcomeBadge item={item} />,
  },
  {
    key: 'BytesOut',
    title: '输出',
    className: 'hidden w-20 text-right text-muted lg:table-cell',
    render: (item) => (item.BytesOut ? formatBytes(item.BytesOut) : '—'),
  },
  {
    key: 'DurationMS',
    title: '耗时',
    className: 'w-20 text-right',
    // 四位数以上的毫秒既难读又会撑宽列，统一在 1s 处进位
    render: (item) => formatDuration(item.DurationMS),
  },
]

function tokenLabel(item: Audit): string {
  const id = item.TokenID?.Valid ? `#${item.TokenID.Int64}` : ''
  if (item.TokenName?.Valid) return `${item.TokenName.String}${id ? ` · ${id}` : ''}`
  if (id) return `已删除令牌 · ${id}`
  return '系统'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function EventPayload({ event }: { event: StreamEvent }) {
  const data = event.data
  if (event.type === 'tool_call' && isRecord(data)) {
    const summary = typeof data.summary === 'string' ? data.summary : ''
    const host = typeof data.host === 'string' ? data.host : ''
    const duration = typeof data.duration_ms === 'number' ? formatDuration(data.duration_ms) : ''
    const bits = [data.denied === true ? '策略拒绝' : data.ok === false ? '失败' : '成功', host, duration].filter(Boolean)
    return (
      <div className="mt-1.5 space-y-1">
        {summary ? <p className="font-mono text-xs leading-5 break-words text-text">{summary}</p> : null}
        <p className="text-xs text-muted">{bits.join(' · ')}</p>
      </div>
    )
  }
  if (event.type === 'command_started' && isRecord(data)) {
    const command = typeof data.command === 'string' ? data.command : ''
    const host = typeof data.host === 'string' ? data.host : ''
    const runID = typeof data.run_id === 'string' ? data.run_id.slice(0, 8) : ''
    return (
      <div className="mt-1.5 space-y-1">
        <p className="font-mono text-xs leading-5 break-words text-text">{command}</p>
        <p className="text-xs text-muted">{['开始执行', host, runID].filter(Boolean).join(' · ')}</p>
      </div>
    )
  }
  if (event.type === 'command_output' && isRecord(data)) {
    const content = typeof data.data === 'string' ? data.data : ''
    const stream = typeof data.stream === 'string' ? data.stream : 'output'
    const runID = typeof data.run_id === 'string' ? data.run_id.slice(0, 8) : ''
    return (
      <CodeBlock
        className="mt-1.5"
        tone="terminal"
        label={[stream, runID].filter(Boolean).join(' · ')}
        // 输出是流式片段，逐条复制没有意义；需要完整输出时到审计详情里看
        copy={false}
        // 事件流里的片段只预览几行，比详情里的 clamp 更矮
        preClassName="max-h-24 overflow-auto"
      >
        {content}
      </CodeBlock>
    )
  }
  if (event.type === 'command_finished' && isRecord(data)) {
    const status = typeof data.status === 'string' ? data.status : ''
    const exitCode = typeof data.exit_code === 'number' ? `退出码 ${data.exit_code}` : ''
    const host = typeof data.host === 'string' ? data.host : ''
    const runID = typeof data.run_id === 'string' ? data.run_id.slice(0, 8) : ''
    return <p className="mt-1.5 text-xs text-muted">{[status, exitCode, host, runID].filter(Boolean).join(' · ')}</p>
  }
  return (
    <pre className="mt-1.5 max-h-24 overflow-auto font-mono text-xs leading-5 break-words whitespace-pre-wrap text-muted">
      {JSON.stringify(event.data)}
    </pre>
  )
}

function AuditDetail({ item }: { item: Audit }) {
  const params = parseAuditParams(item.ParamsJSON)
  const command = params && typeof params.command === 'string' ? params.command.trim() : ''
  const summary = command ? '' : auditSummary(item)
  const entries = auditParamEntries(item)

  return (
    <div className="space-y-4">
      <DescriptionList
        layout="grid"
        columns="grid-cols-1 sm:grid-cols-3"
        items={[
          { label: '结果', value: <OutcomeBadge item={item} /> },
          { label: '耗时', value: formatDuration(item.DurationMS) },
          { label: '输出', value: item.BytesOut ? formatBytes(item.BytesOut) : '' },
          { label: '令牌', value: tokenLabel(item), title: tokenLabel(item) },
        ]}
      />

      {item.Outcome === 'denied' && item.DenyReason ? <CodeBlock label="拒绝原因">{item.DenyReason}</CodeBlock> : null}

      {command ? (
        <CodeBlock label="命令">{command}</CodeBlock>
      ) : summary ? (
        <CodeBlock label="调用">{summary}</CodeBlock>
      ) : null}

      {entries.length > 0 ? (
        <div>
          <p className="mb-1 text-xs text-muted">参数</p>
          <ParamsList entries={entries} />
        </div>
      ) : !command && !summary ? (
        <p className="text-sm text-muted">此次调用没有记录额外参数。</p>
      ) : null}
    </div>
  )
}

function AuditSheetContent({ item }: { item: Audit }) {
  const runIDs = item.RunIDs ?? []
  const [preferredRunID, setPreferredRunID] = useState('')
  const activeRunID = runIDs.includes(preferredRunID) ? preferredRunID : runIDs[0]

  // 没有关联执行记录的调用（读文件、查主机等）只展示当时记录的参数
  if (!activeRunID) return <AuditDetail item={item} />

  return (
    <div className="space-y-4">
      {runIDs.length > 1 && (
        <div>
          <p className="text-xs text-muted">批量执行 · {runIDs.length} 台主机</p>
          <Tabs
            aria-label="选择命令执行记录"
            value={activeRunID}
            onChange={setPreferredRunID}
            items={runIDs.map((runID, index) => ({
              value: runID,
              label: `执行 ${index + 1} · ${runID.slice(0, 8)}`,
            }))}
          />
        </div>
      )}
      <CommandRunDetail id={activeRunID} audit={item} />
    </div>
  )
}

export function ActivityPage() {
  const { events, status } = useEventStream()
  const [tool, setTool] = useState<string[]>([])
  const [token, setToken] = useState<number[]>([])
  const [host, setHost] = useState<string[]>([])
  const [result, setResult] = useState<typeof ALL | AuditOutcome>(ALL)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Audit | null>(null)
  const filter: AuditFilter = {
    tool,
    token,
    host,
    outcome: result === ALL ? undefined : result,
  }
  const audit = useAudit(filter)
  const auditTools = useAuditTools()
  const hosts = useHosts()
  const tokens = useTokens()
  const needle = query.trim().toLowerCase()
  const rows = useMemo(() => {
    const list = audit.data ?? []
    if (!needle) return list
    // 只在当前页 100 条里搜命令/参数：审计接口没有全文检索，避免把「没搜到」说成「从没发生」
    return list.filter((row) => {
      const hay = `${row.Tool} ${auditSummary(row)} ${row.ParamsJSON} ${row.Host?.Valid ? row.Host.String : ''}`
      return hay.toLowerCase().includes(needle)
    })
  }, [audit.data, needle])
  const filtered = tool.length > 0 || token.length > 0 || host.length > 0 || result !== ALL || needle !== ''

  // 全量列表请求加载或失败时仍从当前审计结果回退；已选项也始终保留在选项中。
  const toolNames = new Set(auditTools.data ?? [])
  for (const row of audit.data ?? []) toolNames.add(row.Tool)
  for (const name of tool) toolNames.add(name)
  const toolOptions = [...toolNames].sort().map((name) => ({ value: name, label: name }))

  const reduceMotion = useReducedMotion()
  /**
   * 后端 SSE 在推出第一条事件前不会 flush 响应头，浏览器的 readyState 会长期停在
   * CONNECTING、onopen 迟迟不触发——对用户来说「已订阅但还没事件」与「已连接」是同一件事，
   * 因此展示层只区分「监听中 / 已断开」。
   */
  const broken = status === 'error'

  const stats = (() => {
    const list = audit.data ?? []
    if (list.length === 0) return null
    const outcome = (row: Audit) => row.Outcome || (row.OK ? 'ok' : 'failed')
    const ok = list.filter((row) => outcome(row) === 'ok').length
    const denied = list.filter((row) => outcome(row) === 'denied').length
    const avg = Math.round(list.reduce((sum, row) => sum + row.DurationMS, 0) / list.length)
    const hostsTouched = new Set(list.filter((row) => row.Host.Valid).map((row) => row.Host.String)).size
    return (
      <StatRow
        items={[
          { label: '最近调用', value: list.length, hint: filtered ? '当前筛选结果' : '最近 100 条' },
          {
            label: '成功率',
            value: `${Math.round((ok / list.length) * 100)}%`,
            hint: `${list.length - ok - denied} 次失败`,
            tone: ok / list.length >= 0.9 ? 'default' : 'warning',
          },
          { label: '策略拒绝', value: denied, hint: '命中命令策略或权限', tone: denied ? 'warning' : 'default' },
          { label: '平均耗时', value: avg >= 1000 ? `${(avg / 1000).toFixed(1)} s` : `${avg} ms`, hint: '单次工具调用' },
          { label: '涉及主机', value: hostsTouched, hint: `${new Set(list.map((row) => row.Tool)).size} 种工具` },
        ]}
      />
    )
  })()

  return (
    // xl 起整页固定为一屏高：事件与审计都是「持续刷新的流」，各自内部滚动比把页面拉成几千像素更好用
    <div className="xl:flex xl:h-shell xl:min-h-[640px] xl:flex-col">
      <PageHeader title="活动与审计" subtitle="实时事件、每次工具调用及关联的命令输出" />
      {stats}

      <PanelGrid className="xl:min-h-0 xl:flex-1 xl:grid-cols-[2fr_3fr]">
        <Panel flush className="flex max-h-[60dvh] min-h-0 flex-col xl:max-h-none">
          <PanelHeader
            title="实时事件"
            actions={
              <>
                <Badge appearance="plain" variant={broken ? 'danger' : 'success'} dot>
                  {broken ? '已断开' : '监听中'}
                </Badge>
                {events.length > 0 && <span className="text-xs text-muted">{events.length} 条</span>}
              </>
            }
          />
          {events.length === 0 ? (
            <EmptyState
              className="flex-1"
              icon={<Broadcast />}
              title="等待事件…"
              description="工具调用与后台任务状态会在发生的瞬间推送到这里。"
            />
          ) : (
            <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">
              <AnimatePresence initial={false}>
                {events.map((event) => (
                  <motion.li
                    key={event.id}
                    className="px-4 py-2.5"
                    initial={reduceMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.12, ease: 'easeOut' }}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <Badge appearance="outline" className="font-mono">
                        {event.type}
                      </Badge>
                      <time dateTime={new Date(event.ts).toISOString()} className="text-xs text-muted">
                        {clock(event.ts)}
                      </time>
                    </div>
                    {/* tool_call 与 command_* 展示人能直接阅读的摘要和输出；未知事件才回退 JSON */}
                    <EventPayload event={event} />
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </Panel>

        <Panel flush className="flex max-h-[60dvh] min-h-0 flex-col xl:max-h-none">
          <PanelHeader
            title="审计与命令记录"
            actions={
              audit.data && audit.data.length > 0 ? (
                <span className="text-xs text-muted">
                  {filtered ? `筛选出 ${rows.length} 条` : `最近 ${rows.length} 条`}
                </span>
              ) : undefined
            }
          />
          {/* 工具/令牌/主机支持多选 + 搜索；结果为成功/失败/策略拒绝三个值，单选下拉；改动即查，不设「查询」按钮 */}
          <div className="grid grid-cols-2 gap-2 border-b border-border px-4 py-2 lg:grid-cols-4">
            <div className="col-span-2 lg:col-span-4">
              <label htmlFor="audit-filter-query" className="sr-only">
                搜索命令或参数
              </label>
              <Input
                id="audit-filter-query"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="搜索命令、路径或参数…"
                spellCheck={false}
                prefix={<MagnifyingGlass size={14} />}
              />
            </div>
            <label htmlFor="audit-filter-tool" className="sr-only">
              按工具筛选
            </label>
            <MultiSelect
              id="audit-filter-tool"
              value={tool}
              onChange={setTool}
              placeholder="全部工具"
              searchPlaceholder="搜索工具…"
              options={toolOptions}
              maxSelected={MAX_AUDIT_FILTER_VALUES}
            />
            <label htmlFor="audit-filter-token" className="sr-only">
              按调用令牌筛选
            </label>
            <MultiSelect
              id="audit-filter-token"
              value={token}
              onChange={setToken}
              placeholder="全部令牌"
              searchPlaceholder="搜索令牌…"
              options={(tokens.data ?? []).map((item) => ({ value: item.id, label: item.name }))}
              maxSelected={MAX_AUDIT_FILTER_VALUES}
            />
            <label htmlFor="audit-filter-host" className="sr-only">
              按主机筛选
            </label>
            <MultiSelect
              id="audit-filter-host"
              value={host}
              onChange={setHost}
              placeholder="全部主机"
              searchPlaceholder="搜索主机…"
              options={(hosts.data ?? []).map((item) => ({ value: item.name, label: item.name }))}
              maxSelected={MAX_AUDIT_FILTER_VALUES}
            />
            <label htmlFor="audit-filter-result" className="sr-only">
              按结果筛选
            </label>
            <Select
              id="audit-filter-result"
              value={result}
              onChange={setResult}
              options={[
                { value: ALL, label: '全部结果' },
                { value: 'ok', label: '成功' },
                { value: 'failed', label: '失败' },
                { value: 'denied', label: '策略拒绝' },
              ]}
            />
          </div>
          <DataTable
            inset
            stickyHeader
            // 固定布局：审计数据持续刷新，auto 布局下列宽随内容跳动、长命令会把时间/结果列挤变形；
            // 固定后列宽稳定，超长内容只在各自单元格内截断
            fixedLayout
            // 表格自身即滚动容器（overflow-x-auto 会让 y 轴一并变成 auto）
            className={cn(
              'min-h-0 flex-1 transition-opacity duration-150',
              audit.isPlaceholderData && 'opacity-60',
            )}
            columns={auditColumns}
            rows={rows}
            rowKey={(item) => item.ID}
            loading={audit.isLoading}
            onRowClick={setSelected}
            empty={
              filtered ? (
                <EmptyState
                  icon={<Pulse />}
                  title="没有匹配的审计记录"
                  description={
                    needle
                      ? '当前已加载的记录里没有匹配的命令或参数，调整关键词再试。'
                      : '当前筛选条件下暂无记录，调整条件再试。'
                  }
                />
              ) : (
                <EmptyState
                  icon={<Pulse />}
                  title="暂无审计记录"
                  description="Agent 通过 MCP 网关调用工具后，每一次调用都会记录在这里。点开一行可看完整命令和参数。"
                />
              )
            }
          />
        </Panel>
      </PanelGrid>

      <Sheet
        open={selected != null}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
        title={selected?.Tool ?? '调用详情'}
        width="min(860px, 100vw)"
        header={
          selected ? (
            <div>
              <p className="truncate text-sm font-semibold text-text">{selected.Tool}</p>
              <p className="mt-0.5 truncate text-xs text-muted">
                {clock(selected.Ts)}
                {selected.Host?.Valid ? ` · ${selected.Host.String}` : ''}
              </p>
            </div>
          ) : undefined
        }
      >
        <div className="p-4">{selected ? <AuditSheetContent item={selected} /> : null}</div>
      </Sheet>
    </div>
  )
}
