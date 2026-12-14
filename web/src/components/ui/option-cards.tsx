import { cn } from '@/lib/cn'
import { useRovingSelect } from './segmented'

export type OptionCard<T extends string> = {
  value: T
  title: React.ReactNode
  description?: React.ReactNode
  icon?: React.ReactNode
  disabled?: boolean
}

const COLS = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' } as const

/** 卡片式单选：选项需要一句说明时用它，否则用 Segmented */
export function OptionCards<T extends string>({
  value,
  onChange,
  options,
  'aria-label': ariaLabel,
  columns = 2,
  className,
}: {
  value: T
  onChange: (value: T) => void
  options: OptionCard<T>[]
  'aria-label': string
  columns?: 1 | 2 | 3
  className?: string
}) {
  const enabled = options.filter((o) => !o.disabled).map((o) => o.value)
  const { container, onKeyDown } = useRovingSelect(enabled, value, onChange, [
    'ArrowLeft',
    'ArrowRight',
    'ArrowUp',
    'ArrowDown',
  ])
  return (
    <div
      ref={container}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn('grid gap-2', COLS[columns], className)}
    >
      {options.map((o) => {
        const checked = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            data-roving={o.disabled ? undefined : true}
            aria-checked={checked}
            disabled={o.disabled}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn(
              'flex items-start gap-2.5 rounded-md border border-border px-3 py-2.5 text-left transition-colors duration-100 hover:bg-bg',
              'disabled:cursor-not-allowed disabled:opacity-50 aria-checked:border-accent aria-checked:bg-accent-soft',
            )}
          >
            {o.icon && <span className={cn('mt-0.5 shrink-0', checked ? 'text-accent' : 'text-muted')}>{o.icon}</span>}
            <span className="min-w-0 space-y-0.5">
              <span className="block text-sm font-medium text-text">{o.title}</span>
              {o.description && <span className="block text-xs text-muted">{o.description}</span>}
            </span>
          </button>
        )
      })}
    </div>
  )
}
