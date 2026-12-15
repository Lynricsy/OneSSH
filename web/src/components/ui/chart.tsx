import { cn } from '@/lib/cn'

/** recharts 公共配置：网格、刻度、游标统一走令牌 */
export const chartGrid = { stroke: 'var(--border)', vertical: false } as const
export const chartAxisTick = { fill: 'var(--faint)', fontSize: 11 } as const
export const chartCursor = { stroke: 'var(--border-strong)', strokeWidth: 1 } as const

/** 第 i 条序列的颜色：8 个图表令牌循环 */
export const chartColor = (i: number) => `var(--chart-${(i % 8) + 1})`

/** 图表提示框容器类：地图提示框同款 */
export const chartTooltipClass = 'min-w-36 rounded-md border border-border bg-surface px-2.5 py-2 text-xs shadow-pop'

type TooltipEntry = { name?: string | number; value?: number | string | Array<number | string>; color?: string; dataKey?: unknown }

/** recharts <Tooltip content={<ChartTooltip … />} /> 的统一外观 */
export function ChartTooltip({
  active,
  label,
  payload,
  formatLabel,
  formatValue,
}: {
  active?: boolean
  label?: number | string
  payload?: TooltipEntry[]
  formatLabel?: (label: number | string) => string
  formatValue?: (value: number, name: string) => string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className={chartTooltipClass}>
      {label != null && <p className="mb-1 text-faint">{formatLabel ? formatLabel(label) : label}</p>}
      <ul className="space-y-0.5">
        {payload.map((entry, i) => {
          const name = String(entry.name ?? entry.dataKey ?? '')
          const value = typeof entry.value === 'number' ? entry.value : Number(entry.value)
          return (
            <li key={`${name}-${i}`} className="flex items-center gap-2">
              <span aria-hidden className="size-2 shrink-0 rounded-sm" style={{ background: entry.color }} />
              <span className="min-w-0 flex-1 truncate text-muted">{name}</span>
              <span className="font-medium text-text">
                {Number.isFinite(value) ? (formatValue ? formatValue(value, name) : value) : String(entry.value ?? '—')}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export function ChartLegend({ items, className }: { items: Array<{ label: string; color: string }>; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted', className)}>
      {items.map((item) => (
        <li key={item.label} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="size-2 shrink-0 rounded-sm" style={{ background: item.color }} />
          <span className="truncate">{item.label}</span>
        </li>
      ))}
    </ul>
  )
}
