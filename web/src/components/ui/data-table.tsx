import { cn } from '@/lib/cn'
import { Checkbox } from './checkbox'
import { Skeleton } from './skeleton'

export type Column<T> = {
  key: string
  title: string
  /** 同时作用于 th 与 td，用于列宽、对齐与响应式隐藏（如 hidden md:table-cell） */
  className?: string
  render?: (row: T) => React.ReactNode
}

/** 批量选择：传入即在最左渲染勾选列；isRowSelectable 可禁用个别行（如已结束的任务） */
export type TableSelection<T, K extends string | number> = {
  selected: ReadonlySet<K>
  onChange: (next: Set<K>) => void
  isRowSelectable?: (row: T) => boolean
  /** 行勾选框的可访问名称，缺省「选择本行」 */
  label?: (row: T) => string
}

export function DataTable<T, K extends string | number = string | number>({
  columns,
  rows,
  rowKey,
  loading,
  empty,
  onRowClick,
  stickyHeader,
  fixedLayout,
  className,
  selection,
  inset = false,
  density = 'default',
  renderCard,
}: {
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => K
  loading?: boolean
  empty?: React.ReactNode
  onRowClick?: (row: T) => void
  /** 表头吸顶：长表格滚动时列头不丢 */
  stickyHeader?: boolean
  /** 固定布局：列宽只由列定义的宽度决定，内容超长截断而不是挤压其他列（适合持续刷新的表格，列宽不随数据跳动） */
  fixedLayout?: boolean
  className?: string
  selection?: TableSelection<T, K>
  /** false（默认）：满幅表格，首末列与页面留白对齐；true：放在 Panel 里，首末列 16px */
  inset?: boolean
  density?: 'default' | 'compact'
  /** 给出时窄屏（<md）改渲染发丝线分隔的行卡，内容由调用方给（不含外框与勾选框） */
  renderCard?: (row: T) => React.ReactNode
}) {
  // 空态下再顶一行列头，下面却什么都没有，看着像表格坏了——直接连表头一起收掉
  const showEmpty = !loading && rows?.length === 0 && !!empty

  const selectableRows = rows?.filter((row) => selection?.isRowSelectable?.(row) ?? true) ?? []
  const selectedInView = selection
    ? selectableRows.filter((row) => selection.selected.has(rowKey(row))).length
    : 0
  const allChecked = selectableRows.length > 0 && selectedInView === selectableRows.length

  const toggleAll = () => {
    if (!selection) return
    const next = new Set(selection.selected)
    if (allChecked) for (const row of selectableRows) next.delete(rowKey(row))
    else for (const row of selectableRows) next.add(rowKey(row))
    selection.onChange(next)
  }

  const toggleRow = (row: T) => {
    if (!selection) return
    const key = rowKey(row)
    const next = new Set(selection.selected)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    selection.onChange(next)
  }

  const firstPad = inset ? 'pl-4' : 'pl-4 md:pl-6'
  const lastPad = inset ? 'pr-4' : 'pr-4 md:pr-6'
  /** 第 i 个数据列的首末留白；有勾选列时勾选列才是首列 */
  const edge = (i: number) =>
    cn(i === 0 && !selection && firstPad, i === columns.length - 1 && lastPad)
  const cellPad = density === 'compact' ? 'py-1.5' : 'py-2.5'

  const rowKeyDown = (row: T) =>
    onRowClick
      ? (event: React.KeyboardEvent) => {
          // 单元格里的按钮、勾选框自己就消费 Enter/Space，冒泡到行上会再触发一次行点击
          if (event.target !== event.currentTarget) return
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            onRowClick(row)
          }
        }
      : undefined

  const rowCheckbox = (row: T) =>
    selection && (
      <Checkbox
        aria-label={selection.label?.(row) ?? '选择本行'}
        checked={selection.selected.has(rowKey(row))}
        disabled={!(selection.isRowSelectable?.(row) ?? true)}
        onCheckedChange={() => toggleRow(row)}
      />
    )

  const thClass = cn(
    'h-9 border-b border-border bg-bg px-3 text-left text-xs font-medium whitespace-nowrap text-muted',
    stickyHeader && 'sticky top-0 z-10',
  )

  const table = (
    <div className={cn('overflow-x-auto', renderCard && 'hidden md:block', className)}>
      {/* 一律 border-separate：border-collapse 下 Chrome 的 sticky th 会失效，
          分隔线因此挂在单元格而不是 tr 上——两种模式渲染结果一致，不必分叉 */}
      <table
        className={cn(
          'w-full border-separate border-spacing-0 text-sm',
          fixedLayout && 'table-fixed',
          showEmpty && 'hidden',
        )}
      >
        <thead>
          <tr>
            {selection && (
              <th scope="col" className={cn(thClass, 'w-10 pr-0', firstPad)}>
                <Checkbox
                  aria-label="全选"
                  checked={allChecked ? true : selectedInView > 0 ? 'indeterminate' : false}
                  disabled={selectableRows.length === 0}
                  onCheckedChange={toggleAll}
                />
              </th>
            )}
            {columns.map((c, i) => (
              <th key={c.key} scope="col" className={cn(thClass, edge(i), c.className)}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={cn(inset && '[&>tr:last-child>td]:border-b-0')}>
          {loading &&
            Array.from({ length: 4 }, (_, i) => (
              <tr key={`skeleton-${i}`}>
                {selection && (
                  <td className={cn('border-b border-border pr-0', cellPad, firstPad)}>
                    <Skeleton className="size-4" />
                  </td>
                )}
                {columns.map((c, ci) => (
                  <td key={c.key} className={cn('border-b border-border px-3', cellPad, edge(ci), c.className)}>
                    <Skeleton className="h-4 w-2/3" />
                  </td>
                ))}
              </tr>
            ))}
          {!loading &&
            rows?.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={rowKeyDown(row)}
                tabIndex={onRowClick ? 0 : undefined}
                className={cn(
                  'transition-colors duration-100 hover:bg-bg',
                  onRowClick && 'cursor-pointer focus-visible:bg-bg focus-visible:-outline-offset-2',
                  selection?.selected.has(rowKey(row)) && 'bg-accent-soft hover:bg-accent-soft',
                )}
              >
                {selection && (
                  // 勾选不触发行点击（如文件页的进入目录/下载）
                  <td
                    className={cn('border-b border-border pr-0 align-middle', cellPad, firstPad)}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {rowCheckbox(row)}
                  </td>
                )}
                {columns.map((c, ci) => (
                  <td
                    key={c.key}
                    className={cn(
                      'border-b border-border px-3 align-middle text-sm text-text',
                      cellPad,
                      edge(ci),
                      c.className,
                    )}
                  >
                    {c.render ? c.render(row) : String((row as Record<string, unknown>)[c.key] ?? '')}
                  </td>
                ))}
              </tr>
            ))}
        </tbody>
      </table>
      {!renderCard && !loading && rows && rows.length === 0 && empty}
    </div>
  )

  if (!renderCard) return table

  return (
    <>
      {table}
      {!showEmpty && (
        <ul className="divide-y divide-border md:hidden">
          {loading
            ? Array.from({ length: 3 }, (_, i) => (
                <li key={`skeleton-${i}`} className="px-4 py-3">
                  <Skeleton className="h-16" />
                </li>
              ))
            : rows?.map((row) => (
                <li
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  onKeyDown={rowKeyDown(row)}
                  tabIndex={onRowClick ? 0 : undefined}
                  className={cn(
                    'flex gap-3 px-4 py-3',
                    onRowClick && 'cursor-pointer focus-visible:-outline-offset-2',
                    selection?.selected.has(rowKey(row)) && 'bg-accent-soft',
                  )}
                >
                  {selection && (
                    <div className="pt-0.5" onClick={(event) => event.stopPropagation()}>
                      {rowCheckbox(row)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">{renderCard(row)}</div>
                </li>
              ))}
        </ul>
      )}
      {showEmpty && empty}
    </>
  )
}
