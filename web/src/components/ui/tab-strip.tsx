import { X } from '@phosphor-icons/react'
import { forwardRef } from 'react'
import { cn } from '@/lib/cn'

/** 文档式标签条：文件面板与终端会话共用外观，行为（拖拽、关闭、重命名）由调用方给 */
export function TabStrip({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      role="tablist"
      className={cn('flex h-9 items-stretch overflow-x-auto border-b border-border bg-bg', className)}
      {...props}
    />
  )
}

export const TabStripItem = forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    active?: boolean
    /** 当前活动面板里的活动标签：顶部条用强调色 */
    emphasized?: boolean
    /** 拖拽悬停到此标签上 */
    dropTarget?: boolean
  }
>(function TabStripItem({ active, emphasized, dropTarget, className, ...props }, ref) {
  return (
    <div
      ref={ref}
      role="tab"
      aria-selected={active}
      tabIndex={0}
      className={cn(
        'group relative flex max-w-48 min-w-0 shrink-0 cursor-default items-center gap-1.5 border-r border-border px-3 text-xs select-none focus-visible:-outline-offset-2',
        active
          ? [
              'bg-surface text-text',
              'after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-surface',
              'before:absolute before:inset-x-0 before:top-0 before:h-0.5',
              emphasized ? 'before:bg-accent' : 'before:bg-border-strong',
            ]
          : 'text-muted hover:bg-surface-2 hover:text-text',
        dropTarget && 'bg-accent-soft',
        className,
      )}
      {...props}
    />
  )
})

export function TabStripClose({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-sm text-faint transition-colors duration-100 hover:bg-surface-2 hover:text-text',
        className,
      )}
      {...props}
    >
      <X size={14} />
    </button>
  )
}
