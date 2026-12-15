import { cn } from '@/lib/cn'

/** 列表页工具栏：搜索与筛选控件一行排开，底部发丝线 */
export function Toolbar({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 md:px-6', className)}
      {...props}
    />
  )
}
