import { cn } from '@/lib/cn'
import { Skeleton } from './skeleton'

export type Stat = {
  label: string
  value: React.ReactNode
  hint?: React.ReactNode
  tone?: 'default' | 'success' | 'warning' | 'danger'
  /** 给出时整格是按钮（如点统计格切换筛选） */
  onClick?: () => void
  active?: boolean
}

const TONE_TEXT = {
  default: 'text-text',
  success: 'text-success',
  warning: 'text-warning',
  danger: 'text-danger',
} as const

/** 满幅统计行：格子之间是发丝线，无图标、无色块；窄屏两列 */
export function StatRow({ items, loading, className }: { items: Stat[]; loading?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-px border-b border-border bg-border md:grid-flow-col md:auto-cols-fr md:grid-cols-none',
        className,
      )}
    >
      {items.map((item) => {
        const body = (
          <>
            <p className="truncate text-xs text-muted">{item.label}</p>
            {loading ? (
              <Skeleton className="mt-0.5 h-7 w-16" />
            ) : (
              <p className={cn('mt-0.5 truncate text-xl font-semibold', TONE_TEXT[item.tone ?? 'default'])}>
                {item.value}
              </p>
            )}
            {item.hint != null && <p className="truncate text-xs text-faint">{item.hint}</p>}
          </>
        )
        const cell = 'min-w-0 bg-surface px-4 py-3 md:px-6 last:odd:col-span-2 md:last:odd:col-span-1'
        return item.onClick ? (
          <button
            key={item.label}
            type="button"
            aria-pressed={item.active}
            onClick={item.onClick}
            // 激活态用不透明底 + 底部强调条：半透明底会透出网格的 --border 色，压低文字对比度
            className={cn(
              cell,
              'relative text-left transition-colors duration-100 hover:bg-bg',
              item.active && 'bg-bg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent',
            )}
          >
            {body}
          </button>
        ) : (
          <div key={item.label} className={cell}>
            {body}
          </div>
        )
      })}
    </div>
  )
}
