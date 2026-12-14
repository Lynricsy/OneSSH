import { cn } from '@/lib/cn'

/** 快捷键提示 */
export function Kbd({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-sm border border-border bg-bg px-1 font-mono text-2xs text-muted',
        className,
      )}
    >
      {children}
    </kbd>
  )
}
