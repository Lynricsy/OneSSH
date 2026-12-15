import * as DialogPrimitive from '@radix-ui/react-dialog'
import { AnimatePresence, motion } from 'motion/react'
import { cn } from '@/lib/cn'
import { popIn, popOut, sheetSlide } from '@/lib/motion'
import { DialogCloseButton } from './dialog'

/** Radix Dialog 的侧滑变体：移动端导航抽屉与详情面板共用 */
export function Sheet({
  open,
  onOpenChange,
  side = 'right',
  title,
  header,
  width = 'min(720px, 92vw)',
  className,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  side?: 'left' | 'right'
  title: string
  /** 自定义头部内容（如品牌块）；给出时 title 退为 sr-only，避免标题与内容重复 */
  header?: React.ReactNode
  width?: string
  className?: string
  children?: React.ReactNode
}) {
  const offset = side === 'left' ? '-100%' : '100%'
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: popIn }}
                exit={{ opacity: 0, transition: popOut }}
              />
            </DialogPrimitive.Overlay>
            <DialogPrimitive.Content asChild forceMount>
              <motion.div
                className={cn(
                  'fixed inset-y-0 z-50 flex flex-col border-border bg-surface shadow-dialog outline-none',
                  side === 'left' ? 'left-0 border-r' : 'right-0 border-l',
                  className,
                )}
                style={{ width }}
                initial={{ x: offset }}
                animate={{ x: 0 }}
                exit={{ x: offset }}
                transition={sheetSlide}
              >
                <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                  {header ? (
                    <>
                      <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
                      <div className="min-w-0 flex-1">{header}</div>
                    </>
                  ) : (
                    <DialogPrimitive.Title className="text-base font-semibold text-text">{title}</DialogPrimitive.Title>
                  )}
                  <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
                  <DialogCloseButton />
                </div>
                <div className="flex-1 overflow-y-auto">{children}</div>
              </motion.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  )
}
