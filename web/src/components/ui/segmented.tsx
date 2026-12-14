import { useRef } from 'react'
import { cn } from '@/lib/cn'

export type SegmentedOption<T extends string | number> = { value: T; label: React.ReactNode; title?: string }

/**
 * 方向键在一组按钮里移动并选中：Segmented 与 Tabs 共用。
 * keys 按「后退、前进」成对排列，如 ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']。
 */
export function useRovingSelect<T>(values: readonly T[], value: T, onChange: (value: T) => void, keys: readonly string[]) {
  const container = useRef<HTMLDivElement>(null)
  const onKeyDown = (event: React.KeyboardEvent) => {
    const index = keys.indexOf(event.key)
    if (index < 0) return
    const step = index % 2 === 0 ? -1 : 1
    event.preventDefault()
    const current = Math.max(0, values.indexOf(value))
    const next = (current + step + values.length) % values.length
    onChange(values[next])
    // 焦点跟着选中项走，否则屏幕阅读器读不到新状态
    container.current?.querySelectorAll<HTMLElement>('[data-roving]')[next]?.focus()
  }
  return { container, onKeyDown }
}

/** 分段控件：互斥的少量选项（时间范围、布局、主题） */
export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  'aria-label': ariaLabel,
  size = 'md',
  className,
}: {
  value: T
  onChange: (value: T) => void
  options: SegmentedOption<T>[]
  'aria-label': string
  size?: 'sm' | 'md'
  className?: string
}) {
  const { container, onKeyDown } = useRovingSelect(
    options.map((o) => o.value),
    value,
    onChange,
    ['ArrowLeft', 'ArrowRight'],
  )
  return (
    <div
      ref={container}
      role="radiogroup"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className={cn('inline-flex shrink-0 rounded-md bg-surface-2 p-0.5', className)}
    >
      {options.map((o) => {
        const checked = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            data-roving
            aria-checked={checked}
            aria-label={o.title}
            title={o.title}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-100',
              size === 'md' ? 'h-7' : 'h-6',
              checked ? 'bg-surface text-text ring-1 ring-border ring-inset' : 'text-muted hover:text-text',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
