import { cn } from '@/lib/cn'

const FILL = {
  accent: 'bg-accent',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  neutral: 'bg-faint',
} as const

/** 细进度条：value 取 0..1，超界钳制；无动画 */
export function Progress({
  value,
  tone = 'accent',
  className,
  'aria-label': ariaLabel,
}: {
  value: number
  tone?: keyof typeof FILL
  className?: string
  'aria-label'?: string
}) {
  const pct = Math.round(Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0)) * 100)
  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={cn('h-1 overflow-hidden rounded-full bg-surface-2', className)}
    >
      <div className={cn('h-full rounded-full', FILL[tone])} style={{ width: `${pct}%` }} />
    </div>
  )
}
