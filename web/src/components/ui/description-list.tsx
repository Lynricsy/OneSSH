import { cn } from '@/lib/cn'

export type DescriptionItem = { label: string; value: React.ReactNode; mono?: boolean; title?: string }

/** 键值清单：rows 为左右两栏逐行分隔，grid 为多列卡片式（列数由 columns 给） */
export function DescriptionList({
  items,
  layout = 'rows',
  columns,
  className,
}: {
  items: DescriptionItem[]
  layout?: 'rows' | 'grid'
  /** grid 布局的列类，如 'grid-cols-2 md:grid-cols-3' */
  columns?: string
  className?: string
}) {
  const empty = (value: React.ReactNode) => value == null || value === ''
  return (
    <dl className={cn(layout === 'rows' ? 'divide-y divide-border' : ['grid gap-x-4 gap-y-3', columns], className)}>
      {items.map((item) => (
        <div
          key={item.label}
          className={cn(layout === 'rows' ? 'grid grid-cols-[8rem_minmax(0,1fr)] gap-3 px-4 py-2' : 'min-w-0 space-y-0.5')}
        >
          <dt className="text-xs text-muted">{item.label}</dt>
          <dd
            title={item.title}
            className={cn('min-w-0 break-words text-text', item.mono ? 'font-mono text-xs' : 'text-sm')}
          >
            {empty(item.value) ? <span className="text-faint">—</span> : item.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}
