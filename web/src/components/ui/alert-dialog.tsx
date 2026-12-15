import * as AlertDialogPrimitive from '@radix-ui/react-alert-dialog'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useRef, useState } from 'react'
import { popIn, popOut } from '@/lib/motion'
import { Button } from './button'

/** 统一的破坏性操作确认弹层 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText = '确认',
  danger,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  confirmText?: string
  danger?: boolean
  onConfirm: () => void | Promise<unknown>
}) {
  const [pending, setPending] = useState(false)

  const confirm = async () => {
    setPending(true)
    try {
      await onConfirm()
      onOpenChange(false)
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <AlertDialogPrimitive.Portal forceMount>
            <AlertDialogPrimitive.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-50 bg-scrim"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: popIn }}
                exit={{ opacity: 0, transition: popOut }}
              />
            </AlertDialogPrimitive.Overlay>
            <AlertDialogPrimitive.Content asChild forceMount>
              <motion.div
                className="fixed top-1/2 left-1/2 z-50 flex w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border bg-surface shadow-dialog outline-none"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1, transition: popIn }}
                exit={{ opacity: 0, scale: 0.98, transition: popOut }}
              >
                <div className="space-y-1 px-4 py-4">
                  <AlertDialogPrimitive.Title className="text-base font-semibold text-text">
                    {title}
                  </AlertDialogPrimitive.Title>
                  {description && (
                    <AlertDialogPrimitive.Description className="text-sm text-muted">
                      {description}
                    </AlertDialogPrimitive.Description>
                  )}
                </div>
                <div className="flex justify-end gap-2 rounded-b-lg border-t border-border bg-bg px-4 py-3">
                  <AlertDialogPrimitive.Cancel asChild>
                    <Button variant="outline" disabled={pending}>
                      取消
                    </Button>
                  </AlertDialogPrimitive.Cancel>
                  <Button variant={danger ? 'danger' : 'primary'} loading={pending} onClick={() => void confirm()}>
                    {confirmText}
                  </Button>
                </div>
              </motion.div>
            </AlertDialogPrimitive.Content>
          </AlertDialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </AlertDialogPrimitive.Root>
  )
}

export type ConfirmOptions = { title: string; description?: string; confirmText?: string; danger?: boolean }

/**
 * 命令式确认：`if (!(await confirm({ title }))) return`。
 * 返回的 element 必须渲染在调用组件里；关闭（取消、Esc、点遮罩）即 resolve(false)。
 */
export function useConfirm(): [(options: ConfirmOptions) => Promise<boolean>, React.ReactNode] {
  const [options, setOptions] = useState<ConfirmOptions>({ title: '' })
  const [open, setOpen] = useState(false)
  const resolver = useRef<((value: boolean) => void) | null>(null)

  const settle = (value: boolean) => {
    resolver.current?.(value)
    resolver.current = null
  }

  const confirm = useCallback((next: ConfirmOptions) => {
    // 上一个未决的确认视为取消，不留悬空 Promise
    resolver.current?.(false)
    setOptions(next)
    setOpen(true)
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve
    })
  }, [])

  const element = (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) settle(false)
      }}
      title={options.title}
      description={options.description}
      confirmText={options.confirmText}
      danger={options.danger}
      onConfirm={() => settle(true)}
    />
  )
  return [confirm, element]
}
