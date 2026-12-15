import { Brain, MagnifyingGlass, Trash, WarningCircle } from '@phosphor-icons/react'
import { useEffect, useId, useMemo, useState } from 'react'
import { useDeleteMemories, useDeleteMemory, useHosts, useMemories, useMemoryStats } from '@/api/queries'
import type { MemoryRow } from '@/api/types'
import { Alert } from '@/components/ui/alert'
import { ConfirmDialog } from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { PageHeader } from '@/components/ui/page-header'
import { Progress } from '@/components/ui/progress'
import { Select } from '@/components/ui/select'
import { SelectionBar } from '@/components/ui/selection-bar'
import { StatRow } from '@/components/ui/stat-row'
import { Toolbar } from '@/components/ui/toolbar'
import { cn } from '@/lib/cn'
import { formatTime } from '@/lib/format'

const PAGE_SIZE = 50
/** 筛选值全部是字符串：Radix Select 只接受 string，'all' 与主机 id 混在一个下拉里 */
const ALL_BANKS = 'all'
/** 后端约定 host_id=0 表示全局库 */
const GLOBAL_BANK = '0'

/** 后端 CHECK 约束的四个取值；未知值原样透出，不静默吞掉 */
const VERACITY_LABEL: Record<string, string> = {
  stated: '断言',
  inferred: '推断',
  tool: '工具',
  unknown: '未知',
}

/** 统计数值后的单位：比数值小一档，不抢数字 */
function Unit({ children }: { children: string }) {
  return <span className="ml-1 text-xs font-normal text-muted">{children}</span>
}

/** 记忆库是这一页唯一需要一眼分辨的维度：全局库用中性底色，主机库用描边 */
function BankBadge({ memory }: { memory: MemoryRow }) {
  if (memory.host_id == null) return <Badge>全局</Badge>
  return (
    <Badge appearance="outline" title={`主机 #${memory.host_id}`}>
      {memory.host_name ?? `#${memory.host_id}`}
    </Badge>
  )
}

/** 重要度是 0–1 连续值：数字给精度，色条给跨行可比的量级，二者缺一都要靠脑补 */
function Importance({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-2" title={`重要度 ${value.toFixed(2)}`}>
      <Progress value={value} className="w-10 shrink-0" aria-label={`重要度 ${value.toFixed(2)}`} />
      <span className="text-xs text-muted">{value.toFixed(2)}</span>
    </span>
  )
}

