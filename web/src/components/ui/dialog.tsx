import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from '@phosphor-icons/react'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from '@/lib/cn'
import { popIn, popOut } from '@/lib/motion'
import { Button } from './button'

const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' } as const

type ContentProps = Omit<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>, 'className' | 'children' | 'asChild'>

const overlayClass = 'fixed inset-0 z-50 bg-scrim'

/**
 * 对话框外壳：Root / Portal / 遮罩 / Content 与进出动画集中在此，
 * Dialog、命令面板、文件查看器共用。盒子的定位与外观由 className 决定。
 * 定位请用 translate 类（Tailwind 4 走独立的 translate 属性），不要用 transform，否则与缩放动画冲突。
 */
export function DialogShell({
  open,
  onOpenChange,
  label,
  className,
  animate = true,
  contentProps,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 给出时渲染 sr-only 的标题与描述；内容里自带 DialogPrimitive.Title 时不传 */
  label?: string
  className?: string
  /** false：无进出动画（命令面板要即开即用） */
  animate?: boolean
  contentProps?: ContentProps
  children?: React.ReactNode
}) {
  const a11y = label ? (
    <>
      <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
      <DialogPrimitive.Description className="sr-only">{label}</DialogPrimitive.Description>
    </>
  ) : null

  if (!animate) {
    return (
      <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className={overlayClass} />
          <DialogPrimitive.Content {...contentProps} className={cn('outline-none', className)}>
            {a11y}
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    )
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className={overlayClass}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: popIn }}
                exit={{ opacity: 0, transition: popOut }}
              />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content {...contentProps} asChild forceMount>
              <motion.div
                className={cn('outline-none', className)}
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1, transition: popIn }}
                exit={{ opacity: 0, scale: 0.98, transition: popOut }}
              >
                {a11y}
                {children}
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  )
}

/** 对话框关闭钮：Dialog 与 Sheet 共用 */
export function DialogCloseButton() {
  return (
    <DialogPrimitive.Close asChild>
      <Button variant="ghost" size="icon-sm" aria-label="关闭" className="-mr-1 shrink-0">
        <X />
      </Button>
    </DialogPrimitive.Close>
  )
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  footer,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  size?: keyof typeof widths
  footer?: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <DialogShell
      open={open}
      onOpenChange={onOpenChange}
      className={cn(
        'fixed top-1/2 left-1/2 z-50 flex max-h-[88dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col',
        'rounded-lg border border-border bg-surface shadow-dialog',
        widths[size],
      )}
    >
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0 space-y-0.5">
          <DialogPrimitive.Title className="text-base font-semibold text-text">{title}</DialogPrimitive.Title>
          {description ? (
            <DialogPrimitive.Description className="text-xs text-muted">{description}</DialogPrimitive.Description>
          ) : (
            <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
          )}
        </div>
        <DialogCloseButton />
      </div>
      <div className="overflow-y-auto px-4 py-4">{children}</div>
      {footer && (
        <div className="flex justify-end gap-2 rounded-b-lg border-t border-border bg-bg px-4 py-3">{footer}</div>
      )}
    </DialogShell>
  )
}
