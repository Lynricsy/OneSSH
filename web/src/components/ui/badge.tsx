import { cn } from '@/lib/cn'
import { toneVar, type Tone } from '@/lib/tone'

const SOFT: Record<Tone, string> = {
  default: 'bg-neutral-soft text-muted',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
}

export type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
  variant?: Tone
  /** soft：淡底着色；outline：描边中性；plain：无底，只有圆点着色（状态列用） */
  appearance?: 'soft' | 'outline' | 'plain'
  dot?: boolean
}

export function Badge({ className, variant = 'default', appearance = 'soft', dot, children, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-sm text-xs font-medium whitespace-nowrap',
        appearance === 'soft' && ['px-1.5 py-0.5', SOFT[variant]],
        appearance === 'outline' && 'border border-border px-1.5 py-0.5 text-muted',
        appearance === 'plain' && 'text-text',
        className,
      )}
      {...props}
    >
      {dot && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: toneVar(variant) }} />}
      {children}
    </span>
  )
}

/** 旧状态点：Step 11 删除，新代码用 <Badge dot> */
export function Dot({ className, pulse }: { className?: string; pulse?: boolean }) {
  return (
    <span
      className={cn('inline-block size-1.5 rounded-full bg-current', pulse && 'opacity-70', className)}
      aria-hidden
    />
  )
}
