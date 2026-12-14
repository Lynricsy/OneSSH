import { cn } from '@/lib/cn'

export function EmptyState({
  icon,
  title,
  description,
  action,
  size = 'md',
  fill,
  className,
}: {
  icon?: React.ReactNode
  title: string
  description?: React.ReactNode
  action?: React.ReactNode
  /** sm：图表或面板内的小空态，不渲染图标 */
  size?: 'md' | 'sm'
  /** 直接落在画布上的整页空态 / 错误态：撑出最小高度 */
  fill?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 px-6 text-center',
        size === 'md' ? 'py-12' : 'py-6',
        fill && 'min-h-80',
        className,
      )}
    >
      {icon && size === 'md' && (
        <div className="grid size-10 place-items-center rounded-md border border-border bg-bg text-muted">{icon}</div>
      )}
      <div className="space-y-1">
        <p className="text-sm font-medium text-balance text-text">{title}</p>
        {description && <p className="max-w-sm text-xs text-balance text-muted">{description}</p>}
      </div>
      {action}
    </div>
  )
}
