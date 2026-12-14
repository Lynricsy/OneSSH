import { CheckCircle, Info, Warning, WarningCircle } from '@phosphor-icons/react'
import { cn } from '@/lib/cn'

const TONES = {
  info: { icon: Info, box: 'bg-info-soft', iconClass: 'text-info' },
  success: { icon: CheckCircle, box: 'bg-success-soft', iconClass: 'text-success' },
  warning: { icon: Warning, box: 'bg-warning-soft', iconClass: 'text-warning' },
  danger: { icon: WarningCircle, box: 'bg-danger-soft', iconClass: 'text-danger' },
} as const

/** 行内提示条：错误、警告与说明；danger 用 role=alert 立即播报 */
export function Alert({
  tone = 'info',
  title,
  children,
  action,
  className,
}: {
  tone?: keyof typeof TONES
  title?: string
  children?: React.ReactNode
  action?: React.ReactNode
  className?: string
}) {
  const { icon: Icon, box, iconClass } = TONES[tone]
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cn('flex items-start gap-2.5 rounded-md px-3 py-2 text-xs text-text', box, className)}
    >
      <Icon className={cn('mt-px shrink-0', iconClass)} />
      <div className="min-w-0 flex-1 space-y-0.5 break-words">
        {title && <p className="font-medium">{title}</p>}
        {children}
      </div>
      {action && <div className="ml-auto shrink-0">{action}</div>}
    </div>
  )
}
