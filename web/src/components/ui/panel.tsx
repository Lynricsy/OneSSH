import { cn } from '@/lib/cn'

/**
 * 分区容器。默认带边框圆角（只用于受限宽度的表单分组）；
 * flush 只有底色，作为 PanelGrid 的格子，靠网格间隙露出的 --border 形成发丝线。
 */
export function Panel({ flush, className, ...props }: React.HTMLAttributes<HTMLDivElement> & { flush?: boolean }) {
  return (
    <div
      className={cn('min-w-0 bg-surface', !flush && 'rounded-lg border border-border', className)}
      {...props}
    />
  )
}

export function PanelHeader({
  title,
  description,
  actions,
  className,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2',
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-text">{title}</h2>
        {description && <p className="text-xs text-muted">{description}</p>}
      </div>
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </div>
  )
}

export function PanelBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-4', className)} {...props} />
}

export function PanelSection({
  title,
  description,
  children,
  className,
}: {
  title?: string
  description?: React.ReactNode
  children?: React.ReactNode
  className?: string
}) {
  return (
    <section className={cn('border-t border-border px-4 py-4 first:border-t-0', className)}>
      {(title || description) && (
        <div className="mb-3 space-y-0.5">
          {title && <h3 className="text-sm font-medium text-text">{title}</h3>}
          {description && <p className="text-xs text-muted">{description}</p>}
        </div>
      )}
      {children}
    </section>
  )
}

/**
 * 发丝线网格：gap-px + bg-border，格子之间自然出现 1px 线。
 * 子元素必须是 <Panel flush>，且每一行都要铺满（用 col-span 补齐），否则空位会露出 --border 底色。
 */
export function PanelGrid({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('grid gap-px border-b border-border bg-border', className)} {...props} />
}