export function MemoriesPage() {
  const [bank, setBank] = useState<string>(ALL_BANKS)
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [offset, setOffset] = useState(0)
  const [deleting, setDeleting] = useState<MemoryRow | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [batchDeleting, setBatchDeleting] = useState(false)
  const bankSelectId = useId()

  useEffect(() => {
    // 搜索走后端 LIKE：逐字符发请求既压网关也让列表反复重排，敲停 300ms 再查
    const timer = window.setTimeout(() => {
      setQuery(search.trim())
      setOffset(0)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    // 选中项按 id 记录，只对当前这一屏结果有意义：跨库/跨搜索/跨页留着会让批量删除
    // 误伤此刻根本看不见的记忆。依赖用实际生效的 query 而不是输入框的 search
    setSelected((prev) => (prev.size === 0 ? prev : new Set()))
  }, [bank, query, offset])

  const hosts = useHosts()
  const stats = useMemoryStats()
  const hostId = bank === ALL_BANKS ? undefined : Number(bank)
  const memories = useMemories({ hostId, q: query, limit: PAGE_SIZE, offset })
  const deleteMemory = useDeleteMemory()
  const deleteMemories = useDeleteMemories()

  // 统计按 host_id 索引，全局库归到 0——与筛选值的编码保持同一套
  const statByBank = useMemo(
    () => new Map((stats.data ?? []).map((item) => [item.host_id ?? 0, item] as const)),
    [stats.data],
  )

  const bankOptions = useMemo(() => {
    const withCount = (label: string, id: number) => {
      const count = statByBank.get(id)?.count
      return count ? `${label} · ${count}` : label
    }
    return [
      { value: ALL_BANKS, label: '全部记忆库' },
      { value: GLOBAL_BANK, label: withCount('全局', 0) },
      ...(hosts.data ?? []).map((host) => ({
        value: String(host.id),
        label: withCount(host.archived ? `${host.name}（已归档）` : host.name, host.id),
      })),
    ]
  }, [hosts.data, statByBank])

  const totals = useMemo(
    () =>
      (stats.data ?? []).reduce(
        (acc, item) => ({ count: acc.count + item.count, embedded: acc.embedded + item.embedded }),
        { count: 0, embedded: 0 },
      ),
    [stats.data],
  )

  const rows = memories.data
  const selectedStat = hostId == null ? undefined : statByBank.get(hostId)
  const narrowed = bank !== ALL_BANKS || query !== '' || offset > 0
  const isEmpty = !memories.isLoading && rows?.length === 0
  const hasNext = (rows?.length ?? 0) === PAGE_SIZE

  const resetFilters = () => {
    setBank(ALL_BANKS)
    setSearch('')
    setQuery('')
    setOffset(0)
  }

  const deleteButton = (memory: MemoryRow, className?: string) => (
    <Button
      variant="ghost"
      size="icon"
      className={className}
      aria-label={`删除记忆 #${memory.id}`}
      title="删除记忆"
      onClick={() => setDeleting(memory)}
    >
      <Trash />
    </Button>
  )

  const columns: Column<MemoryRow>[] = [
    {
      key: 'content',
      title: '记忆',
      render: (memory) => (
        <p
          className="line-clamp-2 max-w-[380px] text-sm text-text xl:max-w-[620px]"
          title={memory.content}
        >
          {memory.content}
        </p>
      ),
    },
    {
      key: 'bank',
      title: '记忆库',
      className: 'w-[1%] whitespace-nowrap',
      render: (memory) => <BankBadge memory={memory} />,
    },
    {
      key: 'source',
      title: '来源',
      className: 'hidden w-[1%] whitespace-nowrap lg:table-cell',
      render: (memory) => <span className="font-mono text-xs text-muted">{memory.source}</span>,
    },
    {
      key: 'importance',
      title: '重要度',
      className: 'w-[1%] whitespace-nowrap',
      render: (memory) => <Importance value={memory.importance} />,
    },
    {
      key: 'veracity',
      title: '可信度',
      className: 'hidden w-[1%] whitespace-nowrap xl:table-cell',
      // title 保留后端原值，排障时不必回头翻映射表
      render: (memory) => (
        <span className="text-xs text-muted" title={memory.veracity}>
          {VERACITY_LABEL[memory.veracity] ?? memory.veracity}
        </span>
      ),
    },
    {
      key: 'recall_count',
      title: '召回',
      className: 'hidden w-[1%] whitespace-nowrap text-muted lg:table-cell',
      render: (memory) => memory.recall_count,
    },
    {
      key: 'created_at',
      title: '写入时间',
      className: 'hidden w-[1%] whitespace-nowrap text-muted lg:table-cell',
      render: (memory) => (
        <>
          <span>{formatTime(memory.created_at)}</span>
          {memory.updated_at > memory.created_at && (
            <span className="block text-2xs text-faint">更新 {formatTime(memory.updated_at)}</span>
          )}
        </>
      ),
    },
    {
      key: 'actions',
      title: '操作',
      className: 'w-16 text-right',
      render: (memory) => deleteButton(memory),
    },
  ]

  return (
    <>
      <PageHeader
        title="记忆"
        subtitle="Agent 跨会话记住的运维事实 · 每台主机一个记忆库，另有一个全局库"
      />

      {stats.isError ? (
        // 统计失败不该连累列表：缩成一条可重试的提示，页面其余部分照常可用
        <div className="border-b border-border px-4 py-3 md:px-6">
          <Alert
            tone="danger"
            action={
              <Button size="sm" onClick={() => void stats.refetch()}>
                重试
              </Button>
            }
          >
            记忆库统计加载失败：{(stats.error as Error).message}
          </Alert>
        </div>
      ) : (
        <StatRow
          loading={stats.isLoading}
          items={[
            { label: '记忆总数', value: <>{totals.count}<Unit>条</Unit></> },
            { label: '记忆库', value: <>{stats.data?.length ?? 0}<Unit>个</Unit></> },
            { label: '已向量化', value: <>{totals.embedded}<Unit>条</Unit></> },
          ]}
        />
      )}

      <Toolbar>
        <label htmlFor={bankSelectId} className="sr-only">
          记忆库
        </label>
        <Select
          id={bankSelectId}
          className="w-full sm:w-56"
          value={bank}
          onChange={(next) => {
            setBank(next)
            setOffset(0)
          }}
          options={bankOptions}
        />

        <div className="min-w-0 flex-1 sm:max-w-80 sm:min-w-[200px]">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索记忆正文"
            aria-label="搜索记忆正文"
            spellCheck={false}
            prefix={<MagnifyingGlass size={14} />}
          />
        </div>

        {/* 选中单个库时，把该库的统计摊在工具栏右侧：省得为一行数字再起一块区域 */}
        {selectedStat && (
          <p className="ml-auto text-xs text-muted">
            本库 {selectedStat.count} 条
            {selectedStat.last_written != null && ` · 最近写入 ${formatTime(selectedStat.last_written)}`}
          </p>
        )}
      </Toolbar>

      {memories.isError ? (
        <EmptyState
          fill
          icon={<WarningCircle className="text-danger" />}
          title="记忆列表加载失败"
          description={(memories.error as Error).message}
          action={<Button onClick={() => void memories.refetch()}>重试</Button>}
        />
      ) : isEmpty ? (
        narrowed ? (
          <EmptyState
            fill
            icon={<MagnifyingGlass />}
            title="没有匹配的记忆"
            description="当前记忆库与关键词下没有结果，换个库或换个词试试。"
            action={<Button onClick={resetFilters}>清除筛选</Button>}
          />
        ) : (
          <EmptyState
            fill
            icon={<Brain />}
            title="还没有记忆"
            description="Agent 调用 memory_remember 写下的运维事实会出现在这里，之后可被 memory_recall 召回。"
          />
        )
      ) : (
        <div
          className={cn(
            'transition-opacity duration-150',
            // 去抖后的新一页在飞：旧数据留在原位淡一档，比整块骨架屏更不打断阅读
            memories.isPlaceholderData && 'opacity-60',
          )}
        >
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(memory) => memory.id}
            loading={memories.isLoading}
            selection={{ selected, onChange: setSelected, label: (memory) => `选择记忆 #${memory.id}` }}
            renderCard={(memory) => (
              <>
                <div className="flex items-start justify-between gap-3">
                  <p className="min-w-0 flex-1 text-sm text-text">{memory.content}</p>
                  {deleteButton(memory, '-mt-1 shrink-0')}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <BankBadge memory={memory} />
                  <span className="font-mono text-xs text-muted">{memory.source}</span>
                  <span className="text-xs text-muted" title={memory.veracity}>
                    {VERACITY_LABEL[memory.veracity] ?? memory.veracity}
                  </span>
                  <Importance value={memory.importance} />
                </div>
                <p className="mt-2 text-xs text-muted">
                  召回 {memory.recall_count} 次 · {formatTime(memory.created_at)}
                  {memory.updated_at > memory.created_at && ` · 更新 ${formatTime(memory.updated_at)}`}
                </p>
              </>
            )}
          />

          {(offset > 0 || hasNext) && (
            // 桌面表格末行自带底线，分页行只在窄屏行卡下补顶线
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-2.5 md:border-t-0 md:px-6">
              <p className="text-xs text-muted">
                第 {offset + 1}–{offset + (rows?.length ?? 0)} 条
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  disabled={offset === 0}
                  onClick={() => setOffset((prev) => Math.max(0, prev - PAGE_SIZE))}
                >
                  上一页
                </Button>
                {/* 后端不返回总数，只能用「本页取满」判断还有下一页 */}
                <Button size="sm" disabled={!hasNext} onClick={() => setOffset((prev) => prev + PAGE_SIZE)}>
                  下一页
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      <SelectionBar count={selected.size} onClear={() => setSelected(new Set())}>
        <Button variant="danger" size="sm" onClick={() => setBatchDeleting(true)}>
          删除
        </Button>
      </SelectionBar>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null)
        }}
        danger
        title="删除这条记忆？"
        description={
          deleting
            ? `删除后 Agent 将无法再召回它：${deleting.content.slice(0, 60)}${deleting.content.length > 60 ? '…' : ''}`
            : undefined
        }
        confirmText="删除"
        onConfirm={async () => {
          if (!deleting) return
          // 不吞异常：失败时 mutateAsync 抛出，弹层保持打开可直接重试，
          // 提示由 mutation 的统一 onError 给
          await deleteMemory.mutateAsync(deleting.id)
          // 删成功才摘掉选中项
          setSelected((prev) => {
            if (!prev.has(deleting.id)) return prev
            const next = new Set(prev)
            next.delete(deleting.id)
            return next
          })
        }}
      />

      <ConfirmDialog
        open={batchDeleting}
        onOpenChange={setBatchDeleting}
        danger
        title={`批量删除 ${selected.size} 条记忆？`}
        description="删除后 Agent 将无法再召回这些记忆，此操作不可撤销。"
        confirmText="删除"
        onConfirm={async () => {
          // 失败的留在选中态，方便对照着重试
          const { failedIds } = await deleteMemories.mutateAsync([...selected])
          setSelected(new Set(failedIds))
        }}
      />
    </>
  )
}
