import { cn } from '@/lib/cn'
import { useRovingSelect } from './segmented'

export type TabItem<T extends string> = {
  value: T
  label: React.ReactNode
  icon?: React.ReactNode
  badge?: React.ReactNode
}

/** 页内分区标签：horizontal 为下划线式，vertical 为侧列（窄屏自动横排滚动） */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  orientation = 'horizontal',
  'aria-label': ariaLabel,
  className,
}: {
  value: T
  onChange: (value: T) => void
  items: TabItem<T>[]
  orientation?: 'horizontal' | 'vertical'
  'aria-label': string
  className?: string
}) {
  const { container, onKeyDown } = useRovingSelect(
    items.map((i) => i.value),
    value,
    onChange,
    ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'],
  )
  const vertical = orientation === 'vertical'
  return (
    <div
      ref={container}
      role="tablist"
      aria-label={ariaLabel}
      aria-orientation={orientation}
      onKeyDown={onKeyDown}
      className={cn(
        vertical ? 'flex gap-0.5 overflow-x-auto lg:flex-col' : 'flex gap-1 overflow-x-auto border-b border-border',
        className,
      )}
    >
      {items.map((item) => {
        const selected = item.value === value
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            data-roving
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.value)}
            className={cn(
              'shrink-0 text-sm whitespace-nowrap text-muted transition-colors duration-100 hover:text-text aria-selected:font-medium aria-selected:text-text',
              vertical
                ? 'flex h-8 items-center gap-2 rounded-md px-2.5 hover:bg-surface-2 aria-selected:bg-surface-2'
                : 'relative flex h-9 items-center gap-1.5 px-2.5',
              !vertical && selected && 'after:absolute after:inset-x-2.5 after:-bottom-px after:h-0.5 after:bg-accent',
            )}
          >
            {item.icon}
            {item.label}
            {item.badge != null && <span className={cn(vertical && 'ml-auto')}>{item.badge}</span>}
          </button>
        )
      })}
    </div>
  )
}
